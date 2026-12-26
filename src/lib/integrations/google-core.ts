import {createHash,randomBytes} from 'node:crypto';
import {renderApplicationEmailHtml} from './email-format';
import {z} from 'zod';
import {integrationKeyConfigured} from './crypto-core';
function integrationAppOrigin():string {const raw=process.env.NEXT_PUBLIC_APP_URL;if(!raw)throw new Error('Application URL not configured');const url=new URL(raw);if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)))throw new Error('Application URL must use HTTPS');return url.origin;}
export const kinds=['gmail','google_calendar'] as const;
export type GoogleKind=typeof kinds[number];
const scope:Record<GoogleKind,string[]>={gmail:['https://www.googleapis.com/auth/gmail.readonly','https://www.googleapis.com/auth/gmail.send'],google_calendar:['https://www.googleapis.com/auth/calendar.events.readonly']};
export function googleConfig(){const clientId=process.env.GOOGLE_OAUTH_CLIENT_ID,clientSecret=process.env.GOOGLE_OAUTH_CLIENT_SECRET;if(!clientId||!clientSecret||!process.env.SUPABASE_SERVICE_ROLE_KEY||!process.env.NEXT_PUBLIC_SUPABASE_URL||!integrationKeyConfigured())throw new Error('Google integration is not configured');return {clientId,clientSecret,redirectUri:`${integrationAppOrigin()}/api/integrations/google/callback`};}
export function googleConfigured(){try{googleConfig();return true;}catch{return false;}}
export function randomOAuthValue(){return randomBytes(32).toString('base64url');}
export function hashOAuthValue(value:string){return createHash('sha256').update(value).digest('hex');}
export function authorizationUrl(kind:GoogleKind,state:string,verifier:string){const config=googleConfig();const u=new URL('https://accounts.google.com/o/oauth2/v2/auth');u.search=new URLSearchParams({client_id:config.clientId,redirect_uri:config.redirectUri,response_type:'code',include_granted_scopes:'false',scope:`openid email ${scope[kind].join(' ')}`,access_type:'offline',prompt:'consent',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}).toString();return u.toString();}
async function jsonResponse(response:Response):Promise<unknown>{if(!response.ok)throw new Error('Google request failed');const length=response.headers.get('content-length');if(length&&Number(length)>1_000_000)throw new Error('Google response too large');if(!response.body)throw new Error('Google response missing');const reader=response.body.getReader();const chunks:Uint8Array[]=[];let size=0;try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1_000_000){await reader.cancel();throw new Error('Google response too large');}chunks.push(value);}}finally{reader.releaseLock();}return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
const tokenSchema=z.object({access_token:z.string().min(1).max(8192),refresh_token:z.string().min(1).max(8192).optional(),expires_in:z.number().int().min(30).max(86400),scope:z.string().max(4000).optional(),token_type:z.string().refine(v=>v.toLowerCase()==='bearer')});
export type Tokens={accessToken:string;refreshToken:string;expiresAt:string};
export async function exchangeCode(kind:GoogleKind,code:string,verifier:string,transport:typeof fetch=fetch):Promise<Tokens>{const config=googleConfig();const body=new URLSearchParams({code,client_id:config.clientId,client_secret:config.clientSecret,redirect_uri:config.redirectUri,grant_type:'authorization_code',code_verifier:verifier});const response=await transport('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body,signal:AbortSignal.timeout(15000),redirect:'error'});const parsed=tokenSchema.parse(await jsonResponse(response));const granted=new Set(parsed.scope?.split(' ')||[]);if(!parsed.refresh_token||!scope[kind].every(required=>granted.has(required)))throw new Error('Google did not grant the required offline access and scopes');return {accessToken:parsed.access_token,refreshToken:parsed.refresh_token,expiresAt:new Date(Date.now()+parsed.expires_in*1000).toISOString()};}
export async function refreshTokens(refreshToken:string,transport:typeof fetch=fetch):Promise<Tokens>{const config=googleConfig();const body=new URLSearchParams({refresh_token:refreshToken,client_id:config.clientId,client_secret:config.clientSecret,grant_type:'refresh_token'});const response=await transport('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body,signal:AbortSignal.timeout(15000),redirect:'error'});const parsed=tokenSchema.parse(await jsonResponse(response));return {accessToken:parsed.access_token,refreshToken:parsed.refresh_token||refreshToken,expiresAt:new Date(Date.now()+parsed.expires_in*1000).toISOString()};}
async function googleGet(url:string,token:string,transport:typeof fetch=fetch){return jsonResponse(await transport(url,{headers:{authorization:`Bearer ${token}`},signal:AbortSignal.timeout(15000),redirect:'error',cache:'no-store'}));}
export async function googleAccount(token:string,transport:typeof fetch=fetch){const result=z.object({sub:z.string().min(1).max(255),email:z.string().email().max(320),email_verified:z.literal(true)}).parse(await googleGet('https://openidconnect.googleapis.com/v1/userinfo',token,transport));return result.email;}

const gmailHeaderSchema=z.array(z.object({name:z.string().max(200),value:z.string().max(10000)})).max(500);
function htmlToPlainText(value:string):string {
  return value
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ')
    .replace(/<\/(?:p|div|li|br|tr)>/gi,'\n')
    .replace(/<[^>]{0,1000}>/g,' ')
    .replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&lt;/gi,'<')
    .replace(/&gt;/gi,'>').replace(/&quot;/gi,'"').replace(/&#39;/gi,"'")
    .replace(/[ \t]+/g,' ').replace(/\n{3,}/g,'\n\n').trim().slice(0,12000);
}
function gmailPlainText(part:unknown):string {
  const bodies:{plain:string[];html:string[];nodes:number}={plain:[],html:[],nodes:0};
  const visit=(node:unknown,depth:number):void=>{
    if(depth>8||bodies.nodes>=500||!node||typeof node!=='object')return;
    bodies.nodes++;
    const value=node as {mimeType?:unknown;body?:{data?:unknown};parts?:unknown[]};
    if((value.mimeType==='text/plain'||value.mimeType==='text/html')&&typeof value.body?.data==='string') {
      const decoded=Buffer.from(value.body.data,'base64url').toString('utf8').slice(0,12000);
      if(value.mimeType==='text/plain')bodies.plain.push(decoded);
      else bodies.html.push(decoded);
    }
    if(Array.isArray(value.parts))for(const child of value.parts)visit(child,depth+1);
  };
  visit(part,0);
  const plain=bodies.plain.join('\\n').trim();
  return (plain||htmlToPlainText(bodies.html.join('\\n'))).slice(0,12000);
}
function encodeMimeSubject(value:string):string {
  const chunks:string[]=[];let current='';
  for(const character of value) {
    if(current&&Buffer.byteLength(current+character,'utf8')>42){chunks.push(current);current=character;}
    else current+=character;
  }
  if(current)chunks.push(current);
  return chunks.map(chunk=>`=?UTF-8?B?${Buffer.from(chunk,'utf8').toString('base64')}?=`).join('\\r\\n ');
}
function gmailHeader(headers:Array<{name:string;value:string}>,name:string):string {
  return headers.find(header=>header.name.toLowerCase()===name.toLowerCase())?.value||'';
}
const emailAddressSchema=z.string().email().max(320);
const safeMessageIdSchema=z.string().regex(/^<[^<>\r\n]{1,250}>$/);
export async function sendGmailMessage(
  token:string,
  input:{
    to:string;
    subject:string;
    body:string;
    threadId?:string;
    inReplyTo?:string;
    references?:string;
    attachment?:{filename:string;contentType:'application/pdf';bytes:Uint8Array};
  },
  transport:typeof fetch=fetch,
):Promise<{id:string;threadId:string}> {
  const to=emailAddressSchema.parse(input.to.trim());
  const subject=z.string().trim().min(1).max(250).refine(value=>!/[\\r\\n\\x00]/.test(value),'Invalid subject').parse(input.subject);
  const body=z.string().min(1).max(20000).parse(input.body);
  const threadId=input.threadId===undefined?undefined:z.string().regex(/^[A-Za-z0-9_-]{1,200}$/).parse(input.threadId);
  const inReplyTo=input.inReplyTo===undefined?undefined:safeMessageIdSchema.parse(input.inReplyTo);
  const references=input.references===undefined?undefined:safeMessageIdSchema.parse(input.references);
  if(threadId&&input.attachment)throw new Error('CV attachments are not supported on employer replies');

  let attachment:{filename:string;bytes:Buffer}|undefined;
  if(input.attachment){
    const filename=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/).parse(input.attachment.filename);
    if(input.attachment.contentType!=='application/pdf')throw new Error('Only PDF CV attachments are supported');
    const bytes=Buffer.from(input.attachment.bytes);
    if(bytes.length<8||bytes.length>2.5*1024*1024||bytes.subarray(0,5).toString('ascii')!=='%PDF-'){
      throw new Error('CV attachment is not a valid PDF or exceeds the supported size');
    }
    attachment={filename,bytes};
  }

  const encodedSubject=encodeMimeSubject(subject);
  const encodeBase64=(value:Buffer)=>value.toString('base64').match(/.{1,76}/g)?.join('\\r\\n')||'';
  const alternativeBoundary='meridian-alt-'+randomBytes(18).toString('hex');
  const alternative=[
    '--'+alternativeBoundary,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    encodeBase64(Buffer.from(body,'utf8')),
    '--'+alternativeBoundary,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    encodeBase64(Buffer.from(renderApplicationEmailHtml(body),'utf8')),
    '--'+alternativeBoundary+'--',
    '',
  ].join('\\r\\n');
  const mixedBoundary='meridian-mixed-'+randomBytes(18).toString('hex');
  const mime=[
    'To: '+to,
    'Subject: '+encodedSubject,
    'MIME-Version: 1.0',
    'Content-Type: '+(attachment
      ? 'multipart/mixed; boundary="'+mixedBoundary+'"'
      : 'multipart/alternative; boundary="'+alternativeBoundary+'"'),
    ...(inReplyTo?['In-Reply-To: '+inReplyTo]:[]),
    ...(references?['References: '+references]:[]),
    '',
    ...(attachment?[
      '--'+mixedBoundary,
      'Content-Type: multipart/alternative; boundary="'+alternativeBoundary+'"',
      '',
      alternative,
      '--'+mixedBoundary,
      'Content-Type: application/pdf; name="'+attachment.filename+'"',
      'Content-Disposition: attachment; filename="'+attachment.filename+'"',
      'Content-Transfer-Encoding: base64',
      '',
      encodeBase64(attachment.bytes),
      '--'+mixedBoundary+'--',
      '',
    ]:alternative.split('\\r\\n')),
  ].join('\\r\\n');
  const raw=Buffer.from(mime,'utf8').toString('base64url');
  const response=await transport('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{
    method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},
    body:JSON.stringify({raw,...(threadId?{threadId}:{})}),
    signal:AbortSignal.timeout(15000),redirect:'error',cache:'no-store',
  });
  const result=z.object({id:z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),threadId:z.string().regex(/^[A-Za-z0-9_-]{1,200}$/)}).parse(await jsonResponse(response));
  return {id:result.id,threadId:result.threadId};
}
/** Resolve the provider thread for an already-known sent message without loading its body. */
export async function gmailMessageThreadId(
  token:string,
  messageId:string,
  transport:typeof fetch=fetch,
):Promise<string> {
  const id=z.string().regex(/^[A-Za-z0-9_-]{1,200}$/).parse(messageId);
  const data=z.object({
    id:z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),
    threadId:z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),
  }).parse(await googleGet(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full&fields=id,threadId`,
    token,
    transport,
  ));
  return data.threadId;
}

export async function gmailThread(
  token:string,
  threadId:string,
  transport:typeof fetch=fetch,
):Promise<Array<{id:string;threadId:string;from:string;to:string;subject:string;date:string;messageId:string;text:string}>> {
  const id=z.string().regex(/^[A-Za-z0-9_-]{1,200}$/).parse(threadId);
  const data=z.object({messages:z.array(z.object({
    id:z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),
    threadId:z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),
    internalDate:z.string().regex(/^\d{1,20}$/).optional(),
    snippet:z.string().max(10000).optional(),
    payload:z.object({headers:gmailHeaderSchema.optional(),body:z.object({data:z.string().max(1_000_000).optional()}).passthrough().optional(),parts:z.array(z.unknown()).max(100).optional(),mimeType:z.string().max(200).optional()}).passthrough().optional(),
  }).passthrough()).max(30)}).passthrough().parse(await googleGet(`https://gmail.googleapis.com/gmail/v1/users/me/threads/${id}?format=full`,token,transport));
  let total=0;
  return data.messages.map(message=>{
    const headers=message.payload?.headers||[];
    const text=gmailPlainText(message.payload).slice(0,8000);
    total+=text.length;
    return {
      id:message.id,threadId:message.threadId,
      from:gmailHeader(headers,'From').slice(0,1000),
      to:gmailHeader(headers,'To').slice(0,1000),
      subject:gmailHeader(headers,'Subject').slice(0,500),
      date:(()=>{const timestamp=message.internalDate?Number(message.internalDate):NaN;return Number.isSafeInteger(timestamp)&&timestamp>0&&timestamp<8.64e15?new Date(timestamp).toISOString():'';})(),
      messageId:gmailHeader(headers,'Message-ID').slice(0,300),
      text:text.slice(0,Math.max(0,30000-(total-text.length))),
    };
  });
}

export async function calendarEvents(token:string,transport:typeof fetch=fetch,now=new Date()){const u=new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');u.search=new URLSearchParams({timeMin:now.toISOString(),timeMax:new Date(now.getTime()+30*86400000).toISOString(),singleEvents:'true',orderBy:'startTime',maxResults:'20'}).toString();const data=z.object({items:z.array(z.object({id:z.string().max(1000),summary:z.string().max(10000).optional(),start:z.object({date:z.string().optional(),dateTime:z.string().optional()}).optional()})).max(20).optional()}).parse(await googleGet(u.toString(),token,transport));return (data.items||[]).map(item=>({id:item.id,summary:item.summary||'(No title)',start:item.start?.dateTime||item.start?.date||''}));}
