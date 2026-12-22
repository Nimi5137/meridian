'use client';

import Link from 'next/link';
import {useActionState} from 'react';
import {sendApplicationEmail,refreshApplicationEmailThread,type EmailActionState} from './email-actions';

const initial:EmailActionState={kind:'idle',message:''};
type Mailbox={kind:'gmail'|'outlook';account_email:string};
type Message={id:string;direction:'inbound'|'outbound';status:string;from_email:string;to_email:string;subject:string;body_text:string;created_at:string;sent_at:string|null;received_at:string|null};
type Thread={id:string;replyRequestId:string;provider:'gmail'|'outlook';employer_email:string;subject:string;provider_thread_id:string|null;provider_conversation_id:string|null;last_synced_at:string|null;messages:Message[]};

function Notice({state}:{state:EmailActionState}) {
 if(!state.message)return null;
 return <p role="status" aria-live="polite" className={state.kind==='error'||state.kind==='unknown'?'alert error':'alert'}>{state.message}</p>;
}
function RefreshConversation({thread}:{thread:Thread}) {
 const [state,action,pending]=useActionState(refreshApplicationEmailThread,initial);
 return <form action={action} className="integration-disconnect">
  <input type="hidden" name="thread_id" value={thread.id}/>
  <button className="button button-outline" disabled={pending}>{pending?'Checking…':'Refresh employer replies'}</button>
  <Notice state={state}/>
 </form>;
}
function Conversation({thread,applicationId}:{thread:Thread;applicationId:string}) {
 const [state,action,pending]=useActionState(sendApplicationEmail,initial);
 const canSync=thread.provider==='gmail'?Boolean(thread.provider_thread_id):Boolean(thread.provider_conversation_id);
 const canReply=thread.provider==='gmail'?Boolean(thread.provider_thread_id&&thread.messages.some(m=>m.direction==='inbound')):Boolean(thread.provider_conversation_id&&thread.messages.some(m=>m.direction==='inbound'));
 return <details className="panel form-section" open>
  <summary><strong>{thread.subject}</strong> · {thread.employer_email} · {thread.provider==='gmail'?'Gmail':'Outlook'}</summary>
  <div className="email-thread-messages">
   {thread.messages.map(message=><article className="integration-item" key={message.id}>
    <div className="overline">{message.direction==='inbound'?'FROM EMPLOYER':'SENT FROM YOUR ACCOUNT'} · {message.status.toUpperCase()}</div>
    <p><strong>{message.from_email}</strong> → {message.to_email}</p>
    <small>{new Date(message.sent_at||message.received_at||message.created_at).toLocaleString()}</small>
    <pre className="document-content">{message.body_text}</pre>
   </article>)}
   {thread.messages.length===0&&<p>No messages have been imported yet.</p>}
  </div>
  {canSync?<RefreshConversation thread={thread}/>:<p className="disclaimer">The provider has not returned a conversation ID, so reply syncing is not available for this thread yet.</p>}
  {thread.last_synced_at&&<p className="disclaimer">Last checked: {new Date(thread.last_synced_at).toLocaleString()}</p>}
  {canReply&&<section className="manual-confirm">
   <h4>Reply to {thread.employer_email}</h4>
   <form action={action} className="stack-form">
    <input type="hidden" name="application_id" value={applicationId}/>
    <input type="hidden" name="request_id" value={thread.replyRequestId}/>
    <input type="hidden" name="thread_id" value={thread.id}/>
    <input type="hidden" name="provider" value={thread.provider}/>
    <input type="hidden" name="to" value={thread.employer_email}/>
    <input type="hidden" name="subject" value={thread.subject}/>
    <label>Message<textarea name="body" rows={6} maxLength={20000} required placeholder="Write your reply…"/></label>
    <label className="check-label"><input type="checkbox" name="approved" value="yes" required/> I have reviewed and approve this exact message to be sent from my connected account.</label>
    <button className="button button-dark" disabled={pending}>{pending?'Sending…':'Approve and send reply'}</button>
   </form>
   <Notice state={state}/>
  </section>}
  {!canReply&&<p className="disclaimer">Refresh this conversation after the employer replies. Meridian will not search or import unrelated mailbox messages.</p>}
 </details>;
}
export function ApplicationEmailPanel({applicationId,newEmailRequestId,mailboxes,threads,loadError}:{applicationId:string;newEmailRequestId:string;mailboxes:Mailbox[];threads:Thread[];loadError:boolean}) {
 const [state,action,pending]=useActionState(sendApplicationEmail,initial);
 return <section className="panel form-section">
  <div className="overline">EMPLOYER COMMUNICATION</div>
  <h3>Email the employer</h3>
  <p>Write and send from your own Gmail or Outlook account. Meridian saves messages in the application and can refresh the exact conversation for replies. Every outgoing email requires your approval. No mailbox-wide background scan is performed.</p>
  {loadError&&<div className="alert error">Conversation data could not be loaded. Refresh before sending or replying.</div>}
  {mailboxes.length===0?<div className="alert">Connect Gmail or Outlook before starting an email conversation. <Link href="/settings/integrations">Open connections ↗</Link></div>:<form action={action} className="stack-form">
   <input type="hidden" name="application_id" value={applicationId}/>
   <input type="hidden" name="request_id" value={newEmailRequestId}/>
   <label>Send from<select name="provider" required defaultValue={mailboxes[0].kind}>{mailboxes.map(mailbox=><option key={mailbox.kind} value={mailbox.kind}>{mailbox.kind==='gmail'?'Gmail':'Outlook'} — {mailbox.account_email}</option>)}</select></label>
   <label>Employer email<input name="to" type="email" required maxLength={320} placeholder="recruitment@company.com"/></label>
   <label>Subject<input name="subject" required maxLength={250} placeholder="Regarding the [role] position"/></label>
   <label>Message<textarea name="body" rows={7} maxLength={20000} required placeholder="Write your email to the employer…"/></label>
   <label className="check-label"><input type="checkbox" name="approved" value="yes" required/> I have reviewed and approve this exact email to be sent from my connected account.</label>
   <button className="button button-dark" disabled={pending}>{pending?'Sending…':'Approve and send email'}</button>
  </form>}
  <Notice state={state}/>
  {threads.length>0&&<div className="email-threads"><div className="overline">APPLICATION CONVERSATIONS ({threads.length})</div>{threads.map(thread=><Conversation key={thread.id} thread={thread} applicationId={applicationId}/>)}</div>}
 </section>;
}
