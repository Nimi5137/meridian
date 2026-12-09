/**
 * Mission15 — Application composition root for the authoritative
 * revocation repository.
 *
 * This is the ONE and ONLY module that can construct and install the
 * authoritative revocation repository. It is NOT imported by any
 * ordinary feature module (guardrails, ingestion-orchestrator,
 * search-readiness, etc.). Only the application entry point (a future
 * bootstrap file) imports this module to configure the repository
 * once at startup.
 *
 * The repository state is held here. Feature modules access it
 * read-only through the `revocation-composition.ts` facade, which
 * re-exports only `_getAuthoritativeRevocationRepo`.
 *
 * NO durable authoritative implementation currently exists. The
 * composition root is the designated location where a Supabase-backed
 * (or other durable) `RevocationRepository` will be constructed and
 * installed. Until that implementation exists and is wired into the
 * application entry point, the state remains `null` and all
 * revocation-requiring operations fail closed.
 *
 * This blocker is classified as UNRESOLVED: the trust boundary
 * architecture is correct (no feature module can install/replace/
 * reset the repository), but no durable authoritative source exists
 * to populate it.
 */
import type { RevocationRepository } from './guardrails';

/**
 * Module-level authoritative revocation repository state.
 *
 * This is set EXCLUSIVELY by `installAuthoritativeRevocation`, which
 * is called ONLY by the application composition root at startup.
 * No feature module, request handler, adapter, or orchestration
 * code can reach this state.
 */
let _authoritativeRevocationRepo: RevocationRepository | null = null;

/**
 * INTERNAL — set the authoritative revocation repository.
 *
 * Called ONLY by `installAuthoritativeRevocation` in this module.
 * Not exported. No other module can set the state directly.
 *
 * @internal
 */
function _setAuthoritativeRevocationRepo(
  repo: RevocationRepository | null,
): void {
  _authoritativeRevocationRepo = repo;
}

/**
 * Returns the currently configured authoritative revocation repository,
 * or `null` if none has been configured by the composition root.
 *
 * This is a READ-ONLY accessor. Feature modules use this to read the
 * current state. They cannot use it to modify the repository.
 */
export function _getAuthoritativeRevocationRepo(): RevocationRepository | null {
  return _authoritativeRevocationRepo;
}

/**
 * Application composition root: install the authoritative revocation
 * repository.
 *
 * This is the SINGLE entry point that constructs and installs the
 * authoritative repository. It is called ONLY by the application
 * entry point at startup, NOT by any feature module.
 *
 * The composition root is responsible for constructing a REAL durable
 * authoritative implementation (e.g., a Supabase-backed repository)
 * and passing it here. No durable implementation currently exists,
 * so this function is not yet wired into the application.
 *
 * Passing `null` clears any configuration, causing all revocation-
 * requiring operations to fail closed.
 */
export function installAuthoritativeRevocation(
  repo: RevocationRepository | null,
): void {
  _setAuthoritativeRevocationRepo(repo);
}

/**
 * Test-only composition helper: install a repository for testing.
 *
 * This function is exported ONLY for test composition. It is NOT
 * part of the production runtime import graph of any feature module.
 * Feature modules (guardrails, ingestion-orchestrator, search-
 * readiness, etc.) do NOT import this function.
 *
 * Tests may import `installAuthoritativeRevocationForTest` from
 * this module to set up isolated test repositories. This is test-
 * only injection — it is not available in production runtime imports.
 */
export function installAuthoritativeRevocationForTest(
  repo: RevocationRepository | null,
): void {
  _setAuthoritativeRevocationRepo(repo);
}
