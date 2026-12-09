# Mission012 Phase 3 — Known Limitations

**Date:** 2026-12-06. This document is an honest boundary statement. The
adapters are implemented and tested against mocked official contracts; nothing
here claims live production readiness, millions of live listings, or global
coverage.

## Implemented vs. verified vs. unverified vs. blocked

| Item | Status |
| --- | --- |
| Adapter code for Sweden JobTech, USAJOBS, NAV against official contracts | **Implemented** |
| Integration into the existing adapter/registry/worker/pipeline/enrichment architecture | **Implemented** |
| NAV AI-enrichment prohibition enforced in code at all boundaries | **Implemented + tested** |
| Deterministic mocked tests (84 new tests, full local flow) | **Implemented + tested** |
| Regression: Mission006/007 and all existing Mission012 suites | **Tested — green** |
| Typecheck, ESLint, full Vitest, production build | **Passed — see TEST-COVERAGE-REPORT.md** |
| **Live API calls against the real providers** | **NOT performed — not required by the mission** |
| **Live smoke test with real credentials** | **BLOCKED — requires separate authorization** (see LIVE-PILOT-CHECKLIST.md) |
| Provider doc details re-verified from the live doc hosts | **UNVERIFIED** — doc hosts were not directly fetchable from the sandbox; details recorded from search results quoting official docs (see PROVIDER-RESEARCH.md, items marked [UNVERIFIED]) |

## Specific limitations

1. **No live verification.** All tests use mocked transports and synthetic
   fixtures. Response shapes were modeled on the official contracts as
   documented, but the exact live response fields were not re-verified against
   live endpoints. A live smoke test (separately authorized) is required before
   production use.

2. **Provider doc hosts not directly fetchable.** `jobtechdev.se`,
   `developer.usajobs.gov`, and `navikt.github.io` were not reachable from the
   sandbox egress list. Contract details come from web-search results quoting
   the official docs; each unverified item is flagged in `PROVIDER-RESEARCH.md`.

3. **NAV credential acquisition not performed.** A NAV private token requires
   consumer registration and written acceptance of the terms. No registration
   was initiated and no token was obtained or invented. The adapter requires an
   explicit `NAV_FEED_TOKEN`; it never auto-obtains credentials.

4. **USAJOBS credential acquisition not performed.** No USAJOBS API key was
   obtained. The adapter fails clearly when `USAJOBS_API_KEY` /
   `USAJOBS_USER_AGENT` are missing.

5. **NAV AI-processing scope remains conditional.** The code-level prohibition
   is in place precisely because NAV's terms do not expressly permit
   generative-AI enrichment. If NAV confirms AI-processing scope in writing,
   removing `'nav'` from `AI_ENRICHMENT_BLOCKED_SOURCES` would re-enable it —
   that must be a deliberate, documented, tested change, not an accident.

6. **JobTech offset-ceiling behavior.** The provider returns HTTP 200 with 0
   rows at `offset ≈ 2100`. The adapter detects this and reports a **partial**
   crawl. A query matching more than ~2,000 rows will therefore always be
   reported as partial unless narrowed (e.g. by `published-after` or a
   municipality/occupation filter).

7. **USAJOBS silent 10,000-result cap.** A single query is silently capped at
   10,000 results by the provider. The adapter detects this via
   `SearchResultCountAll` and reports partial. Queries matching more than
   10,000 results must be narrowed to retrieve the full set.

8. **Dependency audit.** `npm audit` reports 2 transitive dev-only
   vulnerabilities (1 critical `cross-spawn`, 1 low `minimatch`, both in
   dev-tool transitive dependencies). They were **not** auto-fixed
   (`npm audit fix` would modify the lockfile); per the standing constraint
   against blind dependency changes they are documented here for triage.
   They are not in the production runtime dependency tree.

9. **No production deployment, scheduling, or billing changes.** No source was
   enabled for scheduled ingestion; no deployment or publish occurred.

10. **Mission012 remains NOT complete/accepted.** This phase delivers the
    three adapters and their evidence. Final acceptance is a separate decision.
