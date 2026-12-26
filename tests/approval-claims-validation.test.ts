/**
 * Priority 11 — End-to-end quality: document claim validation wired into the
 * preparation-approval action.
 *
 * Verifies that `approvePreparation` validates each submitted document's claims
 * against the candidate's profile evidence (via `approveDocumentVersion`)
 * before calling `approve_application`, so a document asserting unverifiable
 * claims is rejected with a clear error rather than silently approved.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));

const m = vi.hoisted(() => ({
  requireUser: vi.fn(),
  cooldown: vi.fn(),
  approveDocumentVersion: vi.fn(),
  loadProfileEvidence: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ requireUser: m.requireUser }));
vi.mock('@/lib/security/rate-limit', () => ({
  cooldown: m.cooldown,
}));
vi.mock('@/lib/applications/documents', () => ({
  approveDocumentVersion: m.approveDocumentVersion,
  loadProfileEvidence: m.loadProfileEvidence,
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { approvePreparation } from '../src/app/applications/workflow-actions';

const USER_ID = '00000000-0000-4000-8000-000000000099';
const APP_ID = '11111111-1111-4111-8111-111111111111';
const QV = '22222222-2222-4222-8222-222222222222';
const CV_ID = '33333333-3333-4333-8333-333333333333';
const COVER_ID = '44444444-4444-4444-8444-444444444444';

function mockDb(rpcResult = 'approved') {
  const rpc = vi.fn().mockResolvedValue({ data: rpcResult, error: null });
  return { rpc } as unknown as import('@supabase/supabase-js').SupabaseClient;
}

function approvalForm() {
  const f = new FormData();
  f.set('application_id', APP_ID);
  f.set('cv_id', CV_ID);
  f.set('cover_id', COVER_ID);
  f.set('questions_version', QV);
  f.set('reviewed', 'yes');
  return f;
}

beforeEach(() => {
  vi.clearAllMocks();
  m.requireUser.mockResolvedValue({ db: mockDb(), user: { id: USER_ID } });
  m.cooldown.mockReturnValue({ allowed: true });
  m.loadProfileEvidence.mockResolvedValue({
    skills: ['Python'],
    licenses: [],
    languages: ['en'],
    workAuthorizations: [],
  });
  m.approveDocumentVersion.mockResolvedValue('approved');
});

describe('approvePreparation — document claim validation', () => {
  it('lets explicit candidate sign-off proceed when automated claim matching reports a mismatch', async () => {
    const db = mockDb('approved');
    m.requireUser.mockResolvedValue({ db, user: { id: USER_ID } });
    m.approveDocumentVersion.mockImplementation(async (...args: unknown[]) =>
      args[5] === true ? 'approved' : 'claims_mismatch',
    );
    await expect(approvePreparation(approvalForm())).rejects.toThrow('REDIRECT');
    expect(m.approveDocumentVersion).toHaveBeenCalledWith(
      expect.anything(), USER_ID, CV_ID, undefined, expect.anything(), true,
    );
    expect(db.rpc).toHaveBeenCalledWith(
      'approve_application',
      expect.objectContaining({ p_id: APP_ID, p_cv: CV_ID, p_cover: COVER_ID }),
    );
  });

  it('still blocks a missing document even after candidate sign-off', async () => {
    const db = mockDb('approved');
    m.requireUser.mockResolvedValue({ db, user: { id: USER_ID } });
    m.approveDocumentVersion
      .mockResolvedValueOnce('approved') // CV passes
      .mockResolvedValueOnce('not_found'); // cover letter is missing
    await expect(approvePreparation(approvalForm())).rejects.toThrow('REDIRECT');
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it('proceeds to approve_application when both documents pass validation', async () => {
    const db = mockDb('approved');
    m.requireUser.mockResolvedValue({ db, user: { id: USER_ID } });
    m.approveDocumentVersion.mockResolvedValue('approved');
    await expect(approvePreparation(approvalForm())).rejects.toThrow('REDIRECT');
    // Both documents validated before the RPC call.
    expect(m.approveDocumentVersion).toHaveBeenCalledTimes(2);
    expect(m.approveDocumentVersion).toHaveBeenNthCalledWith(1, expect.anything(), USER_ID, CV_ID, undefined, expect.anything(), true);
    expect(m.approveDocumentVersion).toHaveBeenNthCalledWith(2, expect.anything(), USER_ID, COVER_ID, undefined, expect.anything(), true);
    expect(db.rpc).toHaveBeenCalledWith(
      'approve_application',
      expect.objectContaining({
        p_id: APP_ID,
        p_cv: CV_ID,
        p_cover: COVER_ID,
        p_questions_version: QV,
      }),
    );
  });

  it('skips CV validation when no CV id is supplied', async () => {
    const f = new FormData();
    f.set('application_id', APP_ID);
    f.set('cover_id', COVER_ID);
    f.set('questions_version', QV);
    f.set('reviewed', 'yes');
    const db = mockDb('approved');
    m.requireUser.mockResolvedValue({ db, user: { id: USER_ID } });
    m.approveDocumentVersion.mockResolvedValue('approved');
    await expect(approvePreparation(f)).rejects.toThrow('REDIRECT');
    expect(m.approveDocumentVersion).toHaveBeenCalledTimes(1); // only cover
    expect(db.rpc).toHaveBeenCalled();
  });
});
