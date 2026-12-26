import {describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';

const migration=readFileSync(
  'supabase/migrations/20261223182320_application_messaging_and_email_outbox.sql',
  'utf8',
);
const emailActions=readFileSync('src/app/applications/[id]/email-actions.ts','utf8');
const attachmentMigration=readFileSync('supabase/migrations/20261226123000_application_email_attachment_metadata.sql','utf8');
const refreshAction=emailActions.slice(emailActions.indexOf('export async function refreshApplicationEmailThread'));
const emailSync=readFileSync('src/lib/integrations/application-email-sync.ts','utf8');

describe('application messaging database security',()=>{
  it('keeps the SECURITY DEFINER implementation in the private schema',()=>{
    expect(migration).toMatch(/create schema if not exists private/);
    expect(migration).toMatch(/create or replace function private\.notify_user_with_email_outbox_impl\(/);
    expect(migration).toMatch(/language plpgsql\s+security definer\s+set search_path = ''/);
    expect(migration).toContain("auth.jwt()->>'role'");
    expect(migration).toContain('u.email_confirmed_at is not null');
    expect(migration).toContain('lower(u.email) = lower(trim(p_email))');
    expect(migration).not.toContain("auth.jwt()->>'email_verified'");
    expect(migration).not.toContain('auth.role()');
  });

  it('exposes only an invoker wrapper with narrow execution grants',()=>{
    expect(migration).toMatch(/create or replace function public\.notify_user_with_email_outbox\([\s\S]*?language sql\s+security invoker\s+set search_path = ''/);
    expect(migration).toMatch(/revoke all on schema private from public,anon,authenticated/);
    expect(migration).toMatch(/grant usage on schema private to authenticated,service_role/);
    expect(migration).toMatch(/revoke all on function private\.notify_user_with_email_outbox_impl\(uuid,text,text,text,text,text,boolean\) from public,anon,authenticated/);
    expect(migration).toMatch(/grant execute on function private\.notify_user_with_email_outbox_impl\(uuid,text,text,text,text,text,boolean\) to authenticated,service_role/);
  });
});

const draftAction=emailActions.slice(
  emailActions.indexOf('export async function draftApplicationEmail'),
  emailActions.indexOf('export async function sendApplicationEmail'),
);
const emailPanel=readFileSync('src/app/applications/[id]/ApplicationEmailPanel.tsx','utf8');
const sendAction=emailActions.slice(
  emailActions.indexOf('export async function sendApplicationEmail'),
  emailActions.indexOf('export async function refreshApplicationEmailThread'),
);

describe('approved CV email attachments',()=>{
  it('stores only bounded outbound attachment metadata, never file bytes',()=>{
    expect(attachmentMigration).toContain("add column if not exists attachments jsonb not null default '[]'::jsonb");
    expect(attachmentMigration).toContain('approved_attachments_sha256');
    expect(attachmentMigration).toContain("jsonb_typeof(attachments) = 'array'");
    expect(attachmentMigration).toContain('jsonb_array_length(attachments) <= 2');
    expect(attachmentMigration).toContain("(direction = 'outbound' or jsonb_array_length(attachments) = 0)");
    expect(attachmentMigration).not.toContain('bytea');
  });

  it('only offers the current approved CV and defaults to attaching it on initial outreach',()=>{
    expect(emailPanel).toContain('cvAttachmentStatus');
    expect(emailPanel).toContain('getCvAttachmentStatusMessage');
    expect(emailPanel).toContain('checked={includeCv}');
    expect(emailPanel).toContain('Attach my latest approved CV as a PDF');
    expect(emailPanel).toContain('CV attachment unavailable');
    expect(emailPanel).toContain('href="#application-approval"');
    expect(emailPanel).toContain('message.attachments?.map');
    expect(emailPanel).toContain("!thread&&attachmentStatus==='available'");
  });

  it('revalidates the latest approved CV and application version before sending',()=>{
    expect(emailActions).toContain('async function loadCurrentApprovedCv');
    expect(emailActions).toContain('getCvAttachmentStatus');
    expect(emailActions).toContain('getCvAttachmentStatusMessage');
    expect(emailActions).toContain('approval.data.cv_document_id!==cv.data.id');
    expect(emailActions).toContain('approval.data.cover_document_id!==(cover.data?.id??null)');
    expect(emailActions).toContain('approval.data.questions_version!==application.data.questions_version');
    expect(emailActions).toContain('prepareApprovedCvAttachment');
    expect(emailActions).toContain("approved_attachments_sha256:attachmentDigest");
    expect(sendAction).toContain("form.get('include_cv')==='yes'");
    expect(sendAction).toContain('preparedAttachment.attachment');
    expect(sendAction).toContain('includeCv&&');
    expect(sendAction).toContain('Nothing was sent.');
  });

  it('does not claim that a file is attached when the user has not selected one',()=>{
    expect(draftAction).toContain('No file is being attached; do not claim a CV is attached or enclosed.');
    expect(draftAction).toContain('(!includeCv&&');
    expect(sendAction).toContain('The message says a file is attached, but no CV is selected.');
  });

  it('keeps CV attachments out of replies and never grants automatic send retries',()=>{
    expect(sendAction).toContain('(threadId?.success&&includeCv)');
    expect(emailActions).toContain('CV attachments are available for initial employer emails, not replies.');
    expect(sendAction).toContain('has not automatically retried this message');
  });
});

describe('AI-assisted employer email drafting',()=>{
  it('creates a metered draft without invoking a mailbox send',()=>{
    expect(draftAction).toContain("runAiStructuredTask(db,user.id,'email'");
    expect(draftAction).toContain('applicationEmailDraftSchema');
    expect(draftAction).toContain('The current approved CV will be attached as CV.pdf');
    expect(draftAction).not.toContain('sendGmailMessage');
    expect(draftAction).not.toContain('sendOutlookMessage');
    expect(draftAction).toContain('Draft ready. Review and edit it before sending.');
  });

  it('uses only confirmed profile data and the exact application conversation',()=>{
    expect(draftAction).toContain('applyProfileFieldProvenance');
    expect(draftAction).toContain('confirmedProfileFacts');
    expect(draftAction).toContain(".eq('id',appId.data).eq('user_id',user.id)");
    expect(draftAction).toContain(".eq('id',threadId.data).eq('application_id',appId.data).eq('user_id',user.id)");
    expect(draftAction).toContain(".eq('thread_id',thread.id).eq('user_id',user.id)");
    expect(draftAction).toContain("message.direction==='inbound'");
    expect(draftAction).toContain("wrapAsData('saved application conversation'");
  });

  it('keeps sending separate and requires approval of the exact reviewed message',()=>{
    expect(emailPanel).toContain('Draft email with Meridian');
    expect(emailPanel).toContain('Review and edit the draft');
    expect(emailPanel).toContain('value="yes" required');
    expect(sendAction).toContain("form.get('approved')!=='yes'");
    expect(sendAction).toContain('approved_body_sha256:bodyHash(body.data)');
  });
});

describe('application conversation refresh safety',()=>{
  it('imports only exact employer replies as inbound messages',()=>{
    expect(refreshAction).toContain("if(from!==thread.employer_email.toLowerCase()||!message.text.trim())continue;");
    expect(refreshAction).toContain("direction:'inbound'");
    expect(refreshAction).toContain("status:'received'");
    expect(refreshAction).toContain("received_at:date");
    expect(refreshAction).not.toContain("status:direction==='inbound'?'received':'sent'");
  });

  it('recovers a missing Gmail thread ID only from the saved outbound message for that application thread',()=>{
    expect(refreshAction).toContain('gmailMessageThreadId(token,lastSent.data.provider_message_id)');
    expect(refreshAction).toContain(".eq('thread_id',thread.id).eq('user_id',user.id)");
    expect(refreshAction).toContain(".eq('provider','gmail').eq('direction','outbound')");
    expect(emailSync).toContain('gmailMessageThreadId(token,sent.data.provider_message_id)');
    expect(emailSync).toContain(".eq('thread_id',thread.id).eq('user_id',thread.user_id)");
    expect(emailSync).toContain(".eq('provider','gmail').eq('direction','outbound')");
    expect(emailSync).not.toContain('gmailSearch');
  });
});
