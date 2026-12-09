# Mission015 — Dependency Audit

**Review Round 1 — 2026-12-07**

## Audit command

```
npm audit --json
npm audit
npm ls cross-spawn
npm ls minimatch
```

## Exit code

```
npm audit → exit 1 (2 vulnerabilities found)
```

## Vulnerability 1: cross-spawn

| Field | Value |
|-------|-------|
| Package | `cross-spawn` |
| Version | 7.0.6 |
| Severity | **critical** |
| Advisories | GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f |
| Description | Command injection / argument injection on Windows when spawning batch files |
| Direct/transitive | **Transitive** |
| Dependency path | `career-agent → eslint@9.39.5 → cross-spawn@7.0.6` |
| Production or dev | **Development-only** |
| Verification | `eslint` is in `devDependencies` (confirmed via `package.json`). `npm ls cross-spawn` shows it only under `eslint`. |
| Affects shipped production code | **NO** — eslint is a dev tool, not shipped in production |
| Fix available | `npm audit fix` (would upgrade eslint's transitive dep) |
| Auto-fixed | **NO** — per constraints, not auto-fixing unrelated dependencies |

## Vulnerability 2: minimatch

| Field | Value |
|-------|-------|
| Package | `minimatch` |
| Version | 11.0.9 |
| Severity | **low** |
| Advisory | GHSA-3924-r96c-gp9w |
| Description | Proto Key Bypasses Cache-Key Weighting in minimatch's Shared Matcher Cache |
| Direct/transitive | **Transitive** |
| Dependency path | `career-agent → eslint-config-next@15.5.29 → @typescript-eslint/parser@8.73.0 → @typescript-eslint/typescript-estree@8.73.0 → minimatch@11.0.9` |
| Production or dev | **Development-only** |
| Verification | `eslint-config-next` is in `devDependencies` (confirmed via `package.json`). `npm ls minimatch` shows it under `eslint-config-next` and `eslint` subtrees only. |
| Affects shipped production code | **NO** — eslint/eslint-config-next are dev tools, not shipped in production |
| Fix available | `npm audit fix` |
| Auto-fixed | **NO** — per constraints |

## Production dependencies (no vulnerabilities)

The following are in `dependencies` (production):

```
@js-temporal/polyfill, @pdf-lib/fontkit, @supabase/ssr, @supabase/supabase-js,
docx, lucide-react, next, pdf-lib, pdfjs-dist, react, react-dom, saxes,
server-only, stripe, yauzl, zod
```

None of these have reported vulnerabilities in the audit.

## Baseline comparison

These vulnerabilities are in dev-only transitive dependencies
(`eslint`, `eslint-config-next`) that were present in the
pre-Mission015 baseline. Mission015 did not add or modify any
dependencies. The `package.json` and `package-lock.json` were not
modified during Mission015.

## Conclusion

Both vulnerabilities are **transitive, development-only**, and do **not**
affect shipped production code. They were not auto-fixed per mission
constraints (fixing would require upgrading unrelated dependencies).
They are documented here for transparency and can be addressed in a
separate, deliberate dependency-update task.
