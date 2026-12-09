/**
 * Mission015 Round 2 — Search-readiness permission enforcement tests.
 *
 * Tests for the permission checks wired into the search/display boundary:
 *   - user_facing_display blocks display when UNKNOWN/PROHIBITED.
 *   - commercial_use blocks display for paying customers when UNKNOWN/PROHIBITED.
 *   - deep_linking, application_facilitation, ai_processing, derived_data,
 *     redistribution checks are independent of each other.
 *   - Fail-closed on missing profile.
 */

import { describe, it, expect } from 'vitest';
import {
  isLegallyDisplayable,
  filterSearchable,
  canDeepLink,
  canFacilitateApplication,
  canAiProcess,
  canDeriveData,
  canRedistribute,
} from '../src/lib/jobs/mission15/search-readiness';
import {
  buildProfile,
  grant,
  ALL_PERMISSION_DIMENSIONS,
  type PermissionDimension,
  type PermissionGrant,
} from '../src/lib/jobs/mission15/permissions';
import type { CanonicalJobRecord } from '../src/lib/jobs/mission15/job-model';
import type { PermissionProfile } from '../src/lib/jobs/mission15/permissions';
import { createRevocationState,
  loadTrustedRevocation,
  type TrustedRevocationSnapshot,} from '../src/lib/jobs/mission15/guardrails';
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
    dedupe_key: 'key',
    listing: {
      internal_id: null, source_id: 'src-a', source_job_id: 'board:1',
      canonical_url: 'https://example.com/job/1', original_url: 'https://example.com/job/1',
      employer_name: 'Example Co', employer_id: null, first_discovered_at: '2026-11-21T00:00:00.000Z',
      title_original: 'Senior Engineer', title_normalized: 'senior engineer', occupation: null,
      seniority: 'senior', department: null,
      location: { country: 'DE', region: null, city: 'Berlin', postal_code: null, remote_eligible: false, remote_geography: null, workplace: 'on_site', original: 'Berlin' },
      employment_type: 'full_time', contract_duration: null, working_hours: null,
      compensation: { min: null, max: null, currency: null, period: 'unknown', frequency: null },
      benefits: null, skills: [], required_experience: null, education: null, certifications: [],
      licenses: [], languages: [], other_requirements: null, preferred_qualifications: null,
      description_original: 'desc', description_clean: 'desc',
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

function makeProfile(overrides: Partial<Record<PermissionDimension, { status: 'ALLOWED' | 'CONDITIONAL' | 'PROHIBITED' | 'UNKNOWN'; conditions?: string[]; reason?: string }>> = {}): PermissionProfile {
  const grants: Record<PermissionDimension, PermissionGrant> = {} as Record<PermissionDimension, PermissionGrant>;
  for (const dim of ALL_PERMISSION_DIMENSIONS) {
    const ov = overrides[dim];
    grants[dim] = grant(dim, ov?.status ?? 'ALLOWED', ov?.reason ?? 'ok', {
      conditions: ov?.conditions ?? [],
    });
  }
  return { providerId: 'src-a', grants } as PermissionProfile;
}

function makeMap(profiles: PermissionProfile[]): Map<string, PermissionProfile> {
  return new Map(profiles.map((p) => [p.providerId, p]));
}

describe('mission15 search-permissions — user_facing_display', () => {
  it('blocks display when user_facing_display is PROHIBITED', async () => {
    const profile = makeProfile({ user_facing_display: { status: 'PROHIBITED', reason: 'no' } });
    const map = makeMap([profile]);
    expect(isLegallyDisplayable(makeRecord(), map, true, undefined, undefined, await emptyRevocation(['src-a']))).toBe(false);
  });

  it('blocks display when user_facing_display is UNKNOWN', async () => {
    const profile = makeProfile({ user_facing_display: { status: 'UNKNOWN', reason: 'unknown' } });
    const map = makeMap([profile]);
    expect(isLegallyDisplayable(makeRecord(), map, true, undefined, undefined, await emptyRevocation(['src-a']))).toBe(false);
  });

  it('permits display when user_facing_display is ALLOWED', async () => {
    const profile = makeProfile({ user_facing_display: { status: 'ALLOWED' } });
    const map = makeMap([profile]);
    expect(isLegallyDisplayable(makeRecord(), map, true, undefined, undefined, await emptyRevocation(['src-a']))).toBe(true);
  });

  it('fails closed when profile is missing', async () => {
    const map = new Map<string, PermissionProfile>();
    expect(isLegallyDisplayable(makeRecord(), map, true, undefined, undefined, await emptyRevocation(['src-a']))).toBe(false);
  });
});

describe('mission15 search-permissions — commercial_use for paying customers', () => {
  it('blocks commercial display when commercial_use is PROHIBITED', async () => {
    const profile = makeProfile({ commercial_use: { status: 'PROHIBITED', reason: 'no' } });
    const map = makeMap([profile]);
    expect(isLegallyDisplayable(makeRecord(), map, true, undefined, undefined, await emptyRevocation(['src-a']))).toBe(false);
  });

  it('blocks commercial display when commercial_use is UNKNOWN', async () => {
    const profile = makeProfile({ commercial_use: { status: 'UNKNOWN', reason: 'unknown' } });
    const map = makeMap([profile]);
    expect(isLegallyDisplayable(makeRecord(), map, true, undefined, undefined, await emptyRevocation(['src-a']))).toBe(false);
  });

  it('permits commercial display when commercial_use is ALLOWED', async () => {
    const profile = makeProfile({ commercial_use: { status: 'ALLOWED' } });
    const map = makeMap([profile]);
    expect(isLegallyDisplayable(makeRecord(), map, true, undefined, undefined, await emptyRevocation(['src-a']))).toBe(true);
  });

  it('non-commercial display does NOT check commercial_use', async () => {
    const profile = makeProfile({ commercial_use: { status: 'PROHIBITED', reason: 'no' } });
    const map = makeMap([profile]);
    // Without commercialUse flag, commercial_use is not checked.
    expect(isLegallyDisplayable(makeRecord(), map, false, undefined, undefined, await emptyRevocation(['src-a']))).toBe(true);
  });

  it('commercial display requires BOTH user_facing_display AND commercial_use', async () => {
    const profile = makeProfile({
      user_facing_display: { status: 'ALLOWED' },
      commercial_use: { status: 'PROHIBITED', reason: 'no' },
    });
    const map = makeMap([profile]);
    expect(isLegallyDisplayable(makeRecord(), map, true, undefined, undefined, await emptyRevocation(['src-a']))).toBe(false);
  });

  it('filterSearchable excludes records for commercial use when commercial_use is blocked', async () => {
    const profile = makeProfile({ commercial_use: { status: 'PROHIBITED', reason: 'no' } });
    const map = makeMap([profile]);
    const records = [makeRecord()];
    const filtered = filterSearchable(records, map, true, undefined, undefined, await emptyRevocation(['src-a']));
    expect(filtered.length).toBe(0);
  });

  it('filterSearchable includes records for commercial use when commercial_use is allowed', async () => {
    const profile = makeProfile({ commercial_use: { status: 'ALLOWED' } });
    const map = makeMap([profile]);
    const records = [makeRecord()];
    const filtered = filterSearchable(records, map, true, undefined, undefined, await emptyRevocation(['src-a']));
    expect(filtered.length).toBe(1);
  });
});

describe('mission15 search-permissions — deep_linking independence', () => {
  it('canDeepLink returns false when deep_linking is PROHIBITED', async () => {
    const profile = makeProfile({ deep_linking: { status: 'PROHIBITED', reason: 'no' } });
    const map = makeMap([profile]);
    expect(canDeepLink(makeRecord(), map)).toBe(false);
  });

  it('canDeepLink returns true when deep_linking is ALLOWED, even if application_facilitation is PROHIBITED', async () => {
    const profile = makeProfile({
      deep_linking: { status: 'ALLOWED' },
      application_facilitation: { status: 'PROHIBITED', reason: 'no' },
    });
    const map = makeMap([profile]);
    expect(canDeepLink(makeRecord(), map)).toBe(true);
  });

  it('canDeepLink returns false when deep_linking is UNKNOWN', async () => {
    const profile = makeProfile({ deep_linking: { status: 'UNKNOWN', reason: 'unknown' } });
    const map = makeMap([profile]);
    expect(canDeepLink(makeRecord(), map)).toBe(false);
  });

  it('canDeepLink fails closed when profile is missing', async () => {
    const map = new Map<string, PermissionProfile>();
    expect(canDeepLink(makeRecord(), map)).toBe(false);
  });
});

describe('mission15 search-permissions — application_facilitation independence', () => {
  it('canFacilitateApplication returns false when application_facilitation is PROHIBITED', async () => {
    const profile = makeProfile({ application_facilitation: { status: 'PROHIBITED', reason: 'no' } });
    const map = makeMap([profile]);
    expect(canFacilitateApplication(makeRecord(), map)).toBe(false);
  });

  it('canFacilitateApplication returns true when ALLOWED, even if deep_linking is PROHIBITED', async () => {
    const profile = makeProfile({
      deep_linking: { status: 'PROHIBITED', reason: 'no' },
      application_facilitation: { status: 'ALLOWED' },
    });
    const map = makeMap([profile]);
    expect(canFacilitateApplication(makeRecord(), map)).toBe(true);
  });

  it('canFacilitateApplication returns false when UNKNOWN', async () => {
    const profile = makeProfile({ application_facilitation: { status: 'UNKNOWN', reason: 'unknown' } });
    const map = makeMap([profile]);
    expect(canFacilitateApplication(makeRecord(), map)).toBe(false);
  });
});

describe('mission15 search-permissions — AI and derived data independence', () => {
  it('canAiProcess returns false when ai_processing is PROHIBITED', async () => {
    const profile = makeProfile({ ai_processing: { status: 'PROHIBITED', reason: 'no' } });
    const map = makeMap([profile]);
    expect(canAiProcess(makeRecord(), map)).toBe(false);
  });

  it('canAiProcess returns true when ALLOWED, even if derived_data is PROHIBITED', async () => {
    const profile = makeProfile({
      ai_processing: { status: 'ALLOWED' },
      derived_data: { status: 'PROHIBITED', reason: 'no' },
    });
    const map = makeMap([profile]);
    expect(canAiProcess(makeRecord(), map)).toBe(true);
  });

  it('canDeriveData returns false when derived_data is PROHIBITED', async () => {
    const profile = makeProfile({ derived_data: { status: 'PROHIBITED', reason: 'no' } });
    const map = makeMap([profile]);
    expect(canDeriveData(makeRecord(), map)).toBe(false);
  });

  it('canDeriveData returns true when ALLOWED, even if ai_processing is PROHIBITED', async () => {
    const profile = makeProfile({
      ai_processing: { status: 'PROHIBITED', reason: 'no' },
      derived_data: { status: 'ALLOWED' },
    });
    const map = makeMap([profile]);
    expect(canDeriveData(makeRecord(), map)).toBe(true);
  });

  it('canAiProcess and canDeriveData fail closed on missing profile', async () => {
    const map = new Map<string, PermissionProfile>();
    expect(canAiProcess(makeRecord(), map)).toBe(false);
    expect(canDeriveData(makeRecord(), map)).toBe(false);
  });
});

describe('mission15 search-permissions — redistribution independence', () => {
  it('canRedistribute returns false when redistribution is PROHIBITED', async () => {
    const profile = makeProfile({ redistribution: { status: 'PROHIBITED', reason: 'no' } });
    const map = makeMap([profile]);
    expect(canRedistribute(makeRecord(), map)).toBe(false);
  });

  it('canRedistribute returns true when ALLOWED', async () => {
    const profile = makeProfile({ redistribution: { status: 'ALLOWED' } });
    const map = makeMap([profile]);
    expect(canRedistribute(makeRecord(), map)).toBe(true);
  });

  it('canRedistribute returns false when UNKNOWN', async () => {
    const profile = makeProfile({ redistribution: { status: 'UNKNOWN', reason: 'unknown' } });
    const map = makeMap([profile]);
    expect(canRedistribute(makeRecord(), map)).toBe(false);
  });

  it('canRedistribute fails closed on missing profile', async () => {
    const map = new Map<string, PermissionProfile>();
    expect(canRedistribute(makeRecord(), map)).toBe(false);
  });
});

describe('mission15 search-permissions — buildProfile integration', () => {
  it('buildProfile creates a valid profile from grant overrides', async () => {
    const profile = buildProfile('test-src', {
      user_facing_display: grant('user_facing_display', 'PROHIBITED', 'no'),
    }, new Date().toISOString());
    expect(profile.grants.user_facing_display.status).toBe('PROHIBITED');
    expect(profile.grants.commercial_use.status).toBe('UNKNOWN'); // defaults to UNKNOWN
  });
});
