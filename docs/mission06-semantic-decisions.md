# Mission 06 — Semantic Decision Log

**Context:** This is a **fresh Mission06 rebuild** (Path B), explicitly authorized because the
original 06ZC production source is unrecoverable. It is a **new implementation**, not a
correction of the lost 06ZC code. The recovered `recovery-06zc/` test files are historical
reference material and were **audited** against the campaign's mandatory contradiction
semantics.

## Policy applied

The engine implements the campaign's **mandatory contradiction semantics**:
1. An explicit, unambiguous negative statement about the exact claim → **CONTRADICTED**,
   even with no positive evidence anywhere.
2. A positive statement about another category must neither be required for nor create
   contradiction.
3. Positive and negative evidence are assessed **independently** per claim.
4. The same exact claim with both genuine positive + genuine negative → **UNVERIFIED**.
5. Different claims/categories must not contaminate.

## Audited expectations corrected (recovered 06ZC tests → new semantics)

The recovered 06ZC adversarial tests encoded several expectations that contradict the
mandatory semantics. Each is listed below with the **changed expectation** and the
**rationale**. The original recovered files are **preserved untouched**; the corrected
expectations live in `tests/mission06-canonical-contradiction.test.ts` and
`tests/mission06-adversarial-suite.test.ts`.

### SD-1: Lone explicit experience denial → CONTRADICTED (was UNVERIFIED)

- **Recovered expectation (wrong):**
  - `ZC-E10` "I have no AWS experience." → **UNVERIFIED**
  - `ZC-E11` "I lack AWS experience." → **UNVERIFIED**
- **New expectation (correct):** **CONTRADICTED**
- **Rationale:** The mandatory semantics require that an explicit, unambiguous negative
  statement about the exact claim produce CONTRADICTED **with no positive evidence required
  anywhere**. A lone denial is self-sufficient. The 06ZC expectation implicitly required a
  positive predicate to "upgrade" the denial, which contradicts rule 1.
- **Tests:** `C1`, `C2`, `C3`, `C4` in `mission06-canonical-contradiction.test.ts`.

### SD-2: "I use AWS. I do not have AWS experience." → CONTRADICTED (was UNVERIFIED)

- **Recovered expectation (wrong):** `ZC-E08` → **UNVERIFIED**
- **New expectation (correct):** **CONTRADICTED**
- **Rationale:** "I use AWS" is a **non-genuine** positive for an *experience* claim (use is
  not a work-experience relationship). Because there is no genuine positive, there is no
  conflict, so the explicit exact-claim denial yields CONTRADICTED. The 06ZC expectation
  treated any positive mention as sufficient to force UNVERIFIED, violating the
  "genuine positive" gate and rule 1.
- **Tests:** `D1`, `C04` in the adversarial suite.

### SD-3: Non-genuine positive does not create conflict → CONTRADICTED (was UNVERIFIED)

- **Recovered expectation (wrong):**
  - `ZC-E09` "I have AWS certification training. I do not have AWS experience." → **UNVERIFIED**
  - `ZC-F04` "I am studying AWS certification requirements. I do not have AWS experience." → **UNVERIFIED**
  - `ZC-F05` "I plan to obtain AWS certification. I do not have AWS experience." → **UNVERIFIED**
- **New expectation (correct):** **CONTRADICTED** (for the experience claim)
- **Rationale:** A credential-training/study/intent statement is **not a genuine positive**
  for the experience claim. Conflict (UNVERIFIED) requires a **genuine** positive. With only
  a non-genuine positive plus an explicit exact-claim denial, the result is CONTRADICTED.
- **Tests:** `D2`, `D3`, `C05` in the adversarial suite.

### SD-4: Cross-subject contamination forbidden (was UNVERIFIED on unrelated positive)

- **Recovered expectation (wrong):** `ZC-E06` "I have Python experience. I do not have AWS experience." → AWS experience **UNVERIFIED**
- **New expectation (correct):** AWS experience **CONTRADICTED**
- **Rationale:** The explicit exact-claim denial of AWS experience is self-sufficient; the
  unrelated Python positive must neither be required for nor create the contradiction. The
  06ZC expectation encoded a cross-subject dependency that rule 2 forbids.
- **Tests:** `S1`, `M06` in the canonical test.

### SD-5: Same exact claim positive + negative → UNVERIFIED (conflict), not CONTRADICTED

- **Recovered expectation (correct, preserved):** `ZC-E05` "I have AWS experience. I do not have AWS experience." → **UNVERIFIED**
- **Rationale:** When both a genuine positive and a genuine negative address the exact same
  claim, the result is UNVERIFIED (conflict), per rule 4. This expectation is **correct** and
  is preserved in the new tests (`K1`, `M07`).

### SD-6: Positive about another category is not required for contradiction

- **Recovered expectation (wrong):** Several cases required a positive predicate about the
  same subject/category before a denial could become CONTRADICTED.
- **New expectation (correct):** The denial is self-sufficient; a positive about another
  category neither helps nor is required.
- **Rationale:** Rule 2. Implemented via predicate-level grounding and independent
  per-claim assessment.
- **Tests:** `D1`–`D3`, `M02`, `M04`, `M08`, `M11`.

## New semantic decisions (fresh implementation, not corrections)

### SD-7: Attribute-family matching

- **Decision:** Attribute tokens are matched by **family** (certification / experience /
  proficiency / education), not by exact canonical token. Inflected and alias forms
  (`certified`/`certify`, `proficient`/`proficiency`, `k8s`/`kubernetes`) resolve to the same
  family. This prevents false mismatches when a claim and evidence use different surface
  forms of the same attribute.
- **Rationale:** "I am certified" and "AWS certification" are the same attribute family; exact
  token matching would wrongly treat them as different.

### SD-8: Proficiency is a distinct family from experience

- **Decision:** Proficiency and experience are **separate** attribute families. A proficiency
  denial does not contradict an experience claim, and vice versa.
- **Rationale:** The campaign requires distinguishing possession / experience /
  training/exposure/familiarity/use. Conflating proficiency with experience would cause
  cross-category contamination.

### SD-9: Participle-modifier verbs do not truncate object spans

- **Decision:** `certified`, `licensed`, `experienced` are **excluded** from the predicate
  verb set so they do not split a noun phrase's object span (e.g. "the AWS Certified
  Solutions Architect credential"). The BE verb carries them in its object span.
- **Rationale:** Treating `certified` as a predicate verb truncated "hold the AWS Certified
  Solutions Architect credential" at "Certified", losing "credential" and breaking genuine
  credential phrasing (WB13/H03).

### SD-10: BE-verb certification statements are genuine positives

- **Decision:** A BE-verb predicate whose object span carries a certification attribute
  ("I am certified") is a **genuine positive** for a certification claim.
- **Rationale:** "I am certified as an AWS Solutions Architect" is a genuine held
  certification; excluding BE-verb statements would wrongly reject it (WB14/H04).

### SD-11: Experience-relation verbs ground experience without an explicit token

- **Decision:** Verbs `work/works/worked/working` establish a genuine work-experience
  relationship even when the object span has no explicit "experience" token ("I worked with
  AWS").
- **Rationale:** Work-relation verbs are the canonical way work experience is stated;
  requiring the word "experience" would reject valid grounding (A04).

### SD-12: Non-possession contexts block genuine-positive grounding

- **Decision:** Object spans containing `training`, `software`, `workflow`, `course`,
  `exam`, `requirement`, `study`, `preparation`, `teaching`, `familiar`, `interested`,
  `management`, `reviewing` are treated as **non-possession contexts** and do not ground a
  held credential.
- **Rationale:** "I have AWS certification training" / "I use AWS certification management
  software" mention a credential but do not possess it (G19, G20, G01).

### SD-13: Intent / future-modal predicates never ground a held qualification

- **Decision:** Predicates governed by an intent verb or future modal (`plan/want/intend/
  will/shall/would`) are flagged `intent` and never ground a held credential; they are also
  excluded from genuine-positive conflict detection.
- **Rationale:** "I plan to obtain AWS certification" / "I will obtain AWS certification"
  express a future plan, not a held credential (G06, G17, G18).

### SD-14: Third-party attribution is not the candidate's qualification

- **Decision:** A clause whose predicate subject is a third-party holder (`team`,
  `colleague`, `company`, `manager`, `they`, etc.) is not a genuine positive for the
  candidate.
- **Rationale:** "My colleague holds AWS certification" describes someone else's
  credential (G10, G11).

### SD-15: Hedge markers block genuine-positive grounding

- **Decision:** Clauses containing hedge tokens (`perhaps`, `maybe`, `might`, `likely`,
  `uncertain`, etc.) do not ground a held qualification.
- **Rationale:** Hedged statements are not definite achievements (G14, G15, G16).

### SD-16: Education claims use full claim tokens as the subject

- **Decision:** For education claims where the subject IS the attribute ("master degree"),
  the full non-filler claim tokens are used as the required subject (fallback when
  `subjectTokens` is empty).
- **Rationale:** "master degree" has no separate subject token; the degree descriptor is the
  subject (A05).

### SD-17: Predicate-level grounding prevents cross-contamination

- **Decision:** Grounding requires a **single predicate** that genuinely carries the claim's
  attribute family AND governs the complete required subject. Clause-level token matching
  alone is insufficient.
- **Rationale:** "I use AWS and hold a PMP certification" must not ground AWS certification
  via the PMP clause; predicate-level matching keeps each claim's grounding independent
  (G13).

## Post-correction semantic decisions (defect A/B/C review)

The following decisions were added during the independent-review correction of the
engine. They refine the fresh implementation without weakening the policy above.

### SD-18: Contraction expansion before tokenization

- **Decision:** Common English contractions (`don't`, `can't`, `haven't`, `won't`,
  `wouldn't`, `isn't`, …) are expanded to their component words before tokenization
  (`don't` → `do not`), and possessive `'s` is stripped in `normalizeToken`.
- **Rationale:** So that contracted and spelled-out forms resolve to the same status
  (defect B). `"I don't have AWS experience"` and `"I do not have AWS experience"`
  must both yield CONTRADICTED.

### SD-19: Speech-act (meta-claim) verbs do not attribute the negation or the claim

- **Decision:** When a negation governs a speech-act verb (`say`, `claim`, `state`,
  `report`, …), it negates the act of claiming, not the qualification. Such negations
  are not recorded, and a possession governed by an intervening speech-act verb is
  marked `reported` and is neither a direct positive nor a direct denial.
- **Rationale:** `"I won't claim AWS proficiency"` and `"I wouldn't say I have AWS
  certification"` are speech acts, not qualification denials; they yield UNVERIFIED,
  not CONTRADICTED or SUPPORTED (defect B).

### SD-20: Future-modal negation is a future intention, not a denial

- **Decision:** A negation governed by a future modal (`won't obtain` = `will not
  obtain`) is flagged `intent` and is NOT recorded as a negation. A future intention
  about a claim does not suppress a genuine present denial of that claim.
- **Rationale:** `"I won't obtain AWS certification"` expresses a future plan, not a
  denial of current possession (defect B). A genuine present denial
  (`"I don't have AWS certification"`) still yields CONTRADICTED.

### SD-21: Conservative requirement extraction

- **Decision:** `extractRequirements()` isolates the qualification from the sentence
  (removing signal phrases and leading filler), classifies mandatory vs preferred,
  captures context (years / proficiency level) as a distinct field, preserves the exact
  source quotation, and marks sentences whose qualification cannot be cleanly isolated
  as ambiguous. Negated requirements ("No prior X required") are non-mandatory.
- **Rationale:** Defect A — whole-sentence passthrough was unreliable. Ambiguity is
  flagged rather than inventing a requirement.

### SD-22: Bare-skill genuine-positive grounding

- **Decision:** `isGenuinePositivePredicate()` accepts the claim's attribute family.
  For a bare-skill claim (`family === null`), a non-negated, non-intent, non-reported
  predicate governing a non-empty pure-skill object span is a genuine positive.
- **Rationale:** Defect C — `"I use Python"` grounds bare-skill SUPPORTED, while
  `"I do not know Python"` grounds CONTRADICTED, and same-claim pos+neg yields
  UNVERIFIED. This fixes the required matrix without weakening category isolation
  (SD-8, SD-12, SD-17).

## Post-correction Round 2 semantic decisions (independent review)

The following decisions were added during the **second** independent-review round, which
targeted two residual defects found in the Round-1 post-correction deliverable.

### SD-23: Qualification text is isolated from years / proficiency-level context (Defect A)

- **Decision:** `extractRequirements()` keeps the numeric-years and proficiency-level
  qualifiers **out** of `text`, storing them in the existing `context` field. `text`
  therefore isolates the qualification itself (`"AWS experience"`), `context` retains the
  qualifier (`"5 years"` / `"advanced"` / `"proficient"`), and `quote` preserves the exact
  source sentence. Leading filler removal is applied **repeatedly** so that stripping a
  context phrase cannot expose a new leading filler (`"of"`). No context is silently
  discarded.
- **Rationale:** Defect A — the Round-1 implementation kept numeric/level tokens inside
  `text` while also duplicating them in `context`, so `assessRequirement()` assessed a
  level-qualified string. A qualification must be assessed on its own terms; the qualifier
  is a separate constraint on the requirement, not part of the qualification.

### SD-24: Requirement context is verified conservatively (Defect A)

- **Decision:** After the base qualification is assessed, `assessRequirement()` verifies
  each `context` part (a years value, or a proficiency-level word) **against the
  candidate evidence**, requiring the part and the qualification subject to co-occur in
  the same evidence statement. A context part that cannot be verified downgrades a
  `SUPPORTED`/`EQUIVALENT` base assessment to `UNVERIFIED` (conservatively). A
  `CONTRADICTED` base is preserved; an unverifiable context never reports the full
  requirement as fully supported.
- **Rationale:** Defect A — generic AWS experience must not be reported as proof of five
  years. Where the evidence model cannot independently verify the context, the limitation
  is represented conservatively as UNVERIFIED, never as full support.

### SD-25: Negated BE-verb certification predicates negate certification possession (Defect B)

- **Decision:** `extractNegations()` marks a predicate as negating possession when the
  predicate is a negated possession-verb predicate **or** a negated BE-verb predicate whose
  object span carries the `certification` family. A helper `predicateNegatesCertPossession()`
  centralizes this; it is used for the `negatesPossession` flag.
- **Rationale:** Defect B — `"I wasn't certified in AWS."` uses a BE-verb predicate
  (`am/was certified`), which is not a possession verb, so the old `negatesPossession`
  check was false and the denial returned UNVERIFIED. A negated BE-verb "is certified"
  nonetheless denies possession of the certification, so it must CONTRADICTED the claim.
  This is a general predicate-classification rule, not a string special-case.


## Post-correction Round 3 semantic decisions (independent source review)

The following decisions were added during the **third** correction round, which
targeted two further defects found by an independent source review.

### SD-26: Skill requirements are assessable (Defect A, Round 3)

- **Decision:** `assessOneQualification()` now has a `skill` branch. A skill
  requirement whose context is a proficiency-level term (`proficient` /
  `proficiency`) is assessed as a **proficiency claim** on the skill subject
  (attribute family `proficiency`); a skill requirement without such a context is
  assessed as a **bare-skill claim** (family `null`), grounded by use/knowledge.
  `assessQualificationClaim()` / `assessOneQualification()` accept an optional
  `contextLevel` parameter threaded from `assessRequirement()`.
- **Supporting decision:** `SKILL_TERMS = {skill, skills}` is a category marker
  (in `CATEGORY_TOKEN_SETS.skill`, excluded from `subjectTokens`), so
  `"SQL skills"` has subject `SQL`.
- **Rationale:** Defect A (Round 3) — previously every `skill`-category requirement
  fell through to `unverified`, making it impossible to satisfy a mandatory skill
  requirement. General skill use must not imply proficiency, and proficiency
  evidence must not imply experience or certification; the family-based assessment
  preserves that isolation.

### SD-27: Attitude predicates are not qualification denials or positives (Defect B, Round 3)

- **Decision:** `ATTITUDE_PREDICATE_TERMS` holds attitude/feeling/preference
  complements. `isAttitudePredicate()` identifies a BE-verb predicate whose
  complement is an attitude term. `extractNegations()` skips recording such
  negations (they deny the attitude, not the qualification),
  `isGenuinePositivePredicate()` rejects them as positives, and
  `predicateNegatesCertPossession()` guards against them.
- **Rationale:** Defect B (Round 3) — `"I am not interested in AWS experience."`
  was wrongly CONTRADICTED because the BE-verb object span carried the experience
  family. The sentence expresses lack of interest, not lack of experience. The rule
  is narrow: direct BE-verb qualification denials (`"I am not experienced in AWS"`,
  `"I am not certified in AWS"`) are unaffected because their complements are
  qualification terms, not attitude terms.

### SD-28: Skill-level context is subject-specific (Defect A, Round 4)

- **Decision:** `SKILL_LEVEL_TERMS = {beginner, intermediate, advanced, expert}`
  are routed to a dedicated subject-specific level assessment
  (`assessSkillLevelClaim()` / `findLeveledGrounding()`), distinct from the
  proficiency family (`proficient`/`proficiency`), the experience family,
  certification, and education. A leveled skill requirement is grounded only by
  a single predicate that governs the **complete required subject** and carries
  the level token in its governed span (`predicateCarriesLevel()`).
- **Rationale:** Defect A (Round 4) — `Must have advanced SQL skills.` was
  falsely SUPPORTED by `I use SQL. I have advanced Python skills.` because the
  level and subject only co-occurred in the same field. The level must be LINKED
  to the subject by a valid predicate, not merely present in the same profile
  field. `evidenceHasLevelForSubject()` was rewritten to the same predicate-level
  standard.
- **Exact-level denial rule:** a negated predicate governing the complete
  subject and carrying the EXACT required level yields CONTRADICTED (absent
  conflicting positive); a leveled requirement with no matching positive is
  UNVERIFIED.

### SD-29: Attitude predicates tolerate intervening adverbials (Defect B, Round 4)

- **Decision:** `COMPLEMENT_ADVERBIAL_TOKENS` holds degree / manner / distance
  adverbial modifiers. `isAttitudePredicate()` identifies the predicative
  complement head as the first content token after the BE verb, skipping negation
  cues, fillers, **and** complement adverbials. If that head is an attitude term,
  the predicate is an attitude predicate.
- **Rationale:** Defect B (Round 4) — `I am not particularly interested in AWS
  experience.` was wrongly CONTRADICTED because `particularly` was treated as the
  complement head. Adverbs are adjuncts that may precede the complement head;
  skipping them is a principled complement-adverb strategy, not one-off
  exceptions. Direct BE-verb qualification denials (`not experienced`, `not
  certified`, `not proficient`) are unaffected because their complement heads are
  qualification terms.
- **Vocabulary limitation:** `COMPLEMENT_ADVERBIAL_TOKENS` is a curated list of
  common adverbial modifiers, not a full adverb lexicon. An unlisted adverb
  between the copula and an attitude complement will not be skipped, and the
  predicate may then be misclassified as a direct qualification denial.
- **Supporting fix:** unambiguous BE-verb contractions (`i'm`, `you're`, `we're`,
  `they're`) were added to `CONTRACTION_EXPANSIONS` so first-person attitude
  negations with adverbs parse. Ambiguous contractions (`he's`, `she's`, `it's`)
  are intentionally not expanded.

### SD-30: Compound requirements preserve context per component (Defect C, Round 4)

- **Decision:** `assessQualificationClaim()` passes `contextLevel` to every
  decomposed component and applies context verification **per component** via
  `applyContextVerification()`. A supported/equivalent component whose context
  cannot be verified against its own subject is downgraded to UNVERIFIED; a
  contradicted component is left intact.
- **Rationale:** Defect C (Round 4) — a compound proficiency requirement
  (`Must be proficient in SQL and Python.`) was decomposed into bare-skill
  assessments without context, so `I am proficient in SQL. I use Python.` could
  not be correctly distinguished from full support. Each component must retain
  its context and be assessed independently; unrelated components are not
  required to appear in the same evidence sentence, and one component's context
  cannot satisfy another. The existing rule that a compound requirement cannot
  be fully supported when any material component is unverified is preserved.

### SD-31: Years context is predicate-level and segment-scoped (Round 5)

- **Decision:** `evidenceHasYearsForSubject()` requires a SINGLE predicate to
  govern the complete required subject AND carry the years duration in the same
  conjunct segment of its object span. The object span is split into conjunct
  segments on conjunctions (`and`/`or`/`but`/`yet`/`plus`/`also`); the years
  duration (a numeric token followed by a years-unit token) and the complete
  required subject must lie in the same segment. Negated, intent, reported, and
  attitude predicates are excluded.
- **Rationale:** Round 5 defect — `I have 5 years of Python experience and AWS
  experience.` falsely satisfied a 5-year AWS requirement because "5 years" and
  "AWS" only co-occurred in the same statement. The duration attaches to the
  noun phrase in its own conjunct ("5 years of Python experience"), not to a
  subject introduced by a later conjunction. Predicate-level, segment-scoped
  matching prevents cross-subject attribution while preserving natural equivalent
  constructions (`5 years of experience with AWS`, `AWS experience for 5
  years`, `working with AWS for 5 years`).
- **Compound sharing:** a compound qualification claim shares its attribute across
  conjuncts. `"AWS and Python experience"` decomposes to `["AWS", "Python
  experience"]`; the bare `"AWS"` component is assessed under the claim's
  `experience` category (inherited), and the experience branch treats a bare
  subject with no explicit attribute token as an experience-family claim
  (`claimFamily ?? 'experience'`).
- **Limitation:** years are matched as a numeric token + years-unit token in the
  same conjunct segment. A duration expressed in an unlisted construction, or a
  duration that grammatically modifies a subject across a non-conjunction
  boundary the parser does not recognize, may not link reliably and yields
  UNVERIFIED (conservative).

## Files

- **Implementation:** `src/lib/jobs/match.ts` (fresh, then corrected).
- **Corrected/canonical tests:** `tests/mission06-canonical-contradiction.test.ts`.
- **Adversarial suite:** `tests/mission06-adversarial-suite.test.ts`.
- **New corrected suites:** `tests/mission06-requirement-extraction.test.ts`,
  `tests/mission06-negation-contractions.test.ts`, `tests/mission06-bare-skill-conflicts.test.ts`,
  `tests/mission06-evidence-guard.test.ts`,
  `tests/mission06-context-separation.test.ts` (Round 2 — Defect A/B regressions).
- **Recovered reference (preserved, unmodified):** `recovery-06zc/`.
- **Acceptance matrix:** `docs/mission06-acceptance-matrix.md`.
