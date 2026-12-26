'use server';
import {redirect} from 'next/navigation';
import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {requireUser} from '@/lib/auth';
import {cooldown} from '@/lib/security/rate-limit';
import {approveDocumentVersion, loadProfileEvidence} from '@/lib/applications/documents';

const optionalUuid=z.union([z.literal(''),z.string().uuid()]);

export async function approvePreparation(form:FormData) {
  const {db,user}=await requireUser();
  const id=z.string().uuid().safeParse(form.get('application_id'));
  const cv=optionalUuid.safeParse(form.get('cv_id')||'');
  const cover=optionalUuid.safeParse(form.get('cover_id')||'');
  const questionsVersion=z.string().uuid().safeParse(form.get('questions_version'));
  const reviewed=form.get('reviewed')==='yes';

  if(!id.success||!cv.success||!cover.success||!questionsVersion.success||!reviewed) {
    redirect('/applications?error=Review%20the%20materials%20before%20approval');
  }

  const rate=cooldown(user.id,'approve',60_000,10);
  if(!rate.allowed) {
    redirect(`/applications/${id.data}?error=${encodeURIComponent('Too many approval attempts. Please wait a moment and try again.')}`);
  }

  const back=`/applications/${id.data}`;
  const evidence=await loadProfileEvidence(db,user.id);

  // The candidate's required review checkbox is the final authority for the
  // exact saved document versions. Profile-evidence mismatches remain useful
  // diagnostics, but cannot veto an explicit user sign-off or rewrite content.
  // Ownership, non-empty content, and version-freshness checks still apply.
  const approveVersion=async (documentId:string,label:'CV'|'Cover letter')=>{
    const result=await approveDocumentVersion(db,user.id,documentId,undefined,evidence,true);
    if(result==='approved')return;
    if(result==='stale_version'||result==='not_found') {
      redirect(`${back}?error=${encodeURIComponent(`${label} version changed or could not be found. Review the latest version.`)}`);
    }
    redirect(`${back}?error=${encodeURIComponent(`${label} could not be approved. Review the document and try again.`)}`);
  };

  if(cv.data)await approveVersion(cv.data,'CV');
  if(cover.data)await approveVersion(cover.data,'Cover letter');

  const {data,error}=await db.rpc('approve_application',{
    p_id:id.data,
    p_cv:cv.data||null,
    p_cover:cover.data||null,
    p_questions_version:questionsVersion.data,
  });

  if(error||data!=='approved') {
    const message=data==='invalid_document'
      ?'Document versions changed. Review and approve the latest versions.'
      :data==='questions_changed'
        ?'Questions changed. Review the current answers and approve again.'
        :data==='unreviewed_questions'
          ?'Confirm every saved application answer before approval.'
          :'Approval is not available for this application.';
    redirect(`${back}?error=${encodeURIComponent(message)}`);
  }

  revalidatePath(back);
  revalidatePath('/applications');
  redirect(`${back}?approved=1`);
}

export async function confirmManualSubmission(form:FormData) {
  const {db,user}=await requireUser();
  const id=z.string().uuid().safeParse(form.get('application_id'));
  const approval=z.string().uuid().safeParse(form.get('approval_id'));
  const evidence=z.string().trim().min(3).max(1000).safeParse(form.get('evidence'));

  if(!id.success||!approval.success||!evidence.success||form.get('confirmed')!=='yes') {
    redirect('/applications?error=Confirmation%20and%20evidence%20are%20required');
  }

  const rate=cooldown(user.id,'submit',60_000,10);
  if(!rate.allowed) {
    redirect(`/applications/${id.data}?error=${encodeURIComponent('Too many submission attempts. Please wait a moment and try again.')}`);
  }

  const back=`/applications/${id.data}`;
  const {data,error}=await db.rpc('record_manual_application',{
    p_id:id.data,
    p_approval:approval.data,
    p_evidence:evidence.data,
  });

  if(error||data!=='recorded') {
    const message=data==='approval_outdated'
      ?'Documents or answers changed after approval. Review and approve again.'
      :data==='already_recorded'
        ?'This submission is already recorded.'
        :'Could not record the submission. Review the application and try again.';
    redirect(`${back}?error=${encodeURIComponent(message)}`);
  }

  revalidatePath(back);
  revalidatePath('/applications');
  redirect(`${back}?reported=1`);
}
