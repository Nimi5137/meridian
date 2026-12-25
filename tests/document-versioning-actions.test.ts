/**
 * Priority 6 — Application document quality/control wiring tests.
 *
 * Verifies that `generateDocument` and `saveDocumentVersion` persist through
 * the versioned document store (`createDocumentVersion`) rather than raw
 * inserts, so every document carries:
 *   - a computed version_number (versioning)
 *   - claims_json derived from profile evidence (claim-to-evidence traceability)
 *   - approved_flag = false (must be approved before external submission)
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));

const m = vi.hoisted(() => ({
  requireUser: vi.fn(),
  runAiTask: vi.fn(),
  hasAiAccess: vi.fn(),
  AiSpendCapError: class extends Error {},
  createDocumentVersion: vi.fn(),
  loadProfileEvidence: vi.fn(),
  parseDocumentClaims: vi.fn(),
  validateUserAttestedClaims: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ requireUser: m.requireUser }));
vi.mock('@/lib/ai/task-runner', () => ({
  runAiTask: m.runAiTask,
  AiSpendCapError: m.AiSpendCapError,
}));
vi.mock('@/lib/billing/access', () => ({ hasAiAccess: m.hasAiAccess }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/applications/documents', () => ({
  createDocumentVersion: m.createDocumentVersion,
  loadProfileEvidence: m.loadProfileEvidence,
  parseDocumentClaims: m.parseDocumentClaims,
  validateUserAttestedClaims: m.validateUserAttestedClaims,
  EMPTY_CLAIMS: { skills: [], experience: [], education: [], languages: [], licenses: [], authorizations: [], user_attested_claims: [] },
}));

import { generateDocument, saveDocumentVersion } from '../src/app/actions';

function mockDb() {
  const from = vi.fn((table: string) => {
    const buildData = () => {
      if (table === 'applications') {
        return { id: APP_ID, jobs: [{ id: 'job-1', title: 'Engineer', company: 'Acme', description: 'Role.' }] };
      }
      if (table === 'profiles') {
        return { full_name: 'Test', headline: 'Eng', summary: 'A summary.', skills: 'Python', desired_roles: 'Eng', work_preferences: '', location: 'DE' };
      }
      if (table === 'career_entries') return [];
      if (table === 'profile_field_sources') return [
        { field: 'summary', review_state: 'accepted', verification_level: 'user_confirmed' },
        { field: 'skills', review_state: 'accepted', verification_level: 'user_confirmed' },
      ];
      if (table === 'application_documents') return [];
      return [];
    };
    const builder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: buildData(), error: null }),
      insert: vi.fn().mockResolvedValue({ error: null, data: { id: 'doc-1', version_number: 1 } }),
      then: vi.fn(async (resolve: (v: unknown) => void) => {
        resolve({ data: buildData(), error: null });
      }),
    };
    return builder;
  });
  return { from, rpc: vi.fn() } as unknown as import('@supabase/supabase-js').SupabaseClient;
}

const USER_ID = '00000000-0000-4000-8000-000000000099';
const APP_ID = '11111111-1111-4111-8111-111111111111';

function formWith(appId: string, kind: string): FormData {
  const f = new FormData();
  f.set('application_id', appId);
  f.set('kind', kind);
  return f;
}

beforeEach(() => {
  vi.clearAllMocks();
  m.requireUser.mockResolvedValue({ db: mockDb(), user: { id: USER_ID } });
  m.hasAiAccess.mockResolvedValue(true);
  m.runAiTask.mockResolvedValue({
    text: 'Generated CV content.',
    provider: 'groq',
    model: 'mock',
    inputTokens: 100,
    outputTokens: 50,
  });
  m.loadProfileEvidence.mockResolvedValue({
    skills: ['Python', 'AWS'],
    licenses: [],
    languages: [{ code: 'en', level: 'C1' }],
    workAuthorizations: ['DE'],
  });
  m.parseDocumentClaims.mockImplementation((input: unknown) => input ?? {
    skills: [], experience: [], education: [], languages: [], licenses: [], authorizations: [], user_attested_claims: [],
  });
  m.validateUserAttestedClaims.mockImplementation((content: string, claims: { user_attested_claims: string[] }) =>
    claims.user_attested_claims.length > 0 && claims.user_attested_claims.every((claim) => content.includes(claim)) ? [] : ['missing claim ledger'],
  );
  m.createDocumentVersion.mockResolvedValue({ documentId: 'doc-1', version: 3 });
});

describe('generateDocument — versioned document store wiring', () => {
  it('persists via createDocumentVersion with claims from profile evidence', async () => {
    await expect(generateDocument(formWith(APP_ID, 'cv'))).rejects.toThrow(/REDIRECT.*saved=1.*v=3.*doc=doc-1/);

    expect(m.createDocumentVersion).toHaveBeenCalledTimes(1);
    const call = m.createDocumentVersion.mock.calls[0][1];
    expect(call.userId).toBe(USER_ID);
    expect(call.applicationId).toBe(APP_ID);
    expect(call.kind).toBe('cv');
    expect(call.content).toBe('Generated CV content.');
    expect(call.provider).toBe('groq');
    expect(call.model).toBe('mock');
    // Claims are derived from the loaded profile evidence.
    expect(call.claims).toBeDefined();
    expect(call.claims.skills).toEqual(['Python', 'AWS']);
    expect(call.claims.languages).toEqual([{ code: 'en', level: 'C1' }]);
    expect(call.claims.authorizations).toEqual(['DE']);
  });

  it('normalizes legacy language-code strings before creating claims', async () => {
    m.loadProfileEvidence.mockResolvedValue({
      skills: ['Python'],
      licenses: [],
      languages: ['en'],
      workAuthorizations: ['DE'],
      experience: [],
      education: [],
    });

    await expect(generateDocument(formWith(APP_ID, 'cv'))).rejects.toThrow(/REDIRECT.*saved=1/);

    const call = m.createDocumentVersion.mock.calls[0][1];
    expect(call.claims.languages).toEqual([{ code: 'en', level: 'unknown' }]);
  });

  it('does not save a generated document when structured claims fail validation', async () => {
    m.parseDocumentClaims.mockImplementation(() => {
      throw new Error('Document claims are invalid.');
    });

    await expect(generateDocument(formWith(APP_ID, 'cv'))).rejects.toThrow(
      'REDIRECT /applications/' + APP_ID + '?error=Profile%20evidence%20could%20not%20be%20validated.%20Review%20your%20career%20entries%20and%20try%20again',
    );

    expect(m.createDocumentVersion).not.toHaveBeenCalled();
  });

  it('loads profile evidence before persisting', async () => {
    await expect(generateDocument(formWith(APP_ID, 'cover_letter'))).rejects.toThrow(/REDIRECT/);
    expect(m.loadProfileEvidence).toHaveBeenCalledTimes(1);
    expect(m.loadProfileEvidence).toHaveBeenCalledWith(expect.anything(), USER_ID);
  });
});

describe('saveDocumentVersion — versioned document store wiring', () => {
  it('persists via createDocumentVersion with itemized, user-attested claims and manual provider', async () => {
    const f = new FormData();
    f.set('application_id', APP_ID);
    f.set('kind', 'cv');
    f.set('content', 'Manually edited CV. Managed a team of four engineers.');
    f.set('attested_claims', 'Managed a team of four engineers.');
    f.set('facts_confirmed', 'yes');

    await expect(saveDocumentVersion(f)).rejects.toThrow(/REDIRECT.*saved=1.*v=3.*doc=doc-1/);

    expect(m.createDocumentVersion).toHaveBeenCalledTimes(1);
    const call = m.createDocumentVersion.mock.calls[0][1];
    expect(call.applicationId).toBe(APP_ID);
    expect(call.kind).toBe('cv');
    expect(call.content).toBe('Manually edited CV. Managed a team of four engineers.');
    expect(call.provider).toBe('manual');
    expect(call.model).toBe('manual');
    expect(call.claims).toEqual({ skills: [], experience: [], education: [], languages: [], licenses: [], authorizations: [], user_attested_claims: ['Managed a team of four engineers.'], attestation: 'user_confirmed' });
  });

  it('refuses to save a manual document when factual statements are not itemized', async () => {
    const f = new FormData();
    f.set('application_id', APP_ID);
    f.set('kind', 'cv');
    f.set('content', 'Manually edited CV. Managed a team of four engineers.');
    f.set('facts_confirmed', 'yes');

    await expect(saveDocumentVersion(f)).rejects.toThrow(/REDIRECT.*List%20each%20factual%20claim/);
    expect(m.createDocumentVersion).not.toHaveBeenCalled();
  });
});
