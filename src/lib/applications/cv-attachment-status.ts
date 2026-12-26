export type CvAttachmentStatus =
  | 'available'
  | 'missing_cv'
  | 'needs_approval'
  | 'cv_needs_approval'
  | 'cover_letter_changed'
  | 'answers_changed'
  | 'verification_error';

export interface CvAttachmentStatusInput {
  verificationFailed: boolean;
  cvDocumentId: string | null;
  cvApproved: boolean;
  coverLetterDocumentId: string | null;
  currentQuestionsVersion: string;
  approval: {
    cv_document_id: string | null;
    cover_document_id: string | null;
    questions_version: string | null;
  } | null;
}

/** Fail closed and identify the exact outstanding approval requirement. */
export function getCvAttachmentStatus(input: CvAttachmentStatusInput): CvAttachmentStatus {
  if (input.verificationFailed) return 'verification_error';
  if (!input.cvDocumentId) return 'missing_cv';
  if (!input.approval) return 'needs_approval';
  if (!input.cvApproved || input.approval.cv_document_id !== input.cvDocumentId) {
    return 'cv_needs_approval';
  }
  if (input.approval.cover_document_id !== input.coverLetterDocumentId) {
    return 'cover_letter_changed';
  }
  if (input.approval.questions_version !== input.currentQuestionsVersion) {
    return 'answers_changed';
  }
  return 'available';
}

export function getCvAttachmentStatusMessage(status: Exclude<CvAttachmentStatus, 'available'>): string {
  switch (status) {
    case 'missing_cv':
      return 'No CV version is saved for this application yet. Generate or save a CV in the section above before attaching one.';
    case 'needs_approval':
      return 'Your CV is saved, but this application has not been approved yet. Review the current CV, cover letter (if present), and saved answers in Review & Manual Handoff below, then select “Approve preparation”.';
    case 'cv_needs_approval':
      return 'The latest CV version is not covered by the current approval. Review the latest CV and select “Approve preparation” again.';
    case 'cover_letter_changed':
      return 'The cover letter has changed since the last approval. Review the current version and select “Approve preparation” again.';
    case 'answers_changed':
      return 'Your application answers have changed since the last approval. Review the current answers and select “Approve preparation” again.';
    case 'verification_error':
      return 'Meridian could not verify all application and approval records. Refresh this page; the CV will stay unavailable until verification succeeds.';
  }
}
