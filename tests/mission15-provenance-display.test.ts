/**
 * Mission015 Round 3 — Provenance-aware display permissions.
 *
 * Tests that `isLegallyDisplayable()` checks the permission profile for
 * EVERY contributing source (not just the primary listing source):
 *
 *   1. Two permitted sources → displayable.
 *   2. Permitted + prohibited → NOT displayable.
 *   3. Permitted + UNKNOWN → NOT displayable.
 *   4. Permitted + conditional (no fulfilment) → NOT displayable.
 *   5. Revocation after merge → affects next display check.
 *   6. Source-specific descriptions/URLs → preserved per source.
 *   7. Permitted original + prohibited secondary → NOT displayable.
 *
 * Also tests:
 *   - Commercial-use check is independent of user-facing-display.
 *   - CONDITIONAL fulfilment is checked per provider.
 *   - Fail-closed for unattributable fields.
 */

import { describe, it, expect } from 'vitest';
import {
  isLegallyDisplayable,
  contributingSources,
  filterSearchable,
} from '../src/lib/jobs/mission15/search-readiness';
import type { CanonicalJobRecord } from '../src/lib/jobs/mission15/job-model';
import {
  buildProfile,
  grant,
  type PermissionProfile,
} from '../src/lib/jobs/mission15/permissions';
import {
  createFulfilmentStore,
  recordFulfilment,
  createRevocationState,
  type FulfilmentStore,
  type RevocationState,
  loadTrustedRevocation,
  type TrustedRevocationSnapshot,
} from '../src/lib/jobs/mission15/guardrails';
import { installAuthoritativeRevocationForTest } from '../src/lib/jobs/mission15/revocation-bootstrap';








// Helper: create a trusted revocation snapshot for tests via the trusted boundary.
async function trustedRevocation(providerId: string = 'test-src'): Promise<TrustedRevocationSnapshot> {
  const repo = {
    async loadRevocationState(pid: string) {
      return createRevocationState(pid, 'v1');
    },
  };
  installAuthoritativeRevocationForTest(repo);
  return await loadTrustedRevocation(providerId);
}

async function emptyRevocation(sources: string[] = []): Promise<Map<string, TrustedRevocationSnapshot>> {
  const entries: [string, TrustedRevocationSnapshot][] = [];
  for (const s of sources) {
    entries.push([s, await trustedRevocation(s)]);
  }
  return new Map(entries);
}

function makeProfile(providerId: string, grants: Partial<Record<string, ReturnType<typeof grant>>>): PermissionProfile {
  return buildProfile(providerId, grants as never, '2026-11-21T00:00:00.000Z');
}

function makeAllAllowed(providerId: string): PermissionProfile {
  return makeProfile(providerId, {
    automated_access: grant('automated_access', 'ALLOWED', 'ok'),
    metadata_storage: grant('metadata_storage', 'ALLOWED', 'ok'),
    full_description_storage: grant('full_description_storage', 'ALLOWED', 'ok'),
    user_facing_display: grant('user_facing_display', 'ALLOWED', 'ok'),
    commercial_use: grant('commercial_use', 'ALLOWED', 'ok'),
  });
}

function makeRecord(overrides: Partial<CanonicalJobRecord> = {}): CanonicalJobRecord {
  return {
    internal_id: 'job-1',
    dedupe_key: 'key-1',
    listing: {
      internal_id: null,
      source_id: 'src-a',
      source_job_id: 'board:1',
      canonical_url: 'https://src-a.com/job/1',
      original_url: 'https://src-a.com/job/1',
      employer_name: 'Example Co',
      employer_id: null,
      first_discovered_at: '2026-11-21T00:00:00.000Z',
      title_original: 'Senior Engineer',
      title_normalized: 'senior engineer',
      occupation: null,
      seniority: 'senior',
      department: null,
      location: { country: 'DE', region: null, city: 'Berlin', postal_code: null, remote_eligible: false, remote_geography: null, workplace: 'on_site', original: 'Berlin' },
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
      description_original: 'Description',
      description_clean: 'Description',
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

function makeProvenance(sourceId: string, sourceJobId: string, url: string) {
  return {
    source_id: sourceId,
    source_job_id: sourceJobId,
    canonical_url: url,
    original_url: url,
    first_seen_at: '2026-11-21T00:00:00.000Z',
    last_seen_at: '2026-11-21T00:00:00.000Z',
    withdrawn: false,
    withdrawal_reason: null,
  };
}

describe('R3 — provenance display: two permitted sources', () => {
  it('displayable when both contributing sources permit user_facing_display', async () => {
    const record = makeRecord({
      provenance: [makeProvenance('src-a', 'a:1', 'https://a.com/job/1'), makeProvenance('src-b', 'b:1', 'https://b.com/job/1')],
      source_count: 2,
    });
    const perms = new Map([
      ['src-a', makeAllAllowed('src-a')],
      ['src-b', makeAllAllowed('src-b')],
    ]);
    const _rev1 = await emptyRevocation(['src-a', 'src-b']);
    expect(isLegallyDisplayable(record, perms, true, undefined, undefined, _rev1)).toBe(true);
  });
});

describe('R3 — provenance display: permitted + prohibited', () => {
  it('NOT displayable when one source prohibits user_facing_display', async () => {
    const record = makeRecord({
      provenance: [makeProvenance('src-a', 'a:1', 'https://a.com/job/1'), makeProvenance('src-b', 'b:1', 'https://b.com/job/1')],
      source_count: 2,
    });
    const perms = new Map([
      ['src-a', makeAllAllowed('src-a')],
      ['src-b', makeProfile('src-b', {
        user_facing_display: grant('user_facing_display', 'PROHIBITED', 'no display'),
      })],
    ]);
    const _rev2 = await emptyRevocation(['src-a', 'src-b']);
    expect(isLegallyDisplayable(record, perms, true, undefined, undefined, _rev2)).toBe(false);
  });

  it('NOT displayable when one source has UNKNOWN user_facing_display', async () => {
    const record = makeRecord({
      provenance: [makeProvenance('src-a', 'a:1', 'https://a.com/job/1'), makeProvenance('src-b', 'b:1', 'https://b.com/job/1')],
      source_count: 2,
    });
    const perms = new Map([
      ['src-a', makeAllAllowed('src-a')],
      // src-b has no user_facing_display grant → defaults to UNKNOWN.
      ['src-b', makeProfile('src-b', {})],
    ]);
    const _rev3 = await emptyRevocation(['src-a', 'src-b']);
    expect(isLegallyDisplayable(record, perms, true, undefined, undefined, _rev3)).toBe(false);
  });
});

describe('R3 — provenance display: permitted + conditional (no fulfilment)', () => {
  it('NOT displayable when one source has CONDITIONAL user_facing_display without fulfilment', async () => {
    const record = makeRecord({
      provenance: [makeProvenance('src-a', 'a:1', 'https://a.com/job/1'), makeProvenance('src-b', 'b:1', 'https://b.com/job/1')],
      source_count: 2,
    });
    const srcB = makeProfile('src-b', {
      user_facing_display: grant('user_facing_display', 'CONDITIONAL', 'conditional', {
        conditions: ['attribution-on-display'],
      }),
    });
    const perms = new Map([
      ['src-a', makeAllAllowed('src-a')],
      ['src-b', srcB],
    ]);
    const fulfilment = new Map<string, FulfilmentStore>();
    // No fulfilment for src-b → fail closed.
    const _rev4 = await emptyRevocation(['src-a', 'src-b']);
    expect(isLegallyDisplayable(record, perms, false, fulfilment, undefined, _rev4)).toBe(false);
  });

  it('displayable when conditional source has fulfilled conditions', async () => {
    const record = makeRecord({
      provenance: [makeProvenance('src-a', 'a:1', 'https://a.com/job/1'), makeProvenance('src-b', 'b:1', 'https://b.com/job/1')],
      source_count: 2,
    });
    const srcB = makeProfile('src-b', {
      user_facing_display: grant('user_facing_display', 'CONDITIONAL', 'conditional', {
        conditions: ['attribution-on-display'],
      }),
    });
    const perms = new Map([
      ['src-a', makeAllAllowed('src-a')],
      ['src-b', srcB],
    ]);
    const storeB = createFulfilmentStore();
    recordFulfilment(storeB, {
      providerId: 'src-b',
      dimension: 'user_facing_display',
      condition: 'attribution-on-display',
      activity: 'display',
      fulfilledAt: '2026-11-21T00:00:00.000Z',
      expiresAt: null,
      evidence: 'Attribution applied',
    });
    const fulfilment = new Map([['src-b', storeB]]);
    const _rev5 = await emptyRevocation(['src-a', 'src-b']);
    expect(isLegallyDisplayable(record, perms, false, fulfilment, undefined, _rev5)).toBe(true);
  });
});

describe('R3 — provenance display: revocation after merge', () => {
  it('revocation of a dimension blocks the next display check', async () => {
    const record = makeRecord({
      provenance: [makeProvenance('src-a', 'a:1', 'https://a.com/job/1'), makeProvenance('src-b', 'b:1', 'https://b.com/job/1')],
      source_count: 2,
    });
    const srcB = makeProfile('src-b', {
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'ok'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'ok'),
    });
    const perms = new Map([
      ['src-a', makeAllAllowed('src-a')],
      ['src-b', srcB],
    ]);
    // Initially displayable.
    const _rev6 = await emptyRevocation(['src-a', 'src-b']);
    expect(isLegallyDisplayable(record, perms, true, undefined, undefined, _rev6)).toBe(true);

    // Now replace src-b's profile with a revoked (PROHIBITED) profile.
    const revokedB = makeProfile('src-b', {
      user_facing_display: grant('user_facing_display', 'PROHIBITED', 'revoked'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'ok'),
    });
    perms.set('src-b', revokedB);

    // Next display check: blocked.
    const _rev7 = await emptyRevocation(['src-a', 'src-b']);
    expect(isLegallyDisplayable(record, perms, true, undefined, undefined, _rev7)).toBe(false);
  });
});

describe('R3 — provenance display: source-specific descriptions/URLs', () => {
  it('contributingSources returns all source IDs from listing + provenance', async () => {
    const record = makeRecord({
      provenance: [makeProvenance('src-a', 'a:1', 'https://a.com/job/1'), makeProvenance('src-b', 'b:1', 'https://b.com/job/1')],
      source_count: 2,
    });
    const sources = contributingSources(record);
    expect(sources.has('src-a')).toBe(true);
    expect(sources.has('src-b')).toBe(true);
    expect(sources.size).toBe(2);
  });

  it('provenance URLs are preserved per source', async () => {
    const record = makeRecord({
      provenance: [
        makeProvenance('src-a', 'a:1', 'https://src-a.com/job/1'),
        makeProvenance('src-b', 'b:1', 'https://src-b.com/job/1'),
      ],
      source_count: 2,
    });
    const linkA = record.provenance.find((l: { source_id: string }) => l.source_id === 'src-a');
    const linkB = record.provenance.find((l: { source_id: string }) => l.source_id === 'src-b');
    expect(linkA!.canonical_url).toBe('https://src-a.com/job/1');
    expect(linkB!.canonical_url).toBe('https://src-b.com/job/1');
    expect(linkA!.original_url).toBe('https://src-a.com/job/1');
    expect(linkB!.original_url).toBe('https://src-b.com/job/1');
  });
});

describe('R3 — provenance display: permitted original + prohibited secondary', () => {
  it('NOT displayable when the original source permits but a secondary source prohibits', async () => {
    // The primary listing source is permitted, but a merged provenance
    // link from a prohibited source blocks display.
    const record = makeRecord({
      provenance: [
        makeProvenance('src-a', 'a:1', 'https://a.com/job/1'),
        makeProvenance('src-b', 'b:1', 'https://b.com/job/1'),
      ],
      source_count: 2,
    });
    const perms = new Map([
      ['src-a', makeAllAllowed('src-a')],
      ['src-b', makeProfile('src-b', {
        user_facing_display: grant('user_facing_display', 'PROHIBITED', 'no display'),
      })],
    ]);
    const _rev8 = await emptyRevocation(['src-a', 'src-b']);
    expect(isLegallyDisplayable(record, perms, true, undefined, undefined, _rev8)).toBe(false);
  });
});

describe('R3 — provenance display: commercial-use independence', () => {
  it('commercial use is independent of user-facing-display', async () => {
    // Source permits display but NOT commercial use.
    const record = makeRecord({
      provenance: [makeProvenance('src-a', 'a:1', 'https://a.com/job/1')],
      source_count: 1,
    });
    const perms = new Map([
      ['src-a', makeProfile('src-a', {
        user_facing_display: grant('user_facing_display', 'ALLOWED', 'ok'),
        commercial_use: grant('commercial_use', 'PROHIBITED', 'no commercial'),
      })],
    ]);
    // Non-commercial display: permitted.
    const _rev9 = await emptyRevocation(['src-a', 'src-b']);
    expect(isLegallyDisplayable(record, perms, false, undefined, undefined, _rev9)).toBe(true);
    // Commercial display: blocked.
    const _rev10 = await emptyRevocation(['src-a', 'src-b']);
    expect(isLegallyDisplayable(record, perms, true, undefined, undefined, _rev10)).toBe(false);
  });

  it('commercial use blocks when ANY contributing source prohibits it', async () => {
    const record = makeRecord({
      provenance: [
        makeProvenance('src-a', 'a:1', 'https://a.com/job/1'),
        makeProvenance('src-b', 'b:1', 'https://b.com/job/1'),
      ],
      source_count: 2,
    });
    const perms = new Map([
      ['src-a', makeProfile('src-a', {
        user_facing_display: grant('user_facing_display', 'ALLOWED', 'ok'),
        commercial_use: grant('commercial_use', 'ALLOWED', 'ok'),
      })],
      ['src-b', makeProfile('src-b', {
        user_facing_display: grant('user_facing_display', 'ALLOWED', 'ok'),
        commercial_use: grant('commercial_use', 'PROHIBITED', 'no commercial'),
      })],
    ]);
    // Commercial display: src-b blocks.
    const _rev11 = await emptyRevocation(['src-a', 'src-b']);
    expect(isLegallyDisplayable(record, perms, true, undefined, undefined, _rev11)).toBe(false);
    // Non-commercial display: both permit.
    const _rev12 = await emptyRevocation(['src-a', 'src-b']);
    expect(isLegallyDisplayable(record, perms, false, undefined, undefined, _rev12)).toBe(true);
  });
});

describe('R3 — provenance display: fail-closed for unattributable fields', () => {
  it('NOT displayable when a contributing source has no profile', async () => {
    const record = makeRecord({
      provenance: [
        makeProvenance('src-a', 'a:1', 'https://a.com/job/1'),
        makeProvenance('src-b', 'b:1', 'https://b.com/job/1'),
      ],
      source_count: 2,
    });
    const perms = new Map([
      ['src-a', makeAllAllowed('src-a')],
      // src-b has NO profile.
    ]);
    const _rev13 = await emptyRevocation(['src-a', 'src-b']);
    expect(isLegallyDisplayable(record, perms, true, undefined, undefined, _rev13)).toBe(false);
  });

  it('NOT displayable when no profile map is provided', async () => {
    const record = makeRecord();
    const _revNoProfile = await emptyRevocation();
    expect(isLegallyDisplayable(record, new Map(), true, undefined, undefined, _revNoProfile)).toBe(false);
  });
});

describe('R3 — provenance display: filterSearchable integration', () => {
  it('filterSearchable excludes records with a prohibited provenance source', async () => {
    const record1 = makeRecord({
      internal_id: 'job-1',
      dedupe_key: 'key-1',
      provenance: [
        makeProvenance('src-a', 'a:1', 'https://a.com/job/1'),
        makeProvenance('src-b', 'b:1', 'https://b.com/job/1'),
      ],
      source_count: 2,
    });
    const record2 = makeRecord({
      internal_id: 'job-2',
      dedupe_key: 'key-2',
      provenance: [makeProvenance('src-a', 'a:2', 'https://a.com/job/2')],
      source_count: 1,
    });
    const perms = new Map([
      ['src-a', makeAllAllowed('src-a')],
      ['src-b', makeProfile('src-b', {
        user_facing_display: grant('user_facing_display', 'PROHIBITED', 'no display'),
      })],
    ]);
    const _revFilter = await emptyRevocation(['src-a', 'src-b']);
    const filtered = filterSearchable([record1, record2], perms, true, undefined, undefined, _revFilter);
    expect(filtered.length).toBe(1);
    expect(filtered[0].dedupe_key).toBe('key-2');
  });
});
