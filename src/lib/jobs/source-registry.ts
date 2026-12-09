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
