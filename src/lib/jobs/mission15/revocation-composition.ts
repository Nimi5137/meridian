/**
 * Mission15 — Read-only facade for the authoritative revocation
 * repository.
 *
 * This module is the ONLY import point that feature modules use to
 * access the authoritative revocation repository. It exports a
 * READ-ONLY getter. No setter, installer, replacer, or resetter is
 * exported from this module.
 *
 * The actual repository state is held by the application composition
 * root (`revocation-bootstrap.ts`), which is the single entry point
 * that constructs and installs the repository at application startup.
 *
 * Feature modules (guardrails, ingestion-orchestrator, search-
 * readiness, permission-enforcer, etc.) import ONLY
 * `_getAuthoritativeRevocationRepo` from this facade. They cannot
 * install, replace, reset, or inject the repository through this
 * module.
 *
 * If no durable authoritative repository has been configured by the
 * composition root, the state remains `null` and all revocation-
 * requiring operations fail closed.
 */
import { _getAuthoritativeRevocationRepo as _getFromBootstrap } from './revocation-bootstrap';
import type { RevocationRepository } from './guardrails';

/**
 * Returns the currently configured authoritative revocation repository,
 * or `null` if none has been configured by the composition root.
 *
 * This is a READ-ONLY accessor. Callers cannot use it to modify
 * the repository state. If the state is `null`, all operations
 * requiring revocation verification fail closed.
 */
export function _getAuthoritativeRevocationRepo(): RevocationRepository | null {
  return _getFromBootstrap();
}
