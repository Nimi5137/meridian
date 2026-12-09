import { describe, it, expect } from 'vitest';
import { IngestionBoundary, validateRawRecord, toRawListing } from '../src/lib/jobs/mission15/ingestion-boundary';
import { InMemoryJobRepository } from '../src/lib/jobs/mission15/persistence-boundary';
import type { NormalizeMeta } from '../src/lib/jobs/normalize';
import type { RawFetchedRecord } from '../src/lib/jobs/mission15/adapter-contract';
import { makeRecord } from './mission15-fixture-adapter';
import { buildProfile, grant, ALL_PERMISSION_DIMENSIONS } from '../src/lib/jobs/mission15/permissions';

const meta: NormalizeMeta = {
  source: 'src-a',
  board: 'board-a',
  company: 'Test Co',
  now: '2026-11-22T00:00:00.000Z',
};

/** Build a permissive permission profile (all ALLOWED) for boundary tests. */
function makePermissiveProfile() {
  return buildProfile('src-a', Object.fromEntries(
    ALL_PERMISSION_DIMENSIONS.map((d) => [d, grant(d, 'ALLOWED', 'test-allow')]),
  ), '2026-11-22T00:00:00.000Z');
}

function makeBoundary(repo = new InMemoryJobRepository()) {
  return {
    boundary: new IngestionBoundary({
      meta,
      now: '2026-11-22T00:00:00.000Z',
      repository: repo,
      permissions: makePermissiveProfile(),
      canStoreFullDescription: true,
    }),
    repo,
  };
}

describe('ingestion-boundary — validation', () => {
  it('validateRawRecord accepts a well-formed record', () => {
    expect(validateRawRecord(makeRecord())).toEqual([]);
  });

  it('validateRawRecord rejects missing sourceJobId', () => {
    const errors = validateRawRecord(makeRecord({ sourceJobId: '' }));
    expect(errors.some((e) => e.includes('sourceJobId'))).toBe(true);
  });

  it('validateRawRecord rejects null bytes (adversarial)', () => {
    const errors = validateRawRecord(makeRecord({ title: 'bad\x00title' }));
    expect(errors.some((e) => e.includes('null bytes'))).toBe(true);
  });

  it('toRawListing maps adapter shape to RawListing', () => {
    const raw = makeRecord();
    const rl = toRawListing(raw, meta);
    expect(rl.id).toBe(raw.sourceJobId);
    expect(rl.title).toBe(raw.title);
    // location is built as an object so normalizeListing can read country/city.
    expect(rl.location).toBeTypeOf('object');
  });
});

describe('ingestion-boundary — processBatch', () => {
  it('processes a new record as created', async () => {
    const { boundary, repo } = makeBoundary();
    const result = await boundary.processBatch([makeRecord({ sourceJobId: 'j1' })]);
    expect(result.counts.fetched).toBe(1);
    expect(result.counts.validated).toBe(1);
    expect(result.counts.accepted).toBe(1);
    expect(result.outcomes[0].category).toBe('new');
    expect(await repo.countJobs()).toBe(1);
  });

  it('classifies an invalid record as rejected and quarantines it', async () => {
    const { boundary, repo } = makeBoundary();
    const result = await boundary.processBatch([makeRecord({ sourceJobId: '' })]);
    expect(result.counts.rejected).toBe(1);
    expect(result.counts.invalid).toBe(1);
    expect(result.outcomes[0].category).toBe('invalid');
    const deadLetters = await repo.listDeadLetters();
    expect(deadLetters.length).toBe(1);
    expect(deadLetters[0].kind).toBe('invalid_record');
  });

  it('processes an unchanged record (same content)', async () => {
    const { boundary } = makeBoundary();
    const rec = makeRecord({ sourceJobId: 'j1' });
    await boundary.processBatch([rec]);
    const result = await boundary.processBatch([rec]);
    expect(result.counts.unchanged).toBe(1);
    expect(result.outcomes[0].category).toBe('unchanged');
  });

  it('processes an updated record (changed content)', async () => {
    const { boundary } = makeBoundary();
    await boundary.processBatch([makeRecord({ sourceJobId: 'j1', description: 'original' })]);
    const result = await boundary.processBatch([makeRecord({ sourceJobId: 'j1', description: 'changed description' })]);
    expect(result.counts.accepted).toBe(1);
    expect(result.outcomes[0].category).toBe('updated');
  });

  it('merges a duplicate from another source', async () => {
    const { boundary } = makeBoundary();
    await boundary.processBatch([makeRecord({ sourceJobId: 'j1' })]);
    // Second record: same employer/title/location, different source, similar description.
    const dup = makeRecord({
      sourceJobId: 'j2',
      canonicalUrl: 'https://other.com/job/2',
      employerName: 'Example Co',
      description: 'Build pipelines and ship products.',
    });
    const result = await boundary.processBatch([dup]);
    // Should merge (same employer, title, location, description).
    expect(result.counts.merged).toBe(1);
    expect(result.outcomes[0].category).toBe('merged');
  });

  it('handles an explicit removal signal for a single-source job', async () => {
    const { boundary } = makeBoundary();
    await boundary.processBatch([makeRecord({ sourceJobId: 'j1' })]);
    const result = await boundary.processBatch([makeRecord({ sourceJobId: 'j1', removed: true })]);
    expect(result.counts.removed).toBe(1);
    expect(result.outcomes[0].category).toBe('removed');
  });

  it('handles a removal signal for a non-existent record as skipped', async () => {
    const { boundary } = makeBoundary();
    const result = await boundary.processBatch([makeRecord({ sourceJobId: 'ghost', removed: true })]);
    expect(result.counts.skipped).toBe(1);
    expect(result.outcomes[0].category).toBe('skipped');
  });

  it('never aborts the batch on a single bad record', async () => {
    const { boundary, repo } = makeBoundary();
    const result = await boundary.processBatch([
      makeRecord({ sourceJobId: '' }), // bad
      makeRecord({ sourceJobId: 'j1' }), // good
    ]);
    expect(result.counts.fetched).toBe(2);
    expect(result.counts.rejected).toBe(1);
    expect(result.counts.accepted).toBe(1);
    expect(await repo.countJobs()).toBe(1);
  });

  it('distinguishes fetched/validated/accepted/merged/skipped/rejected counts', async () => {
    const { boundary } = makeBoundary();
    const result = await boundary.processBatch([
      makeRecord({ sourceJobId: 'j1' }),
      makeRecord({ sourceJobId: '' }), // rejected
      // Distinct title so this is a genuinely non-existent record
      // (employer comes from meta.company, so title is the differentiator).
      makeRecord({ sourceJobId: 'ghost', removed: true, title: 'Ghost Role', canonicalUrl: 'https://ghost.com/job' }), // skipped
    ]);
    expect(result.counts.fetched).toBe(3);
    expect(result.counts.validated).toBe(2);
    expect(result.counts.rejected).toBe(1);
    expect(result.counts.skipped).toBe(1);
  });
});

describe('ingestion-boundary — idempotency', () => {
  it('re-processing the same batch yields the same store state', async () => {
    const { boundary, repo } = makeBoundary();
    const batch: RawFetchedRecord[] = [makeRecord({ sourceJobId: 'j1' }), makeRecord({ sourceJobId: 'j2' })];
    await boundary.processBatch(batch);
    const count1 = await repo.countJobs();
    await boundary.processBatch(batch);
    const count2 = await repo.countJobs();
    expect(count1).toBe(count2);
  });
});

describe('ingestion-boundary — quality scoring', () => {
  it('computes a quality score for persisted records', async () => {
    const { boundary, repo } = makeBoundary();
    await boundary.processBatch([makeRecord({ sourceJobId: 'j1' })]);
    const all = repo.all();
    expect(all[0].quality_score).toBeGreaterThan(0);
    expect(all[0].quality_score).toBeLessThanOrEqual(1);
  });
});
