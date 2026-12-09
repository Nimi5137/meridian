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

## 7. Round 3 — skill assessment and negation scope

Two further defects from an independent source review were corrected in
`src/lib/jobs/match.ts` and their tests. Round 1, Round 2, and all earlier
checkpoints are preserved unchanged.

### Defect A (Round 3) — skill requirements must be assessable

- **Root cause:** `assessOneQualification()` handled `certification`, `experience`,
  and `education`, but fell through to `return unverified(...)` for the `skill`
  category. So a mandatory skill requirement (e.g. `Must be proficient in SQL.`)
  could never be SUPPORTED, even with explicit evidence.
- **Fix:** added a `skill` assessment branch. A skill requirement with a
  proficiency-level context (`proficient`/`proficiency`) is assessed as a
  **proficiency claim on the skill subject** (family `proficiency`); a skill
  requirement without such a context is assessed as a **bare-skill claim**
  (family `null`), grounded by use/knowledge. `assessQualificationClaim()` /
  `assessOneQualification()` now accept an optional `contextLevel` parameter,
  threaded from `assessRequirement()` via `requirement.context`.
- **Supporting change:** added `SKILL_TERMS = {skill, skills}` as a category
  marker (added to `CATEGORY_TOKEN_SETS.skill` and excluded from `subjectTokens`),
  so `"SQL skills"` extracts subject `SQL` (not `SQL skill`).
- **Semantic preservation:** proficiency evidence does not imply work experience or
  certification; general skill use does not imply proficiency; a different skill's
  positive/denial does not touch the target skill.

### Defect B (Round 3) — negation scope distinguishes denial from sentiment

- **Root cause:** a negated BE-verb predicate whose object span carried the
  qualification family was treated as a qualification denial. For
  `"I am not interested in AWS experience."` the BE-verb object span includes
  `not`, `AWS`, and `experience`, so the negation was attributed to the AWS
  experience claim — wrongly producing CONTRADICTED.
- **Fix:** added `ATTITUDE_PREDICATE_TERMS` (attitude/feeling/preference
  complements) and `isAttitudePredicate()`. A negated BE-verb predicate whose
  complement is an attitude term expresses an attitude toward the object, not a
  qualification — `extractNegations()` skips recording it, and
  `isGenuinePositivePredicate()` rejects it as a positive (so
  `"I am unhappy with my AWS experience."` is UNVERIFIED, not SUPPORTED).
  `predicateNegatesCertPossession()` also guards against attitude predicates.
  This is a narrow rule: direct BE-verb qualification denials
  (`"I am not experienced in AWS"`, `"I was not certified in AWS"`) still work.

### New tests

- `tests/mission06-round3-skill-and-negation-scope.test.ts` — 24 tests:
  - Defect A skill assessment: cases 1–7 (proficiency SUPPORTED / use UNVERIFIED /
    denial CONTRADICTED / conflict UNVERIFIED / general-skill SUPPORTED /
    cross-skill isolation), plus proficiency-vs-experience/certification isolation
    and bare-skill grounding.
  - Defect B negation scope: cases 1–8 (direct denials CONTRADICTED, attitude
    denials NOT CONTRADICTED, attitude+positive SUPPORTED, cert denial preserved,
    conflict preserved, category independence preserved), plus attitude-predicate
    non-grounding and adversarial isolation.

### Round-3 gate results

| Gate | Command | Result |
|------|---------|--------|
| Typecheck | `npx tsc --noEmit` | PASS (exit 0) |
| Lint | `npx eslint src/lib/jobs/match.ts tests/mission06-*.test.ts` | PASS (exit 0, 0 errors) |
| Tests (full, incl. checkpoint duplicates) | `npx vitest run` | **57 files / 714 tests PASS (exit 0)** |
| Tests (canonical `tests/`) | `npx vitest run` (canonical files) | **50 files / 464 tests PASS (exit 0)** |
| Build | `npm run build` | PASS (exit 0) |
| Migrations | `supabase/migrations` | 40 files, digest `f7395af0…` (unchanged, inspected only) |

**Not accepted here:** work remains pending independent acceptance. No production
integration, no deploy/push/merge.

## Round 4 — skill-level context, attitude scope, compound context

Mission06 Round 3 underwent independent source review and remains NOT ACCEPTED.
Three additional defects were identified and corrected in
`src/lib/jobs/match.ts` without weakening existing behavior or tests.

### Defect A — skill-level context must be tied to the correct skill

Requirement extraction recognizes `beginner`, `intermediate`, `advanced`, and
`expert` as level context, but the skill assessment branch only handled the
proficiency family (`proficient`/`proficiency`). Leveled skill requirements fell
through to the bare-skill path, and `verifyRequirementContext()` only checked
whether the level and subject occurred somewhere in the same evidence statement.
This falsely supported `Must have advanced SQL skills.` with
`I use SQL. I have advanced Python skills.`

**Correction:**

- Added `SKILL_LEVEL_TERMS = {beginner, intermediate, advanced, expert}`.
- Added `predicateCarriesLevel(p, levels)`: a predicate carries a level when the
  level token appears in its governed object span (or is the verb itself).
- Added `findLeveledGrounding()` and `assessSkillLevelClaim()`: a leveled skill
  requirement is grounded only by a single predicate that governs the complete
  required subject **and** carries the level token. A level attached to a
  different subject, or a level merely co-occurring with the subject in the same
  field, never satisfies the requirement.
- The skill branch now routes a leveled context (when no proficiency-family
  context is present) to `assessSkillLevelClaim()`.
- Rewrote `evidenceHasLevelForSubject()` to be predicate-level and
  subject-specific (a single predicate must govern the complete subject and
  carry the level), replacing the prior same-statement substring check.

**Semantic rule (Defect A, case 6):** a negated predicate that governs the
complete required subject and carries the EXACT required level is an explicit
denial of that level and yields CONTRADICTED (absent conflicting positive
evidence); otherwise a leveled requirement with no matching positive is
UNVERIFIED.

### Defect B — attitude predicate detection tolerates intervening adverbs

`isAttitudePredicate()` returned the first object token that was neither a
negation cue nor a filler, missing constructions with intervening adverbs
(`not particularly interested`, `not really interested`, `not at all
interested`).

**Correction:** added `COMPLEMENT_ADVERBIAL_TOKENS` (degree / manner / distance
adverbial modifiers). `isAttitudePredicate()` now skips negation cues, fillers,
**and** complement adverbials when identifying the predicative complement head.
This is a principled complement-adverb strategy, not one-off exceptions. Direct
BE-verb qualification denials (`not experienced`, `not certified`, `not
proficient`) are unaffected because their complement heads are qualification
terms, not attitude terms.

**Supporting parsing fix:** added unambiguous BE-verb contractions
(`i'm`, `you're`, `we're`, `they're`) to `CONTRACTION_EXPANSIONS` so first-person
attitude negations with adverbs parse correctly.

### Defect C — preserve context through compound requirement assessment

`assessQualificationClaim()` decomposed compound claims and called
`assessOneQualification()` on each component without preserving `contextLevel`,
turning a compound proficiency requirement into multiple bare-skill assessments.

**Correction:**

- Added `applyContextVerification()`, which downgrades a supported/equivalent
  component to UNVERIFIED when its context cannot be verified against that
  component's own subject (a contradicted component is left intact).
- `assessQualificationClaim()` now passes `contextLevel` to every component and
  applies context verification **per component**, so each component retains its
  relevant context and is assessed independently. Unrelated components are not
  required to appear in the same evidence sentence, and one component's context
  cannot satisfy another.
- Removed the now-redundant whole-text context verify from `assessRequirement()`
  (it is handled per component inside `assessQualificationClaim()`).

### Round-4 new tests

- `tests/mission06-round4-skill-level-attitude-compound.test.ts` — 35 tests:
  Defect A (cases 1–8 + isolation), Defect B (cases 1–8 + adversarial), Defect C
  (cases 1–7 + adversarial isolation).

### Round-4 gate results

| Gate | Command | Result |
|------|---------|--------|
| Typecheck | `npx tsc --noEmit` | PASS (exit 0) |
| Lint | `npx eslint src/lib/jobs/match.ts tests/mission06-*.test.ts` | PASS (exit 0, 0 errors) |
| Tests (full, incl. checkpoint duplicates) | `npx vitest run` | **58 files / 749 tests PASS (exit 0)** |
| Tests (canonical `tests/`) | `npx vitest run --exclude 'checkpoints/**'` | **51 files / 499 tests PASS (exit 0)** |
| Tests (canonical Mission06 subset) | `npx vitest run tests/mission06 --exclude 'checkpoints/**'` | **9 files / 309 tests PASS (exit 0)** |
| Build | `npm run build` | PASS (exit 0) |
| Migrations | `supabase/migrations` | 40 files, digest `f7395af0…` (unchanged, inspected only) |

**Not accepted here:** Round 4 work remains pending independent acceptance. No
production integration, no deploy/push/merge.

## Round 5 — predicate-level years context

Mission06 remains NOT ACCEPTED. One further independently identified defect was
corrected in `src/lib/jobs/match.ts` without weakening existing behavior or tests.

### Defect — `evidenceHasYearsForSubject()` was statement-level

`evidenceHasYearsForSubject()` verified years of experience by checking whether
the required subject and the year count occurred anywhere in the same evidence
statement (substring match). This permitted years associated with one skill to be
attributed to another:

- Requirement: `Must have 5 years of AWS experience.`
- Evidence: `I have 5 years of Python experience and AWS experience.`

The engine wrongly treated this as verified 5 years of AWS experience, because
"5 years" and "AWS" both appeared in the same statement.

### Correction

Replaced statement-level years matching with conservative **predicate-level,
segment-scoped** matching:

- Added `OBJECT_CONJUNCTION_TOKENS` (`and`/`or`/`but`/`yet`/`plus`/`also`) and
  `YEARS_UNIT_TOKENS` (`year`/`years`/`yr`/`yrs`).
- Added `predicateObjectCarriesYearsForSubject(objectTokens, years, requiredCanon)`:
  the object span is split into conjunct segments on conjunctions; the years
  duration and the complete required subject must lie in the **same conjunct
  segment** of a single predicate's object span.
- Rewrote `evidenceHasYearsForSubject()` to require a single predicate that
  governs the complete required subject (all subject tokens in the object span)
  and carries the years duration in the same segment — mirroring the
  subject-specific standard already used for level context. Negated, intent,
  reported, and attitude predicates are excluded.
- Years attached to another subject, in another predicate, or in an unrelated
  clause never satisfy the requirement. Natural equivalent constructions
  (`5 years of experience with AWS`, `AWS experience for 5 years`,
  `working with AWS for 5 years`) are preserved.

### Supporting compound-decomposition fix

Case F (`Must have 5 years of AWS and Python experience.`) exposed that
`splitCompound` decomposes `"AWS and Python experience"` into
`["AWS", "Python experience"]`, where the bare `"AWS"` component loses the
shared `experience` attribute and was assessed as a bare skill. Two supporting
fixes make the shared attribute apply to each conjunct:

- `assessQualificationClaim()` now inherits the compound claim's qualification
  category for a bare-skill component (a component that carries no attribute
  token is assessed under the claim's category, e.g. `"AWS"` under `experience`).
- The experience branch now uses `experienceFamily = claimFamily ?? 'experience'`
  so a bare subject assessed under the experience category is treated as an
  experience-family claim (not a bare-skill claim) when the claim carries no
  explicit attribute token.

### Round-5 new tests

- `tests/mission06-round5-years-predicate-context.test.ts` — 19 tests: required
  cases A–I plus adversarial isolation (multiple skills in one sentence,
  conjunctions, separate predicates, unrelated duration mentions, natural
  equivalent constructions, conflict, cross-subject non-leakage).

### Round-5 gate results

| Gate | Command | Result |
|------|---------|--------|
| Typecheck | `npx tsc --noEmit` | PASS (exit 0) |
| Lint | `npx eslint src/lib/jobs/match.ts tests/mission06-*.test.ts` | PASS (exit 0, 0 errors) |
| Tests (full, incl. checkpoint duplicates) | `npx vitest run` | **59 files / 768 tests PASS (exit 0)** |
| Tests (canonical `tests/`) | `npx vitest run --exclude 'checkpoints/**'` | **52 files / 518 tests PASS (exit 0)** |
| Tests (canonical Mission06 subset) | `npx vitest run tests/mission06 --exclude 'checkpoints/**'` | **10 files / 328 tests PASS (exit 0)** |
| Build | `npm run build` | PASS (exit 0) |
| Migrations | `supabase/migrations` | 40 files, digest `f7395af0…` (unchanged, inspected only) |

**Not accepted here:** Round 5 work remains pending independent acceptance. No
production integration, no deploy/push/merge.
