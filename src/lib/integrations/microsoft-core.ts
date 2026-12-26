import {createHash} from 'node:crypto';
import {z} from 'zod';
import {integrationKeyConfigured} from './crypto-core';
import {renderApplicationEmailHtml} from './email-format';
import type {Tokens} from './google-core';
function integrationAppOrigin():string {const raw=process.env.NEXT_PUBLIC_APP_URL;if(!raw)throw new Error('Application URL not configured');const url=new URL(raw);if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)))throw new Error('Application URL must use HTTPS');return url.origin;}
export const microsoftKinds=['outlook','microsoft_calendar'] as const;
export type MicrosoftKind=typeof microsoftKinds[number];
const scope:Record<MicrosoftKind,string[]>={outlook:['Mail.Read','Mail.Send'],microsoft_calendar:['Calendars.ReadBasic']};
function requested(kind:MicrosoftKind){return `openid profile email offline_access User.Read ${scope[kind].join(' ')}`;}
export function microsoftConfig(){const clientId=process.env.MICROSOFT_OAUTH_CLIENT_ID,clientSecret=process.env.MICROSOFT_OAUTH_CLIENT_SECRET;if(!clientId||!clientSecret||!process.env.SUPABASE_SERVICE_ROLE_KEY||!process.env.NEXT_PUBLIC_SUPABASE_URL||!integrationKeyConfigured())throw new Error('Microsoft integration is not configured');return {clientId,clientSecret,redirectUri:`${integrationAppOrigin()}/api/integrations/microsoft/callback`};}
export function microsoftConfigured(){try{microsoftConfig();return true;}catch{return false;}}
export function microsoftAuthorizationUrl(kind:MicrosoftKind,state:string,verifier:string){const config=microsoftConfig();const u=new URL('https://login.microsoftonline.com/common/oauth2/v2.0/authorize');u.search=new URLSearchParams({client_id:config.clientId,redirect_uri:config.redirectUri,response_type:'code',response_mode:'query',scope:requested(kind),state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}).toString();return u.toString();}
async function jsonResponse(response:Response):Promise<unknown>{if(!response.ok)throw new Error('Microsoft request failed');const length=response.headers.get('content-length');if(length&&Number(length)>1_000_000)throw new Error('Microsoft response too large');if(!response.body)throw new Error('Microsoft response missing');const reader=response.body.getReader();const chunks:Uint8Array[]=[];let size=0;try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1_000_000){await reader.cancel();throw new Error('Microsoft response too large');}chunks.push(value);}}finally{reader.releaseLock();}return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
const tokenSchema=z.object({access_token:z.string().min(1).max(8192),refresh_token:z.string().min(1).max(8192).optional(),expires_in:z.number().int().min(30).max(86400),scope:z.string().max(4000).optional(),token_type:z.string().refine(v=>v.toLowerCase()==='bearer')});
const endpoint='https://login.microsoftonline.com/common/oauth2/v2.0/token';
const safeMicrosoftTokenErrors=new Set([
 'invalid_client','invalid_grant','invalid_request','invalid_scope','unauthorized_client',
 'unsupported_grant_type','invalid_resource','temporarily_unavailable','server_error',
]);
async function logMicrosoftTokenRejection(response:Response){
 let providerError='unknown';
 let providerCodes:number[]=[];
 try {
  const value=await response.clone().json() as Record<string,unknown>;
  if(typeof value.error==='string'&&safeMicrosoftTokenErrors.has(value.error))providerError=value.error;
  if(Array.isArray(value.error_codes)){
   providerCodes=value.error_codes
    .filter((code):code is number=>typeof code==='number'&&Number.isInteger(code)&&code>0&&code<1_000_000_000)
    .slice(0,3);
  }
 } catch { /* Provider error bodies are never logged. */ }
 console.warn('[microsoft-oauth] token endpoint rejected authorization code',{
  status:response.status,error:providerError,providerCodes,
 });
}
export async function exchangeMicrosoftCode(kind:MicrosoftKind,code:string,verifier:string,transport:typeof fetch=fetch):Promise<Tokens>{
 let config:ReturnType<typeof microsoftConfig>;
 try { config=microsoftConfig(); }
 catch {
  console.warn('[microsoft-oauth] token exchange configuration unavailable',{category:'configuration'});
  throw new Error('Microsoft token exchange is not configured');
 }
 const body=new URLSearchParams({client_id:config.clientId,client_secret:config.clientSecret,redirect_uri:config.redirectUri,grant_type:'authorization_code',code,code_verifier:verifier,scope:requested(kind)});
 let response:Response;
 try {
  response=await transport(endpoint,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body,signal:AbortSignal.timeout(15000),redirect:'error'});
 } catch {
  console.warn('[microsoft-oauth] token endpoint request failed',{category:'transport'});
  throw new Error('Microsoft token endpoint request failed');
 }
 if(!response.ok){
  await logMicrosoftTokenRejection(response);
  throw new Error('Microsoft token endpoint rejected authorization code');
 }
 let responseBody:unknown;
 try { responseBody=await jsonResponse(response); }
 catch {
  console.warn('[microsoft-oauth] token endpoint response invalid',{category:'response'});
  throw new Error('Microsoft token endpoint response invalid');
 }
 let parsed:z.infer<typeof tokenSchema>;
 try { parsed=tokenSchema.parse(responseBody); }
 catch {
  console.warn('[microsoft-oauth] token endpoint response invalid',{category:'schema'});
  throw new Error('Microsoft token endpoint response invalid');
 }
 const scopes=parsed.scope?.toLowerCase().split(' ')||[];
 if(!parsed.refresh_token){
  console.warn('[microsoft-oauth] token response missing refresh token',{category:'offline_access'});
  throw new Error('Microsoft did not grant offline access');
 }
 if(!scope[kind].every(required=>scopes.some(item=>item===required.toLowerCase()||item===`https://graph.microsoft.com/${required.toLowerCase()}`))){
  console.warn('[microsoft-oauth] token response missing required scopes',{category:'scopes'});
  throw new Error('Microsoft did not grant the required scopes');
 }
 return {accessToken:parsed.access_token,refreshToken:parsed.refresh_token,expiresAt:new Date(Date.now()+parsed.expires_in*1000).toISOString()};
}
export async function refreshMicrosoftTokens(kind:MicrosoftKind,refreshToken:string,transport:typeof fetch=fetch):Promise<Tokens>{const config=microsoftConfig();const body=new URLSearchParams({client_id:config.clientId,client_secret:config.clientSecret,grant_type:'refresh_token',refresh_token:refreshToken,scope:requested(kind)});const parsed=tokenSchema.parse(await jsonResponse(await transport(endpoint,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body,signal:AbortSignal.timeout(15000),redirect:'error'})));return {accessToken:parsed.access_token,refreshToken:parsed.refresh_token||refreshToken,expiresAt:new Date(Date.now()+parsed.expires_in*1000).toISOString()};}
async function graphGet(url:string,token:string,transport:typeof fetch=fetch){return jsonResponse(await transport(url,{headers:{authorization:`Bearer ${token}`},signal:AbortSignal.timeout(15000),redirect:'error',cache:'no-store'}));}
export async function microsoftAccount(token:string,transport:typeof fetch=fetch){const data=z.object({id:z.string().min(1).max(255),mail:z.string().max(320).nullable().optional(),userPrincipalName:z.string().max(320).nullable().optional()}).parse(await graphGet('https://graph.microsoft.com/v1.0/me?$select=id,mail,userPrincipalName',token,transport));const account=data.mail||data.userPrincipalName;if(!account||account.length<3)throw new Error('Microsoft account address unavailable');return account;}

export async function findOutlookSentMessage(
 token:string,
 requestId:string,
 sentAfter:string,
 expectedTo:string,
 expectedSubject:string,
 transport:typeof fetch=fetch,
):Promise<{id:string;conversationId:string}|null> {
 const correlationId=z.string().uuid().parse(requestId);
 const since=new Date(sentAfter);
 if(!Number.isFinite(since.getTime()))throw new Error('Invalid Outlook send timestamp');
 const u=new URL('https://graph.microsoft.com/v1.0/me/mailFolders/sentItems/messages');
 u.search=new URLSearchParams({
  '$filter':'sentDateTime ge '+since.toISOString(),
  '$select':'id,conversationId,subject,toRecipients,internetMessageHeaders,sentDateTime',
  '$top':'30','$orderby':'sentDateTime desc',
 }).toString();
 const data=z.object({value:z.array(z.object({
  id:z.string().min(1).max(1000),
  conversationId:z.string().max(1000).optional(),
  subject:z.string().max(1000).nullable().optional(),
  toRecipients:z.array(z.object({emailAddress:z.object({address:z.string().max(320).optional()}).optional()})).max(50).optional(),
  internetMessageHeaders:z.array(z.object({name:z.string().max(200),value:z.string().max(4000)})).max(500).optional(),
 }).passthrough()).max(30)}).parse(await jsonResponse(await transport(u.toString(),{
  headers:{authorization:'Bearer '+token,Prefer:'IdType="ImmutableId"'},
  signal:AbortSignal.timeout(15000),redirect:'error',cache:'no-store',
 })));
 const match=data.value.find(message=>
  message.subject===expectedSubject
  &&(message.toRecipients||[]).some(recipient=>recipient.emailAddress?.address?.toLowerCase()===expectedTo.toLowerCase())
  &&(message.internetMessageHeaders||[]).some(header=>
    header.name.toLowerCase()==='x-meridian-client-request-id'&&header.value===correlationId,
  ),
 );
 return match?{id:match.id,conversationId:match.conversationId||''}:null;
}

export async function sendOutlookMessage(
 token:string,
 input:{
  to:string;
  subject:string;
  body:string;
  replyToMessageId?:string;
  requestId?:string;
  attachment?:{filename:string;contentType:'application/pdf';bytes:Uint8Array};
 },
 transport:typeof fetch=fetch,
):Promise<{id:string;conversationId:string}> {
 const to=z.string().email().max(320).parse(input.to.trim());
 const subject=z.string().trim().min(1).max(250).refine(value=>!/[\\r\\n\\x00]/.test(value),'Invalid subject').parse(input.subject);
 const body=z.string().min(1).max(20000).parse(input.body);
 const headers={authorization:'Bearer '+token,'content-type':'application/json',Prefer:'IdType="ImmutableId"'};
 const replyTo=input.replyToMessageId?z.string().min(1).max(1000).parse(input.replyToMessageId):undefined;
 if(replyTo&&input.attachment)throw new Error('CV attachments are not supported on employer replies');

 let attachment:{filename:string;bytes:Buffer}|undefined;
 if(input.attachment){
  const filename=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/).parse(input.attachment.filename);
  if(input.attachment.contentType!=='application/pdf')throw new Error('Only PDF CV attachments are supported');
  const bytes=Buffer.from(input.attachment.bytes);
  // Microsoft Graph accepts simple fileAttachment payloads below 3 MB.
  if(bytes.length<8||bytes.length>2.5*1024*1024||bytes.subarray(0,5).toString('ascii')!=='%PDF-'){
   throw new Error('CV attachment is not a valid PDF or exceeds the supported size');
  }
  attachment={filename,bytes};
 }

 if(replyTo){
  // The Graph reply action sends in one operation and requires Mail.Send,
  // unlike createReply + PATCH, which requires the broader Mail.ReadWrite.
  const sent=await transport('https://graph.microsoft.com/v1.0/me/messages/'+encodeURIComponent(replyTo)+'/reply',{
   method:'POST',headers,body:JSON.stringify({message:{
    body:{contentType:'HTML',content:renderApplicationEmailHtml(body)},
    toRecipients:[{emailAddress:{address:to}}],
   }}),
   signal:AbortSignal.timeout(15000),redirect:'error',cache:'no-store',
  });
  if(sent.status!==202)throw new Error('Microsoft did not accept the reply');
  return {id:'',conversationId:''};
 }

 const requestId=z.string().uuid().parse(input.requestId);
 const sentAfter=new Date(Date.now()-120000).toISOString();
 const sent=await transport('https://graph.microsoft.com/v1.0/me/sendMail',{
  method:'POST',headers,body:JSON.stringify({message:{
   subject,body:{contentType:'HTML',content:renderApplicationEmailHtml(body)},
   toRecipients:[{emailAddress:{address:to}}],
   internetMessageHeaders:[{name:'x-meridian-client-request-id',value:requestId}],
   ...(attachment?{attachments:[{
    '@odata.type':'#microsoft.graph.fileAttachment',
    name:attachment.filename,
    contentType:'application/pdf',
    contentBytes:attachment.bytes.toString('base64'),
   }]}:{}),
  },saveToSentItems:true}),
  signal:AbortSignal.timeout(15000),redirect:'error',cache:'no-store',
 });
 if(sent.status!==202)throw new Error('Microsoft did not accept the message');

 // sendMail returns 202 without an ID. Resolve the saved Sent Items record by
 // its unique X-header, exact recipient and subject. If indexing is delayed,
 // a later application-thread sync can recover it using the same request ID.
 for(const waitMs of [0,250,750]){
  if(waitMs)await new Promise(resolve=>setTimeout(resolve,waitMs));
  try{
   const saved=await findOutlookSentMessage(token,requestId,sentAfter,to,subject,transport);
   if(saved?.id&&saved.conversationId)return saved;
  }catch{ /* Sending was accepted; preserve the sent state and retry lookup later. */ }
 }
 return {id:'',conversationId:''};
}

export async function outlookMessageConversationId(
 token:string,
 messageId:string,
 transport:typeof fetch=fetch,
):Promise<string> {
 const id=z.string().min(1).max(1000).parse(messageId);
 const data=z.object({id:z.string().optional(),conversationId:z.string().min(1).max(1000)}).parse(
  await graphGet(`https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(id)}?$select=id,conversationId`,token,transport),
 );
 return data.conversationId;
}

function htmlToPlainText(value:string):string {
 return value
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ')
  .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ')
  .replace(/<\/(?:p|div|li|br|tr)>/gi,'\n')
  .replace(/<[^>]{0,1000}>/g,' ')
  .replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&lt;/gi,'<')
  .replace(/&gt;/gi,'>').replace(/&quot;/gi,'"').replace(/&#39;/gi,"'")
  .replace(/[ \t]+/g,' ').replace(/\n{3,}/g,'\n\n').trim().slice(0,8000);
}

export async function outlookConversation(
 token:string,
 conversationId:string,
 transport:typeof fetch=fetch,
):Promise<Array<{id:string;conversationId:string;from:string;to:string;subject:string;date:string;text:string}>> {
 const id=z.string().min(1).max(1000).parse(conversationId);
 const escaped=id.replace(/'/g,"''");
 const u=new URL('https://graph.microsoft.com/v1.0/me/messages');
 u.search=new URLSearchParams({
  '$filter':`conversationId eq '${escaped}'`,
  '$select':'id,conversationId,subject,from,toRecipients,receivedDateTime,body',
  '$top':'30','$orderby':'receivedDateTime asc',
 }).toString();
 const data=z.object({value:z.array(z.object({
  id:z.string().min(1).max(1000),conversationId:z.string().max(1000).optional(),
  subject:z.string().max(1000).nullable().optional(),
  from:z.object({emailAddress:z.object({address:z.string().max(320).optional()}).optional()}).nullable().optional(),
  toRecipients:z.array(z.object({emailAddress:z.object({address:z.string().max(320).optional()}).optional()})).max(50).optional(),
  receivedDateTime:z.string().max(100).optional(),
  body:z.object({contentType:z.enum(['text','html']).optional(),content:z.string().max(200000).optional()}).optional(),
 }).passthrough()).max(30)}).parse(await graphGet(u.toString(),token,transport));
 return data.value.map(message=>({
  id:message.id,conversationId:message.conversationId||id,
  from:message.from?.emailAddress?.address||'',
  to:(message.toRecipients||[]).map(item=>item.emailAddress?.address||'').filter(Boolean).join(','),
  subject:message.subject||'',date:message.receivedDateTime||'',
  text:message.body?.contentType==='html'?htmlToPlainText(message.body.content||''):(message.body?.content||'').slice(0,8000),
 }));
}

export async function microsoftCalendarEvents(token:string,transport:typeof fetch=fetch,now=new Date()){const u=new URL('https://graph.microsoft.com/v1.0/me/calendarView');u.search=new URLSearchParams({startDateTime:now.toISOString(),endDateTime:new Date(now.getTime()+30*86400000).toISOString(),'$select':'id,subject,start','$top':'20','$orderby':'start/dateTime'}).toString();const data=z.object({value:z.array(z.object({id:z.string().min(1).max(1000),subject:z.string().max(10000).nullable().optional(),start:z.object({dateTime:z.string().max(100),timeZone:z.string().max(100)}).optional()})).max(20)}).parse(await graphGet(u.toString(),token,transport));return data.value.map(event=>({id:event.id,summary:event.subject||'(No title)',start:event.start?`${event.start.dateTime} (${event.start.timeZone})`:''}));}
