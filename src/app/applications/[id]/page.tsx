import Link from 'next/link';
import {randomUUID} from 'node:crypto';
import {notFound} from 'next/navigation';
import {z} from 'zod';
import {requireUser} from '@/lib/auth';
import {Shell} from '@/components/Shell';
import {generateDocument,saveDocumentVersion,reuseMasterCvForApplication} from '@/app/actions';
import {ApplicationDocumentEditor} from '@/components/ApplicationDocumentEditor';
import {approvePreparation,confirmManualSubmission} from '../workflow-actions';
import {QuestionManager} from './QuestionManager';
import {Interviews} from './Interviews';
import {ApplicationEmailPanel} from './ApplicationEmailPanel';
import {BrowserApplicationAssistant} from './BrowserApplicationAssistant';
import {interviewCoachEnabledFor} from '@/lib/features/interview-coach';
import {ApplicationDocumentPreview,DocumentEvidenceNotes} from '@/components/ApplicationDocumentPreview';
import {applicationDocumentToPlainText,parseApplicationDocumentContent,getApplicationDocumentPhotoPath} from '@/lib/documents/application-document';
import {getCvAttachmentStatus} from '@/lib/applications/cv-attachment-status';
import {loadProfileEvidence,parseDocumentClaims,validateClaimsAgainstEvidence} from '@/lib/applications/documents';
export default async function ApplicationDetail({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{error?:string;saved?:string;approved?:string;reported?:string;question?:string;interview?:string;reused_master_cv?:string}>}) {
 const {id}=await params;if(!z.string().uuid().safeParse(id).success)notFound();const {db,user}=await requireUser();
 const app=await db.from('applications').select('id,status,questions_version,jobs(title,company,listing_url,application_url,source_meta)').eq('id',id).eq('user_id',user.id).maybeSingle();if(!app.data)notFound();
 const [documents,approvals,submissions,questions,reusable,masterCv]=await Promise.all([db.from('application_documents').select('*',{count:'exact'}).eq('application_id',id).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(1000),db.from('application_approvals').select('*').eq('application_id',id).order('approved_at',{ascending:false}).order('id',{ascending:false}).limit(1),db.from('manual_submissions').select('id,evidence,recorded_at').eq('application_id',id).maybeSingle(),db.from('application_questions').select('id,question,answer,sensitive,confirmed',{count:'exact'}).eq('application_id',id).order('created_at',{ascending:true}).order('id',{ascending:true}).limit(1000),db.from('reusable_answers').select('id,question,answer,sensitive').eq('user_id',user.id).order('updated_at',{ascending:false}).limit(50),db.from('master_cv_versions').select('id,version_number,content_sha256,approved_at').eq('user_id',user.id).not('approved_at','is',null).order('version_number',{ascending:false}).limit(1).maybeSingle()]);
 const interviews=await db.from('interviews').select('id,version,title,starts_at,timezone,location,notes',{count:'exact'}).eq('user_id',user.id).eq('application_id',id).order('starts_at',{ascending:true}).order('id',{ascending:true}).limit(1000);
 const [mailboxes,emailThreads]=await Promise.all([
  db.from('integration_connections').select('kind,account_email').eq('user_id',user.id).in('kind',['gmail','outlook']),
  db.from('application_email_threads').select('id,provider,employer_email,subject,provider_thread_id,provider_conversation_id,last_synced_at,updated_at')
   .eq('user_id',user.id).eq('application_id',id).order('updated_at',{ascending:false}).limit(30),
 ]);
 const emailThreadIds=(emailThreads.data||[]).map((thread:{id:string})=>thread.id);
 const emailMessages=emailThreadIds.length
  ? await db.from('application_email_messages').select('id,thread_id,direction,status,from_email,to_email,subject,body_text,created_at,sent_at,received_at,attachments')
    .eq('user_id',user.id).in('thread_id',emailThreadIds).order('created_at',{ascending:true}).order('id',{ascending:true}).limit(300)
  : {data:[],error:null,count:0};
 const emailLoadError=!!(mailboxes.error||emailThreads.error||emailMessages.error||(emailMessages.count??0)>(emailMessages.data?.length??0));
 const emailMailboxRows=((mailboxes.data||[]) as Array<{kind:string;account_email:string}>).filter((row)=>row.kind==='gmail'||row.kind==='outlook') as Array<{kind:'gmail'|'outlook';account_email:string}>;
 const rawEmailThreads=((emailThreads.data||[]) as Array<{id:string;provider:string;employer_email:string;subject:string;provider_thread_id:string|null;provider_conversation_id:string|null;last_synced_at:string|null}>).filter((thread)=>thread.provider==='gmail'||thread.provider==='outlook');
 const rawEmailMessages=(emailMessages.data||[]) as Array<{id:string;thread_id:string;direction:string;status:string;from_email:string;to_email:string;subject:string;body_text:string;created_at:string;sent_at:string|null;received_at:string|null;attachments:Array<{filename:string;content_type:string;size_bytes:number;sha256?:string;document_id?:string;version_number?:number}>|null}>;
 const emailThreadRows=rawEmailThreads.map((thread)=>({
  ...thread,provider:thread.provider as 'gmail'|'outlook',replyRequestId:randomUUID(),
  messages:rawEmailMessages.filter((message)=>message.thread_id===thread.id).map((message)=>({...message,direction:message.direction as 'inbound'|'outbound'})),
 }));
 const newEmailRequestId=randomUUID();
 const documentPhotoUrls = new Map<string,string>();
 await Promise.all((documents.data||[]).map(async (document:{id:string;content:string}) => {
  const photoPath=getApplicationDocumentPhotoPath(document.content,user.id);
  if(!photoPath)return;
  try {
   const {data:photo,error:photoError}=await db.storage.from('career-documents').createSignedUrl(photoPath,3600);
   if(!photoError&&photo?.signedUrl)documentPhotoUrls.set(document.id,photo.signedUrl);
  } catch {
   // A missing or inaccessible optional photo must not prevent document review.
  }
 }));

 const versionCheck=await db.from('applications').select('questions_version').eq('id',id).eq('user_id',user.id).maybeSingle();
 const job=Array.isArray(app.data.jobs)?app.data.jobs[0]:app.data.jobs;
 const jobSourceMeta=job?.source_meta&&typeof job.source_meta==='object'?job.source_meta as Record<string,unknown>:{};
 let applicationUrl:string|null=null;
 const rawApplicationUrl=job?.application_url??jobSourceMeta.application_url;
 if(typeof rawApplicationUrl==='string'&&rawApplicationUrl.length<=4096){
  try{const parsedUrl=new URL(rawApplicationUrl);if(parsedUrl.protocol==='https:'&&!parsedUrl.username&&!parsedUrl.password)applicationUrl=parsedUrl.toString();}catch{}
 }
 const p=await searchParams;
 const latestCv=documents.data?.find(d=>d.kind==='cv');
 const latestCover=documents.data?.find(d=>d.kind==='cover_letter');
 let profileEvidence:Awaited<ReturnType<typeof loadProfileEvidence>>|null=null;
 try {
  profileEvidence=await loadProfileEvidence(db,user.id);
 } catch {
  // A profile-evidence lookup failure is shown as an unresolved check below;
  // it must not prevent the candidate from reviewing their own document.
 }
 const claimWarningsFor=(document:{claims_json:unknown}|undefined)=>{
  if(!document)return [] as string[];
  if(!profileEvidence)return ['Meridian could not load profile evidence for this version.'];
  try {
   return validateClaimsAgainstEvidence(parseDocumentClaims(document.claims_json),profileEvidence);
  } catch {
   return ['Meridian could not assess the claim metadata for this version.'];
  }
 };
 const claimReviewWarnings=[
  ...claimWarningsFor(latestCv).map(message=>`CV — ${message}`),
  ...claimWarningsFor(latestCover).map(message=>`Cover letter — ${message}`),
 ];
 const approval=approvals.data?.[0];
 const submission=submissions.data;
 const canApprove=['saved','preparing','review_required','action_required'].includes(app.data.status)&&!submission;
 const workflowError=!!(
  versionCheck.error||!versionCheck.data||versionCheck.data.questions_version!==app.data.questions_version||
  documents.error||(documents.count??0)>(documents.data?.length??0)||approvals.error||
  submissions.error||questions.error||(questions.count??0)>(questions.data?.length??0)
 );
 const stale=!!approval&&(
  approval.cv_document_id!==(latestCv?.id||null)||
  approval.cover_document_id!==(latestCover?.id||null)||
  approval.questions_version!==app.data.questions_version
 );
 const cvAttachmentStatus=getCvAttachmentStatus({
  verificationFailed:workflowError,
  cvDocumentId:latestCv?.id??null,
  cvApproved:Boolean(latestCv?.approved_flag),
  coverLetterDocumentId:latestCover?.id??null,
  currentQuestionsVersion:app.data.questions_version,
  approval:approval?{
   cv_document_id:approval.cv_document_id,
   cover_document_id:approval.cover_document_id,
   questions_version:approval.questions_version,
  }:null,
 });
 return <Shell active="/applications" email={user.email||''}><div className="topline">YOUR WORKSPACE <span className="slash">/</span> APPLICATION STUDIO</div><div className="page-heading"><div className="eyebrow"><span className="eyebrow-dot"/> APPLICATION MATERIALS</div><h1>{job?.title||'Saved opportunity'}<span>.</span></h1><p>{job?.company||'Listing unavailable'} · Draft and review your materials. Nothing is submitted automatically.</p></div><Link href="/applications" className="back-link">← Back to applications</Link>{p.error&&<div className="alert error">{p.error}</div>}{p.saved&&<div className="alert">{p.reused_master_cv?'Approved master CV copied into this application without an AI request.':'Document version saved.'}</div>}{p.question&&<div className="alert">Question or reusable answer updated.</div>}{p.interview&&<div className="alert">Interview updated.</div>}{p.approved&&<div className="alert">Preparation approved for manual handoff.</div>}{p.reported&&<div className="alert">Your self-reported submission has been recorded. It has not been independently verified.</div>}{workflowError&&<div className="alert error">Could not load all application materials or workflow history. Please retry before approval.</div>}<div className="studio-note"><strong>Always review before use.</strong> AI can make mistakes or include unsupported claims. Check every fact against your own experience. Your profile and the job description are sent to the configured AI provider when you generate.</div><div className="studio-grid">{(['cv','cover_letter'] as const).map(kind=>{const versions=documents.data?.filter(d=>d.kind===kind)||[];const latest=versions[0];const structuredLatest=latest?parseApplicationDocumentContent(latest.content):null;return <section className="panel form-section" key={kind}><div className="overline">{kind==='cv'?'YOUR STORY':'YOUR INTRODUCTION'}</div><h3>{kind==='cv'?'Tailored CV':'Cover letter'}</h3><p>Generate a first draft from your saved profile and this listing. Generation requires a configured AI provider.</p>{kind==='cv'&&masterCv.data&&<form action={reuseMasterCvForApplication}><input type="hidden" name="application_id" value={id}/><input type="hidden" name="master_cv_id" value={masterCv.data.id}/><input type="hidden" name="version" value={masterCv.data.version_number}/><input type="hidden" name="sha256" value={masterCv.data.content_sha256}/><button className="button button-dark">Use approved master CV · No AI credits</button></form>}{kind==='cv'&&masterCv.error&&<div className="alert error">Could not check your approved master CV.</div>}<form action={generateDocument} className="document-generate-form"><input type="hidden" name="application_id" value={id}/><input type="hidden" name="kind" value={kind}/>{kind==='cover_letter'&&<label className="document-motivation-field">What genuinely interests you about this role or employer? <span className="label-hint">Optional. Explain your personal reason for applying or a detail that genuinely interests you. Use this for personal motivation and genuine interest. Meridian never treats it as proof of your skills, qualifications or achievements.</span><textarea name="candidate_brief" rows={3} maxLength={1500} placeholder="For example: I’m interested because the role combines customer-facing work with data analysis, which is the direction I want to develop in." /></label>}<button className="button button-dark">Generate draft ✳</button></form>{latest&&<><ApplicationDocumentPreview content={latest.content} kind={kind} photoSrc={documentPhotoUrls.get(latest.id)||null}/><DocumentEvidenceNotes content={latest.content} manual={latest.provider === "manual"}/><div className="document-download-links"><a href={'/documents/'+latest.id+'/docx'}>Download DOCX</a><a href={'/documents/'+latest.id+'/pdf'}>Download PDF</a><Link href={'/documents/'+latest.id+'/print'}>Print / save as PDF</Link></div>{structuredLatest ? <ApplicationDocumentEditor applicationId={id} sourceDocumentId={latest.id} initialDocument={structuredLatest}/> : <details className="document-edit-details"><summary>Edit document text</summary><p className="label-hint">This creates a new text-first version. The formatted preview will be rebuilt from the text. Confirm each factual statement you add.</p><form action={saveDocumentVersion} className="document-editor"><input type="hidden" name="application_id" value={id}/><input type="hidden" name="kind" value={kind}/><label>Review and edit<textarea name="content" rows={16} maxLength={30000} defaultValue={applicationDocumentToPlainText(latest.content)} required/></label><label>Itemized factual claims <span className="label-hint">List each factual statement you added or changed, one per line. Each line must appear in the document. These statements are user-attested, not independently verified.</span><textarea name="attested_claims" rows={4} maxLength={12000} required placeholder="Managed a team of four engineers&#10;Built the reporting system used by 20 clients"/></label><label className="check-label"><input type="checkbox" name="facts_confirmed" value="yes" required/> I confirm every factual statement in this manually edited version is true and reflects my own experience.</label><button className="button button-outline">Save as new version</button></form></details>}<details><summary>Version history ({versions.length})</summary>{versions.map(v=><details key={v.id}><summary>{new Date(v.created_at).toLocaleString()} · {v.provider?`${v.provider} / ${v.model}`:'Edited by you'}</summary><div className="document-links"><a href={`/documents/${v.id}`}>Text ↓</a><a href={`/documents/${v.id}/docx`}>DOCX ↓</a><a href={`/documents/${v.id}/pdf`}>PDF ↓</a><Link href={`/documents/${v.id}/print`}>Print / save as PDF ↗</Link></div><ApplicationDocumentPreview content={v.content} kind={v.kind==='cv'?'cv':'cover_letter'} photoSrc={documentPhotoUrls.get(v.id)||null}/><DocumentEvidenceNotes content={v.content} manual={v.provider === "manual"}/></details>)}</details></>}</section>})}</div><BrowserApplicationAssistant applicationId={id} targetUrl={applicationUrl}/>
 <ApplicationEmailPanel applicationId={id} newEmailRequestId={newEmailRequestId} mailboxes={emailMailboxRows} threads={emailThreadRows} loadError={emailLoadError} cvAttachmentStatus={cvAttachmentStatus}/>{!questions.error&&<QuestionManager applicationId={id} questions={questions.data||[]} reusable={reusable.data||[]} total={questions.count??0}/ >}{reusable.error&&<div className="alert error">Could not load reusable answers.</div>}<Interviews applicationId={id} interviews={interviews.data||[]} loadError={!!interviews.error||(interviews.count??0)>(interviews.data?.length??0)}/>{interviewCoachEnabledFor(user.id)&&(interviews.data?.length??0)>0&&<section className="panel form-section"><div className="overline">PREPARE FOR THE CONVERSATION</div><h3>Interview preparation</h3><p>Use a private, manual preparation guide and download your own notes. No AI call or message is sent.</p><Link className="button button-outline" href={`/applications/${id}/interview-prep`}>Open preparation guide ↗</Link></section>}<section id="application-approval" className="panel form-section handoff"><div className="overline">REVIEW & MANUAL HANDOFF</div><h3>You decide when to apply.</h3><p>Confirm every saved answer and approve the latest saved versions below. Use the browser assistant to fill supported fields, review everything on the employer's site, and submit there yourself. Meridian does not click Submit or claim an application was sent.</p>{submission?<div className="alert"><strong>Submission self-reported</strong> on {new Date(submission.recorded_at).toLocaleString()}. This is not independently verified.<br/>Your confirmation note: {submission.evidence}</div>:<>{approval&&<div className={stale?'alert error':'alert'}>{stale?'Your saved documents or answers changed after approval. Review and approve again.':`Latest materials approved ${new Date(approval.approved_at).toLocaleString()}.`}</div>}{claimReviewWarnings.length>0&&<div className="alert" role="status"><strong>Some claims could not be matched to your confirmed profile evidence.</strong><p>This does not mean the statements are false. Review the document itself. You may approve this exact version as written; Meridian will not rewrite or replace it for you.</p><ul>{claimReviewWarnings.map((message,index)=><li key={index}>{message}</li>)}</ul></div>}{canApprove&&!workflowError&&<form action={approvePreparation}><input type="hidden" name="application_id" value={id}/><input type="hidden" name="questions_version" value={app.data.questions_version}/><input type="hidden" name="cv_id" value={latestCv?.id||''}/><input type="hidden" name="cover_id" value={latestCover?.id||''}/><p>CV: {latestCv?`version saved ${new Date(latestCv.created_at).toLocaleString()}`:'no saved CV'} · Cover letter: {latestCover?`version saved ${new Date(latestCover.created_at).toLocaleString()}`:'no saved cover letter'}</p><label className="check-label"><input type="checkbox" name="reviewed" value="yes" required/> I reviewed the latest saved documents and answers, confirm the factual statements are accurate to the best of my knowledge, and approve these exact versions as written. I understand Meridian may show verification warnings and will not rewrite my documents.</label><button className="button button-outline">Approve preparation</button></form>}{approval&&!stale&&app.data.status==='action_required'&&!workflowError&&<div className="manual-confirm"><h4>Complete the application on the employer’s site</h4>{job?.listing_url?<a href={job.listing_url} target="_blank" rel="noopener noreferrer" className="download-link">Open original listing ↗</a>:<p>The original listing is unavailable.</p>}<form action={confirmManualSubmission}><input type="hidden" name="application_id" value={id}/><input type="hidden" name="approval_id" value={approval.id}/><label>Confirmation note <span className="label-hint">For example, the employer’s confirmation number or email subject. Do not include sensitive information.</span><textarea name="evidence" minLength={3} maxLength={1000} rows={3} required/></label><label className="check-label"><input type="checkbox" name="confirmed" value="yes" required/> I personally submitted this application outside the platform.</label><button className="button button-dark">Record my submission</button></form></div>}</>}</section></Shell>;
}
