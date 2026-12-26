import {describe,expect,it} from 'vitest';
import {
  getCvAttachmentStatus,
  getCvAttachmentStatusMessage,
  type CvAttachmentStatusInput,
} from '../src/lib/applications/cv-attachment-status';

const ready: CvAttachmentStatusInput = {
  verificationFailed:false,
  cvDocumentId:'cv-current',
  cvApproved:true,
  coverLetterDocumentId:'cover-current',
  currentQuestionsVersion:'questions-current',
  approval:{
    cv_document_id:'cv-current',
    cover_document_id:'cover-current',
    questions_version:'questions-current',
  },
};

describe('CV email attachment readiness',()=>{
  it('makes the CV available only when all approved document and answer versions are current',()=>{
    expect(getCvAttachmentStatus(ready)).toBe('available');
  });

  it('distinguishes a missing CV from an unapproved application',()=>{
    expect(getCvAttachmentStatus({...ready,cvDocumentId:null})).toBe('missing_cv');
    expect(getCvAttachmentStatus({...ready,approval:null})).toBe('needs_approval');
  });

  it('requires reapproval when the latest CV is unapproved or differs from the approved version',()=>{
    expect(getCvAttachmentStatus({...ready,cvApproved:false})).toBe('cv_needs_approval');
    expect(getCvAttachmentStatus({...ready,approval:{...ready.approval!,cv_document_id:'cv-older'}})).toBe('cv_needs_approval');
  });

  it('identifies a changed cover letter or application answers',()=>{
    expect(getCvAttachmentStatus({...ready,coverLetterDocumentId:'cover-new'})).toBe('cover_letter_changed');
    expect(getCvAttachmentStatus({...ready,currentQuestionsVersion:'questions-new'})).toBe('answers_changed');
  });

  it('fails closed when the approval records cannot be verified',()=>{
    expect(getCvAttachmentStatus({...ready,verificationFailed:true})).toBe('verification_error');
  });

  it('provides actionable guidance for every blocked state',()=>{
    for(const status of [
      'missing_cv','needs_approval','cv_needs_approval',
      'cover_letter_changed','answers_changed','verification_error',
    ] as const){
      expect(getCvAttachmentStatusMessage(status).length).toBeGreaterThan(30);
    }
  });
});
