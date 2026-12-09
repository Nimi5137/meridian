# Mission016A — Mission006 Contradiction Regression Repair

**Branch:** `arena/260b01b3-meridian` (base `99017ee9`)
**Task:** Investigate and, if confirmed, repair the specific regression in the accepted
Mission006 deterministic qualification engine (contradiction rules).
**Date:** 2026-11-21 (UTC)
**Verdict:** **ACCEPTED** — the reported lone-negative defect was not reproduced;
three additional confirmed violations of explicit accepted rules were found, fixed
minimally, and covered by regression tests; all required validation passes.

## 1. Diagnosis (read-only Phase 1)

### 1.1 The reported defect (lone-negative) — NOT REPRODUCED

The reported regression was the lone-negative case: "I do not have AWS experience." →
AWS experience CONTRADICTED. This was tested exhaustively against the actual
implementation (`src/lib/jobs/match.ts`, production-exported `assessClaim()` via
`buildCandidateEvidence()`):

- **All eight canonical cases pass** (13 claim evaluations) — see
  [CANONICAL-CASES.md](CANONICAL-CASES.md) and `logs/diagnose-canonical.log`.
- **All 59 assessClaim rows of the accepted Mission006 acceptance matrix pass**
  (sections 1, 2, 4, 4b, 5: M01–M13, A01–H12, N1–N14, C1–C6) — see
  `logs/matrix-verify.log`.
- **The complete established 12-file / 377-test regression suite passes 377/377**
  (before and after the correction) — see `logs/vitest-12file-377*.log`.

The lone-negative behavior is consistent with the accepted matrix (M01/B08/M119,
SD-1): a lone explicit denial is self-sufficient and yields CONTRADICTED. The
reported discrepancy was not reproduced; no change was made for this case.

### 1.2 Additional confirmed violations (found via the mandated inspection of the 49 historical failures)

The recovered 06ZC/06R adversarial tests (`tests/mission06r-match-guard-adversarial.test.ts`,
`tests/mission06z-extended-adversarial.test.ts`) contain 49 historical failures.
Per instruction, each was inspected to identify failures that contradict **explicit**
accepted Mission006 rules. Most failures encode the old superseded 06ZC semantics
(e.g. lone-negative → UNVERIFIED) that the Semantic Decision Log explicitly corrected
(SD-1 through SD-6) — those are **not** regressions and were left untouched. Three
distinct violations of explicit accepted rules were confirmed:

**Defect 1 — Complement negation misreported as SUPPORTED (violates policy rule 1).**
"It is not true that I hold AWS certification." and "It is not the case that I have
AWS experience." are explicit negative statements about the exact claim; policy rule 1
requires CONTRADICTED. The engine returned **SUPPORTED**: the negation attaches to the
BE-verb "is" (object span `true that I hold AWS certification`), but the inner
possession predicate "hold" was not marked negated because the auxiliary-region
gap-filler test failed on the non-filler tokens `true that i`. The denial was therefore
read as a genuine positive.

**Defect 2 — Coordinated credential objects contaminated across conjuncts (violates
matrix D04 principle: "Comma/list clause grounds each cert independently").**
- "I hold AWS certification and AWS experience." → AWS certification **UNVERIFIED**
  (an "experience" token in the *other* conjunct blocked the credential segment).
- "I have AWS certification experience and PMP certification." → PMP certification
  **UNVERIFIED** (the first conjunct's "experience" token contaminated the PMP segment).

**Defect 3 — Bare-skill grounding blocked by an unrelated conjunct (violates the
bare-skill grounding rule C1/A06 and SD-17 predicate-level isolation).**
- "I do not hold AWS certification and know AWS" → "AWS skill" **UNVERIFIED**
  (a "certification" token in the other conjunct rejected the whole clause for
  bare-skill grounding, even though the "know AWS" predicate is a genuine positive).

All three defects share one root class: whole-span / whole-clause context checks
(experience-context gate, clause-level qualification-token check) and the negation
attachment gap test did not respect conjunct/predicate boundaries.

## 2. Correction (Phase 2 — minimal)

All changes are in `src/lib/jobs/match.ts`. No other source file was modified.

1. **Complement-clause negation propagation** (`clausePredicates`): a negated
   BE-verb predicate in a factive complement construction ("It is not
   true/the case/so/fact that ...") now propagates its negation to the predicates
   of the complement clause it governs. New vocabulary
   `COMPLEMENT_NEGATION_MARKERS = {true, case, so, fact}`; propagation requires the
   negated BE predicate's object span to contain "that" plus a marker.

2. **Segment-scoped credential experience-context gate**
   (`objectSpanBlocksCredentialFor`, used by `isGenuinePositivePredicate`): the
   experience/non-possession context blocks credential grounding only when the
   credential and the context lie in the **same conjunct segment**. An experience
   token in a different conjunct no longer contaminates the credential segment.
   Falls back to the full span when the required subject spans multiple segments
   (distributed plural, e.g. "I hold AWS and PMP certifications"), preserving the
   established list-clause behavior. `isGenuinePositivePredicate` now takes the
   canonical required subject tokens (both call sites already had them).

3. **Predicate-level bare-skill establishment** (`clauseEstablishesSubject`): a
   clause with predicates establishes a bare-skill subject via a single non-negated
   predicate governing the complete subject whose own span carries no qualification
   attribute; a qualification token in a different predicate/conjunct no longer
   blocks skill grounding. Clauses without a carrying predicate (e.g. a skill
   listing) keep the previous clause-level check.

### Behavior preservation

- All 59 acceptance-matrix rows still pass (`logs/matrix-verify.log`).
- Same-claim conflict handling is untouched: "I have AWS experience. I do not have
  AWS experience." → UNVERIFIED (canonical case 5, M07/H12).
- Guard behavior preserved: "I hold AWS certification training and PMP certification."
  → AWS cert UNVERIFIED (training blocks its own conjunct only); "I have AWS
  certification experience." → UNVERIFIED (G19); "I hold AWS and PMP certifications."
  → SUPPORTED (D04).
- No test was weakened, deleted, skipped, or rewritten to obtain a passing result.
  The recovered 06ZC/06R files were left untouched.

## 3. Validation (Phase 3)

| Gate | Command | Result | Exit | Log |
|------|---------|--------|------|-----|
| Focused contradiction tests | `npx vitest run tests/mission016a-contradiction-repair.test.ts` | 22/22 PASS | 0 | `logs/vitest-focused-contradiction.log` |
| Established 12-file / 377-test suite | `npx vitest run <12 files>` | 377/377 PASS | 0 | `logs/vitest-12file-377.log` |
| Established suite + new regression tests | `npx vitest run <12 files> tests/mission016a-contradiction-repair.test.ts` | 399/399 PASS (13 files) | 0 | `logs/vitest-final-13file.log` |
| Canonical 8-case diagnosis | `npx tsx .../diagnose-canonical.ts` | ALL MATCH | 0 | `logs/diagnose-canonical.log` |
| Acceptance-matrix verification | `npx tsx .../matrix-verify.ts` | ALL MATRIX ROWS PASS (59/59) | 0 | `logs/matrix-verify.log` |
| TypeScript | `npx tsc --noEmit` | PASS (no errors) | 0 | `logs/tsc.log` |
| ESLint | `npx eslint src/lib/jobs/match.ts tests/mission016a-contradiction-repair.test.ts` | PASS (0 errors, 0 warnings) | 0 | `logs/eslint.log` |
| Production build | `npm run build` | PASS | 0 | `logs/build.log` |

Recovered 06ZC/06R historical-failure count: 49 → 42 after the correction. The 7
fixed cases are exactly the confirmed violations (ZB16, ZB27, ZAB2, ZC-H01,
ZC-H02, ZC-H04, ZC-H08). The remaining 42 failures are tests encoding the old
superseded 06ZC semantics (corrected by SD-1–SD-6) or expectations not backed by any
explicit accepted rule (e.g. verbless field listings → SUPPORTED); they are
historical evidence, not regressions, and were preserved untouched. Logs:
`logs/vitest-recovered-06z-before.log`, `logs/vitest-recovered-06z-after.log`.

## 4. Source hash (before / after)

| | SHA-256 |
|---|---|
| Before (previously accepted) | `f2c038d0067b6ef233fe7b6efcbd97343b43c93687e58fab72dc9131570e85a5` |
| After (corrected) | `018156555a6768447722177a02fb86c2591084cdfc394f5de296d37394900958` |

The hash changed because `src/lib/jobs/match.ts` was corrected (three minimal,
principled fixes). The previously accepted hash is preserved here as historical
evidence; the pre-correction file copy is retained at
`match.ts.before-f2c038d0` in this checkpoint.

## 5. Scope and boundaries

- No Supabase migrations or hosted database actions.
- No Stripe/billing/authentication/unrelated-feature changes.
- No revocation repository or production persistence work.
- No deployment, publishing, push, merge, or real job applications.
- No destructive Git commands; all checkpoints and untracked files preserved.
- No Mission016B or other mission started.

## 6. Final verdict

**ACCEPTED.** The reported lone-negative defect was conclusively not reproduced
(all eight canonical cases, all 59 acceptance-matrix rows, and the full 377-test
suite pass). Three additional confirmed violations of explicit accepted rules were
reproduced, fixed with minimal principled corrections, and covered by 22 new
regression tests. All required validation (focused tests, 377-test suite,
TypeScript, ESLint, production build) passes with exit code 0.

This task establishes only the correctness of the deterministic contradiction
behavior. It does not claim production readiness.
