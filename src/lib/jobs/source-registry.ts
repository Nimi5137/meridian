/**
 * Mission012 — operator-managed source registry.
 *
 * Provides the registration, validation, and scheduling layer that connects
 * source adapters to the durable ingestion flow. It supports large numbers of
 * employer boards without a code change per board: a board is onboarded by
 * registering a `SourceRegistration` (adapter id + board + company + schedule),
 * not by writing new code.
 *
 * The registry preserves board identity, company identity, source provenance,
 * and access method, and keeps per-source schedules and rate limits. It is the
 * operator-facing mechanism; the durable queue (`job_boards` /
 * `ingestion_tasks`) is the execution substrate that actually runs the
 * schedule. The registry never bypasses authentication, CAPTCHAs, paywalls,
 * robots restrictions, or anti-bot controls.
 */

import type { SourceKind } from './sources';
import type { FeedMapping } from './sources';

export interface SourceSchedule {
  /** Refresh interval in minutes. */
  intervalMinutes: number;
  /** Whether the source is enabled for ingestion. */
  enabled: boolean;
}

export interface SourceRateLimits {
  /** Max requests per minute for this source. */
  requestsPerMinute?: number;
}

export interface SourceRegistration {
  /** Unique source id (e.g. "greenhouse:acme" or "feed:jobs-board"). */
  id: string;
  kind: SourceKind;
  /** Adapter id from the sources registry (e.g. "greenhouse", a feed id). */
  adapterId: string;
  /** Board identifier (the ATS board key, or a feed board label). */
  board: string;
  /** Company / employer identity. */
  company: string;
  /** Human-readable access method, for provenance and observability. */
  accessMethod: string;
  /** Whether this source requires credentials/authorization. */
  requiresAuthorization: boolean;
  schedule: SourceSchedule;
  rateLimits?: SourceRateLimits;
  /** Field mapping, required for public_feed sources. */
  mapping?: FeedMapping;
  /** Feed URL, required for public_feed sources. */
  url?: string;
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

const ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_:-]{0,120}$/;
const BOARD_RE = /^[a-zA-Z0-9_-]{1,100}$/;

/**
 * Validate a source registration. Enforces identity, schedule, and
 * kind-specific requirements (feeds need a URL and mapping; ATS sources need a
 * board/company). This is the onboarding gate.
 */
export function validateSource(reg: SourceRegistration): ValidationResult {
  const errors: string[] = [];
  if (!ID_RE.test(reg.id)) errors.push(`Invalid source id: ${reg.id}`);
  if (!BOARD_RE.test(reg.board)) errors.push(`Invalid board: ${reg.board}`);
  if (!reg.company || !reg.company.trim()) errors.push('Company is required');
  if (reg.company.length > 200) errors.push('Company is too long');
  if (!reg.adapterId) errors.push('Adapter id is required');
  if (!reg.accessMethod) errors.push('Access method is required');

  if (!Number.isFinite(reg.schedule.intervalMinutes) || reg.schedule.intervalMinutes <= 0) {
    errors.push('Schedule interval must be a positive number of minutes');
  }
  if (reg.rateLimits?.requestsPerMinute !== undefined) {
    if (!Number.isFinite(reg.rateLimits.requestsPerMinute) || reg.rateLimits.requestsPerMinute <= 0) {
      errors.push('Rate limit must be a positive number');
    }
  }

  if (reg.kind === 'public_feed') {
    if (!reg.url) errors.push('Public feed requires a url');
    else if (!/^https:\/\//i.test(reg.url)) errors.push('Public feed url must use HTTPS');
    if (!reg.mapping || !reg.mapping.itemsPath || !reg.mapping.fieldMap) {
      errors.push('Public feed requires a field mapping');
    }
  }
  if (reg.kind === 'not_implemented') {
    errors.push(`Source ${reg.id} is not implemented; it cannot be enabled for ingestion`);
  }
  // `official_api` sources (global pilot adapters) carry their own endpoint
  // and authentication inside the adapter; they need no feed url/mapping.
  // They must still satisfy the base identity/schedule requirements above.
  return { ok: errors.length === 0, errors };
}

/**
 * Mission012 Phase 3 — default registrations for the three global pilot
 * sources. All three are REGISTERED but DISABLED BY DEFAULT: an operator must
 * explicitly set `schedule.enabled = true` (and supply credentials where
 * required) before any fetch runs. Nothing starts live crawling on application
 * startup.
 */
export function globalPilotRegistrations(): SourceRegistration[] {
  return [
    {
      id: 'jobtech:sweden',
      kind: 'official_api',
      adapterId: 'jobtech',
      board: 'sweden',
      company: 'Swedish Public Employment Service (Arbetsförmedlingen)',
      accessMethod: 'JobTech JobSearch public API (jobsearch.api.jobtechdev.se, CC0 dataset)',
      requiresAuthorization: false,
      schedule: { intervalMinutes: 60, enabled: false },
      rateLimits: { requestsPerMinute: 30 },
    },
    {
      id: 'usajobs:united-states',
      kind: 'official_api',
      adapterId: 'usajobs',
      board: 'united-states',
      company: 'U.S. Office of Personnel Management (USAJOBS)',
      accessMethod: 'USAJOBS Search API (data.usajobs.gov, API key + contact email)',
      requiresAuthorization: true,
      schedule: { intervalMinutes: 60, enabled: false },
      rateLimits: { requestsPerMinute: 30 },
    },
    {
      id: 'nav:norway',
      kind: 'official_api',
      adapterId: 'nav',
      board: 'norway',
      company: 'Norwegian Labour and Welfare Administration (NAV)',
      accessMethod: 'NAV Job Vacancy Feed (pam-stilling-feed.nav.no, Bearer token; registration required)',
      requiresAuthorization: true,
      schedule: { intervalMinutes: 60, enabled: false },
      rateLimits: { requestsPerMinute: 30 },
    },
  ];
}


/**
 * Global provider plan used by the production worker when no custom
 * MISSION12_SOURCES_JSON is supplied. The list is deliberately credential-
 * and licence-aware: only the CC0 JobTech source is enabled without further
 * operator input. Other adapters are registered only when credentials and
 * the relevant permission/approval flag are present.
 *
 * Aggregator boards use "cc__query" identifiers. This makes coverage
 * expandable by adding country/query registrations without a new ingestion
 * pipeline or database table per provider.
 */
export function globalProviderRegistrations(
  env: Record<string, string | undefined> = globalThis.process?.env ?? {},
): SourceRegistration[] {
  const adzunaReady = !!(
    env.ADZUNA_APP_ID &&
    env.ADZUNA_APP_KEY &&
    env.ADZUNA_COMMERCIAL_LICENSE_APPROVED?.toLowerCase() === 'true'
  );
  const joobleLicensed = env.JOOBLE_COMMERCIAL_LICENSE_APPROVED?.toLowerCase() === 'true';
  const usajobsReady = !!(env.USAJOBS_API_KEY && env.USAJOBS_USER_AGENT);
  const remoteOkApproved = env.REMOTEOK_AGGREGATOR_APPROVED?.toLowerCase() === 'true';
  const arbeitnowApproved = env.ARBEITNOW_API_REUSE_APPROVED?.toLowerCase() === 'true';
  const navReady = !!(env.NAV_FEED_TOKEN && env.NAV_TERMS_ACCEPTED?.toLowerCase() === 'true');
  const theirStackReady = !!(
    env.THEIRSTACK_API_KEY?.trim() &&
    env.THEIRSTACK_COMMERCIAL_LICENSE_APPROVED?.toLowerCase() === 'true'
  );
  // This is a hard commercial gate, not a statement that permission exists.
  // Set both flags only after Coresignal provides written approval that
  // specifically allows Meridian to display these job records online.
  const coresignalReady = !!(
    env.CORESIGNAL_API_KEY?.trim() &&
    env.CORESIGNAL_COMMERCIAL_REUSE_APPROVED?.toLowerCase() === 'true' &&
    env.CORESIGNAL_TERMS_ACCEPTED?.toLowerCase() === 'true'
  );
  // Headcount Labs permits commercial use under ODbL 1.0, but public use
  // carries attribution and database share-alike obligations. Keep it dormant
  // until the operator explicitly accepts those obligations.
  const headcountReady = !!(
    env.HEADCOUNTLABS_API_KEY?.trim() &&
    env.HEADCOUNTLABS_ODBL_ACCEPTED?.toLowerCase() === 'true' &&
    env.HEADCOUNTLABS_EMPLOYER_NAME_RIGHTS_APPROVED?.toLowerCase() === 'true'
  );

  const registrations: SourceRegistration[] = [
    {
      id: 'jobtech:sweden:all',
      kind: 'official_api',
      adapterId: 'jobtech',
      board: 'all',
      company: 'Swedish Public Employment Service',
      accessMethod: 'JobTech JobSearch API (public CC0 dataset)',
      requiresAuthorization: false,
      // Independent public source: it can run alongside any other approved provider.
      schedule: { intervalMinutes: 60, enabled: true },
      rateLimits: { requestsPerMinute: 20 },
    },
  ];

  // Register one daily bounded incremental page. It stays dormant until
  // credentials AND written online-display permission are explicitly approved.
  // At most one search + 50 collect requests per scheduled pass; any next-page
  // cursor requires a future durable cursor migration and separate rollout.
  registrations.push({
    id: 'coresignal:daily',
    kind: 'aggregator_api',
    adapterId: 'coresignal',
    board: 'all',
    company: 'Coresignal',
    accessMethod: 'Coresignal Multi-source Jobs API (written online-display permission required; max 50 collected records per daily pass)',
    requiresAuthorization: true,
    schedule: { intervalMinutes: 1440, enabled: coresignalReady },
    rateLimits: { requestsPerMinute: 1 },
  });

  const countryCodes = ['us', 'gb', 'de', 'fr', 'ca', 'au', 'hu', 'nl', 'pl', 'in'] as const;

  // Adzuna API keys are free for evaluation, but commercial product usage
  // requires a written licence. Keep the board registered but disabled until
  // both credentials and the commercial approval flag are present.
  for (const country of countryCodes) {
    registrations.push({
      id: `adzuna:${country}:all`,
      kind: 'aggregator_api',
      adapterId: 'adzuna',
      board: `${country}__all`,
      company: 'Adzuna',
      accessMethod: 'Adzuna Search API (commercial licence + app ID/key required)',
      requiresAuthorization: true,
      schedule: { intervalMinutes: 360, enabled: adzunaReady },
      rateLimits: { requestsPerMinute: 10 },
    });
  }

  // Jooble requires a separate key for each country domain. Register all
  // planned markets so adding a country key later needs no code change.
  for (const country of countryCodes) {
    registrations.push({
      id: `jooble:${country}:jobs`,
      kind: 'aggregator_api',
      adapterId: 'jooble',
      board: `${country}__jobs`,
      company: 'Jooble',
      accessMethod: `Jooble REST API (${country.toUpperCase()} key + commercial terms approval required)`,
      requiresAuthorization: true,
      schedule: { intervalMinutes: 360, enabled: joobleLicensed && !!env[`JOOBLE_API_KEY_${country.toUpperCase()}`] },
      rateLimits: { requestsPerMinute: 5 },
    });
  }

  // USAJOBS is a legally-cleared government source, but needs an API key
  // and a contact email to make production requests.
  registrations.push({
    id: 'usajobs:united-states:all',
    kind: 'official_api',
    adapterId: 'usajobs',
    board: 'all',
    company: 'U.S. Office of Personnel Management',
    accessMethod: 'USAJOBS Search API (API key + contact email)',
    requiresAuthorization: true,
    schedule: { intervalMinutes: 60, enabled: usajobsReady },
    rateLimits: { requestsPerMinute: 20 },
  });

  // Remote OK's public feed and Arbeitnow's public API require source
  // attribution and original listing links. They stay disabled until
  // Meridian records approval for its commercial service model.
  registrations.push({
    id: 'remoteok:global',
    kind: 'aggregator_api',
    adapterId: 'remoteok',
    board: 'global',
    company: 'Remote OK',
    accessMethod: 'Remote OK public JSON feed (source attribution + original link; commercial reuse approval required)',
    requiresAuthorization: false,
    schedule: { intervalMinutes: 360, enabled: remoteOkApproved },
    rateLimits: { requestsPerMinute: 2 },
  });
  registrations.push({
    id: 'arbeitnow:global',
    kind: 'aggregator_api',
    adapterId: 'arbeitnow',
    board: 'global',
    company: 'Arbeitnow',
    accessMethod: 'Arbeitnow Job Board API (link back required; reuse approval required)',
    requiresAuthorization: false,
    schedule: { intervalMinutes: 360, enabled: arbeitnowApproved },
    rateLimits: { requestsPerMinute: 2 },
  });

  // NAV's feed is contractually gated: consumers must register, accept the
  // published terms and receive a private token. Its AI enrichment remains
  // separately blocked by the current NAV-specific enrichment policy.
  registrations.push({
    id: 'nav:norway:all',
    kind: 'official_api',
    adapterId: 'nav',
    board: 'all',
    company: 'Norwegian Labour and Welfare Administration',
    accessMethod: 'NAV Job Vacancy Feed (registered consumer token + accepted terms)',
    requiresAuthorization: true,
    schedule: { intervalMinutes: 60, enabled: navReady },
    rateLimits: { requestsPerMinute: 10 },
  });

  // TheirStack aggregates postings across thousands of websites. Each returned
  // job costs one API credit, so keep the country catalogue bounded and each
  // board to a daily 100-record ceiling (the adapter enforces 2 x 50 pages).
  // This is disabled until credentials AND written commercial permission exist.
  // Headcount Labs is one global source; its change-feed cursor is persisted
  // per board so bounded daily runs resume safely without re-downloading pages.
  registrations.push({
    id: 'headcountlabs:global',
    kind: 'aggregator_api',
    adapterId: 'headcountlabs',
    board: 'global',
    company: 'Headcount Labs',
    accessMethod: 'Headcount Labs Jobs API (ODbL 1.0; 1,000 change events per daily pass; explicit ODbL acceptance required)',
    requiresAuthorization: true,
    schedule: { intervalMinutes: 1440, enabled: headcountReady },
    rateLimits: { requestsPerMinute: 2 },
  });

  const theirStackCountries = [
    'us', 'gb', 'de', 'fr', 'ca', 'au', 'hu', 'nl', 'pl', 'in',
    'at', 'ch', 'be', 'es', 'it', 'se', 'no', 'fi', 'ie', 'sg',
  ] as const;
  for (const country of theirStackCountries) {
    registrations.push({
      id: `theirstack:${country}:all`,
      kind: 'aggregator_api',
      adapterId: 'theirstack',
      board: `${country}__all`,
      company: 'TheirStack',
      accessMethod: 'TheirStack Jobs Search API (Bearer key; 1 credit per returned job; written commercial licence required)',
      requiresAuthorization: true,
      schedule: { intervalMinutes: 1440, enabled: theirStackReady },
      rateLimits: { requestsPerMinute: 2 },
    });
  }

  return registrations;
}

/**
 * Operator-managed source registry. Holds registered sources and provides
 * lookup, listing, onboarding validation, and per-source scheduling.
 */
export class SourceRegistry {
  private sources = new Map<string, SourceRegistration>();

  /** Register (or replace) a source after validation. */
  register(reg: SourceRegistration): SourceRegistration {
    const result = validateSource(reg);
    if (!result.ok) {
      throw new Error(`Invalid source registration: ${result.errors.join('; ')}`);
    }
    this.sources.set(reg.id, { ...reg });
    return reg;
  }

  /** Register only if valid; returns the validation result without throwing. */
  tryRegister(reg: SourceRegistration): { registered: boolean; result: ValidationResult } {
    const result = validateSource(reg);
    if (!result.ok) return { registered: false, result };
    this.sources.set(reg.id, { ...reg });
    return { registered: true, result };
  }

  get(id: string): SourceRegistration | null {
    return this.sources.get(id) ?? null;
  }

  /**
   * Resolve a claimed task's (source, board, company) to a validated
   * registration. Used by the worker to connect the durable queue to the
   * registry: a claimed source+board+company must map to an enabled, valid
   * registration before any fetch. Returns null when no registration matches
   * (the worker fails clearly on unknown sources).
   */
  find(source: string, board: string, company: string): SourceRegistration | null {
    for (const reg of this.sources.values()) {
      if (reg.adapterId === source && reg.board === board && reg.company === company) {
        return reg;
      }
    }
    return null;
  }

  list(): SourceRegistration[] {
    return [...this.sources.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  /** Sources currently enabled for ingestion. */
  enabled(): SourceRegistration[] {
    return this.list().filter((s) => s.schedule.enabled);
  }

  remove(id: string): boolean {
    return this.sources.delete(id);
  }

  size(): number {
    return this.sources.size;
  }
}

/**
 * Build a registry pre-populated from an operator configuration (e.g. a JSON
 * config of boards/feeds). Invalid entries are skipped and reported, so a
 * large config does not fail entirely on one bad entry.
 */
export function buildRegistry(configs: SourceRegistration[]): {
  registry: SourceRegistry;
  accepted: SourceRegistration[];
  rejected: { id: string; errors: string[] }[];
} {
  const registry = new SourceRegistry();
  const accepted: SourceRegistration[] = [];
  const rejected: { id: string; errors: string[] }[] = [];
  for (const cfg of configs) {
    const { registered, result } = registry.tryRegister(cfg);
    if (registered) accepted.push(registry.get(cfg.id)!);
    else rejected.push({ id: cfg.id, errors: result.errors });
  }
  return { registry, accepted, rejected };
}
