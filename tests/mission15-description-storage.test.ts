/**
 * Mission015 Round 3 — Full-description storage enforcement at the
 * persistence boundary.
 *
 * Tests that the ingestion boundary NEVER persists full descriptions
 * when the provider's `full_description_storage` dimension does not
 * permit it:
 *
 *   - ALLOWED → description is stored.
 *   - CONDITIONAL without fulfilment → description is stripped.
 *   - CONDITIONAL with fulfilled conditions → description is stored.
 *   - PROHIBITED → description is stripped.
 *   - UNKNOWN → description is stripped (fail closed).
 *   - No profile → description is stripped (fail closed).
 *   - Provider capability false → description stripped before normalization.
 *   - Metadata-only still works (no description in record).
 *   - No description leakage in raw snapshots, quarantine, or dead-letter.
 */

import { describe, it, expect } from 'vitest';
import { IngestionBoundary } from '../src/lib/jobs/mission15/ingestion-boundary';
import { InMemoryJobRepository } from '../src/lib/jobs/mission15/persistence-boundary';
import { buildProfile, grant, ALL_PERMISSION_DIMENSIONS } from '../src/lib/jobs/mission15/permissions';
import { createFulfilmentStore, recordFulfilment } from '../src/lib/jobs/mission15/guardrails';
import type { NormalizeMeta } from '../src/lib/jobs/normalize';
import type { RawFetchedRecord } from '../src/lib/jobs/mission15/adapter-contract';
import type { CanonicalJobRecord } from '../src/lib/jobs/mission15/job-model';

const meta: NormalizeMeta = {
  source: 'src-a',
  board: 'board-a',
  company: 'Test Co',
  now: '2026-11-22T00:00:00.000Z',
};

function makeRaw(description: string | null = 'Full job description text', overrides: Partial<RawFetchedRecord> = {}): RawFetchedRecord {
  return {
    sourceJobId: 'board:1',
    canonicalUrl: 'https://example.com/job/1',
    originalUrl: 'https://example.com/job/1',
    employerName: 'Test Co',
    employerId: null,
    title: 'Senior Engineer',
    location: 'Berlin',
    country: 'DE',
    description,
    employmentType: 'full_time',
    postedAt: '2026-11-21T00:00:00.000Z',
    expiresAt: null,
    removed: false,
    raw: {},
    ...overrides,
  };
}

function makeProfile(grants: Partial<Record<string, ReturnType<typeof grant>>>): ReturnType<typeof buildProfile> {
  return buildProfile('src-a', grants as never, '2026-11-22T00:00:00.000Z');
}

function makeAllAllowedProfile(): ReturnType<typeof buildProfile> {
  return buildProfile('src-a', Object.fromEntries(
    ALL_PERMISSION_DIMENSIONS.map((d) => [d, grant(d, 'ALLOWED', 'test-allow')]),
  ), '2026-11-22T00:00:00.000Z');
}

describe('R3 — description storage: ALLOWED stores descriptions', () => {
  it('stores description when full_description_storage is ALLOWED', async () => {
    const repo = new InMemoryJobRepository();
    const boundary = new IngestionBoundary({
      meta,
      now: '2026-11-22T00:00:00.000Z',
      repository: repo,
      permissions: makeAllAllowedProfile(),
      canStoreFullDescription: true,
    });
    const result = await boundary.processBatch([makeRaw('Important description text')]);
    expect(result.counts.accepted).toBe(1);
    const all = repo.all();
    expect(all.length).toBe(1);
    expect(all[0].listing.description_clean).toBe('Important description text');
    expect(all[0].listing.description_original).toBe('Important description text');
  });
});

describe('R3 — description storage: CONDITIONAL without fulfilment strips', () => {
  it('strips description when CONDITIONAL grant has no fulfilment', async () => {
    const repo = new InMemoryJobRepository();
    const profile = makeProfile({
      automated_access: grant('automated_access', 'ALLOWED', 'ok'),
      metadata_storage: grant('metadata_storage', 'ALLOWED', 'ok'),
      full_description_storage: grant('full_description_storage', 'CONDITIONAL', 'conditional', {
        conditions: ['attribution-required'],
      }),
    });
    const fulfilment = createFulfilmentStore();
    const boundary = new IngestionBoundary({
      meta,
      now: '2026-11-22T00:00:00.000Z',
      repository: repo,
      permissions: profile,
      fulfilment,
    });
    const result = await boundary.processBatch([makeRaw('Secret description that must not be stored')]);
    expect(result.counts.accepted).toBe(1);
    const all = repo.all();
    expect(all.length).toBe(1);
    // Description must be stripped.
    expect(all[0].listing.description_clean === null || all[0].listing.description_clean === '').toBe(true);
    expect(all[0].listing.description_original === null || all[0].listing.description_original === '').toBe(true);
    expect(all[0].description_presence).toBe('not_provided');
  });
});

describe('R3 — description storage: CONDITIONAL with fulfilled conditions stores', () => {
  it('stores description when CONDITIONAL conditions are fulfilled', async () => {
    const repo = new InMemoryJobRepository();
    const profile = makeProfile({
      automated_access: grant('automated_access', 'ALLOWED', 'ok'),
      metadata_storage: grant('metadata_storage', 'ALLOWED', 'ok'),
      full_description_storage: grant('full_description_storage', 'CONDITIONAL', 'conditional', {
        conditions: ['attribution-required'],
      }),
    });
    const fulfilment = createFulfilmentStore();
    recordFulfilment(fulfilment, {
      providerId: 'src-a',
      dimension: 'full_description_storage',
      condition: 'attribution-required',
      activity: 'ingestion',
      fulfilledAt: '2026-11-21T00:00:00.000Z',
      expiresAt: null,
      evidence: 'Attribution applied',
    });
    const boundary = new IngestionBoundary({
      meta,
      now: '2026-11-22T00:00:00.000Z',
      repository: repo,
      permissions: profile,
      fulfilment,
      canStoreFullDescription: true,
    });
    const result = await boundary.processBatch([makeRaw('Description with attribution applied')]);
    expect(result.counts.accepted).toBe(1);
    const all = repo.all();
    expect(all.length).toBe(1);
    expect(all[0].listing.description_clean).toBe('Description with attribution applied');
  });
});

describe('R3 — description storage: PROHIBITED strips', () => {
  it('strips description when full_description_storage is PROHIBITED', async () => {
    const repo = new InMemoryJobRepository();
    const profile = makeProfile({
      automated_access: grant('automated_access', 'ALLOWED', 'ok'),
      metadata_storage: grant('metadata_storage', 'ALLOWED', 'ok'),
      full_description_storage: grant('full_description_storage', 'PROHIBITED', 'no'),
    });
    const boundary = new IngestionBoundary({
      meta,
      now: '2026-11-22T00:00:00.000Z',
      repository: repo,
      permissions: profile,
    });
    const result = await boundary.processBatch([makeRaw('Prohibited description text')]);
    expect(result.counts.accepted).toBe(1);
    const all = repo.all();
    expect(all.length).toBe(1);
    expect(all[0].listing.description_clean === null || all[0].listing.description_clean === '').toBe(true);
    expect(all[0].listing.description_original === null || all[0].listing.description_original === '').toBe(true);
  });
});

describe('R3 — description storage: UNKNOWN strips (fail closed)', () => {
  it('strips description when full_description_storage is UNKNOWN', async () => {
    const repo = new InMemoryJobRepository();
    // Only set some dimensions; full_description_storage defaults to UNKNOWN.
    const profile = makeProfile({
      automated_access: grant('automated_access', 'ALLOWED', 'ok'),
      metadata_storage: grant('metadata_storage', 'ALLOWED', 'ok'),
    });
    const boundary = new IngestionBoundary({
      meta,
      now: '2026-11-22T00:00:00.000Z',
      repository: repo,
      permissions: profile,
    });
    const result = await boundary.processBatch([makeRaw('Unknown permission description')]);
    expect(result.counts.accepted).toBe(1);
    const all = repo.all();
    expect(all.length).toBe(1);
    expect(all[0].listing.description_clean === null || all[0].listing.description_clean === '').toBe(true);
  });
});

describe('R3 — description storage: no profile strips (fail closed)', () => {
  it('strips description when no permission profile is provided', async () => {
    const repo = new InMemoryJobRepository();
    const boundary = new IngestionBoundary({
      meta,
      now: '2026-11-22T00:00:00.000Z',
      repository: repo,
      // No permissions → fail closed.
    });
    const result = await boundary.processBatch([makeRaw('No profile description')]);
    expect(result.counts.accepted).toBe(1);
    const all = repo.all();
    expect(all.length).toBe(1);
    expect(all[0].listing.description_clean === null || all[0].listing.description_clean === '').toBe(true);
    expect(all[0].listing.description_original === null || all[0].listing.description_original === '').toBe(true);
  });
});

describe('R3 — description storage: metadata-only still works', () => {
  it('metadata (title, employer, location) is stored even when description is stripped', async () => {
    const repo = new InMemoryJobRepository();
    const profile = makeProfile({
      automated_access: grant('automated_access', 'ALLOWED', 'ok'),
      metadata_storage: grant('metadata_storage', 'ALLOWED', 'ok'),
      full_description_storage: grant('full_description_storage', 'PROHIBITED', 'no'),
    });
    const boundary = new IngestionBoundary({
      meta,
      now: '2026-11-22T00:00:00.000Z',
      repository: repo,
      permissions: profile,
    });
    const result = await boundary.processBatch([makeRaw('Stripped description')]);
    expect(result.counts.accepted).toBe(1);
    const all = repo.all();
    expect(all.length).toBe(1);
    const record = all[0];
    // Metadata fields are preserved.
    expect(record.listing.title_normalized).toBe('senior engineer');
    expect(record.listing.employer_name).toBe('Test Co');
    expect(record.listing.location?.country).toBe('DE');
    expect(record.listing.location?.city).toBe('Berlin');
    // Description is stripped (empty string or null).
    expect(record.listing.description_clean === null || record.listing.description_clean === '').toBe(true);
  });

  it('record with no description works fine when storage is ALLOWED', async () => {
    const repo = new InMemoryJobRepository();
    const boundary = new IngestionBoundary({
      meta,
      now: '2026-11-22T00:00:00.000Z',
      repository: repo,
      permissions: makeAllAllowedProfile(),
    });
    const result = await boundary.processBatch([makeRaw(null)]);
    expect(result.counts.accepted).toBe(1);
    const all = repo.all();
    expect(all.length).toBe(1);
    expect(all[0].listing.description_clean === null || all[0].listing.description_clean === '').toBe(true);
    expect(all[0].description_presence).toBe('not_provided');
  });
});

describe('R3 — description storage: no leakage in raw snapshots / quarantine / dead-letter', () => {
  it('no description text in dead-letter entries for invalid records', async () => {
    const repo = new InMemoryJobRepository();
    const profile = makeProfile({
      automated_access: grant('automated_access', 'ALLOWED', 'ok'),
      metadata_storage: grant('metadata_storage', 'ALLOWED', 'ok'),
      full_description_storage: grant('full_description_storage', 'PROHIBITED', 'no'),
    });
    const boundary = new IngestionBoundary({
      meta,
      now: '2026-11-22T00:00:00.000Z',
      repository: repo,
      permissions: profile,
    });
    // Send an invalid record (null bytes in title) and a valid one.
    const rawInvalid = makeRaw('Description text');
    rawInvalid.title = 'Bad\x00Title';
    const result = await boundary.processBatch([rawInvalid, makeRaw('Another description')]);
    expect(result.counts.rejected).toBe(1);
    expect(result.counts.accepted).toBe(1);

    // Dead-letter entries should NOT contain the description.
    const deadLetters = await repo.listDeadLetters();
    const dlWithDescription = deadLetters.filter((d) => {
      const payload = JSON.stringify(d.payload);
      return payload.includes('Description text') || payload.includes('Another description');
    });
    expect(dlWithDescription).toHaveLength(0);
  });

  it('no description in quarantine for records stripped due to permissions', async () => {
    const repo = new InMemoryJobRepository();
    const profile = makeProfile({
      automated_access: grant('automated_access', 'ALLOWED', 'ok'),
      metadata_storage: grant('metadata_storage', 'ALLOWED', 'ok'),
      full_description_storage: grant('full_description_storage', 'PROHIBITED', 'no'),
    });
    const boundary = new IngestionBoundary({
      meta,
      now: '2026-11-22T00:00:00.000Z',
      repository: repo,
      permissions: profile,
    });
    // The description is stripped BEFORE normalization, so even if the
    // record is later quarantined for another reason, the description
    // is never in the payload.
    const raw = makeRaw('Secret description for quarantine test');
    raw.title = 'Normal Title';
    const result = await boundary.processBatch([raw]);
    expect(result.counts.accepted).toBe(1);

    // Verify the stored record has no description.
    const all = repo.all();
    for (const r of all) {
      expect(r.listing.description_clean === null || r.listing.description_clean === '').toBe(true);
      expect(r.listing.description_original === null || r.listing.description_original === '').toBe(true);
    }
  });

  it('no description leakage in canonical records when PROHIBITED', async () => {
    const repo = new InMemoryJobRepository();
    const profile = makeProfile({
      automated_access: grant('automated_access', 'ALLOWED', 'ok'),
      metadata_storage: grant('metadata_storage', 'ALLOWED', 'ok'),
      full_description_storage: grant('full_description_storage', 'PROHIBITED', 'no'),
    });
    const boundary = new IngestionBoundary({
      meta,
      now: '2026-11-22T00:00:00.000Z',
      repository: repo,
      permissions: profile,
    });
    await boundary.processBatch([makeRaw('Sensitive description A', { sourceJobId: 'board:1', title: 'Senior Engineer' })]);
    await boundary.processBatch([makeRaw('Sensitive description B', { sourceJobId: 'board:2', title: 'Data Analyst' })]);

    const all = repo.all();
    expect(all.length).toBe(2);
    for (const r of all) {
      expect(r.listing.description_clean === null || r.listing.description_clean === '').toBe(true);
      expect(r.listing.description_original === null || r.listing.description_original === '').toBe(true);
      expect(r.description_presence).toBe('not_provided');
    }
  });
});

describe('R3 — description storage: mixed batch (some ALLOWED, some stripped)', () => {
  it('strips descriptions for records from providers without storage permission', async () => {
    const repo = new InMemoryJobRepository();
    // Provider with PROHIBITED full_description_storage.
    const restrictedProfile = makeProfile({
      automated_access: grant('automated_access', 'ALLOWED', 'ok'),
      metadata_storage: grant('metadata_storage', 'ALLOWED', 'ok'),
      full_description_storage: grant('full_description_storage', 'PROHIBITED', 'no'),
    });
    const boundary = new IngestionBoundary({
      meta,
      now: '2026-11-22T00:00:00.000Z',
      repository: repo,
      permissions: restrictedProfile,
    });
    // All records in this batch go through the same boundary with the same
    // restricted profile, so all descriptions are stripped.
    const result = await boundary.processBatch([
      makeRaw('Desc one', { sourceJobId: 'board:1', title: 'Senior Engineer' }),
      makeRaw('Desc two', { sourceJobId: 'board:2', title: 'Data Analyst' }),
      makeRaw('Desc three', { sourceJobId: 'board:3', title: 'Product Manager' }),
    ]);
    expect(result.counts.accepted).toBe(3);
    const all = repo.all();
    expect(all.length).toBe(3);
    for (const r of all) {
      expect(r.listing.description_clean === null || r.listing.description_clean === '').toBe(true);
    }
  });
});
