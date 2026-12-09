import { describe, it, expect } from 'vitest';
import {
  isSearchable,
  isLegallyDisplayable,
  filterSearchable,
  encodeCursor,
  decodeCursor,
  searchRecords,
  SearchReadinessBoundary,
  EXCLUDED_FROM_SEARCH,
  SEARCH_FIELDS,
  type SearchQuery,
} from '../src/lib/jobs/mission15/search-readiness';
import { InMemoryJobRepository } from '../src/lib/jobs/mission15/persistence-boundary';
import { buildProfile, grant } from '../src/lib/jobs/mission15/permissions';
import type { CanonicalJobRecord, PermissionProfile } from '../src/lib/jobs/mission15';
import { createRevocationState,
  loadTrustedRevocation,
  type TrustedRevocationSnapshot,} from '../src/lib/jobs/mission15/guardrails';
import type { JobLifecycleStatus } from '../src/lib/jobs/mission15/job-model';
import type { RevocationState } from '../src/lib/jobs/mission15/guardrails';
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

function makeRecord(overrides: Partial<CanonicalJobRecord> = {}): CanonicalJobRecord {
  return {
    internal_id: 'job-1',
    dedupe_key: 'example-co|senior engineer|de-berlin',
    listing: {
      internal_id: null, source_id: 'src-a', source_job_id: 'board:1',
      canonical_url: 'https://example.com/job/1', original_url: 'https://example.com/job/1',
      employer_name: 'Example Co', employer_id: null, first_discovered_at: '2026-11-21T00:00:00.000Z',
      title_original: 'Senior Engineer', title_normalized: 'senior engineer', occupation: null,
      seniority: 'senior', department: null,
      location: { country: 'DE', region: null, city: 'Berlin', postal_code: null, remote_eligible: false, remote_geography: null, workplace: 'on_site', original: 'Berlin' },
      employment_type: 'full_time', contract_duration: null, working_hours: null,
      compensation: { min: 50000, max: 80000, currency: 'EUR', period: 'year', frequency: null },
      benefits: null, skills: ['typescript', 'node'], required_experience: null, education: null,
      certifications: [], licenses: [], languages: [{ name: 'en', proficiency: 'required', original: 'English' }],
      other_requirements: null, preferred_qualifications: null,
      description_original: 'Build pipelines.', description_clean: 'Build pipelines.',
      posted_at: '2026-11-21T00:00:00.000Z', discovered_at: '2026-11-21T00:00:00.000Z',
      last_fetched_at: null, last_verified_at: null, last_changed_at: null, next_verification_at: null,
      source_confidence: 1, source_updated_at: null, source_language: null, source_meta: {},
    },
    status: 'ACTIVE',
    transitions: [],
    last_transition_at: null,
    provenance: [],
    source_count: 1,
    expires_at_presence: 'unknown',
    compensation_presence: 'present',
    description_presence: 'present',
    quality_score: 0.9,
    completeness: {},
    first_discovered_at: '2026-11-21T00:00:00.000Z',
    last_fetched_at: null,
    last_verified_at: null,
    last_changed_at: null,
    next_verification_at: null,
    ...overrides,
  };
}

describe('search-readiness — field coverage', () => {
  it('defines all required search fields', async () => {
    expect(SEARCH_FIELDS).toContain('title');
    expect(SEARCH_FIELDS).toContain('employer');
    expect(SEARCH_FIELDS).toContain('location');
    expect(SEARCH_FIELDS).toContain('country');
    expect(SEARCH_FIELDS).toContain('remote');
    expect(SEARCH_FIELDS).toContain('employment');
    expect(SEARCH_FIELDS).toContain('seniority');
    expect(SEARCH_FIELDS).toContain('salary');
    expect(SEARCH_FIELDS).toContain('skills');
    expect(SEARCH_FIELDS).toContain('languages');
    expect(SEARCH_FIELDS).toContain('qualifications');
    expect(SEARCH_FIELDS).toContain('licenses');
    expect(SEARCH_FIELDS).toContain('freshness');
    expect(SEARCH_FIELDS).toContain('active');
  });
});

describe('search-readiness — eligibility', () => {
  it('isSearchable returns true for live statuses', async () => {
    for (const s of ['ACTIVE', 'UPDATED', 'UNCHANGED', 'REINSTATED', 'DISCOVERED'] as JobLifecycleStatus[]) {
      expect(isSearchable(makeRecord({ status: s }))).toBe(true);
    }
  });

  it('isSearchable returns false for non-live statuses', async () => {
    for (const s of ['EXPIRED', 'REMOVED', 'REJECTED_INVALID'] as JobLifecycleStatus[]) {
      expect(isSearchable(makeRecord({ status: s }))).toBe(false);
    }
  });

  it('EXCLUDED_FROM_SEARCH contains the non-live statuses', async () => {
    expect(EXCLUDED_FROM_SEARCH.has('EXPIRED')).toBe(true);
    expect(EXCLUDED_FROM_SEARCH.has('REMOVED')).toBe(true);
    expect(EXCLUDED_FROM_SEARCH.has('REJECTED_INVALID')).toBe(true);
    expect(EXCLUDED_FROM_SEARCH.has('ACTIVE')).toBe(false);
  });

  it('isLegallyDisplayable fails closed when no profile is available', async () => {
    const record = makeRecord();
    expect(isLegallyDisplayable(record, new Map(), true, undefined, undefined, await emptyRevocation())).toBe(false);
  });

  it('isLegallyDisplayable blocks when user_facing_display is UNKNOWN', async () => {
    const profile = buildProfile('src-a', {}, '2026-11-21T00:00:00.000Z');
    // user_facing_display defaults to UNKNOWN → blocked.
    expect(isLegallyDisplayable(makeRecord(), new Map([['src-a', profile]]), true, undefined, undefined, await emptyRevocation(['src-a']))).toBe(false);
  });

  it('isLegallyDisplayable allows when user_facing_display is ALLOWED (non-commercial)', async () => {
    const profile = buildProfile('src-a', {
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
    }, '2026-11-21T00:00:00.000Z');
    // Non-commercial path must be explicit (Round 4: commercial_use defaults to true).
    expect(isLegallyDisplayable(makeRecord(), new Map([['src-a', profile]]), false, undefined, undefined, await emptyRevocation(['src-a']))).toBe(true);
  });

  it('isLegallyDisplayable blocks when only user_facing_display is ALLOWED but commercial_use is missing (default commercial)', async () => {
    const profile = buildProfile('src-a', {
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
    }, '2026-11-21T00:00:00.000Z');
    // Default isCommercialUse=true → blocked because no commercial_use grant.
    expect(isLegallyDisplayable(makeRecord(), new Map([['src-a', profile]]), true, undefined, undefined, await emptyRevocation(['src-a']))).toBe(false);
  });

  it('isLegallyDisplayable allows when both user_facing_display AND commercial_use are ALLOWED', async () => {
    const profile = buildProfile('src-a', {
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    }, '2026-11-21T00:00:00.000Z');
    expect(isLegallyDisplayable(makeRecord(), new Map([['src-a', profile]]), true, undefined, undefined, await emptyRevocation(['src-a']))).toBe(true);
  });
});

describe('search-readiness — filterSearchable', () => {
  it('filters out non-live and legally-blocked records', async () => {
    const allowedProfile = buildProfile('src-a', {
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    }, '2026-11-21T00:00:00.000Z');
    const blockedProfile = buildProfile('src-b', {}, '2026-11-21T00:00:00.000Z');
    const perms = new Map<string, PermissionProfile>([
      ['src-a', allowedProfile],
      ['src-b', blockedProfile],
    ]);
    const records = [
      makeRecord({ status: 'ACTIVE', listing: { ...makeRecord().listing, source_id: 'src-a' } }),
      makeRecord({ status: 'EXPIRED', listing: { ...makeRecord().listing, source_id: 'src-a' } }),
      makeRecord({ status: 'ACTIVE', listing: { ...makeRecord().listing, source_id: 'src-b' } }),
    ];
    const filtered = filterSearchable(records, perms, true, undefined, undefined, await emptyRevocation(['src-a', 'src-b']));
    expect(filtered).toHaveLength(1);
    expect(filtered[0].listing.source_id).toBe('src-a');
  });
});

describe('search-readiness — cursor encoding', () => {
  it('encodes and decodes a cursor round-trip', async () => {
    const cursor = encodeCursor('posted_at', '2026-11-21T00:00:00.000Z', 'key-1');
    const decoded = decodeCursor(cursor);
    expect(decoded).toEqual({
      sortField: 'posted_at',
      sortValue: '2026-11-21T00:00:00.000Z',
      dedupeKey: 'key-1',
    });
  });

  it('returns null for invalid cursor (fail closed)', () => {
    expect(decodeCursor('not-valid-base64!!!')).toBeNull();
    expect(decodeCursor('')).toBeNull();
  });
});

describe('search-readiness — searchRecords', () => {
  function setup() {
    const allowedProfile = buildProfile('src-a', {
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    }, '2026-11-21T00:00:00.000Z');
    const perms = new Map<string, PermissionProfile>([['src-a', allowedProfile]]);
    const records = [
      makeRecord({ dedupe_key: 'a', status: 'ACTIVE', listing: { ...makeRecord().listing, title_normalized: 'senior engineer', posted_at: '2026-11-21T00:00:00.000Z' } }),
      makeRecord({ dedupe_key: 'b', status: 'ACTIVE', listing: { ...makeRecord().listing, title_normalized: 'data analyst', posted_at: '2026-11-20T00:00:00.000Z' } }),
      makeRecord({ dedupe_key: 'c', status: 'EXPIRED', listing: { ...makeRecord().listing, title_normalized: 'manager' } }),
    ];
    return { perms, records };
  }

  it('excludes expired/removed/invalid records', async () => {
    const { perms, records } = setup();
    const query: SearchQuery = {
      q: '', filters: {}, sort: { field: 'posted_at', direction: 'desc' },
      cursor: null, pageSize: 10,
    };
    const result = searchRecords(records, query, perms, true, undefined, undefined, await emptyRevocation(['src-a']));
    expect(result.results.length).toBe(2); // expired excluded
    expect(result.results.every((r) => r.status === 'ACTIVE')).toBe(true);
  });

  it('filters by country', async () => {
    const { perms, records } = setup();
    const query: SearchQuery = {
      q: '', filters: { country: 'DE' }, sort: { field: 'posted_at', direction: 'desc' },
      cursor: null, pageSize: 10,
    };
    const result = searchRecords(records, query, perms, true, undefined, undefined, await emptyRevocation(['src-a']));
    expect(result.results.length).toBe(2);
  });

  it('filters by skills', async () => {
    const { perms, records } = setup();
    const query: SearchQuery = {
      q: '', filters: { skills: 'typescript' }, sort: { field: 'posted_at', direction: 'desc' },
      cursor: null, pageSize: 10,
    };
    const result = searchRecords(records, query, perms, true, undefined, undefined, await emptyRevocation(['src-a']));
    expect(result.results.length).toBe(2);
  });

  it('free-text search matches title', async () => {
    const { perms, records } = setup();
    const query: SearchQuery = {
      q: 'analyst', filters: {}, sort: { field: 'posted_at', direction: 'desc' },
      cursor: null, pageSize: 10,
    };
    const result = searchRecords(records, query, perms, true, undefined, undefined, await emptyRevocation(['src-a']));
    expect(result.results.length).toBe(1);
    expect(result.results[0].dedupe_key).toBe('b');
  });

  it('keyset pagination returns next cursor and hasMore', async () => {
    const { perms, records } = setup();
    const query: SearchQuery = {
      q: '', filters: {}, sort: { field: 'posted_at', direction: 'desc' },
      cursor: null, pageSize: 1,
    };
    const page1 = searchRecords(records, query, perms, true, undefined, undefined, await emptyRevocation(['src-a']));
    expect(page1.results).toHaveLength(1);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).not.toBeNull();

    const page2 = searchRecords(records, { ...query, cursor: page1.nextCursor }, perms, true, undefined, undefined, await emptyRevocation(['src-a']));
    expect(page2.results).toHaveLength(1);
    expect(page2.results[0].dedupe_key).not.toBe(page1.results[0].dedupe_key);
  });

  it('fails closed on invalid cursor (no results)', async () => {
    const { perms, records } = setup();
    const query: SearchQuery = {
      q: '', filters: {}, sort: { field: 'posted_at', direction: 'desc' },
      cursor: 'invalid!!!', pageSize: 10,
    };
    const result = searchRecords(records, query, perms, true, undefined, undefined, await emptyRevocation(['src-a']));
    expect(result.results).toHaveLength(0);
  });
});

describe('search-readiness — SearchReadinessBoundary', () => {
  it('searches through the repository boundary', async () => {
    const allowedProfile = buildProfile('src-a', {
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    }, '2026-11-21T00:00:00.000Z');
    const perms = new Map<string, PermissionProfile>([['src-a', allowedProfile]]);
    const repo = new InMemoryJobRepository();
    await repo.upsertJob(makeRecord({ status: 'ACTIVE' }));
    await repo.upsertJob(makeRecord({ internal_id: null, dedupe_key: 'b', status: 'EXPIRED' }));

    const boundary = new SearchReadinessBoundary(repo, perms, true, undefined, await emptyRevocation(['src-a']));
    const query: SearchQuery = {
      q: '', filters: {}, sort: { field: 'posted_at', direction: 'desc' },
      cursor: null, pageSize: 10,
    };
    const result = await boundary.search(query);
    expect(result.results.length).toBe(1); // expired excluded
    expect(result.results[0].status).toBe('ACTIVE');
  });
});
