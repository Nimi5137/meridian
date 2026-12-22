import 'server-only';
import {z} from 'zod';

export function smtpConfigured(env:Record<string,string|undefined>=process.env):boolean {
  const host=env.SMTP_HOST?.trim(),from=env.SMTP_FROM?.trim();
  const rawPort=env.SMTP_PORT?.trim()||'587',port=Number(rawPort);
  const user=env.SMTP_USER?.trim(),pass=env.SMTP_PASSWORD;
  const hostInvalid=/\\s/.test(host||'')||Boolean(host&&(host.includes('/')||host.includes('\\\\')));
  return Boolean(host&&host.length<=253&&!hostInvalid&&from&&from.length<=500&&!/[\\r\\n]/.test(from)
    &&/^\\d+$/.test(rawPort)&&Number.isInteger(port)&&port>=1&&port<=65535
    &&Boolean(user)===Boolean(pass?.trim()));
}

export async function sendTransactionalEmail(input:{to:string;subject:string;text:string;messageId?:string},env:Record<string,string|undefined>=process.env):Promise<{messageId:string}> {
  const to=z.string().email().max(320).parse(input.to.trim());
  const subject=z.string().trim().min(1).max(250).refine(value=>!/[\\r\\n\\x00]/.test(value),'Invalid subject').parse(input.subject);
  const body=z.string().min(1).max(20000).parse(input.text);
  const messageId=input.messageId?z.string().max(320).regex(/^<[^<>\\r\\n]+>$/).parse(input.messageId):undefined;
  if(!smtpConfigured(env))throw new Error('SMTP is not configured');
  const host=env.SMTP_HOST!.trim(),from=env.SMTP_FROM!.trim();
  const rawPort=env.SMTP_PORT?.trim()||'587',port=Number(rawPort);
  const user=env.SMTP_USER?.trim(),pass=env.SMTP_PASSWORD;
  const nodemailer=await import('nodemailer');
  const transport=nodemailer.createTransport({host,port,secure:port===465,auth:user&&pass?{user,pass}:undefined,
    connectionTimeout:10000,greetingTimeout:10000,socketTimeout:20000,tls:{minVersion:'TLSv1.2'}});
  try {
    const result=await transport.sendMail({from,to,subject,text:body,messageId});
    return {messageId:String(result.messageId||messageId||'')};
  } finally { transport.close(); }
}
