import {randomUUID} from 'node:crypto';
import type {SupabaseClient} from '@supabase/supabase-js';
import {z} from 'zod';
import {sendTransactionalEmail,smtpConfigured} from './email-transport';

type OutboxRow={id:string;user_id:string;notification_id:string;recipient_email:string;subject:string;body:string;attempt_count:number};
export async function processNotificationEmailOutbox(db:SupabaseClient,limit=25):Promise<{claimed:number;sent:number;retrying:number;failed:number;skipped:boolean}> {
  if(!smtpConfigured())return {claimed:0,sent:0,retrying:0,failed:0,skipped:true};
  const lease=randomUUID();
  const boundedLimit=Number.isFinite(limit)?Math.max(1,Math.min(100,Math.trunc(limit))):25;
  let claim;
  try {
    claim=await db.rpc('claim_notification_email_outbox',{p_lease:lease,p_limit:boundedLimit,p_lease_seconds:120});
  } catch {
    return {claimed:0,sent:0,retrying:0,failed:0,skipped:false};
  }
  if(claim.error||!Array.isArray(claim.data))return {claimed:0,sent:0,retrying:0,failed:0,skipped:false};
  let sent=0,retrying=0,failed=0;
  for(const raw of claim.data) {
    const parsed=z.object({
      id:z.string().uuid(),user_id:z.string().uuid(),notification_id:z.string().uuid(),
      recipient_email:z.string().email().max(320),subject:z.string().min(1).max(250),
      body:z.string().min(1).max(20000),attempt_count:z.number().int().min(1).max(8),
    }).safeParse(raw);
    if(!parsed.success)continue;
    const item=parsed.data;
    let ok=false,messageId='';
    try {
      const delivery=await sendTransactionalEmail({
        to:item.recipient_email,subject:item.subject,text:item.body,
        // Stable Message-ID makes ambiguous SMTP retry deliveries easier to
        // recognise and deduplicate downstream.
        messageId:`<${item.id}@meridian>`,
      });
      ok=true;messageId=delivery.messageId;
    } catch { /* Persist only a generic code; never log addresses or body text. */ }
    const retrySeconds=Math.min(86400,60*Math.pow(2,Math.max(0,item.attempt_count-1)));
    let finish;
    try {
      finish=await db.rpc('finish_notification_email_outbox',{
        p_id:item.id,p_lease:lease,p_sent:ok,p_provider_message_id:messageId||null,
        p_error_code:ok?null:'smtp_delivery_failed',p_retry_after_seconds:retrySeconds,
      });
    } catch { continue; }
    if(finish.error||finish.data!==true)continue;
    if(ok)sent++;else if(item.attempt_count>=8)failed++;else retrying++;
  }
  return {claimed:claim.data.length,sent,retrying,failed,skipped:false};
}
