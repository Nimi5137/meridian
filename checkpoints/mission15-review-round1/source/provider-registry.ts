/**
 * Mission015 — Canonical provider registry.
 *
 * A strongly-typed, vendor-neutral registry of job-data providers. Each
 * `ProviderRegistration` describes a provider's operational characteristics
 * AND its legal-permission profile (see `permissions.ts`). The registry
 * separates CONFIGURATION (metadata, permissions, capabilities) from
 * RUNTIME CREDENTIALS (API keys, tokens) — credentials are never stored
 * here; they are injected at ingestion time from environment variables.
 *
 * This registry is the single source of truth that the ingestion
 * orchestrator consults to decide which providers to run, what they may
 * do (guardrails), and how to interact with them (pagination, rate limits,
 * batch sizes, retry policy).
 *
 * Fields map to the mission's Workstream A requirements:
 *   - identity: id, displayName, category
 *   - coverage: geoCoverage, languages
 *   - technical: sourceType, authType, updateFrequency, paginationStrategy,
 *     removalCapability, rateLimits, maxBatch, retryPolicy
 *   - legal: permissionProfile (all nine dimensions with status + evidence)
 *   - capabilities: storageCapabilities, processingCapabilities
 *   - operational: status, operationalReadiness
 *
 * The registry is purely declarative. It does not fetch, auth, or persist;
 * it describes. Adapters (Workstream B) implement the actual interaction.
 */

import {
  ALL_PERMISSION_DIMENSIONS,
  buildProfile,
  type PermissionDimension,
  type PermissionGrant,
  type PermissionProfile,
  type PermissionStatus,
  validateProfile,
} from './permissions';

/** Provider category (vendor-neutral). */
export type ProviderCategory =
  | 'ats' // Applicant Tracking System
  | 'government' // Government / public labour-market source
  | 'aggregator' // Job aggregator or feed aggregator
  | 'board' // A direct job board
  | 'feed' // Structured data feed (JSON/XML)
  | 'custom'; // Any other source type

/** How a provider exposes data. */
export type SourceType =
  | 'rest_api'
  | 'graphql'
  | 'json_feed'
  | 'rss'
  | 'html_scrape' // Discouraged; requires explicit legal + maintenance justification
  | 'database_export'
  | 'one_time_import';

/** How a provider authenticates (credential TYPE, not the credential itself). */
export type AuthType =
  | 'none' // Public, unauthenticated
  | 'api_key'
  | 'oauth2'
  | 'basic_auth'
  | 'client_certificate'
  | 'mutual_tls';

/** Sync semantics for a provider's data. */
export type SyncMode =
  | 'full_snapshot' // Complete data each sync; no incremental deltas
  | 'incremental_feed' // Provides deltas since a cursor
  | 'historical_backfill' // Historical data loaded in bulk
  | 'one_time_import'; // Single import; no recurring sync

/** Pagination strategy a provider supports. */
export type PaginationStrategy =
  | 'cursor' // Offset or keyset cursor
  | 'page_number' // Numeric page
  | 'limit_offset' // LIMIT/OFFSET
  | 'seen_set' // Provides a "seen" set for incremental sync
  | 'none' // Single response, no pagination
  | 'unknown';

/** Whether a provider can explicitly signal removal/withdrawal of a listing. */
export type RemovalCapability =
  | 'explicit' // Provider signals removal of individual listings
  | 'snapshot_only' // Removal inferred by absence from a full snapshot
  | 'none' // No removal signalling
  | 'unknown';

/** Provider operational status. */
export type ProviderStatus =
  | 'enabled' // Registered and eligible to run
  | 'disabled' // Registered but not running (e.g. pending governance)
  | 'pilot' // Pilot; limited scope, not production
  | 'blocked'; // Blocked by guardrail or governance

/** Operational readiness level. */
export type OperationalReadiness =
  | 'production' // Fully ready for production ingestion
  | 'pilot' // Pilot-only; bounded and monitored
  | 'experimental' // Experimental; not for production
  | 'not_ready' // Not ready
  | 'unknown';

/** Rate limits (all optional; null/undefined means "not configured / unknown"). */
export interface RateLimits {
  /** Max requests per minute. */
  requestsPerMinute: number | null;
  /** Max requests per hour. */
  requestsPerHour: number | null;
  /** Max requests per day. */
  requestsPerDay: number | null;
  /** Whether the provider returns rate-limit headers. */
  honorsRateLimitHeaders: boolean;
  /** Default retry delay in ms (for 429/5xx). */
  retryDelayMs: number | null;
}

/** Retry policy for a provider. */
export interface RetryPolicy {
  /** Max retry attempts for retryable errors. */
  maxAttempts: number;
  /** Base backoff in ms. */
  backoffMs: number;
  /** Max backoff in ms. */
  maxBackoffMs: number;
  /** Backoff strategy. */
  strategy: 'exponential' | 'linear' | 'fixed';
  /** Whether timeouts are retryable. */
  retryOnTimeout: boolean;
  /** Whether 5xx errors are retryable. */
  retryOnServerError: boolean;
  /** Whether 429 errors are retryable. */
  retryOnRateLimit: boolean;
}

/** Capabilities the provider's data supports. */
export interface ProviderCapabilities {
  /** Storage capabilities. */
  storage: {
    canStoreMetadata: boolean;
    canStoreFullDescription: boolean;
    canStoreOriginalSourceData: boolean;
    /** Estimated storage per record in bytes (estimate, not measured). */
    estimatedBytesPerRecord: number | null;
  };
  /** Processing capabilities. */
  processing: {
    canSearch: boolean;
    canDeduplicate: boolean;
    canEnrichAi: boolean;
    canDeriveAnalytics: boolean;
    canDisplayUserFacing: boolean;
    canFacilitateApplication: boolean;
    /** Whether the provider's data may be deep-linked to its original pages. */
    canDeepLink: boolean;
  };
}

/**
 * A canonical provider registration.
 *
 * `permissions` is a full `PermissionProfile` (or a profile reference
 * resolved at validation time). `credentialsEnv` lists the NAMES of
 * environment variables that hold runtime credentials — never the values.
 */
export interface ProviderRegistration {
  id: string;
  displayName: string;
  category: ProviderCategory;
  /** ISO-3166 alpha-2 country codes the provider covers (empty = global/unknown). */
  geoCoverage: string[];
  /** BCP-47 language codes the provider's data is available in. */
  languages: string[];
  sourceType: SourceType;
  authType: AuthType;
  syncMode: SyncMode;
  paginationStrategy: PaginationStrategy;
  removalCapability: RemovalCapability;
  updateFrequency: string;
  rateLimits: RateLimits;
  maxBatch: number;
  retryPolicy: RetryPolicy;
  status: ProviderStatus;
  operationalReadiness: OperationalReadiness;
  /** The provider's full legal-permission profile. */
  permissions: PermissionProfile;
  /** Storage/processing capabilities derived from permissions + technical facts. */
  capabilities: ProviderCapabilities;
  /** Names of env vars holding runtime credentials (values never stored here). */
  credentialsEnv: string[];
  /** Stable adapter id that implements this provider (contract, Workstream B). */
  adapterId: string;
  /** Optional homepage/documentation URL for reference (public, no secrets). */
  documentationUrl: string | null;
}

/**
 * Default retry policy used when a registration does not specify one.
 */
export function defaultRetryPolicy(): RetryPolicy {
  return {
    maxAttempts: 3,
    backoffMs: 500,
    maxBackoffMs: 8000,
    strategy: 'exponential',
    retryOnTimeout: true,
    retryOnServerError: true,
    retryOnRateLimit: true,
  };
}

/**
 * Default rate limits (unknown / not configured). All nulls signal that the
 * provider's rate limits are not configured — the orchestrator treats this
 * as "be conservative", not "unlimited".
 */
export function unknownRateLimits(): RateLimits {
  return {
    requestsPerMinute: null,
    requestsPerHour: null,
    requestsPerDay: null,
    honorsRateLimitHeaders: false,
    retryDelayMs: null,
  };
}

/**
 * Validate a provider registration. Returns a list of errors (empty = valid).
 * Checks structural validity, permission profile validity, and consistency
 * (e.g. capabilities must not exceed what permissions permit).
 */
export function validateProvider(reg: ProviderRegistration): string[] {
  const errors: string[] = [];

  if (!reg.id || !reg.id.trim()) errors.push('Provider id is required');
  if (!reg.displayName || !reg.displayName.trim()) errors.push('Provider displayName is required');
  if (!reg.adapterId || !reg.adapterId.trim()) errors.push('Provider adapterId is required');

  const profileErrors = validateProfile(reg.permissions);
  for (const e of profileErrors) errors.push(`permissions: ${e}`);

  // Capabilities must be consistent with permissions: a capability flagged
  // true must correspond to a permitted (ALLOWED or CONDITIONAL) dimension.
  const capChecks: Array<[boolean, PermissionDimension]> = [
    [reg.capabilities.storage.canStoreMetadata, 'metadata_storage'],
    [reg.capabilities.storage.canStoreFullDescription, 'full_description_storage'],
    [reg.capabilities.processing.canEnrichAi, 'ai_processing'],
    [reg.capabilities.processing.canDeriveAnalytics, 'derived_data'],
    [reg.capabilities.processing.canDisplayUserFacing, 'user_facing_display'],
    [reg.capabilities.processing.canFacilitateApplication, 'application_facilitation'],
    [reg.capabilities.processing.canDeepLink, 'deep_linking'],
  ];
  for (const [flag, dim] of capChecks) {
    if (flag) {
      const status = reg.permissions.grants[dim]?.status;
      if (status === 'PROHIBITED' || status === 'UNKNOWN' || !status) {
        errors.push(
          `capabilities: canStore/canProcess "${dim}" is true but permission is ${status ?? 'MISSING'}; capabilities must not exceed permissions`,
        );
      }
    }
  }

  // Redistribution is a strong capability; flag if redistribution is permitted
  // but redistribution capability is not surfaced. (Not an error — a warning
  // would be surfaced via metrics.)
  if (reg.permissions.grants.redistribution.status === 'ALLOWED' &&
    !reg.capabilities.processing.canDeriveAnalytics) {
    // not an error; derived_data and redistribution are distinct.
  }

  // Credential env names must be non-empty strings (values never validated here).
  for (const envName of reg.credentialsEnv) {
    if (!envName || !envName.trim()) errors.push('credentialsEnv contains an empty env var name');
  }

  return errors;
}

/**
 * A registry of provider registrations, with lookup and validation.
 */
export class ProviderRegistry {
  private readonly providers = new Map<string, ProviderRegistration>();

  register(reg: ProviderRegistration): void {
    this.providers.set(reg.id, reg);
  }

  get(id: string): ProviderRegistration | null {
    return this.providers.get(id) ?? null;
  }

  has(id: string): boolean {
    return this.providers.has(id);
  }

  all(): ProviderRegistration[] {
    return [...this.providers.values()];
  }

  /** Providers matching a predicate (e.g. enabled + pilot). */
  filter(pred: (reg: ProviderRegistration) => boolean): ProviderRegistration[] {
    return [...this.providers.values()].filter(pred);
  }

  /**
   * Validate every registered provider. Returns a map of providerId → errors
   * (only for providers with errors; valid providers are absent).
   */
  validateAll(): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const reg of this.providers.values()) {
      const errors = validateProvider(reg);
      if (errors.length > 0) out[reg.id] = errors;
    }
    return out;
  }

  size(): number {
    return this.providers.size;
  }
}

/**
 * Build a provider registration from a partial spec, filling defaults and
 * assembling the permission profile from a partial grant record (missing
 * dimensions default to UNKNOWN via `buildProfile`).
 *
 * This is the constructor used by tests and by registry assembly so that
 * registrations are built consistently.
 */
export interface ProviderSpec {
  id: string;
  displayName: string;
  category: ProviderCategory;
  geoCoverage?: string[];
  languages?: string[];
  sourceType: SourceType;
  authType: AuthType;
  syncMode: SyncMode;
  paginationStrategy: PaginationStrategy;
  removalCapability: RemovalCapability;
  updateFrequency: string;
  maxBatch: number;
  status: ProviderStatus;
  operationalReadiness: OperationalReadiness;
  permissions?: Partial<Record<PermissionDimension, PermissionGrant>>;
  capabilities?: Partial<ProviderCapabilities>;
  credentialsEnv?: string[];
  adapterId: string;
  documentationUrl?: string | null;
  rateLimits?: Partial<RateLimits>;
  retryPolicy?: Partial<RetryPolicy>;
}

export function createProvider(spec: ProviderSpec): ProviderRegistration {
  const profile = buildProfile(spec.id, spec.permissions ?? {}, '2026-11-21T00:00:00.000Z');
  const defaults: ProviderCapabilities = {
    storage: {
      canStoreMetadata: true,
      canStoreFullDescription: true,
      canStoreOriginalSourceData: true,
      estimatedBytesPerRecord: null,
    },
    processing: {
      canSearch: true,
      canDeduplicate: true,
      canEnrichAi: false,
      canDeriveAnalytics: false,
      canDisplayUserFacing: false,
      canFacilitateApplication: false,
      canDeepLink: false,
    },
  };
  const caps: ProviderCapabilities = {
    storage: { ...defaults.storage, ...(spec.capabilities?.storage ?? {}) },
    processing: { ...defaults.processing, ...(spec.capabilities?.processing ?? {}) },
  };
  return {
    id: spec.id,
    displayName: spec.displayName,
    category: spec.category,
    geoCoverage: spec.geoCoverage ?? [],
    languages: spec.languages ?? [],
    sourceType: spec.sourceType,
    authType: spec.authType,
    syncMode: spec.syncMode,
    paginationStrategy: spec.paginationStrategy,
    removalCapability: spec.removalCapability,
    updateFrequency: spec.updateFrequency,
    rateLimits: { ...unknownRateLimits(), ...(spec.rateLimits ?? {}) },
    maxBatch: spec.maxBatch,
    retryPolicy: { ...defaultRetryPolicy(), ...(spec.retryPolicy ?? {}) },
    status: spec.status,
    operationalReadiness: spec.operationalReadiness,
    permissions: profile,
    capabilities: caps,
    credentialsEnv: spec.credentialsEnv ?? [],
    adapterId: spec.adapterId,
    documentationUrl: spec.documentationUrl ?? null,
  };
}

/**
 * Re-export permission types for convenience so consumers of the registry
 * can work with the permission model without a second import.
 */
export {
  ALL_PERMISSION_DIMENSIONS,
  type PermissionDimension,
  type PermissionGrant,
  type PermissionProfile,
  type PermissionStatus,
};
