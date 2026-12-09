# Mission015 Review Round 2 — Dependency Audit

**Date:** 2026-12-07

## Summary

`npm audit` reports 2 vulnerabilities (1 critical, 1 low). Both are in
**devDependencies** (transitive via eslint tooling), not in production runtime
dependencies.

## Vulnerabilities

### 1. cross-spawn (critical)
- **Versions affected:** 7.0.0 - 7.1.0
- **Installed version:** 7.0.6
- **Path:** `node_modules/cross-spawn` (transitive via eslint)
- **Advisories:**
  - GHSA-ghv9-86vm-4v8m — Command injection on Windows when spawning batch files
  - GHSA-m6qr-m48x-3xhh — Argument injection on Windows via backslashes before a double quote
  - GHSA-w3gc-668g-rf8f — Command injection on Windows when the command is not a plain program name or path
- **Mitigation:** Dev-only dependency. Not reachable in production runtime.
- **Fix available:** `npm audit fix` (would update cross-spawn to 7.0.6+)

### 2. minimatch (low)
- **Versions affected:** 11.0.6 - 11.0.9
- **Installed version:** 11.0.9
- **Path:** `node_modules/@typescript-eslint/typescript-estree/node_modules/minimatch`
  (transitive via eslint-config-next → @typescript-eslint/typescript-estree)
- **Advisory:** GHSA-3924-r96c-gp9w — Proto Key Bypasses Cache-Key Weighting in minimatch's Shared Matcher Cache
- **Mitigation:** Dev-only dependency. Not reachable in production runtime.
- **Fix available:** `npm audit fix`

## Dependency Tree Evidence

The full `npm ls` output is in `logs/dependency-audit.log`.

### Production Dependencies
No vulnerabilities in production runtime dependencies.

### DevDependencies
Both vulnerabilities are in the dev toolchain (eslint), used only for linting and
type-checking during development. They are not bundled into the production build.

## package.json

The full `package.json` dependencies and devDependencies are recorded in
`logs/dependency-audit.log`.

## Recommendation

Run `npm audit fix` to update the dev-only transitive dependencies. This is a
dev-tooling update and does not affect production runtime. No hosted database,
Stripe, or deployment changes are required.
