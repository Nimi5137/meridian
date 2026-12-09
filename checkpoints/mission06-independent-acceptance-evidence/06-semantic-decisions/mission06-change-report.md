# Mission 06 — Change Report (Fresh Rebuild)

**Branch:** `arena/260b01b3-meridian` @ `e6f1941` (project baseline)
**Status:** MISSION06 IMPLEMENTED — all gates green. **Round 2 (independent review) corrections applied.**

## 1. What this is

A **fresh Mission06 implementation** of the qualification/evidence engine in
`src/lib/jobs/match.ts`. The original 06ZC production source is unrecoverable; this is a
**new implementation**, explicitly authorized (Path B), labeled as such — **not** a
correction of the lost 06ZC code. The recovered `recovery-06zc/` artifacts are preserved
untouched as historical reference.

## 2. Changed / added files

| File | Change | Purpose |
|------|--------|---------|
| `src/lib/jobs/match.ts` | **Rewritten** (was a 4-line stub) | Deterministic claim/evidence engine exporting `assessClaim`, `buildCandidateEvidence`, `assessRequirement`, `applyEvidenceSufficiencyGuard`, plus preserved `matchSchema`/`matchInstruction`. |
| `tests/mission06-canonical-contradiction.test.ts` | **New** | 13 mandatory canonical examples + corrected expectations (72 tests). |
| `tests/mission06-adversarial-suite.test.ts` | **New** | Adversarial suite, dimensions A–H (79 tests). |
| `docs/mission06-acceptance-matrix.md` | **New** | Traceable acceptance matrix (independent of test-implementation). |
| `docs/mission06-semantic-decisions.md` | **New** | Semantic decision log: every changed expectation + rationale. |
| `docs/mission06-change-report.md` | **New** | This report. |
| `docs/mission06-acceptance-report.md` | **New** | Acceptance report with evidence + hashes. |
| `docs/mission07-08-readiness.md` | **New** | Readiness report (no Mission07/08 spec found; strengthened Mission06 instead). |
| `tsconfig.json` | Modified | Added `recovery-06zc` to exclude (historical reference, not build). |
| `vitest.config.mts` | Modified | Added `recovery-06zc/**` to test exclude (historical reference). |
| `eslint.config.mjs` | Modified | Added `recovery-06zc/**` to ignores (historical reference). |
| `checkpoints/campaign-pre/` | New | Pre-campaign baseline checkpoint. |
| `checkpoints/mission06-impl/` | New | Implementation-stage checkpoint. |

## 3. Engine design (deterministic, no AI inference)

- **Status model:** SUPPORTED / EQUIVALENT / CONTRADICTED / UNVERIFIED.
- **Claim/evidence model:** evidence items (field, origin, statement, entryId); negation
  statements (clause, scopeTokens, negatesPossession, field); predicates (verb, isPossession,
  objectSpan, negated, intent); attribute families (certification / experience / proficiency /
  education).
- **Mandatory contradiction semantics:** explicit exact-claim negative → CONTRADICTED with no
  positive required; same exact claim positive+negative → UNVERIFIED; positive and negative
  assessed independently; cross-category/cross-sentence isolation.
- **Genuine-positive gating:** credential-training/study/intent/future/hedge/third-party
  statements do not ground a held qualification.
- **Predicate-level grounding:** a single predicate must genuinely carry the claim's
  attribute family and govern the complete subject — prevents cross-contamination.
- **No AI inference, no mock providers, no permissive silent fallback** in the engine.

## 4. Gate results

| Gate | Result |
|------|--------|
| `npx tsc --noEmit` | PASS (exit 0) |
| `npm run lint` | PASS (exit 0, 0 errors) |
| `npm run build` | PASS (exit 0) |
| `npx vitest run` | 44 files / 341 tests PASS |
| Migrations | 40 files, digest `f7395af0…` (unchanged, NOT modified) |
| `npm audit` | 1 critical (cross-spawn GHSA-ghv9-86vm-4v8m) — VISIBLE, not suppressed |

## 5. Guardrail confirmations

- No hosted Supabase / `db push` / migration repair / bulk-application / marking-applied.
- No Stripe / billing / subscription changes.
- No deploy / publish / branch push / merge.
- No real job applications / external user actions.
- No Dropbox.
- No destructive Git (no clean/reset/stash/revert).
- No mock AI providers in production.
- No invented Mission07/08 specs.

## 6. Round 2 — independent-review defect corrections

Two residual defects from the independent review were corrected in `src/lib/jobs/match.ts`
and their tests. The Round-1 post-correction checkpoint (`mission06-post-correction.zip`,
SHA256 `8b82d540…`) is preserved unchanged as the baseline.

### Defect A — separate qualification text from years/level context

- **Root cause:** `extractRequirements()` kept numeric/level tokens inside `text` while
  duplicating them in `context`, so `assessRequirement()` assessed a level-qualified string.
- **Fix:** `isolateQualification()` strips numeric-years and proficiency-level phrases
  (`CONTEXT_PHRASE_RE` / `LEVEL_CONTEXT_TOKENS`) into `context`, applied before leading-filler
  cleanup; leading-filler removal now loops so stripping a context phrase cannot expose a new
  leading filler. `extractRequirementContext()` captures level words alongside years. No
  context is silently discarded. New `verifyRequirementContext()` checks each context part
  co-occurs with the qualification subject in the evidence; an unverifiable context downgrades
  a `SUPPORTED`/`EQUIVALENT` base to `UNVERIFIED` (conservative), never reporting the full
  requirement as fully supported. `CONTRADICTED` bases are preserved.
- **Test-expectation changes (semantic justification in `docs/mission06-semantic-decisions.md`):**
  - `mission06-requirement-extraction.test.ts` case 1: `text` `"5 years of AWS experience"` →
    `"AWS experience"` (Defect A isolates the qualification).
  - case 2: `text` `"3 years of Python experience"` → `"Python experience"`.
  - case 6: category `experience` → `skill`, `text` `"proficient in SQL"` → `"SQL"`,
    added `context` = `"proficient"` ("proficient" is a level context, not the qualification).

### Defect B — explicit BE-verb certification denials must contradict

- **Root cause:** `"I wasn't certified in AWS."` uses a BE-verb predicate (`am/was certified`),
  which is not a possession verb, so `negatesPossession` was false and the denial returned
  `UNVERIFIED`.
- **Fix:** added `predicateNegatesCertPossession()` — a negated possession-verb predicate OR a
  negated BE-verb predicate whose object span carries the `certification` family negates
  certification possession. `extractNegations()` now uses it for the `negatesPossession` flag.
  This is a general predicate-classification rule, not an exact-string special-case.
- **Test-expectation changes:**
  - `mission06-negation-contractions.test.ts`: the weakened
    `"I wasn't certified in AWS."` test (which only asserted consistency with the spelled-out
    form, both `UNVERIFIED`) is strengthened to assert `CONTRADICTED`, plus explicit
    `"I was not certified in AWS."` and `"I am not certified in AWS."` cases and a
    contracted/spelled-out consistency case.

### New tests

- `tests/mission06-context-separation.test.ts` — 23 tests: Defect A extraction separation
  (required cases 1–3 plus level/years/quote/no-discard), Defect A conservative context
  assessment (required cases 4–5), Defect B BE-verb denials + independence, and the full
  required regression matrix (M1–M13).

### Round-2 gate results

| Gate | Command | Result |
|------|---------|--------|
| Typecheck | `npx tsc --noEmit` | PASS (exit 0) |
| Lint | `npx eslint src/lib/jobs/match.ts tests/mission06-*.test.ts` | PASS (exit 0, 0 errors) |
| Tests (full) | `npx vitest run` | **49 files / 440 tests PASS (exit 0)** |
| Build | `npm run build` | PASS (exit 0) |
| Migrations | `supabase/migrations` | 40 files, digest `f7395af0…` (unchanged, inspected only) |

**Not accepted here:** work remains pending independent acceptance. No production integration,
no deploy/push/merge, no Dropbox upload for Round 2.
