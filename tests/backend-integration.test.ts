import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('server-only', () => ({}));

import {
  loadJobRequirements,
  persistJobRequirements,
  ensureJobRequirements,
} from '../src/lib/jobs/requirements';
import {
  createDocumentVersion,
  approveDocumentVersion,
  transitionApplicationStatus,
  validateClaimsAgainstEvidence,
  parseDocumentClaims,
  type ProfileEvidence,
} from '../src/lib/applications/documents';
import { getQuotaStatus } from '../src/lib/ai/quota';
import { notifyUser, getNotificationPreferences } from '../src/lib/notifications/notifier';
import { exportUserData, deleteUserData } from '../src/lib/security/gdpr';
import { consumeAiRequest } from '../src/lib/security/rate-limit';

const UID = '00000000-0000-4000-8000-000000000001';

/** A chainable query builder that is thenable (Supabase builders are awaited directly). */
function chainable(result: { data: unknown; error: unknown }) {
  const tail: Record<string, unknown> = {
    single: vi.fn().mockResolvedValue(result),
    limit: vi.fn().mockResolvedValue(result),
    order: vi.fn(() => tail),
    eq: vi.fn(() => tail),
    // Make the builder thenable so `await builder` resolves to the result.
    then: (resolve: (value: unknown) => void) => resolve(result),
  };
  const root = {
    select: vi.fn(() => tail),
    insert: vi.fn(() => ({ select: vi.fn(() => ({ single: vi.fn().mockResolvedValue(result) })) })),
    upsert: vi.fn().mockResolvedValue({ data: null, error: null }),
  };
  return { from: vi.fn(() => root), root };
}

function dbWithRpc(rpcHandlers: Record<string, (...args: unknown[]) => Promise<{ data: unknown; error: unknown }>>, fromResult?: { data: unknown; error: unknown }) {
  const rpc = vi.fn(async (name: string, ...rest: unknown[]) => {
    const handler = rpcHandlers[name];
    return handler ? handler(name, ...rest) : { data: null, error: null };
  });
  const db: Record<string, unknown> = { rpc };
  if (fromResult) {
    const c = chainable(fromResult);
    db.from = c.from;
  } else {
    db.from = vi.fn(() => chainable({ data: null, error: null }).root);
  }
  return db as unknown as SupabaseClient;
}

describe('loadJobRequirements maps persisted rows to engine shape', () => {
  it('maps rows back to ExtractedRequirement with kind/quote/context', async () => {
    const rows = [
      { category: 'skill', text: 'React', mandatory: true, min_years: 3, proficiency_level: null, extraction_confidence: 1, source_snippet: 'React required' },
      { category: 'license', text: 'PMP', mandatory: false, min_years: null, proficiency_level: null, extraction_confidence: 1, source_snippet: null },
    ];
    const db = dbWithRpc({}, { data: rows, error: null });
    const reqs = await loadJobRequirements(db, 'job-1');
    expect(reqs).toHaveLength(2);
    expect(reqs[0]).toMatchObject({ kind: 'mandatory', text: 'React', quote: 'React required', context: '3 years' });
    expect(reqs[1]).toMatchObject({ kind: 'preferred', text: 'PMP' });
  });

  it('returns [] on error', async () => {
    const db = dbWithRpc({}, { data: null, error: { message: 'x' } });
    expect(await loadJobRequirements(db, 'job-1')).toEqual([]);
  });
});

describe('persistJobRequirements validates and calls the RPC', () => {
  it('returns false for an empty/invalid requirement set', async () => {
    const db = dbWithRpc({});
    expect(await persistJobRequirements(db, 'job-1', [])).toBe(false);
    expect(await persistJobRequirements(db, 'job-1', [{ category: 'bad', text: '' } as never])).toBe(false);
  });

  it('calls replace_job_requirements with the validated array', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
    const db = dbWithRpc({ replace_job_requirements: rpc });
    const ok = await persistJobRequirements(db, 'job-1', [{ category: 'skill', text: 'React', mandatory: true }]);
    expect(ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith('replace_job_requirements', { p_job_id: 'job-1', p_requirements: [{ category: 'skill', text: 'React', mandatory: true }] });
  });
});

describe('ensureJobRequirements is idempotent', () => {
  it('returns existing requirements without re-persisting', async () => {
    const existing = [{ category: 'skill', text: 'React', mandatory: true, source_snippet: 'React' }];
    const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
    const db = dbWithRpc({ replace_job_requirements: rpc }, { data: existing, error: null });
    const reqs = await ensureJobRequirements(db, 'job-1', 'React required');
    expect(reqs[0].text).toBe('React');
    expect(rpc).not.toHaveBeenCalledWith('replace_job_requirements', expect.anything());
  });
});

describe('document version approval validates claims', () => {
  const evidence: ProfileEvidence = { skills: ['React'], licenses: [], languages: [], workAuthorizations: [] };

  it('rejects approval when claims mismatch evidence', async () => {
    const db = dbWithRpc({}, { data: { claims_json: { skills: ['Kubernetes'] }, content: 'CV text', provider: 'groq', model: 'test', version_number: 1 }, error: null });
    const result = await approveDocumentVersion(db, UID, 'doc-1', 1, evidence);
    expect(result).toBe('claims_mismatch');
  });

  it('approves a matching document via the RPC', async () => {
    const claims = parseDocumentClaims({ skills: ['React'] });
    const rpc = vi.fn().mockResolvedValue({ data: 'approved', error: null });
    const db = dbWithRpc({ approve_document_version: rpc }, { data: { claims_json: claims, content: 'CV text', provider: 'groq', model: 'test', version_number: 2 }, error: null });
    const result = await approveDocumentVersion(db, UID, 'doc-1', 2, evidence);
    expect(result).toBe('approved');
    expect(rpc).toHaveBeenCalledWith('approve_document_version', { p_id: 'doc-1', p_expected_version: 2 });
  });

  it('allows explicit candidate approval when profile evidence cannot match a claim, without editing the saved document', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 'approved', error: null });
    const db = dbWithRpc(
      { approve_document_version: rpc },
      { data: { claims_json: { skills: ['Kubernetes'] }, content: 'CV text exactly as reviewed', provider: 'groq', model: 'test', version_number: 4 }, error: null },
    );
    const result = await approveDocumentVersion(db, UID, 'doc-1', 4, evidence, true);
    expect(result).toBe('approved');
    expect(rpc).toHaveBeenCalledWith('approve_document_version', { p_id: 'doc-1', p_expected_version: 4 });
  });

  it('does not let candidate approval bypass stale-version protection', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 'stale_version', error: null });
    const db = dbWithRpc(
      { approve_document_version: rpc },
      { data: { claims_json: { skills: ['Kubernetes'] }, content: 'CV text', provider: 'groq', model: 'test', version_number: 4 }, error: null },
    );
    const result = await approveDocumentVersion(db, UID, 'doc-1', 3, evidence, true);
    expect(result).toBe('stale_version');
  });

  it('createDocumentVersion increments the version number', async () => {
    const claims = parseDocumentClaims({ skills: ['React'] });
    const existing = [{ version_number: 2 }];
    const inserted = { id: 'doc-new', version_number: 3 };
    // First from() call (select existing) returns existing; second (insert) returns inserted.
    const results = [{ data: existing, error: null }, { data: inserted, error: null }];
    let call = 0;
    let insertedPayload: Record<string, unknown> | undefined;
    const from = vi.fn(() => {
      const r = results[call];
      call += 1;
      const tail = {
        single: vi.fn().mockResolvedValue(r),
        limit: vi.fn().mockResolvedValue(r),
        order: vi.fn(() => tail),
        eq: vi.fn(() => tail),
      };
      const root = {
        select: vi.fn(() => tail),
        insert: vi.fn((payload: Record<string, unknown>) => {
          insertedPayload = payload;
          return { select: vi.fn(() => ({ single: vi.fn().mockResolvedValue(r) })) };
        }),
      };
      return root;
    });
    const db = { from } as unknown as SupabaseClient;
    const result = await createDocumentVersion(db, {
      userId: UID, applicationId: 'app-1', kind: 'cv', content: 'cv content', claims, provider: 'groq', model: 'm',
    });
    expect(result).toEqual({ documentId: 'doc-new', version: 3 });
    expect(insertedPayload).not.toHaveProperty('usage_id');
  });
});

describe('application status transition', () => {
  it('returns the new status on a valid transition', async () => {
    const db = dbWithRpc({ transition_application_status: vi.fn().mockResolvedValue({ data: 'APPROVED', error: null }) });
    expect(await transitionApplicationStatus(db, 'app-1', 'APPROVED')).toBe('APPROVED');
  });
  it('returns invalid_transition when the RPC rejects', async () => {
    const db = dbWithRpc({ transition_application_status: vi.fn().mockResolvedValue({ data: 'invalid_transition', error: null }) });
    expect(await transitionApplicationStatus(db, 'app-1', 'SUBMISSION_ATTEMPTED')).toBe('invalid_transition');
  });
});

describe('AI quota status', () => {
  it('reads spend and computes the ratio', async () => {
    const db = dbWithRpc({ user_ai_quota_status: vi.fn().mockResolvedValue({ data: { spent_usd: 12, cap_usd: 15 }, error: null }) });
    const status = await getQuotaStatus(db, UID);
    expect(status.spentUsd).toBe(12);
    expect(status.capUsd).toBe(15);
    expect(status.warned).toBe(true);
    expect(status.exceeded).toBe(false);
  });
  it('flags exceeded at/over cap', async () => {
    const db = dbWithRpc({ user_ai_quota_status: vi.fn().mockResolvedValue({ data: { spent_usd: 20, cap_usd: 15 }, error: null }) });
    const status = await getQuotaStatus(db, UID);
    expect(status.exceeded).toBe(true);
  });
});

describe('notifications', () => {
  it('notifies in-app via RPC and skips email without a provider', async () => {
    const db = dbWithRpc({ notify_user_with_email_outbox: vi.fn().mockResolvedValue({ data: [{ notification_id: 'n1', email_queued: false }], error: null }) });
    const result = await notifyUser(db, { userId: UID, type: 'match_alert', title: 'Match', message: 'Found a match' });
    expect(result.inApp).toBe(true);
    expect(result.email).toBe(false);
  });
  it('defaults every email category to disabled when no row exists', async () => {
    const db = dbWithRpc({}, { data: null, error: null });
    const prefs = await getNotificationPreferences(db, UID);
    expect(prefs).toEqual({
      match_alerts: false,
      subscription_reminders: false,
      security_alerts: false,
      application_updates: false,
    });
  });
});

describe('GDPR export/delete', () => {
  it('exports user data via RPC', async () => {
    const db = dbWithRpc({ gdpr_export_user: vi.fn().mockResolvedValue({ data: { exported_at: 'x', applications: [], affiliates: [{ application_profile: { partnerType: 'creator' } }] }, error: null }) });
    const data = await exportUserData(db, UID);
    expect(data).not.toBeNull();
    expect(data).toHaveProperty('applications');
    expect(data?.affiliates).toEqual([{ application_profile: { partnerType: 'creator' } }]);
  });
  it('deletes user data and returns removed count', async () => {
    const db = dbWithRpc({ gdpr_delete_user: vi.fn().mockResolvedValue({ data: 5, error: null }) });
    expect(await deleteUserData(db, UID)).toBe(5);
  });
});

describe('AI rate limit consumption', () => {
  it('allows when the RPC returns true', async () => {
    const db = dbWithRpc({ consume_ai_request: vi.fn().mockResolvedValue({ data: true, error: null }) });
    expect((await consumeAiRequest(db)).allowed).toBe(true);
  });
  it('blocks with retry-after when the RPC returns false', async () => {
    const db = dbWithRpc({ consume_ai_request: vi.fn().mockResolvedValue({ data: false, error: null }) });
    const result = await consumeAiRequest(db);
    expect(result.allowed).toBe(false);
    expect(result.retryAfterSeconds).toBeGreaterThan(0);
  });
});

describe('validateClaimsAgainstEvidence edge cases', () => {
  it('handles empty claims and empty evidence without false positives', () => {
    const claims = parseDocumentClaims({});
    expect(validateClaimsAgainstEvidence(claims, { skills: [], licenses: [], languages: [], workAuthorizations: [] })).toEqual([]);
  });
});
