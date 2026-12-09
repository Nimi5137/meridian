# Mission 06 — Acceptance Report (Fresh Rebuild)

**Date:** 2026-12-02
**Branch:** `arena/260b01b3-meridian` @ `e6f1941`
**Verdict:** **MISSION06 IMPLEMENTED + ROUND-2/ROUND-3 CORRECTED — pending independent acceptance.**
(Round-1 report text below described an initial acceptance; that is superseded by the
Round-2 independent-review corrections and the pending-acceptance status.)

## 1. Outcome

A fresh, deterministic qualification/evidence engine was implemented in
`src/lib/jobs/match.ts` (the baseline had only a 4-line stub). It implements the campaign's
**mandatory contradiction semantics** and passed every gate. This is a **new implementation**,
not a correction of the unrecoverable 06ZC code.

## 2. Mandatory semantics — verified

| Rule | Status | Evidence |
|------|--------|----------|
| Explicit exact-claim negative → CONTRADICTED, no positive required | ✅ | M01, M02, M04, M06, M08, M11, M13; B01–B08; C1–C6 |
| Positive about another category neither required for nor creates contradiction | ✅ | M02, M04, M06; D1–D3; SD-6 |
| Positive & negative assessed independently per claim | ✅ | M03, M05, M09, M10, M12 |
| Same exact claim, genuine positive + genuine negative → UNVERIFIED | ✅ | M07, M08; C01–C03; K1–K3 |
| Different claims/categories do not contaminate | ✅ | E01–E09; S1–S3; category isolation suite |
| SUPPORTED/EQUIVALENT/CONTRADICTED/UNVERIFIED supported | ✅ | full status set used across all tests |

## 3. Claim/evidence model — implemented

- Evidence items (field, origin, statement, entryId).
- Negation statements (clause, scopeTokens, negatesPossession, field).
- Predicates (verb, isPossession, objectSpan, negated, intent).
- Attribute families: certification / experience / proficiency / education (distinct).
- Sentence/clause splitting; parenthetical handling; contraction scope; list handling.
- Provenance preserved in rationale.
- Deterministic, explainable, testable. **No AI inference, no mock providers, no permissive
  silent fallback** in the engine.

## 4. Test-quality

- **Recovered test audit:** all known-wrong expectations corrected (SD-1–SD-6). Original
  recovered files preserved untouched in `recovery-06zc/`.
- **Versioned corrected tests:** `tests/mission06-canonical-contradiction.test.ts` (72 tests).
- **Adversarial suite (dimensions A–H):** `tests/mission06-adversarial-suite.test.ts` (79 tests).
- **Acceptance matrix:** `docs/mission06-acceptance-matrix.md` — traceable, independent of
  test-implementation.
- **Semantic decision log:** `docs/mission06-semantic-decisions.md` — every changed
  expectation + rationale.

## 5. Gate evidence

| Gate | Command | Result |
|------|---------|--------|
| Typecheck | `npx tsc --noEmit` | exit 0 |
| Lint | `npm run lint` | exit 0, 0 errors |
| Build | `npm run build` | exit 0 |
| Tests | `npx vitest run` | 44 files / **341 tests PASS** |
| Migrations | content digest | `f7395af0…` (40 files, unchanged, NOT modified) |
| npm audit | `npm audit` | 1 critical (cross-spawn GHSA-ghv9-86vm-4v8m) — **VISIBLE, not suppressed** |

## 6. Hashes

| Artifact | SHA-256 |
|----------|---------|
| `src/lib/jobs/match.ts` | `5ba4730cdf6f7cbe3972584339aeef459e779af47d8989762f46d947687c8927` |
| `tests/mission06-canonical-contradiction.test.ts` | `6f7f4935a68fb591ee431fde915849a6ea4158a2725a2aaf7af550001ec06e64` |
| `tests/mission06-adversarial-suite.test.ts` | `cdf6ac29316daff5aa05881b55c8f6484c6a289a9a451da4e685f0de9ce7b2dd` |
| `docs/mission06-acceptance-matrix.md` | `15535c6710642960e7d2ddf5e83dc8bd9920327727774ff7d65aac996a681f44` |
| `docs/mission06-semantic-decisions.md` | `189be98a0b1d83e450f903a6ccaa9ad91743eb34115ef0204dc7189dc00f36aa` |
| Pre-campaign checkpoint | `1997048fd7ee3a251b31d1c4afe22f41e873446bfcba36600f8f1febae2e7852` |
| Implementation checkpoint | `6b46323d36cecdcae11ec00e2967c985c1631d6080ed3730f2686f46365619b3` |

## 7. Checkpoints

- `checkpoints/campaign-pre/` — pre-campaign baseline (preserved).
- `checkpoints/mission06-impl/` — implementation-stage checkpoint (preserved).
- Prior checkpoints are never deleted.

## 8. Mission07/08

No Mission07/08 spec exists in the repo. Per the campaign, no spec was invented. Mission07/08
are **not started**. See `docs/mission07-08-readiness.md`.

## 9. Guardrail confirmations (explicit)

- ✅ No hosted Supabase / `db push` / migration repair / bulk-application / marking-applied.
- ✅ No Stripe / billing / subscription changes.
- ✅ No deploy / publish / branch push / merge.
- ✅ No real job applications / external user actions.
- ✅ No Dropbox.
- ✅ No destructive Git (no clean/reset/stash/revert).
- ✅ No mock AI providers in production.
- ✅ No invented Mission07/08 specs.
- ✅ npm-audit critical cross-spawn finding kept VISIBLE, not suppressed.

## 10. Round 2 — independent-review defect corrections

Two residual defects (A, B) from the independent review were corrected in
`src/lib/jobs/match.ts` and their tests; the Round-1 post-correction checkpoint is preserved
unchanged as the baseline. Full detail: `docs/mission06-change-report.md` §6,
`docs/mission06-semantic-decisions.md` SD-23–SD-25, `docs/mission06-acceptance-matrix.md` §3b/4b.

### Round-2 gate evidence (actual)

| Gate | Command | Result |
|------|---------|--------|
| Typecheck | `npx tsc --noEmit` | exit 0 |
| Lint | `npx eslint src/lib/jobs/match.ts tests/mission06-*.test.ts` | exit 0, 0 errors |
| Tests | `npx vitest run` | **49 files / 440 tests PASS (exit 0)** |
| Build | `npm run build` | exit 0 |
| Migrations | `supabase/migrations` | 40 files, digest `f7395af0…` (unchanged, inspected only) |

### Round-2 artifact hashes

| Artifact | SHA-256 |
|----------|---------|
| `src/lib/jobs/match.ts` (Round-2 corrected) | `9f4196a59edb03c568a2e57f0d4fb6b11a2622949e81d82f971aeca57c97c6ae` |
| `tests/mission06-context-separation.test.ts` (new) | see manifest |
| `tests/mission06-negation-contractions.test.ts` (Defect B strengthened) | see manifest |
| `tests/mission06-requirement-extraction.test.ts` (Defect A expectations) | see manifest |

**Status:** work remains pending independent acceptance. No production integration, no
deploy/push/merge, no Round-2 Dropbox upload.

## 11. Round 3 — skill assessment and negation scope

Two further defects from an independent source review were corrected in
`src/lib/jobs/match.ts` and their tests (SD-26, SD-27). Full detail:
`mission06-change-report.md` §7, `mission06-semantic-decisions.md` SD-26–SD-27,
`mission06-acceptance-matrix.md` §5b/5c.

### Round-3 gate evidence (actual)

| Gate | Command | Result |
|------|---------|--------|
| Typecheck | `npx tsc --noEmit` | exit 0 |
| Lint | `npx eslint src/lib/jobs/match.ts tests/mission06-*.test.ts` | exit 0, 0 errors |
| Tests (full, incl. checkpoint duplicates) | `npx vitest run` | **57 files / 714 tests PASS (exit 0)** |
| Tests (canonical `tests/`) | canonical files only | **50 files / 464 tests PASS (exit 0)** |
| Build | `npm run build` | exit 0 |
| Migrations | `supabase/migrations` | 40 files, digest `f7395af0…` (unchanged, inspected only) |

### Round-3 new tests

- `tests/mission06-round3-skill-and-negation-scope.test.ts` — 24 tests covering
  Defect A skill assessment (cases 1–7 + isolation) and Defect B negation scope
  (cases 1–8 + adversarial isolation).

**Status:** work remains pending independent acceptance. No production integration,
no deploy/push/merge.

## 12. Round 4 — skill-level context, attitude scope, compound context

Three further defects from an independent source review were corrected in
`src/lib/jobs/match.ts` (SD-28, SD-29, SD-30). Full detail:
`mission06-change-report.md` §Round 4, `mission06-semantic-decisions.md`
SD-28–SD-30, `mission06-acceptance-matrix.md` §5d.

### Round-4 corrections

- **Defect A (skill-level context):** added `SKILL_LEVEL_TERMS`,
  `predicateCarriesLevel()`, `findLeveledGrounding()`, `assessSkillLevelClaim()`;
  the skill branch routes leveled context to a subject-specific level assessment;
  `evidenceHasLevelForSubject()` rewritten to be predicate-level and
  subject-specific.
- **Defect B (attitude adverbs):** added `COMPLEMENT_ADVERBIAL_TOKENS`;
  `isAttitudePredicate()` skips complement adverbials when identifying the
  predicative complement head. Added unambiguous BE-verb contractions
  (`i'm`, `you're`, `we're`, `they're`) to `CONTRACTION_EXPANSIONS`.
- **Defect C (compound context):** added `applyContextVerification()`;
  `assessQualificationClaim()` passes `contextLevel` to every component and
  verifies context per component; removed the redundant whole-text context verify
  from `assessRequirement()`.

### Round-4 gate evidence (actual)

| Gate | Command | Result |
|------|---------|--------|
| Typecheck | `npx tsc --noEmit` | exit 0 |
| Lint | `npx eslint src/lib/jobs/match.ts tests/mission06-*.test.ts` | exit 0, 0 errors |
| Tests (full, incl. checkpoint duplicates) | `npx vitest run` | **58 files / 749 tests PASS (exit 0)** |
| Tests (canonical `tests/`) | `npx vitest run --exclude 'checkpoints/**'` | **51 files / 499 tests PASS (exit 0)** |
| Tests (canonical Mission06 subset) | `npx vitest run tests/mission06 --exclude 'checkpoints/**'` | **9 files / 309 tests PASS (exit 0)** |
| Build | `npm run build` | exit 0 |
| Migrations | `supabase/migrations` | 40 files, digest `f7395af0…` (unchanged, inspected only) |

### Round-4 new tests

- `tests/mission06-round4-skill-level-attitude-compound.test.ts` — 35 tests:
  Defect A (cases 1–8 + isolation), Defect B (cases 1–8 + adversarial), Defect C
  (cases 1–7 + adversarial isolation).

### Round-4 validation environment discrepancy

The Round 3 validation logs report Node `v22.22.3`, npm `10.9.8`, and Next.js
`15.5.29`. The previously documented Meridian environment was Next.js `16.4.6`
and Node `24.16.0`. The discrepancy is explained by the actual workspace
runtime, which is authoritative:

| Item | Value | Source |
|------|-------|--------|
| `node --version` | `v22.22.3` | live `node --version` |
| `npm --version` | `10.9.8` | live `npm --version` |
| installed Next.js | `15.5.29` | `node_modules/next/package.json` |
| `package.json` `next` | `^15.2.4` | `package.json` |
| lockfile identity | SHA256 `d2a64cde1a46db71250b39430c1e8dbd45232feda846dd4cf3738e3f476eac79` | `package-lock.json` |
| lockfile `next` | `15.5.29` | `package-lock.json` |
| lockfile `typescript` | `5.9.3` | `package-lock.json` |
| lockfile `vitest` | `5.1.1` | `package-lock.json` |
| lockfile `eslint` | `9.39.5` | `package-lock.json` |
| lockfile `eslint-config-next` | `15.5.29` | `package-lock.json` |
| `.nvmrc` | `22` | `.nvmrc` |

The Round 3 logs are correct for **this** workspace: `.nvmrc` pins Node `22`,
`package.json` declares `next ^15.2.4`, and the lockfile resolves Next.js to
`15.5.29`. The `Next.js 16.4.6` / `Node 24.16.0` reference does not match any
file in this workspace and corresponds to a different/imagined environment. No
project dependencies were changed to make versions match. Configuration files
(`tsconfig.json`, `vitest.config.mts`, `eslint.config.mjs`, `next.config.ts`) are
preserved in the Round 4 checkpoint under `config/`.

**Status:** Round 4 work remains pending independent acceptance. No production
integration, no deploy/push/merge.

## 13. Round 5 — predicate-level years context

One further independently identified defect was corrected in
`src/lib/jobs/match.ts` (SD-31). Full detail: `mission06-change-report.md`
§Round 5, `mission06-semantic-decisions.md` SD-31,
`mission06-acceptance-matrix.md` §5e.

### Round-5 correction

`evidenceHasYearsForSubject()` previously verified years by checking whether the
subject and the year count co-occurred anywhere in the same statement, which
attributed years from one skill to another. It now requires a single predicate
to govern the complete required subject AND carry the years duration in the same
conjunct segment of its object span (`predicateObjectCarriesYearsForSubject`,
with `OBJECT_CONJUNCTION_TOKENS` / `YEARS_UNIT_TOKENS`). Supporting compound
fixes: `assessQualificationClaim()` inherits the compound claim's qualification
category for bare-subject components, and the experience branch uses
`experienceFamily = claimFamily ?? 'experience'` for bare subjects.

### Round-5 gate evidence (actual)

| Gate | Command | Result |
|------|---------|--------|
| Typecheck | `npx tsc --noEmit` | exit 0 |
| Lint | `npx eslint src/lib/jobs/match.ts tests/mission06-*.test.ts` | exit 0, 0 errors |
| Tests (full, incl. checkpoint duplicates) | `npx vitest run` | **59 files / 768 tests PASS (exit 0)** |
| Tests (canonical `tests/`) | `npx vitest run --exclude 'checkpoints/**'` | **52 files / 518 tests PASS (exit 0)** |
| Tests (canonical Mission06 subset) | `npx vitest run tests/mission06 --exclude 'checkpoints/**'` | **10 files / 328 tests PASS (exit 0)** |
| Build | `npm run build` | exit 0 |
| Migrations | `supabase/migrations` | 40 files, digest `f7395af0…` (unchanged, inspected only) |

### Round-5 new tests

- `tests/mission06-round5-years-predicate-context.test.ts` — 19 tests: required
  cases A–I plus adversarial isolation (multiple skills in one sentence,
  conjunctions, separate predicates, unrelated duration mentions, natural
  equivalent constructions, conflict, cross-subject non-leakage).

**Status:** Round 5 work remains pending independent acceptance. No production
integration, no deploy/push/merge.
