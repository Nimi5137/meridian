import {createHash,randomUUID} from 'node:crypto';
import type {SupabaseClient} from '@supabase/supabase-js';
import {z} from 'zod';
import {seal,unseal} from './crypto-core';
import {gmailMessageThreadId,gmailThread,refreshTokens as refreshGoogleTokens} from './google-core';
import {outlookConversation,outlookMessageConversationId,findOutlookSentMessage,refreshMicrosoftTokens} from './microsoft-core';

type Provider='gmail'|'outlook';
type ThreadRow={
 id:string;user_id:string;application_id:string;provider:Provider;employer_email:string;
 subject:string;provider_thread_id:string|null;provider_conversation_id:string|null;
};
type IncomingMessage={id:string;from:string;to:string;subject:string;date:string;text:string;rfcMessageId?:string};

const tokenSchema=z.object({accessToken:z.string().min(1).max(8192),refreshToken:z.string().min(1).max(8192),expiresAt:z.string().datetime()});
const emailSchema=z.string().email().max(320);

function normalizeAddress(value:string):string {
 const match=value.match(/<([^<>]+)>/);
 const address=(match?.[1]||value).trim().toLowerCase();
 return emailSchema.safeParse(address).success?address:'';
}
function parsedDate(value:string):string|null {
 const date=new Date(value);
 return Number.isFinite(date.getTime())?date.toISOString():null;
}
function stableDedupKey(threadId:string,messageId:string):string {
 return `employer_reply:${createHash('sha256').update(threadId).update(':').update(messageId).digest('hex')}`;
}

/**
 * Uses the existing integration-secret encryption format and lease RPCs, but
 * accepts the worker's service-role client so this standalone Node process does
 * not import Next's server-only sentinel modules.
 */
async function accessToken(db:SupabaseClient,userId:string,provider:Provider):Promise<string> {
 const kind=provider;
 const context=`${provider==='gmail'?'google':'microsoft'}-token:${userId}:${kind}`;
 const read=async()=>{
  const result=await db.from('integration_secrets').select('ciphertext,access_expires_at')
   .eq('user_id',userId).eq('kind',kind).maybeSingle();
  if(result.error||!result.data)throw new Error('Mailbox connection unavailable');
  const tokens=tokenSchema.parse(JSON.parse(unseal(result.data.ciphertext,context)));
  return {stored:result.data,tokens};
 };
 const initial=await read();
 if(Date.parse(initial.stored.access_expires_at)>Date.now()+60000)return initial.tokens.accessToken;
 const lease=randomUUID();
 const claimed=await db.rpc('claim_integration_refresh',{p_user:userId,p_kind:kind,p_lease:lease});
 if(claimed.error)throw new Error('Mailbox token refresh unavailable');
 if(!claimed.data) {
  const latest=await read();
  if(Date.parse(latest.stored.access_expires_at)>Date.now()+60000)return latest.tokens.accessToken;
  throw new Error('Mailbox token refresh already in progress');
 }
 const previous=tokenSchema.parse(JSON.parse(unseal(claimed.data.ciphertext,context)));
 const updated=provider==='gmail'
  ?await refreshGoogleTokens(previous.refreshToken)
  :await refreshMicrosoftTokens('outlook',previous.refreshToken);
 const saved=await db.rpc('finish_integration_refresh',{
  p_user:userId,p_kind:kind,p_lease:lease,
  p_ciphertext:seal(JSON.stringify(updated),context),p_expires:updated.expiresAt,
 });
 if(saved.error||!saved.data)throw new Error('Mailbox token refresh lease was lost');
 return updated.accessToken;
}

async function notifyEmployerReply(db:SupabaseClient,thread:ThreadRow,userEmail:string|null,message:IncomingMessage):Promise<void> {
 const result=await db.rpc('notify_user_with_email_outbox',{
  p_user_id:thread.user_id,p_type:'application',p_title:'New employer reply',
  p_message:'A reply arrived in one of your application conversations. Open Meridian to read it and decide how to respond.',
  p_dedup_key:stableDedupKey(thread.id,message.id),p_email:userEmail,
  p_respect_preference_for_in_app:false,
 });
 if(result.error)throw new Error('Employer reply notification could not be persisted');
}

export async function syncApplicationEmailThreads(db:SupabaseClient,limit=30):Promise<{checked:number;imported:number;notified:number;failed:number;skipped:boolean}> {
 const boundedLimit=Number.isFinite(limit)?Math.max(1,Math.min(100,Math.trunc(limit))):30;
 const threadsResult=await db.from('application_email_threads')
  .select('id,user_id,application_id,provider,employer_email,subject,provider_thread_id,provider_conversation_id')
  .eq('status','open').order('last_synced_at',{ascending:true,nullsFirst:true}).limit(boundedLimit);
 if(threadsResult.error||!Array.isArray(threadsResult.data))return {checked:0,imported:0,notified:0,failed:0,skipped:true};

 let checked=0,imported=0,notified=0,failed=0;
 const userEmails=new Map<string,string|null>();
 for(const raw of threadsResult.data) {
  const parsed=z.object({
   id:z.string().uuid(),user_id:z.string().uuid(),application_id:z.string().uuid(),
   provider:z.enum(['gmail','outlook']),employer_email:emailSchema,subject:z.string().min(1).max(250),
   provider_thread_id:z.string().max(500).nullable(),provider_conversation_id:z.string().max(500).nullable(),
  }).safeParse(raw);
  if(!parsed.success) {failed++;continue;}
  const thread=parsed.data as ThreadRow;
  const now=new Date().toISOString();
  try {
   const connection=await db.from('integration_connections').select('account_email')
    .eq('user_id',thread.user_id).eq('kind',thread.provider).maybeSingle();
   const own=emailSchema.safeParse(connection.data?.account_email);
   if(connection.error||!own.success)throw new Error('Mailbox connection is unavailable');

   const token=await accessToken(db,thread.user_id,thread.provider);
   let incoming:IncomingMessage[]=[];
   const updates:Record<string,string>={};
   if(thread.provider==='gmail') {
    let providerThreadId=thread.provider_thread_id;
    if(!providerThreadId) {
     // A provider send can succeed while the following thread-row update fails.
     // Recover only from the already-saved outbound message ID; never search Sent
     // Items or the mailbox for a possible match.
     const sent=await db.from('application_email_messages')
      .select('provider_message_id')
      .eq('thread_id',thread.id).eq('user_id',thread.user_id)
      .eq('provider','gmail').eq('direction','outbound')
      .order('created_at',{ascending:false}).limit(1).maybeSingle();
     if(sent.error||!sent.data?.provider_message_id)throw new Error('Gmail thread is not yet linked');
     providerThreadId=await gmailMessageThreadId(token,sent.data.provider_message_id);
     updates.provider_thread_id=providerThreadId;
    }
    const messages=await gmailThread(token,providerThreadId);
    incoming=messages.map(message=>({
     id:message.id,from:normalizeAddress(message.from),to:message.to,
     subject:message.subject,date:message.date,text:message.text,rfcMessageId:message.messageId||undefined,
    }));
   } else {
    let conversationId=thread.provider_conversation_id;
    if(!conversationId) {
     const sent=await db.from('application_email_messages')
      .select('id,provider_message_id,client_request_id,created_at,to_email,subject')
      .eq('thread_id',thread.id).eq('user_id',thread.user_id).eq('provider','outlook')
      .eq('direction','outbound').order('created_at',{ascending:false}).limit(1).maybeSingle();
     if(sent.error||!sent.data)throw new Error('Outlook conversation is not yet linked');
     if(sent.data.provider_message_id) {
      conversationId=await outlookMessageConversationId(token,sent.data.provider_message_id);
     } else {
      const sentAfter=new Date(new Date(sent.data.created_at).getTime()-120000).toISOString();
      const recovered=await findOutlookSentMessage(token,sent.data.client_request_id,sentAfter,sent.data.to_email,sent.data.subject);
      if(!recovered?.id||!recovered.conversationId)throw new Error('Outlook sent item is not available yet');
      conversationId=recovered.conversationId;
      const savedId=await db.from('application_email_messages').update({provider_message_id:recovered.id})
       .eq('id',sent.data.id).eq('user_id',thread.user_id);
      if(savedId.error)throw new Error('Could not save Outlook sent message reference');
     }
     updates.provider_conversation_id=conversationId;
    }
    const messages=await outlookConversation(token,conversationId);
    incoming=messages.map(message=>({
     id:message.id,from:normalizeAddress(message.from),to:message.to,
     subject:message.subject,date:message.date,text:message.text,
    }));
   }

   let userEmail=userEmails.get(thread.user_id);
   let userEmailKnown=userEmails.has(thread.user_id);
   for(const message of incoming) {
    // Strict sender match: do not associate a third-party recruiter or unrelated
    // participant automatically. The application owner can start a separate thread.
    if(!message.from||message.from!==thread.employer_email.toLowerCase()||!message.text.trim())continue;
    const receivedAt=parsedDate(message.date);
    if(!receivedAt)continue;
    const existing=await db.from('application_email_messages').select('id')
     .eq('user_id',thread.user_id).eq('provider',thread.provider)
     .eq('provider_message_id',message.id).maybeSingle();
    if(existing.error)throw new Error('Could not check stored employer messages');
    if(!existing.data) {
     const saved=await db.from('application_email_messages').insert({
      thread_id:thread.id,user_id:thread.user_id,provider:thread.provider,
      direction:'inbound',status:'received',provider_message_id:message.id,
      rfc_message_id:message.rfcMessageId||null,
      from_email:message.from,to_email:message.to.slice(0,320)||own.data,
      subject:message.subject.slice(0,250)||thread.subject,body_text:message.text.slice(0,20000),
      received_at:receivedAt,
     });
     if(saved.error) {
      // A concurrent refresh may have stored the same immutable provider id.
      const raced=await db.from('application_email_messages').select('id')
       .eq('user_id',thread.user_id).eq('provider',thread.provider)
       .eq('provider_message_id',message.id).maybeSingle();
      if(raced.error||!raced.data)throw new Error('Could not store employer reply');
     } else imported++;
    }

    // Always retry the deduplicated notification RPC for known inbound messages.
    // If a prior notification write failed after the message was stored, this
    // subsequent poll can still create the customer alert.
    if(!userEmailKnown) {
     const account=await db.auth.admin.getUserById(thread.user_id);
     if(account.error)throw new Error('Could not resolve application owner email');
     userEmail=account.data.user?.email_confirmed_at?account.data.user.email||null:null;
     userEmails.set(thread.user_id,userEmail);
     userEmailKnown=true;
    }
    await notifyEmployerReply(db,thread,userEmail||null,message);
    notified++;
   }

   const updated=await db.from('application_email_threads').update({
    ...updates,last_synced_at:now,updated_at:now,
   }).eq('id',thread.id).eq('user_id',thread.user_id);
   if(updated.error)throw new Error('Could not store conversation sync timestamp');
   checked++;
  } catch {
   failed++;
   // Rotate failed rows so one revoked/invalid mailbox cannot starve the batch.
   await db.from('application_email_threads').update({last_synced_at:now,updated_at:now})
    .eq('id',thread.id).eq('user_id',thread.user_id);
  }
 }
 return {checked,imported,notified,failed,skipped:false};
}
