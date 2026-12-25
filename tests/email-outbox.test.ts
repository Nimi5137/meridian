import {beforeEach,describe,expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
const m=vi.hoisted(()=>({smtpConfigured:vi.fn(),send:vi.fn()}));
vi.mock('../src/lib/notifications/email-transport',()=>({smtpConfigured:m.smtpConfigured,sendTransactionalEmail:m.send}));
import {processNotificationEmailOutbox} from '../src/lib/notifications/email-outbox';
function dbWith(rows:unknown[]){const rpc=vi.fn(async(name:string,args:Record<string,unknown>)=>{void args;return name==='claim_notification_email_outbox'?{data:rows,error:null}:{data:true,error:null};});return {db:{rpc} as never,rpc};}
beforeEach(()=>{vi.clearAllMocks();m.smtpConfigured.mockReturnValue(true);m.send.mockResolvedValue({messageId:'<outbox@meridian>'});});
describe('durable notification email delivery',()=>{
 it('does not claim work until SMTP is configured',async()=>{m.smtpConfigured.mockReturnValue(false);const {db,rpc}=dbWith([]);expect(await processNotificationEmailOutbox(db)).toMatchObject({claimed:0,skipped:true});expect(rpc).not.toHaveBeenCalled();});
 it('sends a claimed message and completes it with the same lease',async()=>{const {db,rpc}=dbWith([{id:'11111111-1111-4111-8111-111111111111',user_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',notification_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',recipient_email:'a@example.org',subject:'Hello',body:'Body',attempt_count:1}]);expect(await processNotificationEmailOutbox(db)).toMatchObject({claimed:1,sent:1,retrying:0,failed:0});expect(m.send).toHaveBeenCalledWith(expect.objectContaining({to:'a@example.org',subject:'Hello',messageId:'<11111111-1111-4111-8111-111111111111@meridian>'}));expect(rpc.mock.calls[0][0]).toBe('claim_notification_email_outbox');expect(rpc.mock.calls[1][0]).toBe('finish_notification_email_outbox');expect(rpc.mock.calls[1][1]).toMatchObject({p_id:'11111111-1111-4111-8111-111111111111',p_sent:true,p_provider_message_id:'<outbox@meridian>'});expect(rpc.mock.calls[1][1].p_lease).toBe(rpc.mock.calls[0][1].p_lease);});
 it('schedules exponential retry on SMTP failure without exposing private error text',async()=>{m.send.mockRejectedValue(new Error('secret provider payload with personal content'));const {db,rpc}=dbWith([{id:'22222222-2222-4222-8222-222222222222',user_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',notification_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',recipient_email:'a@example.org',subject:'Hello',body:'Body',attempt_count:2}]);expect(await processNotificationEmailOutbox(db)).toMatchObject({claimed:1,sent:0,retrying:1,failed:0});expect(rpc.mock.calls[1][1]).toMatchObject({p_sent:false,p_error_code:'smtp_delivery_failed',p_retry_after_seconds:120});});
 it('does not crash the ingestion worker when claiming fails or throws',async()=>{
  const failed={rpc:vi.fn().mockResolvedValue({data:null,error:{message:'unavailable'}})} as never;
  expect(await processNotificationEmailOutbox(failed)).toMatchObject({claimed:0,sent:0,skipped:false});
  const thrown={rpc:vi.fn().mockRejectedValue(new Error('database connection'))} as never;
  expect(await processNotificationEmailOutbox(thrown)).toMatchObject({claimed:0,sent:0,skipped:false});
  expect(m.send).not.toHaveBeenCalled();
 });
 it('keeps processing the worker when a completion update fails',async()=>{
  const rpc=vi.fn().mockResolvedValueOnce({data:[{id:'44444444-4444-4444-8444-444444444444',user_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',notification_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',recipient_email:'a@example.org',subject:'Hello',body:'Body',attempt_count:1}],error:null})
   .mockRejectedValueOnce(new Error('connection lost'));
  expect(await processNotificationEmailOutbox({rpc} as never)).toMatchObject({claimed:1,sent:0,retrying:0,failed:0});
  expect(m.send).toHaveBeenCalledTimes(1);
 });
 it('does not automatically retry after the eighth attempt',async()=>{m.send.mockRejectedValue(new Error('temporary'));const {db,rpc}=dbWith([{id:'33333333-3333-4333-8333-333333333333',user_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',notification_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',recipient_email:'a@example.org',subject:'Hello',body:'Body',attempt_count:8}]);expect(await processNotificationEmailOutbox(db)).toMatchObject({claimed:1,failed:1});expect(rpc.mock.calls[1][1]).toMatchObject({p_sent:false,p_error_code:'smtp_delivery_failed'});});
 it('does not leak an unclaimed or unparsed database result into delivery',async()=>{const {db}=dbWith([]);expect(await processNotificationEmailOutbox(db)).toMatchObject({claimed:0,sent:0});expect(m.send).not.toHaveBeenCalled();});
});
