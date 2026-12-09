# Mission008 — Test Results

All commands were **actually executed** in `/home/user/meridian` on branch
`arena/260b01b3-meridian` @ `99017ee9…`. Node dependencies were installed with
`npm ci` (382 packages) at audit start. No source, test, or config was modified
to make any check pass. Logs are preserved in
`checkpoints/mission08/validation-logs/`.

## Summary

| # | Command | Exit code | Result | Executed |
| --- | --- | --- | --- | --- |
| 1 | `./node_modules/.bin/tsc --noEmit` | **0** | clean | Yes |
| 2 | `./node_modules/.bin/eslint .` | **0** | clean | Yes |
| 3 | `./node_modules/.bin/vitest run` | **0** | **565 tests / 53 files passed** | Yes |
| 4 | `./node_modules/.bin/vitest run tests/mission06-*.test.ts tests/match.test.ts` | **0** | **330 tests / 11 files passed** | Yes |
| 5 | `./node_modules/.bin/vitest run tests/mission07-integration.test.ts` | **0** | **47 tests passed** | Yes |
| 6 | `./node_modules/.bin/next build` | **0** | success | Yes |
| 7 | `npm audit --audit-level=high` | **1** | **1 critical vulnerability** (`cross-spawn`) — unresolved | Yes |

## 1. TypeScript

```
$ ./node_modules/.bin/tsc --noEmit
$ echo "tsc exit=$?"
tsc exit=0
```

## 2. ESLint

```
$ ./node_modules/.bin/eslint .
$ echo "eslint exit=$?"
eslint exit=0
```

## 3. Full unit/integration suite

```
$ ./node_modules/.bin/vitest run
Test Files  53 passed (53)
     Tests  565 passed (565)
   Duration 14.76s
```

## 4. Mission006 regression suite

```
$ ./node_modules/.bin/vitest run tests/mission06-*.test.ts tests/match.test.ts
Test Files  11 passed (11)
     Tests  330 passed (330)
   Duration 2.17s
```

The Mission006 engine tests cover the deterministic engine across adversarial,
canonical-contradiction, negation, context-separation, skill/negation scope,
round-4 compound, round-5 years-predicate, evidence-guard, and bare-skill
dimensions. **No regression.**

## 5. Mission007 integration suite

```
$ ./node_modules/.bin/vitest run tests/mission07-integration.test.ts
Test Files  1 passed (1)
     Tests  47 passed (47)
   Duration 506ms
```

## 6. Production build

```
$ ./node_modules/.bin/next build
$ echo "build exit=$?"
build exit=0
```

All routes built (landing, auth, dashboard, profile, jobs, applications,
documents, billing, settings, account, admin, API routes). Route list captured
in `checkpoints/mission08/validation-logs/07-routes.txt`.

## 7. Dependency audit

```
$ npm audit --audit-level=high; code=$?; printf 'npm_audit_exit=%s\n' "$code"
# npm audit report

cross-spawn  7.0.0 - 7.0.6
Severity: critical
cross-spawn: Command injection on Windows when spawning batch files
  (GHSA-ghv9-86vm-4v8m)
cross-spawn: Argument injection on Windows via backslashes before a double quote
  (GHSA-m6qr-m48x-3xhh)
fix available via `npm audit fix`

1 critical severity vulnerability

npm_audit_exit=1
```

**Actual exit code: `1`** (non-zero because vulnerabilities were found). This
corrects an earlier recording that showed 0; the earlier value was the exit code
of a downstream pipe command (`tail`), not `npm audit` itself.

**Vulnerability:** `cross-spawn` 7.0.0–7.0.6, severity **critical**, a
**transitive** dependency. Advisories: GHSA-ghv9-86vm-4v8m (Windows command
injection when spawning batch files) and GHSA-m6qr-m48x-3xhh (Windows argument
injection via backslashes before a double quote). **Remains unresolved** —
`npm audit fix` was intentionally **not** run (it would modify
`package-lock.json`, which is outside audit scope).

This is a **transitive** dependency. It was **not** fixed (doing so would
modify `package-lock.json`, which is outside audit scope). Windows-specific
impact; the deployment target here is Linux, but it is reported as a finding.

## Test coverage gaps (inspection)

- **No browser E2E / user-interaction tests.** No Playwright, Cypress,
  Puppeteer, or Testing-Library user-event infrastructure exists.
- **Heavily engine-weighted.** Mission06 engine tests alone account for ~350 of
  the 565 tests. Application studio, billing, integrations, and account flows
  have light coverage.
- **Most integration tests are mock/rollback-only.** Per README, Google/Microsoft
  OAuth, Stripe, job boards and AI have **no live tests**.
- **RLS/storage security** checks are rollback-only SQL synthetic checks, not
  comprehensive (README).
- **`validation.test.ts`, `readiness.test.ts`, `questions.test.ts`,
  `match.test.ts`, `docx.test.ts`, `career-entry.test.ts`** report 0 top-level
  `it/test` matches in the grep scan (they may use `describe.each`/parametrized
  forms or nested describes) — flagged for follow-up, not a claim of absence.

## Limitations

- The sandbox **cannot reach Supabase, AI providers, ATS endpoints or Stripe
  over HTTPS**, so no live end-to-end, authenticated, or provider-integration
  verification was possible. Affected capabilities are marked BLOCKED in
  `FEATURE-MATRIX.md`.
- `npm audit` was run at `high` severity (README previously reported a
  `moderate`-level pass); the newly surfaced critical is reported honestly.
