import 'server-only';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {appOrigin} from '@/lib/billing/config';
import {integrationKeyConfigured} from './crypto';
import type {Tokens} from './google';
export const microsoftKinds=['outlook','microsoft_calendar'] as const;
export type MicrosoftKind=typeof microsoftKinds[number];
const scope:Record<MicrosoftKind,string[]>={outlook:['Mail.Read','Mail.Send'],microsoft_calendar:['Calendars.ReadBasic']};
function requested(kind:MicrosoftKind){return `openid profile email offline_access User.Read ${scope[kind].join(' ')}`;}
export function microsoftConfig(){const clientId=process.env.MICROSOFT_OAUTH_CLIENT_ID,clientSecret=process.env.MICROSOFT_OAUTH_CLIENT_SECRET;if(!clientId||!clientSecret||!process.env.SUPABASE_SERVICE_ROLE_KEY||!process.env.NEXT_PUBLIC_SUPABASE_URL||!integrationKeyConfigured())throw new Error('Microsoft integration is not configured');return {clientId,clientSecret,redirectUri:`${appOrigin()}/api/integrations/microsoft/callback`};}
export function microsoftConfigured(){try{microsoftConfig();return true;}catch{return false;}}
export function microsoftAuthorizationUrl(kind:MicrosoftKind,state:string,verifier:string){const config=microsoftConfig();const u=new URL('https://login.microsoftonline.com/common/oauth2/v2.0/authorize');u.search=new URLSearchParams({client_id:config.clientId,redirect_uri:config.redirectUri,response_type:'code',response_mode:'query',scope:requested(kind),state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}).toString();return u.toString();}
async function jsonResponse(response:Response):Promise<unknown>{if(!response.ok)throw new Error('Microsoft request failed');const length=response.headers.get('content-length');if(length&&Number(length)>1_000_000)throw new Error('Microsoft response too large');if(!response.body)throw new Error('Microsoft response missing');const reader=response.body.getReader();const chunks:Uint8Array[]=[];let size=0;try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1_000_000){await reader.cancel();throw new Error('Microsoft response too large');}chunks.push(value);}}finally{reader.releaseLock();}return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
const tokenSchema=z.object({access_token:z.string().min(1).max(8192),refresh_token:z.string().min(1).max(8192).optional(),expires_in:z.number().int().min(30).max(86400),scope:z.string().max(4000).optional(),token_type:z.string().refine(v=>v.toLowerCase()==='bearer')});
const endpoint='https://login.microsoftonline.com/common/oauth2/v2.0/token';
export async function exchangeMicrosoftCode(kind:MicrosoftKind,code:string,verifier:string,transport:typeof fetch=fetch):Promise<Tokens>{const config=microsoftConfig();const body=new URLSearchParams({client_id:config.clientId,client_secret:config.clientSecret,redirect_uri:config.redirectUri,grant_type:'authorization_code',code,code_verifier:verifier,scope:requested(kind)});const parsed=tokenSchema.parse(await jsonResponse(await transport(endpoint,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body,signal:AbortSignal.timeout(15000),redirect:'error'})));const scopes=parsed.scope?.toLowerCase().split(' ')||[];if(!parsed.refresh_token||!scope[kind].every(required=>scopes.some(item=>item===required.toLowerCase()||item===`https://graph.microsoft.com/${required.toLowerCase()}`)))throw new Error('Microsoft did not grant the required offline access and scopes');return {accessToken:parsed.access_token,refreshToken:parsed.refresh_token,expiresAt:new Date(Date.now()+parsed.expires_in*1000).toISOString()};}
export async function refreshMicrosoftTokens(kind:MicrosoftKind,refreshToken:string,transport:typeof fetch=fetch):Promise<Tokens>{const config=microsoftConfig();const body=new URLSearchParams({client_id:config.clientId,client_secret:config.clientSecret,grant_type:'refresh_token',refresh_token:refreshToken,scope:requested(kind)});const parsed=tokenSchema.parse(await jsonResponse(await transport(endpoint,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body,signal:AbortSignal.timeout(15000),redirect:'error'})));return {accessToken:parsed.access_token,refreshToken:parsed.refresh_token||refreshToken,expiresAt:new Date(Date.now()+parsed.expires_in*1000).toISOString()};}
async function graphGet(url:string,token:string,transport:typeof fetch=fetch){return jsonResponse(await transport(url,{headers:{authorization:`Bearer ${token}`},signal:AbortSignal.timeout(15000),redirect:'error',cache:'no-store'}));}
export async function microsoftAccount(token:string,transport:typeof fetch=fetch){const data=z.object({id:z.string().min(1).max(255),mail:z.string().max(320).nullable().optional(),userPrincipalName:z.string().max(320).nullable().optional()}).parse(await graphGet('https://graph.microsoft.com/v1.0/me?$select=id,mail,userPrincipalName',token,transport));const account=data.mail||data.userPrincipalName;if(!account||account.length<3)throw new Error('Microsoft account address unavailable');return account;}
export async function outlookHeaders(token:string,transport:typeof fetch=fetch){const u=new URL('https://graph.microsoft.com/v1.0/me/messages');u.search=new URLSearchParams({'$select':'id,subject,from,receivedDateTime','$top':'10','$orderby':'receivedDateTime desc'}).toString();const data=z.object({value:z.array(z.object({id:z.string().min(1).max(1000),subject:z.string().max(10000).nullable().optional(),from:z.object({emailAddress:z.object({name:z.string().max(1000).optional(),address:z.string().max(1000).optional()}).optional()}).nullable().optional(),receivedDateTime:z.string().max(100).optional()})).max(10)}).parse(await graphGet(u.toString(),token,transport));return data.value.map(m=>({id:m.id,subject:m.subject||'',from:m.from?.emailAddress?.address||m.from?.emailAddress?.name||'',date:m.receivedDateTime||''}));}

export async function sendOutlookMessage(
 token:string,
 input:{to:string;subject:string;body:string},
 transport:typeof fetch=fetch,
):Promise<{id:string;conversationId:string}> {
 const to=z.string().email().max(320).parse(input.to.trim());
 const subject=z.string().trim().min(1).max(250).refine(value=>!/[\r\n\x00]/.test(value),'Invalid subject').parse(input.subject);
 const body=z.string().min(1).max(20000).parse(input.body);
 const headers={authorization:`Bearer ${token}`,'content-type':'application/json',Prefer:'IdType="ImmutableId"'};
 const draftResponse=await transport('https://graph.microsoft.com/v1.0/me/messages',{
  method:'POST',headers,body:JSON.stringify({subject,body:{contentType:'Text',content:body},toRecipients:[{emailAddress:{address:to}}]}),
  signal:AbortSignal.timeout(15000),redirect:'error',cache:'no-store',
 });
 const draft=z.object({id:z.string().min(1).max(1000),conversationId:z.string().max(1000).optional()}).parse(await jsonResponse(draftResponse));
 const sent=await transport(`https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(draft.id)}/send`,{
  method:'POST',headers:{authorization:`Bearer ${token}`,Prefer:'IdType="ImmutableId"'},
  signal:AbortSignal.timeout(15000),redirect:'error',cache:'no-store',
 });
 if(sent.status!==202)throw new Error('Microsoft did not accept the message');
 let conversationId=draft.conversationId||'';
 try {
  const saved=z.object({id:z.string().optional(),conversationId:z.string().max(1000).optional()})
   .parse(await graphGet(`https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(draft.id)}?$select=id,conversationId`,token,transport));
  conversationId=saved.conversationId||conversationId;
 } catch { /* Sending is already accepted; caller must preserve unknown conversation state. */ }
 return {id:draft.id,conversationId};
}
function normalizedSubject(value:string):string {
 return value.trim().replace(/^(?:(?:re|fw|fwd)\s*:\s*)+/i,'').replace(/\s+/g,' ').toLowerCase();
}
function htmlToPlainText(value:string):string {
 return value.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ')
  .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ')
  .replace(/<\/(?:p|div|li|br|tr)>/gi,'\n')
  .replace(/<[^>]{0,1000}>/g,' ')
  .replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&lt;/gi,'<')
  .replace(/&gt;/gi,'>').replace(/&quot;/gi,'"').replace(/&#39;/gi,"'")
  .replace(/[ \t]+/g,' ').replace(/\n{3,}/g,'\n\n').trim().slice(0,8000);
}
/**
 * Return possible employer replies, not an automatic thread association.
 * A user must choose the correct conversation when multiple matches exist.
 * Only the newest 50 inbox messages are inspected; no attachments are fetched.
 */
export async function outlookReplyCandidates(
 token:string,
 input:{senderEmail:string;subject:string},
 transport:typeof fetch=fetch,
):Promise<Array<{id:string;conversationId:string;subject:string;from:string;date:string;text:string}>> {
 const sender=z.string().email().max(320).parse(input.senderEmail.trim()).toLowerCase();
 const subject=normalizedSubject(z.string().min(1).max(250).parse(input.subject));
 const u=new URL('https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages');
 u.search=new URLSearchParams({'$select':'id,conversationId,subject,from,receivedDateTime,body','$top':'50','$orderby':'receivedDateTime desc'}).toString();
 const data=z.object({value:z.array(z.object({
  id:z.string().min(1).max(1000),conversationId:z.string().max(1000).optional(),
  subject:z.string().max(1000).nullable().optional(),
  from:z.object({emailAddress:z.object({address:z.string().max(320).optional()}).optional()}).nullable().optional(),
  receivedDateTime:z.string().max(100).optional(),
  body:z.object({contentType:z.enum(['text','html']).optional(),content:z.string().max(200000).optional()}).optional(),
 }).passthrough()).max(50)}).parse(await graphGet(u.toString(),token,transport));
 return data.value.filter(message=>
   (message.from?.emailAddress?.address||'').toLowerCase()===sender
   && normalizedSubject(message.subject||'')===subject
 ).slice(0,20).map(message=>({
  id:message.id,conversationId:message.conversationId||'',subject:message.subject||'',
  from:message.from?.emailAddress?.address||'',date:message.receivedDateTime||'',
  text:message.body?.contentType==='html'?htmlToPlainText(message.body.content||''):(message.body?.content||'').slice(0,8000),
 }));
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
