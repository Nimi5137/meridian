import {beforeEach,describe,expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
const m=vi.hoisted(()=>({createTransport:vi.fn(),sendMail:vi.fn(),close:vi.fn()}));
vi.mock('nodemailer',()=>({createTransport:m.createTransport}));
import {sendTransactionalEmail,smtpConfigured} from '../src/lib/notifications/email-transport';
const env={SMTP_HOST:'smtp.example.org',SMTP_PORT:'587',SMTP_FROM:'Meridian <notifications@example.org>',SMTP_USER:'mailer',SMTP_PASSWORD:'secret'};
beforeEach(()=>{vi.clearAllMocks();m.sendMail.mockResolvedValue({messageId:'<test@meridian>'});m.createTransport.mockReturnValue({sendMail:m.sendMail,close:m.close});});
describe('transactional SMTP transport',()=>{
 it('requires a valid host, sender, port and complete authentication pair',()=>{
  expect(smtpConfigured(env)).toBe(true);
  expect(smtpConfigured({...env,SMTP_HOST:'bad host'})).toBe(false);
  expect(smtpConfigured({...env,SMTP_FROM:'bad\\r\\nBcc:evil@example.org'})).toBe(false);
  expect(smtpConfigured({...env,SMTP_PORT:'587abc'})).toBe(false);
  expect(smtpConfigured({...env,SMTP_USER:'mailer',SMTP_PASSWORD:''})).toBe(false);
 });
 it('sends a bounded plain-text transactional email over required TLS',async()=>{
  expect(await sendTransactionalEmail({to:'candidate@example.org',subject:'New opportunity',text:'A new role is ready.'},env)).toEqual({messageId:'<test@meridian>'});
  expect(m.createTransport).toHaveBeenCalledWith(expect.objectContaining({host:'smtp.example.org',port:587,secure:false,requireTLS:true,tls:{minVersion:'TLSv1.2'}}));
  expect(m.sendMail).toHaveBeenCalledWith(expect.objectContaining({to:'candidate@example.org',subject:'New opportunity',text:'A new role is ready.'}));
  expect(m.close).toHaveBeenCalledTimes(1);
 });
 it('rejects header injection before creating a transport',async()=>{
  await expect(sendTransactionalEmail({to:'candidate@example.org',subject:'Hello\\r\\nBcc:attacker@example.org',text:'Body'},env)).rejects.toThrow();
  expect(m.createTransport).not.toHaveBeenCalled();
 });
 it('uses implicit TLS for port 465',async()=>{
  await sendTransactionalEmail({to:'candidate@example.org',subject:'Hello',text:'Body'},{...env,SMTP_PORT:'465'});
  expect(m.createTransport).toHaveBeenCalledWith(expect.objectContaining({port:465,secure:true,requireTLS:false}));
 });
});
