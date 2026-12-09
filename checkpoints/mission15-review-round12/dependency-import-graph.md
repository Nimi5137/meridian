# Mission15 Round12 — Dependency / Import Graph

**UTC timestamp:** 2026-12-07T23:40:15Z
**Subject:** Revocation trust boundary architecture

## 1. Modules and Their Roles

### `revocation-bootstrap.ts` — Application Composition Root
- **Holds** the module-level `_authoritativeRevocationRepo` state.
- **Exports:**
  - `installAuthoritativeRevocation(repo)` — for application entry point.
  - `installAuthoritativeRevocationForTest(repo)` — for test composition ONLY.
  - `_getAuthoritativeRevocationRepo()` — read-only getter.
- **Imported by:**
  - `revocation-composition.ts` (read-only facade, reads state).
  - `tests/mission15-*.test.ts` (14 test files, test composition only).
- **NOT imported by any feature module in `src/`.**

### `revocation-composition.ts` — Read-Only Facade
- **Exports:**
  - `_getAuthoritativeRevocationRepo()` — read-only getter (delegates to bootstrap).
- **NO setter, installer, replacer, or resetter exported.**
- **Imported by:**
  - `guardrails.ts` (line 58, only `_getAuthoritativeRevocationRepo`).
- **Imports:**
  - `_getAuthoritativeRevocationRepo` from `revocation-bootstrap.ts`.
  - `type RevocationRepository` from `guardrails.ts`.

### `guardrails.ts` — Public API
- **Exports:**
  - `RevocationRepository` (interface)
  - `NoopRevocationRepository` (class, throws on load)
  - `createRevocationState()`
  - `loadTrustedRevocation()` — production call path, reads via `_getAuthoritativeRevocationRepo()`
  - `isTrustedRevocationSnapshot()`
  - `EXPECTED_REVOCATION_VERSION`
  - `PermissionEnforcer` (class)
- **Internal function:** `getAuthoritativeRevocationRepository()` — NOT exported, delegates to `_getAuthoritativeRevocationRepo()`.
- **Imports:**
  - `_getAuthoritativeRevocationRepo` from `revocation-composition.ts` (line 58).
- **Does NOT export** any setter, installer, or resetter.

### `ingestion-orchestrator.ts` — Production Call Path
- **Line 248:** calls `loadTrustedRevocation(registration.id, Date.now())` from `guardrails.ts`.
- **Imports:** `loadTrustedRevocation` from `guardrails.ts`.

### `search-readiness.ts`
- Uses revocation via `guardrails.ts` public API.

## 2. Import Graph (Production Runtime)

```
Application Entry Point (future)
  │
  └──> revocation-bootstrap.ts (composition root)
            │
            ├── <── revocation-composition.ts (read-only facade)
            │           │
            │           └── <── guardrails.ts
            │                     │
            │                     ├── <── ingestion-orchestrator.ts (line 248)
            │                     │
            │                     └── <── search-readiness.ts
            │
            └── <── tests/mission15-*.test.ts (test composition ONLY)
```

**Key property:** No feature module (guardrails, ingestion-orchestrator, search-readiness, etc.) imports `revocation-bootstrap.ts`. They access the repository only through the read-only facade (`revocation-composition.ts`), which exposes only `_getAuthoritativeRevocationRepo`.

## 3. Test Composition Path

```
tests/mission15-*.test.ts (14 files)
  │
  └──> revocation-bootstrap.ts
            └── installAuthoritativeRevocationForTest(repo)
```

**Key property:** Test composition uses a separate function (`installAuthoritativeRevocationForTest`) in the composition root. This is NOT available through any feature module's public API. Production runtime does not expose injection.

## 4. What Cannot Be Done (Proven by Adversarial Tests)

1. **Install** the repository via any feature module — no feature module imports the composition root.
2. **Replace** an already-installed repository via any feature module — same reason.
3. **Reset** the repository via any feature module — same reason.
4. **Inject** a forged repository via module augmentation — the setter is not exported from any runtime-importable module.
5. **Access** internal state via prototype pollution — the state is a module-private binding in `revocation-bootstrap.ts`, not a property on any reachable object.
6. **Bypass** the trust boundary via dynamic import — the only dynamic import path is the read-only facade, which exports only the getter.

## 5. UNRESOLVED Status

**No durable authoritative `RevocationRepository` implementation exists in `src/`.** The only implementation is `NoopRevocationRepository`, which throws on load. The composition root (`revocation-bootstrap.ts`) is the designated wiring point for a real durable source (e.g., Supabase-backed), but no durable source has been constructed.

**Classification:** UNRESOLVED. The trust boundary ARCHITECTURE is correct (feature modules cannot install/replace/reset/inject), but no durable authoritative source exists to populate the repository. All revocation-requiring operations fail closed until a durable source is wired through the composition root.
