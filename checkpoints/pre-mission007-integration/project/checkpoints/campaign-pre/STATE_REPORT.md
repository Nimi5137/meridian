# Mission06 Campaign — State Report (Pre-Implementation)

**Timestamp:** 2026-12-02T22:10Z (UTC)
**Branch:** `arena/260b01b3-meridian` @ `e6f1941` (fast-forwarded from stale `99017ee` to the remote project baseline)
**Status:** Mission06 rebuild about to begin (Path B).

## 1. Actual state established

### 1.1 Repository baseline
- The local checkout was a stale bare commit (`99017ee`, only `README.md`). The remote
  branch `arena/260b01b3-meridian` held the real project at `e6f1941` (218 tracked files).
- A non-destructive fast-forward (`git merge --ff-only`) brought the full project into the
  working tree. No destructive Git commands were used. The `recovery-06zc/` artifacts and the
  pre-campaign checkpoint were preserved.
- Project: Next.js career workspace ("career-agent"). Deterministic job-match engine does
  **not** exist in the baseline; `src/lib/jobs/match.ts` is a 4-line stub exporting only
  `matchSchema` and `matchInstruction` (an AI-output schema). Match analysis is currently
  entirely AI-driven via `src/app/jobs/match-actions.ts`.

### 1.2 Consumers of `src/lib/jobs/match.ts` (must stay compatible)
- `src/app/jobs/match-actions.ts` — imports `matchInstruction`, `matchSchema`.
- `src/app/jobs/[id]/page.tsx` — imports `matchSchema`.
- `src/app/jobs/page.tsx` — imports `matchSchema`.
- `tests/match.test.ts` — imports `matchSchema`.
- Data shapes: profile fields `summary`, `skills` (text); career entries
  `kind` (experience/education/project/certification/volunteering/award/publication),
  `title`, `organization`, `description`.

### 1.3 Recovered Mission06ZC artifacts (preserved in `recovery-06zc/`)
- `tests/mission06r-match-guard-adversarial.test.ts` — **complete** (1276 lines, 228 tests).
- `tests/mission06z-extended-adversarial.test.ts` — **content-complete** (76 cases; transcript
  collapsed blank lines, original was 569 lines).
- `match.ts` final **822 lines only** (original lines 1611–2432) — **INCOMPLETE**; the first
  1610 lines (all parsing/predicate/negation/vocabulary logic) are missing.
- `DIFF_mission06zc_tests.patch` (ZBB11/ZBB12 supersession) — complete.
- `ACCEPTANCE_MATRIX_52.log` — complete (52 PASS records).
- The production patch `DIFF_mission06zc.patch` is only **described**, not included.
- No checkpoint, no matrix runner source, no full workspace export was recoverable.

### 1.4 Migration state (NOT modified)
- Local baseline: **40** SQL migrations, digest `f7395af0…`.
- The campaign's approved reference is 50 migrations / digest `666b7a52…` (the lost 06ZC
  workspace state). The discrepancy is documented; **no migration file was touched**. The
  hosted Supabase project was not accessed.

## 2. Recovery decision — PATH B (fresh rebuild)

Complete recovery of the original post-06ZC production source is **not possible**: only the
final 822 lines of `match.ts` survive, the production patch is absent, and no checkpoint or
full export exists. Per the campaign authorization, this is a **fresh Mission06
implementation** on the current baseline — accurately labeled a new implementation, **not** a
correction of the lost 06ZC code. The recovered artifacts are preserved unchanged as
historical reference.

## 3. Plan

1. Implement a deterministic qualification/evidence engine in `src/lib/jobs/match.ts`
   (additive; preserves `matchSchema`/`matchInstruction`), exporting `assessClaim`,
   `buildCandidateEvidence`, `assessRequirement`, `applyEvidenceSufficiencyGuard`, and the
   status set SUPPORTED / EQUIVALENT / CONTRADICTED / UNVERIFIED.
2. Mandatory semantic policy (Part 2.2): explicit exact-claim negative → CONTRADICTED with no
   positive required; same-claim positive+negative → UNVERIFIED; category/subject isolation.
3. Tests through the production-exported `assessClaim()`: 13 canonical examples + adversarial
   suite (positive, negative, conflict, scope, category isolation, provenance, false
   positives, regression).
4. Audit recovered expectations; create versioned corrected tests; document every change.
5. Gates: full Vitest, tsc, eslint, build, migration-count check, npm audit (cross-spawn kept
   visible).
6. Checkpoints at each stage; Mission07/08 only if specs exist and gates pass.

## 4. Guardrails
No hosted Supabase/migration/Stripe/deploy/push/merge actions. No Dropbox. No destructive Git.
