'use server';

import {createHash} from 'node:crypto';
import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {requireUser} from '@/lib/auth';
import {adminClient} from '@/lib/supabase/admin';
import {googleAccessToken} from '@/lib/integrations/google-store';
import {microsoftAccessToken} from '@/lib/integrations/microsoft-store';
import {sendGmailMessage,gmailThread} from '@/lib/integrations/google';
import {sendOutlookMessage,findOutlookSentMessage,outlookConversation,outlookMessageConversationId} from '@/lib/integrations/microsoft';

export type EmailActionState={kind:'idle'|'error'|'success'|'unknown';message:string};
const initialError=(message:string):EmailActionState=>({kind:'error',message});
const uuid=z.string().uuid();
const providerSchema=z.enum(['gmail','outlook']);
const emailSchema=z.string().trim().email().max(320);

function gmailAddress(value:string):string {
  const match=value.match(/<([^<>]+)>/);
  const address=(match?.[1]||value).trim().toLowerCase();
  return emailSchema.safeParse(address).success?address:'';
}
function plainDate(value:string):string|null {
  const date=new Date(value);
  return Number.isFinite(date.getTime())?date.toISOString():null;
}
function bodyHash(body:string):string {
  return createHash('sha256').update(body,'utf8').digest('hex');
}

/**
 * Send only an exact user-approved body from the user's own mailbox.
 * Network failures after the send request are marked unknown: never blindly retry.
 */
export async function sendApplicationEmail(_previous:EmailActionState,form:FormData):Promise<EmailActionState> {
  const {db,user}=await requireUser();
  const appId=uuid.safeParse(form.get('application_id'));
  const requestId=uuid.safeParse(form.get('request_id'));
  const provider=providerSchema.safeParse(form.get('provider'));
  const threadIdRaw=form.get('thread_id');
  const threadId=threadIdRaw?uuid.safeParse(threadIdRaw):null;
  const to=emailSchema.safeParse(form.get('to'));
  const subject=z.string().trim().min(1).max(250).refine(v=>!/[\r\n\x00]/.test(v)).safeParse(form.get('subject'));
  const body=z.string().trim().min(1).max(20000).safeParse(form.get('body'));
  if(!appId.success||!requestId.success||!provider.success||!to.success||!subject.success||!body.success
    ||(threadIdRaw&&!threadId?.success)||form.get('approved')!=='yes') {
    return initialError('Check the recipient, subject and message, then explicitly approve the exact text before sending.');
  }
  const priorRequest=await db.from('application_email_messages').select('id,status')
    .eq('user_id',user.id).eq('client_request_id',requestId.data).maybeSingle();
  if(priorRequest.error)return initialError('Could not verify the sending request. Nothing was sent.');
  if(priorRequest.data)return {
    kind:priorRequest.data.status==='sent'?'success':'unknown',
    message:priorRequest.data.status==='sent'
      ?'This exact send request was already recorded. Meridian did not send it again.'
      :'This exact send request was already attempted. Check your Sent folder before taking any further action.',
  };
  const application=await db.from('applications')
    .select('id,jobs(title,company)')
    .eq('id',appId.data).eq('user_id',user.id).maybeSingle();
  if(application.error||!application.data)return initialError('Application not found or unavailable.');
  const kind=provider.data;
  const connection=await db.from('integration_connections').select('account_email')
    .eq('user_id',user.id).eq('kind',kind).maybeSingle();
  const from=emailSchema.safeParse(connection.data?.account_email);
  if(connection.error||!from.success)return initialError('Connect the selected mailbox before sending.');
  if(from.data.toLowerCase()===to.data.toLowerCase())return initialError('The recipient cannot be the connected account itself.');

  const admin=adminClient();
  let thread:{id:string;provider_thread_id:string|null;provider_conversation_id:string|null;employer_email:string;subject:string}|null=null;
  if(threadId?.success) {
    const found=await db.from('application_email_threads')
      .select('id,provider,provider_thread_id,provider_conversation_id,employer_email,subject,application_id')
      .eq('id',threadId.data).eq('application_id',appId.data).eq('user_id',user.id).maybeSingle();
    if(found.error||!found.data)return initialError('Conversation not found.');
    if(found.data.provider!==kind)return initialError('Reply using the mailbox that started this conversation.');
    if(found.data.employer_email.toLowerCase()!==to.data.toLowerCase())return initialError('The recipient of an existing conversation cannot be changed.');
    thread=found.data;
  } else {
    const job=Array.isArray(application.data.jobs)?application.data.jobs[0]:application.data.jobs;
    const created=await admin.from('application_email_threads').insert({
      application_id:appId.data,user_id:user.id,provider:kind,employer_email:to.data,
      subject:subject.data,employer_name:job?.company||'',status:'open',
    }).select('id,provider_thread_id,provider_conversation_id,employer_email,subject').single();
    if(created.error||!created.data)return initialError('Could not create the conversation. The database migration may not yet be installed on staging.');
    thread=created.data;
  }

  let replyToMessageId:string|undefined;
  let references:string|undefined;
  if(threadId?.success) {
    const latest=await db.from('application_email_messages')
      .select('provider_message_id,rfc_message_id,direction')
      .eq('thread_id',thread.id).eq('user_id',user.id)
      .order('created_at',{ascending:false}).limit(30);
    if(latest.error)return initialError('Could not load the latest conversation message.');
    const reply=latest.data?.find(message=>message.direction==='inbound'&&message.provider_message_id);
    if(kind==='outlook') {
      if(!thread.provider_conversation_id)return initialError('Refresh the conversation first so Meridian can link this Outlook thread.');
      if(!reply?.provider_message_id)return initialError('Refresh the conversation first so Meridian can reply to the latest employer message.');
      replyToMessageId=reply.provider_message_id;
    } else {
      if(!thread.provider_thread_id||!reply?.rfc_message_id)return initialError('Refresh the conversation first so Meridian can reply in the existing Gmail thread.');
      replyToMessageId=reply.rfc_message_id;
      references=reply.rfc_message_id;
    }
  }

  const createdMessage=await admin.from('application_email_messages').insert({
    thread_id:thread.id,user_id:user.id,provider:kind,direction:'outbound',status:'sending',
    from_email:from.data,to_email:to.data,subject:threadId?.success?thread.subject:subject.data,
    body_text:body.data,client_request_id:requestId.data,approved_at:new Date().toISOString(),approved_body_sha256:bodyHash(body.data),
  }).select('id').single();
  if(createdMessage.error||!createdMessage.data){
    if(!threadId?.success)await admin.from('application_email_threads').delete().eq('id',thread.id).eq('user_id',user.id);
    return initialError('Could not record the approved message. Nothing was sent.');
  }

  try {
    let providerMessageId='',providerThreadId:string|null=null,providerConversationId:string|null=null;
    if(kind==='gmail') {
      const result=await sendGmailMessage(await googleAccessToken(user.id,'gmail'),{
        to:to.data,subject:threadId?.success?thread.subject:subject.data,body:body.data,
        ...(thread.provider_thread_id?{threadId:thread.provider_thread_id}:{}),
        ...(replyToMessageId?{inReplyTo:replyToMessageId,references:references||replyToMessageId}:{}),
      });
      providerMessageId=result.id;providerThreadId=result.threadId;
    } else {
      const result=await sendOutlookMessage(await microsoftAccessToken(user.id,'outlook'),{
        to:to.data,subject:threadId?.success?thread.subject:subject.data,body:body.data,requestId:requestId.data,
        ...(replyToMessageId?{replyToMessageId}:{}),
      });
      providerMessageId=result.id;providerConversationId=result.conversationId||null;
    }
    const now=new Date().toISOString();
    const [savedMessage,savedThread]=await Promise.all([
      admin.from('application_email_messages').update({status:'sent',...(providerMessageId?{provider_message_id:providerMessageId}:{}),sent_at:now})
        .eq('id',createdMessage.data.id).eq('user_id',user.id),
      admin.from('application_email_threads').update({
        ...(providerThreadId?{provider_thread_id:providerThreadId}:{}),
        ...(providerConversationId?{provider_conversation_id:providerConversationId}:{}),
        last_message_at:now,updated_at:now,
      }).eq('id',thread.id).eq('user_id',user.id),
    ]);
    revalidatePath(`/applications/${appId.data}`);
    if(savedMessage.error||savedThread.error)return {kind:'unknown',message:'Your mailbox accepted the message, but Meridian could not finish recording its status. Check your Sent folder before sending again.'};
    return {kind:'success',message:'Your mailbox accepted the email request. Delivery may still be processing; Meridian will show replies after the conversation is linked and refreshed.'};
  } catch {
    await admin.from('application_email_messages').update({status:'unknown'})
      .eq('id',createdMessage.data.id).eq('user_id',user.id);
    revalidatePath(`/applications/${appId.data}`);
    return {kind:'unknown',message:'The mailbox response was inconclusive. Check your Sent folder before trying again; Meridian has not automatically retried this message.'};
  }
}

/** Fetch only the exact employer conversation saved by an approved outgoing message. */
export async function refreshApplicationEmailThread(_previous:EmailActionState,form:FormData):Promise<EmailActionState> {
  const {db,user}=await requireUser();
  const id=uuid.safeParse(form.get('thread_id'));
  if(!id.success)return initialError('Invalid conversation.');
  const threadResult=await db.from('application_email_threads')
    .select('id,application_id,provider,employer_email,subject,provider_thread_id,provider_conversation_id')
    .eq('id',id.data).eq('user_id',user.id).maybeSingle();
  const thread=threadResult.data;
  if(threadResult.error||!thread)return initialError('Conversation not found.');
  const app=await db.from('applications').select('id').eq('id',thread.application_id).eq('user_id',user.id).maybeSingle();
  if(app.error||!app.data)return initialError('Application not found.');
  const connection=await db.from('integration_connections').select('account_email')
    .eq('user_id',user.id).eq('kind',thread.provider).maybeSingle();
  const own=emailSchema.safeParse(connection.data?.account_email);
  if(connection.error||!own.success)return initialError('Reconnect the mailbox to refresh replies.');

  try {
    let incoming:Array<{id:string;from:string;to:string;subject:string;date:string;text:string;rfcMessageId?:string}>=[];
    if(thread.provider==='gmail') {
      if(!thread.provider_thread_id)return initialError('The mailbox has not returned a Gmail thread ID yet.');
      const messages=await gmailThread(await googleAccessToken(user.id,'gmail'),thread.provider_thread_id);
      incoming=messages.map(message=>({id:message.id,from:gmailAddress(message.from),to:message.to,
        subject:message.subject,date:message.date,text:message.text,rfcMessageId:message.messageId||undefined}));
    } else {
      const token=await microsoftAccessToken(user.id,'outlook');
      let conversationId=thread.provider_conversation_id;
      if(!conversationId) {
        const lastSent=await db.from('application_email_messages')
          .select('id,provider_message_id,client_request_id,created_at,to_email,subject')
          .eq('thread_id',thread.id).eq('user_id',user.id).eq('direction','outbound')
          .order('created_at',{ascending:false}).limit(1).maybeSingle();
        if(lastSent.error||!lastSent.data)return initialError('The mailbox has not returned an Outlook conversation ID yet.');
        if(lastSent.data.provider_message_id) {
          conversationId=await outlookMessageConversationId(token,lastSent.data.provider_message_id);
        } else {
          const sentAfter=new Date(new Date(lastSent.data.created_at).getTime()-120000).toISOString();
          const recovered=await findOutlookSentMessage(token,lastSent.data.client_request_id,sentAfter,lastSent.data.to_email,lastSent.data.subject);
          if(!recovered?.id||!recovered.conversationId)return initialError('The Outlook send was accepted, but its Sent Items record is not available yet. Refresh again later.');
          conversationId=recovered.conversationId;
          const savedId=await adminClient().from('application_email_messages')
            .update({provider_message_id:recovered.id}).eq('id',lastSent.data.id).eq('user_id',user.id);
          if(savedId.error)return initialError('Could not save the Outlook message reference. Refresh again later.');
        }
        const saved=await adminClient().from('application_email_threads').update({provider_conversation_id:conversationId,updated_at:new Date().toISOString()})
          .eq('id',thread.id).eq('user_id',user.id);
        if(saved.error)return initialError('Could not save the Outlook conversation reference.');
      }
      const messages=await outlookConversation(token,conversationId);
      incoming=messages.map(message=>({id:message.id,from:message.from.toLowerCase(),to:message.to,
        subject:message.subject,date:message.date,text:message.text}));
    }
    const admin=adminClient();
    let added=0;
    for(const message of incoming) {
      const from=message.from.trim().toLowerCase();
      // Only import replies from the exact employer address. Meridian's own
      // outbound messages are already persisted after explicit approval; other
      // mailbox-sent messages must not be recorded as Meridian-approved sends.
      if(from!==thread.employer_email.toLowerCase()||!message.text.trim())continue;
      const duplicate=await db.from('application_email_messages').select('id')
        .eq('user_id',user.id).eq('provider',thread.provider).eq('provider_message_id',message.id).maybeSingle();
      if(duplicate.error)return initialError('Could not verify whether a message was already imported; nothing further was imported.');
      if(duplicate.data)continue;
      const date=plainDate(message.date);
      if(!date)continue;
      const inserted=await admin.from('application_email_messages').insert({
        thread_id:thread.id,user_id:user.id,provider:thread.provider,direction:'inbound',
        status:'received',provider_message_id:message.id,
        rfc_message_id:message.rfcMessageId||null,from_email:from,to_email:message.to.slice(0,320)||own.data,
        subject:message.subject.slice(0,250)||thread.subject,body_text:message.text.slice(0,20000),
        received_at:date,
      });
      if(inserted.error) {
        // A concurrent refresh may have inserted the same provider message.
        const raced=await db.from('application_email_messages').select('id')
          .eq('user_id',user.id).eq('provider',thread.provider).eq('provider_message_id',message.id).maybeSingle();
        if(raced.error||!raced.data)return initialError('A conversation message could not be saved.');
      } else added++;
    }
    const now=new Date().toISOString();
    const updated=await admin.from('application_email_threads').update({last_synced_at:now,updated_at:now})
      .eq('id',thread.id).eq('user_id',user.id);
    if(updated.error)return initialError('Messages were imported, but sync status could not be updated.');
    revalidatePath(`/applications/${thread.application_id}`);
    return {kind:'success',message:added?(`Refreshed conversation: ${added} new message(s).`):'Conversation is up to date; no new employer messages were found.'};
  } catch {
    return initialError('Could not refresh this conversation. Check the connection and try again.');
  }
}
