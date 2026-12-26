import {describe,it,expect,vi,beforeEach,afterEach} from 'vitest';
vi.mock('server-only',()=>({}));
import {microsoftAuthorizationUrl,exchangeMicrosoftCode,refreshMicrosoftTokens,microsoftAccount,microsoftCalendarEvents,sendOutlookMessage,outlookConversation} from '../src/lib/integrations/microsoft';
import {renderApplicationEmailHtml} from '../src/lib/integrations/email-format';
beforeEach(()=>{process.env.INTEGRATION_ENCRYPTION_KEY=Buffer.alloc(32,7).toString('base64');process.env.MICROSOFT_OAUTH_CLIENT_ID='test-client';process.env.MICROSOFT_OAUTH_CLIENT_SECRET='test-secret';process.env.SUPABASE_SERVICE_ROLE_KEY='test-server';process.env.NEXT_PUBLIC_SUPABASE_URL='https://example.supabase.co';process.env.NEXT_PUBLIC_APP_URL='https://app.example.org';});
afterEach(()=>vi.restoreAllMocks());

describe('Microsoft Graph mailbox integration',()=>{
 it('requests separate delegated read/send scopes with PKCE and offline access',()=>{
  const outlook=new URL(microsoftAuthorizationUrl('outlook','state','verifier'));
  expect(outlook.origin).toBe('https://login.microsoftonline.com');
  expect(outlook.searchParams.get('scope')).toContain('Mail.Read');
  expect(outlook.searchParams.get('scope')).toContain('Mail.Send');
  expect(outlook.searchParams.get('scope')).not.toContain('Mail.ReadWrite');
  expect(outlook.searchParams.get('scope')).not.toContain('Calendars.ReadBasic');
  expect(outlook.searchParams.get('scope')).toContain('offline_access');
  expect(outlook.searchParams.get('code_challenge_method')).toBe('S256');
  const calendar=new URL(microsoftAuthorizationUrl('microsoft_calendar','state','verifier'));
  expect(calendar.searchParams.get('scope')).toContain('Calendars.ReadBasic');
  expect(calendar.searchParams.get('scope')).not.toContain('Mail.Read');
  expect(calendar.searchParams.get('scope')).not.toContain('Mail.Send');
 });
 it('requires a refresh token and all requested delegated permissions',async()=>{
  const f=vi.fn().mockResolvedValue(new Response(JSON.stringify({access_token:'access',refresh_token:'refresh',expires_in:3600,token_type:'Bearer',scope:'openid User.Read Mail.Read Mail.Send'})));
  expect(await exchangeMicrosoftCode('outlook','code','verifier',f)).toMatchObject({accessToken:'access',refreshToken:'refresh'});
  expect(f.mock.calls[0][1]).toMatchObject({method:'POST',redirect:'error'});
  expect(String(f.mock.calls[0][1].body)).toContain('code_verifier=verifier');
  const bad=vi.fn().mockResolvedValue(new Response(JSON.stringify({access_token:'a',refresh_token:'r',expires_in:3600,token_type:'Bearer',scope:'openid User.Read Mail.Read'})));
  await expect(exchangeMicrosoftCode('outlook','code','verifier',bad)).rejects.toThrow('required scopes');
 });
 it('logs only allow-listed Microsoft token endpoint error metadata',async()=>{
  const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
  const f=vi.fn().mockResolvedValue(new Response(JSON.stringify({
   error:'invalid_client',error_description:'DO_NOT_LOG_THIS_DESCRIPTION',
   error_codes:[7000215],access_token:'DO_NOT_LOG_THIS_TOKEN',
  }),{status:401}));
  await expect(exchangeMicrosoftCode('outlook','code','verifier',f)).rejects.toThrow('rejected authorization code');
  expect(warn).toHaveBeenCalledWith('[microsoft-oauth] token endpoint rejected authorization code',{
   status:401,error:'invalid_client',providerCodes:[7000215],
  });
  expect(JSON.stringify(warn.mock.calls)).not.toContain('DO_NOT_LOG_THIS');
 });
 it('does not log arbitrary provider error text',async()=>{
  const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
  const f=vi.fn().mockResolvedValue(new Response(JSON.stringify({
   error:'untrusted-provider-text',error_description:'PRIVATE_RESPONSE_TEXT',
  }),{status:400}));
  await expect(exchangeMicrosoftCode('outlook','code','verifier',f)).rejects.toThrow();
  expect(warn).toHaveBeenCalledWith('[microsoft-oauth] token endpoint rejected authorization code',{
   status:400,error:'unknown',providerCodes:[],
  });
  expect(JSON.stringify(warn.mock.calls)).not.toContain('PRIVATE_RESPONSE_TEXT');
 });
 it('preserves rotated refresh tokens',async()=>{
  const f=vi.fn().mockResolvedValue(new Response(JSON.stringify({access_token:'new',refresh_token:'rotated',expires_in:3600,token_type:'Bearer'})));
  expect(await refreshMicrosoftTokens('outlook','old',f)).toMatchObject({accessToken:'new',refreshToken:'rotated'});
 });
 it('sends an Outlook message through Mail.Send and correlates the saved Sent Items record',async()=>{
  const requestId='00000000-0000-4000-8000-000000000221';
  const f=vi.fn()
   .mockResolvedValueOnce(new Response(null,{status:202}))
   .mockResolvedValueOnce(new Response(JSON.stringify({value:[{
    id:'sent-1',conversationId:'conversation-1',subject:'Interview',
    toRecipients:[{emailAddress:{address:'hr@example.org'}}],
    internetMessageHeaders:[{name:'x-meridian-client-request-id',value:requestId}],
   }]}),{status:200}));
  expect(await sendOutlookMessage('token',{to:'hr@example.org',subject:'Interview',body:'Thank you.',requestId},f))
   .toEqual({id:'sent-1',conversationId:'conversation-1'});
  expect(String(f.mock.calls[0][0])).toContain('/me/sendMail');
  expect(f.mock.calls[0][1]).toMatchObject({method:'POST',redirect:'error'});
  expect(JSON.parse(String(f.mock.calls[0][1].body))).toMatchObject({
   message:{toRecipients:[{emailAddress:{address:'hr@example.org'}}],body:{contentType:'HTML',content:renderApplicationEmailHtml('Thank you.')},
    internetMessageHeaders:[{name:'x-meridian-client-request-id',value:requestId}]},
   saveToSentItems:true,
  });
  const sentItemsUrl=new URL(String(f.mock.calls[1][0]));
  expect(sentItemsUrl.pathname).toContain('/mailFolders/sentItems/messages');
  expect(sentItemsUrl.searchParams.get('$select')).toContain('internetMessageHeaders');
  expect(sentItemsUrl.searchParams.get('$filter')).toContain('sentDateTime ge');
 });
 it('sends an approved CV as a Microsoft Graph fileAttachment',async()=>{
  const requestId='00000000-0000-4000-8000-000000000223';
  const attachment=Buffer.from('%PDF-1.7\\nMeridian approved CV');
  const f=vi.fn()
   .mockResolvedValueOnce(new Response(null,{status:202}))
   .mockResolvedValueOnce(new Response(JSON.stringify({value:[{
    id:'sent-attach',conversationId:'conversation-attach',subject:'Application',
    toRecipients:[{emailAddress:{address:'hr@example.org'}}],
    internetMessageHeaders:[{name:'x-meridian-client-request-id',value:requestId}],
   }]}),{status:200}));
  await sendOutlookMessage('token',{
   to:'hr@example.org',subject:'Application',body:'Please find my CV attached.',
   requestId,attachment:{filename:'CV.pdf',contentType:'application/pdf',bytes:new Uint8Array(attachment)},
  },f);
  const payload=JSON.parse(String(f.mock.calls[0][1].body));
  expect(payload.message.attachments).toEqual([{
   '@odata.type':'#microsoft.graph.fileAttachment',
   name:'CV.pdf',contentType:'application/pdf',contentBytes:attachment.toString('base64'),
  }]);
 });
 it('replies to the exact employer message using the Mail.Send reply action',async()=>{
  const f=vi.fn().mockResolvedValueOnce(new Response(null,{status:202}));
  expect(await sendOutlookMessage('token',{to:'hr@example.org',subject:'Re: Interview',body:'My availability is Tuesday.',replyToMessageId:'employer-message-id',requestId:'00000000-0000-4000-8000-000000000222'},f))
   .toEqual({id:'',conversationId:''});
  expect(String(f.mock.calls[0][0])).toContain('/messages/employer-message-id/reply');
  expect(f.mock.calls[0][1]).toMatchObject({method:'POST'});
  expect(JSON.parse(String(f.mock.calls[0][1].body))).toEqual({message:{
   body:{contentType:'HTML',content:renderApplicationEmailHtml('My availability is Tuesday.')},
   toRecipients:[{emailAddress:{address:'hr@example.org'}}],
  }});
  expect(f).toHaveBeenCalledTimes(1);
 });
 it('rejects header injection before making any provider request',async()=>{
  const f=vi.fn();
  await expect(sendOutlookMessage('token',{to:'hr@example.org',subject:'x\r\nBcc:bad',body:'x'},f)).rejects.toThrow();
  expect(f).not.toHaveBeenCalled();
 });
 it('refreshes only the known conversation and returns plain text without attachments',async()=>{
  const f=vi.fn().mockResolvedValue(new Response(JSON.stringify({value:[
   {id:'m1',conversationId:'conversation-1',subject:'Interview',from:{emailAddress:{address:'hr@example.org'}},toRecipients:[{emailAddress:{address:'candidate@example.org'}}],receivedDateTime:'2026-12-22T10:00:00Z',body:{contentType:'html',content:'<script>bad()</script><p>Thank you&nbsp;for applying.</p>'}},
   {id:'m2',conversationId:'conversation-1',subject:'Re: Interview',from:{emailAddress:{address:'candidate@example.org'}},toRecipients:[{emailAddress:{address:'hr@example.org'}}],receivedDateTime:'2026-12-22T11:00:00Z',body:{contentType:'text',content:'Tuesday works.'}},
  ]})));
  const result=await outlookConversation('token','conversation-1',f);
  expect(result).toHaveLength(2);
  expect(result[0]).toMatchObject({id:'m1',from:'hr@example.org',text:'Thank you for applying.'});
  expect(result[1]).toMatchObject({id:'m2',from:'candidate@example.org',text:'Tuesday works.'});
  const url=new URL(String(f.mock.calls[0][0]));
  expect(url.pathname).toContain('/me/messages');
  expect(url.searchParams.get('$filter')).toContain("conversationId eq 'conversation-1'");
  expect(url.searchParams.get('$select')).toContain('body');
  expect(url.searchParams.get('$select')).not.toContain('attachments');
  expect(url.searchParams.get('$top')).toBe('30');
 });
 it('reads a bounded calendar window without mail permissions',async()=>{
  const f=vi.fn().mockResolvedValue(new Response(JSON.stringify({value:[{id:'event',subject:'Interview',start:{dateTime:'2026-01-02T12:00:00',timeZone:'UTC'}}]})));
  expect(await microsoftCalendarEvents('token',f,new Date('2026-01-01T00:00:00Z'))).toEqual([{id:'event',summary:'Interview',start:'2026-01-02T12:00:00 (UTC)'}]);
  const u=new URL(String(f.mock.calls[0][0]));
  expect(u.searchParams.get('endDateTime')).toBe('2026-01-31T00:00:00.000Z');
  expect(u.searchParams.get('$select')).toBe('id,subject,start');
 });
 it('identifies the signed-in account and rejects oversized responses',async()=>{
  const f=vi.fn().mockResolvedValue(new Response(JSON.stringify({id:'123',mail:null,userPrincipalName:'user@example.org'})));
  expect(await microsoftAccount('token',f)).toBe('user@example.org');
  const huge=vi.fn().mockResolvedValue(new Response('x',{headers:{'content-length':'1000001'}}));
  await expect(microsoftAccount('token',huge)).rejects.toThrow('too large');
 });
});
