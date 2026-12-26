'use client';

import Link from 'next/link';
import {useActionState,useState} from 'react';
import {getCvAttachmentStatusMessage,type CvAttachmentStatus} from '@/lib/applications/cv-attachment-status';
import {
 draftApplicationEmail,
 sendApplicationEmail,
 refreshApplicationEmailThread,
 type EmailActionState,
 type EmailDraftState,
} from './email-actions';

const initial:EmailActionState={kind:'idle',message:''};
const initialDraft:EmailDraftState={kind:'idle',message:'',subject:'',body:'',revision:0};
type Mailbox={kind:'gmail'|'outlook';account_email:string};
type MessageAttachment={filename:string;content_type:string;size_bytes:number;sha256?:string;document_id?:string;version_number?:number};
type Message={id:string;direction:'inbound'|'outbound';status:string;from_email:string;to_email:string;subject:string;body_text:string;created_at:string;sent_at:string|null;received_at:string|null;attachments:MessageAttachment[]|null};
type Thread={id:string;replyRequestId:string;provider:'gmail'|'outlook';employer_email:string;subject:string;provider_thread_id:string|null;provider_conversation_id:string|null;last_synced_at:string|null;messages:Message[]};

function Notice({state}:{state:EmailActionState}) {
 if(!state.message)return null;
 return <p role="status" aria-live="polite" className={state.kind==='error'||state.kind==='unknown'?'alert error':'alert'}>{state.message}</p>;
}
function DraftNotice({state}:{state:EmailDraftState}) {
 if(!state.message)return null;
 return <p role="status" aria-live="polite" className={state.kind==='error'?'alert error':'alert'}>{state.message}</p>;
}

function EmailComposer({
 applicationId,
 requestId,
 mailboxes,
 thread,
 cvAttachmentStatus='needs_approval',
}:{
 applicationId:string;
 requestId:string;
 mailboxes?:Mailbox[];
 thread?:Thread;
 cvAttachmentStatus?:CvAttachmentStatus;
}) {
 const [sendState,sendAction,sending]=useActionState(sendApplicationEmail,initial);
 const [draftState,draftAction,drafting]=useActionState(draftApplicationEmail,initialDraft);
 const [provider,setProvider]=useState<'gmail'|'outlook'>(thread?.provider??mailboxes?.[0]?.kind??'gmail');
 const [to,setTo]=useState(thread?.employer_email??'');
 const [edited,setEdited]=useState<{revision:number;subject:string;body:string}>({revision:-1,subject:'',body:''});
 const [instructions,setInstructions]=useState('');
 const attachmentStatus=cvAttachmentStatus??'needs_approval';
 const [includeCv,setIncludeCv]=useState(!thread&&attachmentStatus==='available');
 const subject=edited.revision===draftState.revision?edited.subject:(draftState.subject||thread?.subject||'');
 const body=edited.revision===draftState.revision?edited.body:draftState.body;
 const changeSubject=(next:string)=>setEdited({revision:draftState.revision,subject:next,body});
 const changeBody=(next:string)=>setEdited({revision:draftState.revision,subject,body:next});

 return <div className="email-composer">
  <form action={draftAction} className="email-ai-draft-form">
   <input type="hidden" name="application_id" value={applicationId}/>
   {thread&&<input type="hidden" name="thread_id" value={thread.id}/>}
   {!thread&&<input type="hidden" name="include_cv" value={includeCv?'yes':'no'}/>}
   <input type="hidden" name="current_subject" value={subject}/>
   <input type="hidden" name="current_body" value={body}/>
   <label>What should this email do? <span className="label-hint">Optional. For example: “Introduce me for this role”, “Ask for an update”, or “Thank them for the interview and confirm the time”. Meridian will write the complete message.</span>
    <textarea name="instructions" rows={2} maxLength={2000} value={instructions} onChange={(event)=>setInstructions(event.target.value)} placeholder={thread?'Tell Meridian what you want to say in this reply…':'Tell Meridian the purpose of your email…'}/>
   </label>
   <button className="button button-outline" disabled={drafting}>{drafting?'Writing your email…':'✳ Draft email with Meridian'}</button>
   <DraftNotice state={draftState}/>
  </form>
  <form action={sendAction} className="stack-form">
   <input type="hidden" name="application_id" value={applicationId}/>
   <input type="hidden" name="request_id" value={requestId}/>
   {thread&&<input type="hidden" name="thread_id" value={thread.id}/>}
   {thread
    ? <><input type="hidden" name="provider" value={thread.provider}/><input type="hidden" name="to" value={to}/><input type="hidden" name="subject" value={subject}/><p className="disclaimer">Sending to <strong>{to}</strong> · Subject: <strong>{subject}</strong></p></>
    : <>
      <label>Send from
       <select name="provider" required value={provider} onChange={(event)=>setProvider(event.target.value as 'gmail'|'outlook')}>
        {(mailboxes??[]).map(mailbox=><option key={mailbox.kind} value={mailbox.kind}>{mailbox.kind==='gmail'?'Gmail':'Outlook'} — {mailbox.account_email}</option>)}
       </select>
      </label>
      <label>Employer email
       <input name="to" type="email" required maxLength={320} value={to} onChange={(event)=>setTo(event.target.value)} placeholder="recruitment@company.com"/>
      </label>
      <label>Subject
       <input name="subject" required maxLength={250} value={subject} onChange={(event)=>changeSubject(event.target.value)} placeholder="Meridian can draft this for you"/>
      </label>
    </>}
   {!thread&&attachmentStatus==='available'&&<label className="check-label email-attachment-choice"><input type="checkbox" name="include_cv" value="yes" checked={includeCv} onChange={(event)=>setIncludeCv(event.target.checked)}/> Attach my latest approved CV as a PDF (recommended)</label>}
   {!thread&&attachmentStatus!=='available'&&<div className="disclaimer email-attachment-guidance"><strong>CV attachment unavailable</strong><p>{getCvAttachmentStatusMessage(attachmentStatus)}</p><a href="#application-approval">Go to Review &amp; Manual Handoff ↓</a></div>}
   <label>Message
    <textarea name="body" rows={thread?6:7} maxLength={20000} required value={body} onChange={(event)=>changeBody(event.target.value)} placeholder="Use “Draft email with Meridian” above, then review and edit the message here…"/>
   </label>
   <label className="check-label"><input type="checkbox" name="approved" value="yes" required/> I have reviewed and approve this exact message and the selected attachment, if any, to be sent from my connected account.</label>
   <button className="button button-dark" disabled={sending}>{sending?(thread?'Sending reply…':'Sending email…'):(thread?'Approve and send reply':'Approve and send email')}</button>
  </form>
  <Notice state={sendState}/>
 </div>;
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
    {message.attachments?.map((attachment)=><p className="email-attachment-note" key={attachment.filename}><strong>Attachment:</strong> {attachment.filename} · {Math.max(1,Math.round(attachment.size_bytes/1024))} KB</p>)}
   </article>)}
   {thread.messages.length===0&&<p>No messages have been imported yet.</p>}
  </div>
  {canSync?<RefreshConversation thread={thread}/>:<p className="disclaimer">The provider has not returned a conversation ID, so reply syncing is not available for this thread yet.</p>}
  {thread.last_synced_at&&<p className="disclaimer">Last checked: {new Date(thread.last_synced_at).toLocaleString()}</p>}
  {canReply
   ? <section className="manual-confirm">
      <h4>Reply to {thread.employer_email}</h4>
      <EmailComposer applicationId={applicationId} requestId={thread.replyRequestId} thread={thread}/>
     </section>
   : <p className="disclaimer">Refresh this conversation after the employer replies. Meridian will not search or import unrelated mailbox messages.</p>}
 </details>;
}
export function ApplicationEmailPanel({applicationId,newEmailRequestId,mailboxes,threads,loadError,cvAttachmentStatus}:{applicationId:string;newEmailRequestId:string;mailboxes:Mailbox[];threads:Thread[];loadError:boolean;cvAttachmentStatus:CvAttachmentStatus}) {
 return <section className="panel form-section">
  <div className="overline">EMPLOYER COMMUNICATION</div>
  <h3>Email the employer</h3>
  <p>Meridian can write the initial email or reply for you, using the job and your confirmed profile. Review and edit the draft, then approve the exact message before it is sent from your Gmail or Outlook account. Meridian only accesses conversations attached to this application.</p>
  {loadError&&<div className="alert error">Conversation data could not be loaded. Refresh before sending or replying.</div>}
  {mailboxes.length===0
   ? <div className="alert">Connect Gmail or Outlook before starting an email conversation. <Link href="/settings/integrations">Open connections ↗</Link></div>
   : <EmailComposer applicationId={applicationId} requestId={newEmailRequestId} mailboxes={mailboxes} cvAttachmentStatus={cvAttachmentStatus}/>}
  {threads.length>0&&<div className="email-threads"><div className="overline">APPLICATION CONVERSATIONS ({threads.length})</div>{threads.map(thread=><Conversation key={thread.id} thread={thread} applicationId={applicationId}/>)}</div>}
 </section>;
}
