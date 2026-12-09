import { describe, it, expect } from 'vitest';
import { InMemoryJobRepository, type JobRepository } from '../src/lib/jobs/mission15/persistence-boundary';
import type { CanonicalJobRecord, JobLifecycleStatus, LifecycleTransition } from '../src/lib/jobs/mission15/job-model';

function makeRecord(overrides: Partial<CanonicalJobRecord> = {}): CanonicalJobRecord {
  return {
    internal_id: null,
    dedupe_key: 'example-co|senior engineer|de-berlin',
    listing: {
      internal_id: null,
      source_id: 'src-a',
      source_job_id: 'board:1',
      canonical_url: 'https://example.com/job/1',
      original_url: 'https://example.com/job/1',
      employer_name: 'Example Co',
      employer_id: null,
      first_discovered_at: '2026-11-21T00:00:00.000Z',
      title_original: 'Senior Engineer',
      title_normalized: 'senior engineer',
      occupation: null,
      seniority: 'senior',
      department: null,
      location: {
        country: 'DE', region: null, city: 'Berlin', postal_code: null,
        remote_eligible: false, remote_geography: null, workplace: 'on_site', original: 'Berlin',
      },
      employment_type: 'full_time',
      contract_duration: null,
      working_hours: null,
      compensation: { min: null, max: null, currency: null, period: 'unknown', frequency: null },
      benefits: null,
      skills: [],
      required_experience: null,
      education: null,
      certifications: [],
      licenses: [],
      languages: [],
      other_requirements: null,
      preferred_qualifications: null,
      description_original: 'Build pipelines.',
      description_clean: 'Build pipelines.',
      posted_at: '2026-11-21T00:00:00.000Z',
      discovered_at: '2026-11-21T00:00:00.000Z',
      last_fetched_at: null,
      last_verified_at: null,
      last_changed_at: null,
      next_verification_at: null,
      source_confidence: 1,
      source_updated_at: null,
      source_language: null,
      source_meta: {},
    },
    status: 'ACTIVE',
    transitions: [],
    last_transition_at: null,
    provenance: [],
    source_count: 1,
    expires_at_presence: 'unknown',
    compensation_presence: 'not_provided',
    description_presence: 'present',
    quality_score: 0.8,
    completeness: {},
    first_discovered_at: '2026-11-21T00:00:00.000Z',
    last_fetched_at: null,
    last_verified_at: null,
    last_changed_at: null,
    next_verification_at: null,
    ...overrides,
  };
}

describe('persistence — InMemoryJobRepository (test double)', () => {
  it('upsertJob assigns an internal_id on first insert', async () => {
    const repo = new InMemoryJobRepository();
    const saved = await repo.upsertJob(makeRecord());
    expect(saved.internal_id).not.toBeNull();
    expect(saved.internal_id).toMatch(/^job-/);
  });

  it('upsertJob updates an existing record by internal_id', async () => {
    const repo = new InMemoryJobRepository();
    const first = await repo.upsertJob(makeRecord());
    const updated = await repo.upsertJob({ ...makeRecord(), internal_id: first.internal_id!, status: 'UPDATED' });
    expect(updated.internal_id).toBe(first.internal_id);
    expect(updated.status).toBe('UPDATED');
  });

  it('getByDedupeKey retrieves by dedupe key', async () => {
    const repo = new InMemoryJobRepository();
    await repo.upsertJob(makeRecord());
    const found = await repo.getByDedupeKey('example-co|senior engineer|de-berlin');
    expect(found).not.toBeNull();
    expect(found?.dedupe_key).toBe('example-co|senior engineer|de-berlin');
  });

  it('getByDedupeKey returns null for unknown key', async () => {
    const repo = new InMemoryJobRepository();
    expect(await repo.getByDedupeKey('nope')).toBeNull();
  });

  it('getByInternalId retrieves by internal id', async () => {
    const repo = new InMemoryJobRepository();
    const saved = await repo.upsertJob(makeRecord());
    const found = await repo.getByInternalId(saved.internal_id!);
    expect(found?.internal_id).toBe(saved.internal_id);
  });

  it('appendTransition is idempotent', async () => {
    const repo = new InMemoryJobRepository();
    const saved = await repo.upsertJob(makeRecord());
    const transition: LifecycleTransition = {
      from: 'DISCOVERED', to: 'ACTIVE', at: '2026-11-22T00:00:00.000Z', reason: 'test', evidence: null,
    };
    const after1 = await repo.appendTransition(saved.internal_id!, transition);
    const after2 = await repo.appendTransition(saved.internal_id!, transition);
    expect(after1?.transitions).toHaveLength(1);
    expect(after2?.transitions).toHaveLength(1); // idempotent, no duplicate
  });

  it('saveCheckpoint / getCheckpoint round-trip', async () => {
    const repo = new InMemoryJobRepository();
    await repo.saveCheckpoint({
      scope: 'ingestion:src-a',
      cursorValue: 'abc',
      cursorExhausted: false,
      recordsProcessed: 100,
      updatedAt: '2026-11-22T00:00:00.000Z',
    });
    const cp = await repo.getCheckpoint('ingestion:src-a');
    expect(cp?.cursorValue).toBe('abc');
    expect(cp?.recordsProcessed).toBe(100);
  });

  it('addDeadLetter / listDeadLetters / resolveDeadLetter', async () => {
    const repo = new InMemoryJobRepository();
    await repo.addDeadLetter({
      id: 'dl-1', sourceId: 'src-a', kind: 'invalid_record',
      payload: { sourceJobId: 'j1' }, reason: 'bad', createdAt: '2026-11-22T00:00:00.000Z', resolved: false,
    });
    const all = await repo.listDeadLetters();
    expect(all).toHaveLength(1);
    expect(all[0].resolved).toBe(false);

    await repo.resolveDeadLetter('dl-1');
    const unresolved = await repo.listDeadLetters({ resolved: false });
    expect(unresolved).toHaveLength(0);
  });

  it('countByStatus returns zero-initialized counts for all statuses', async () => {
    const repo = new InMemoryJobRepository();
    const counts = await repo.countByStatus();
    const statuses: JobLifecycleStatus[] = [
      'DISCOVERED', 'ACTIVE', 'UPDATED', 'UNCHANGED', 'EXPIRED', 'REMOVED', 'REINSTATED', 'REJECTED_INVALID',
    ];
    for (const s of statuses) {
      expect(counts[s]).toBe(0);
    }
  });

  it('countByStatus reflects persisted records', async () => {
    const repo = new InMemoryJobRepository();
    await repo.upsertJob(makeRecord({ status: 'ACTIVE' }));
    await repo.upsertJob(makeRecord({ dedupe_key: 'other', status: 'REMOVED' }));
    const counts = await repo.countByStatus();
    expect(counts.ACTIVE).toBe(1);
    expect(counts.REMOVED).toBe(1);
  });

  it('countJobs returns total', async () => {
    const repo = new InMemoryJobRepository();
    expect(await repo.countJobs()).toBe(0);
    await repo.upsertJob(makeRecord());
    await repo.upsertJob(makeRecord({ dedupe_key: 'other' }));
    expect(await repo.countJobs()).toBe(2);
  });

  it('is a JobRepository (interface conformance)', () => {
    const repo: JobRepository = new InMemoryJobRepository();
    expect(typeof repo.upsertJob).toBe('function');
    expect(typeof repo.getByDedupeKey).toBe('function');
    expect(typeof repo.addDeadLetter).toBe('function');
  });

  it('respects the maxJobs capacity bound', async () => {
    const repo = new InMemoryJobRepository(2);
    await repo.upsertJob(makeRecord());
    await repo.upsertJob(makeRecord({ dedupe_key: 'other' }));
    await expect(repo.upsertJob(makeRecord({ dedupe_key: 'third' }))).rejects.toThrow('capacity exceeded');
  });
});
