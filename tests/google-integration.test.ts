import {describe,it,expect,vi,beforeEach,afterEach} from 'vitest';
vi.mock('server-only',()=>({}));
import {seal,unseal,integrationKeyConfigured} from '../src/lib/integrations/crypto';
import {renderApplicationEmailHtml} from '../src/lib/integrations/email-format';
import {authorizationUrl,exchangeCode,refreshTokens,googleAccount,calendarEvents,sendGmailMessage,gmailMessageThreadId,gmailThread} from '../src/lib/integrations/google';
const key=Buffer.alloc(32,7).toString('base64');
const gmailScope='https://www.googleapis.com/auth/gmail.readonly';
const gmailSendScope='https://www.googleapis.com/auth/gmail.send';
beforeEach(()=>{process.env.INTEGRATION_ENCRYPTION_KEY=key;process.env.GOOGLE_OAUTH_CLIENT_ID='test-client';process.env.GOOGLE_OAUTH_CLIENT_SECRET='test-secret';process.env.SUPABASE_SERVICE_ROLE_KEY='test-server';process.env.NEXT_PUBLIC_SUPABASE_URL='https://example.supabase.co';process.env.NEXT_PUBLIC_APP_URL='https://app.example.org';});
afterEach(()=>vi.restoreAllMocks());

describe('integration encryption',()=>{
 it('encrypts with context binding and a fresh nonce',()=>{const one=seal('sensitive token','user-a:gmail'),two=seal('sensitive token','user-a:gmail');expect(one).not.toContain('sensitive');expect(one).not.toBe(two);expect(unseal(one,'user-a:gmail')).toBe('sensitive token');expect(()=>unseal(one,'user-b:gmail')).toThrow();});
 it('rejects malformed keys and tampered ciphertext',()=>{const encrypted=seal('secret','context');const parts=encrypted.split('.');parts[2]=Buffer.alloc(16,9).toString('base64url');expect(()=>unseal(parts.join('.'),'context')).toThrow();process.env.INTEGRATION_ENCRYPTION_KEY='short';expect(integrationKeyConfigured()).toBe(false);expect(()=>seal('x','context')).toThrow();});
});

describe('Google OAuth and application-scoped mail APIs',()=>{
 it('requests separate Gmail read/send scopes with PKCE and offline access',()=>{
  const url=new URL(authorizationUrl('gmail','state','verifier'));
  expect(url.origin).toBe('https://accounts.google.com');
  expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  expect(url.searchParams.get('scope')).toContain(gmailScope);
  expect(url.searchParams.get('scope')).toContain(gmailSendScope);
  expect(url.searchParams.get('scope')).not.toContain('calendar');
  expect(url.searchParams.get('access_type')).toBe('offline');
  const calendar=new URL(authorizationUrl('google_calendar','state','verifier'));
  expect(calendar.searchParams.get('scope')).toContain('calendar.events.readonly');
  expect(calendar.searchParams.get('scope')).not.toContain('gmail');
 });
 it('requires both granted Gmail scopes and a refresh token',async()=>{
  const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({access_token:'access',refresh_token:'refresh',expires_in:3600,token_type:'Bearer',scope:'openid email '+gmailScope+' '+gmailSendScope})));
  expect(await exchangeCode('gmail','code','verifier',fetcher)).toMatchObject({accessToken:'access',refreshToken:'refresh'});
  expect(fetcher.mock.calls[0][1]).toMatchObject({redirect:'error',method:'POST'});
  expect(String(fetcher.mock.calls[0][1].body)).toContain('code_verifier=verifier');
  const missing=vi.fn().mockResolvedValue(new Response(JSON.stringify({access_token:'a',refresh_token:'r',expires_in:3600,token_type:'Bearer',scope:gmailScope})));
  await expect(exchangeCode('gmail','code','verifier',missing)).rejects.toThrow('required offline access');
 });
 it('retains a refresh token when Google does not rotate it',async()=>{
  const f=vi.fn().mockResolvedValue(new Response(JSON.stringify({access_token:'new',expires_in:3600,token_type:'Bearer'})));
  expect(await refreshTokens('original',f)).toMatchObject({accessToken:'new',refreshToken:'original'});
 });
 it('sends a readable multipart plain-text and HTML message and encodes long MIME subjects safely',async()=>{
  const f=vi.fn().mockResolvedValue(new Response(JSON.stringify({id:'msg-1',threadId:'thread-1'})));
  const subject='Long interview subject with international characters: interview and feedback';
  expect(await sendGmailMessage('token',{to:'hr@example.org',subject,body:'Thank you for your time.'},f)).toEqual({id:'msg-1',threadId:'thread-1'});
  expect(String(f.mock.calls[0][0])).toContain('/messages/send');
  const payload=JSON.parse(String(f.mock.calls[0][1].body));
  const mime=Buffer.from(payload.raw,'base64url').toString('utf8');
  expect(mime).toContain('To: hr@example.org');
  expect(mime).toContain('Subject: =?UTF-8?B?');
  for(const word of mime.match(/=\?UTF-8\?B\?[^?]+\?=/g)||[])expect(word.length).toBeLessThanOrEqual(75);
  expect(mime).toContain('Content-Type: multipart/alternative; boundary="meridian-');
  expect(mime).toContain('Content-Type: text/plain; charset=UTF-8');
  expect(mime).toContain('Content-Type: text/html; charset=UTF-8');
  expect(mime).toContain(Buffer.from('Thank you for your time.','utf8').toString('base64'));
  expect(mime.replace(/\r\n/g,'')).toContain(Buffer.from(renderApplicationEmailHtml('Thank you for your time.'),'utf8').toString('base64'));
  expect(payload.threadId).toBeUndefined();
  expect(f.mock.calls[0][1]).toMatchObject({method:'POST',redirect:'error'});
 });
 it('sends an approved CV as a PDF attachment inside multipart/mixed MIME',async()=>{
  const attachment=Buffer.from('%PDF-1.7\\nMeridian approved CV');
  const f=vi.fn().mockResolvedValue(new Response(JSON.stringify({id:'msg-attach',threadId:'thread-attach'})));
  await expect(sendGmailMessage('token',{
   to:'hr@example.org',subject:'Application',body:'Please find my CV attached.',
   attachment:{filename:'CV.pdf',contentType:'application/pdf',bytes:new Uint8Array(attachment)},
  },f)).resolves.toEqual({id:'msg-attach',threadId:'thread-attach'});
  const payload=JSON.parse(String(f.mock.calls[0][1].body));
  const mime=Buffer.from(payload.raw,'base64url').toString('utf8');
  expect(mime).toContain('Content-Type: multipart/mixed; boundary="meridian-mixed-');
  expect(mime).toContain('Content-Type: multipart/alternative; boundary="meridian-alt-');
  expect(mime).toContain('Content-Type: application/pdf; name="CV.pdf"');
  expect(mime).toContain('Content-Disposition: attachment; filename="CV.pdf"');
  expect(mime).toContain(attachment.toString('base64'));
 });
 it('does not permit CV attachments on Gmail replies or invalid files',async()=>{
  const f=vi.fn();
  const attachment={filename:'CV.pdf',contentType:'application/pdf' as const,bytes:new Uint8Array(Buffer.from('%PDF-1.7\\nCV'))};
  await expect(sendGmailMessage('token',{to:'hr@example.org',subject:'Re: Application',body:'Thanks.',threadId:'thread-1',attachment},f)).rejects.toThrow('not supported on employer replies');
  await expect(sendGmailMessage('token',{to:'hr@example.org',subject:'Application',body:'CV',attachment:{...attachment,bytes:new Uint8Array([1,2,3])}},f)).rejects.toThrow();
  expect(f).not.toHaveBeenCalled();
 });
 it('replies in a Gmail thread using validated RFC message IDs',async()=>{
  const f=vi.fn().mockResolvedValue(new Response(JSON.stringify({id:'msg-2',threadId:'thread-1'})));
  expect(await sendGmailMessage('token',{to:'hr@example.org',subject:'Interview',body:'Tuesday works.',threadId:'thread-1',inReplyTo:'<reply@example.org>',references:'<reply@example.org>'},f))
   .toEqual({id:'msg-2',threadId:'thread-1'});
  const payload=JSON.parse(String(f.mock.calls[0][1].body));
  const mime=Buffer.from(payload.raw,'base64url').toString('utf8');
  expect(payload.threadId).toBe('thread-1');
  expect(mime).toContain('In-Reply-To: <reply@example.org>');
  expect(mime).toContain('References: <reply@example.org>');
 });
 it('rejects CRLF header injection before sending',async()=>{
  const f=vi.fn();
  await expect(sendGmailMessage('token',{to:'hr@example.org',subject:'Hello\r\nBcc: bad@example.org',body:'x'},f)).rejects.toThrow();
  expect(f).not.toHaveBeenCalled();
 });
 it('recovers a known sent message thread ID using metadata only',async()=>{
  const request=vi.fn().mockResolvedValue(new Response(JSON.stringify({
   id:'sent-message-1',threadId:'known-thread-1',labelIds:['SENT'],
  })));
  await expect(gmailMessageThreadId('token','sent-message-1',request)).resolves.toBe('known-thread-1');
  const url=new URL(String(request.mock.calls[0][0]));
  expect(url.pathname).toContain('/messages/sent-message-1');
  expect(url.searchParams.get('format')).toBe('full');
  expect(url.searchParams.get('fields')).toBe('id,threadId');
  expect(url.searchParams.get('fields')).not.toContain('payload');
  expect(request.mock.calls[0][1]).toMatchObject({redirect:'error',cache:'no-store'});
  const invalid=vi.fn();
  await expect(gmailMessageThreadId('token','invalid/id',invalid)).rejects.toThrow();
  expect(invalid).not.toHaveBeenCalled();
 });
 it('reads only a known Gmail thread and extracts bounded plain-text or sanitized HTML content',async()=>{
  const plain=Buffer.from('Please choose a time.','utf8').toString('base64url');
  const html=Buffer.from('<script>secret()</script><p>Thank you&nbsp;for applying.</p>','utf8').toString('base64url');
  const thread=vi.fn().mockResolvedValue(new Response(JSON.stringify({messages:[
   {id:'m1',threadId:'t1',internalDate:'1797970000000',payload:{headers:[{name:'From',value:'hr@example.org'},{name:'Subject',value:'Interview'},{name:'Message-ID',value:'<msg@example.org>'}],mimeType:'text/plain',body:{data:plain}}},
   {id:'m2',threadId:'t1',internalDate:'1797970000001',payload:{headers:[{name:'From',value:'hr@example.org'},{name:'Subject',value:'Interview'},{name:'Message-ID',value:'<msg2@example.org>'}],mimeType:'text/html',body:{data:html}}},
  ]})));
  const result=await gmailThread('token','t1',thread);
  expect(result).toHaveLength(2);
  expect(result[0]).toMatchObject({from:'hr@example.org',subject:'Interview',messageId:'<msg@example.org>',text:'Please choose a time.'});
  expect(result[1].text).toBe('Thank you for applying.');
  const url=new URL(String(thread.mock.calls[0][0]));
  expect(url.pathname).toContain('/threads/t1');
  expect(url.searchParams.get('format')).toBe('full');
  expect(thread.mock.calls[0][1]).toMatchObject({redirect:'error',cache:'no-store'});
 });
 it('limits calendar requests to upcoming primary events',async()=>{
  const f=vi.fn().mockResolvedValue(new Response(JSON.stringify({items:[{id:'event',summary:'Interview',start:{dateTime:'2026-01-02T12:00:00Z'}}]})));
  const events=await calendarEvents('token',f,new Date('2026-01-01T00:00:00Z'));
  expect(events[0]).toMatchObject({summary:'Interview'});
  const url=new URL(String(f.mock.calls[0][0]));
  expect(url.searchParams.get('timeMax')).toBe('2026-01-31T00:00:00.000Z');
  expect(url.searchParams.get('maxResults')).toBe('20');
 });
 it('requires a verified account and rejects malformed or oversized responses',async()=>{
  const f=vi.fn().mockResolvedValue(new Response(JSON.stringify({sub:'x',email:'x@example.org',email_verified:false})));
  await expect(googleAccount('token',f)).rejects.toThrow();
  const huge=vi.fn().mockResolvedValue(new Response('x',{headers:{'content-length':'1000001'}}));
  await expect(googleAccount('token',huge)).rejects.toThrow('too large');
 });
});
