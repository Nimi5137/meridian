# Mission 06 — Acceptance Matrix (Fresh Rebuild + Correction)

**Status:** MISSION06 ENGINE CORRECTED (defects A/B/C fixed, Round-2 A/B refinements, Round-3 skill + negation-scope, Round-4 skill-level context + attitude adverbs + compound context, Round-5 predicate-level years context); pending independent acceptance.
**Implementation:** `src/lib/jobs/match.ts` (fresh implementation, then corrected via
independent review).
**Method:** Each row is verified against the **production-exported `assessClaim()`** via
`buildCandidateEvidence()`, and extraction rows against **`extractRequirements()`**. The
matrix is an independent acceptance artifact — it does not merely duplicate the test files;
it records the contract the engine must satisfy.

**Status legend:** `SUP` = supported/equivalent, `CON` = contradicted, `UNV` = unverified.

**Correction scope:** Defect A (requirement extraction), Defect B (negation contractions),
Defect C (bare-skill positive/negative conflicts). No production integration performed.

## 1. Mandatory contradiction semantics (13 canonical examples)

| ID | Input (evidence) | Target claim | Expected | Actual | Rationale | Regression cat. |
|----|------------------|--------------|----------|--------|-----------|-----------------|
| M01 | "I do not have AWS experience." | AWS experience | CON | CON | Explicit exact-claim negative; no positive required. | negative |
| M02 | "I use AWS. I do not have AWS experience." | AWS experience | CON | CON | Denial self-sufficient; "use" is a non-genuine positive, does not create conflict. | negative |
| M03 | "I hold AWS certification. I do not have AWS experience." | AWS certification | SUP | SUP | Positive possession grounds cert; independent of the experience denial. | positive |
| M04 | "I hold AWS certification. I do not have AWS experience." | AWS experience | CON | CON | Explicit experience denial contradicts, independent of cert positive. | negative |
| M05 | "I have Python experience. I do not have AWS experience." | Python experience | SUP | SUP | Positive grounded; cross-category isolation. | positive |
| M06 | "I have Python experience. I do not have AWS experience." | AWS experience | CON | CON | Exact-claim denial; Python positive does not contaminate. | negative |
| M07 | "I have AWS experience. I do not have AWS experience." | AWS experience | UNV | UNV | Same exact claim, genuine positive + genuine negative -> conflict. | conflict |
| M08 | "I do not hold AWS certification and have AWS experience." | AWS certification | CON | CON | Explicit cert-possession denial contradicts, independent of experience positive. | negative |
| M09 | "I do not hold AWS certification and have AWS experience." | AWS experience | SUP | SUP | Cert denial does not touch experience; experience positive grounds. | positive |
| M10 | "I have AWS experience and do not hold AWS certification." | AWS experience | SUP | SUP | Experience positive grounds; cert denial is category-isolated. | positive |
| M11 | "I have AWS experience and do not hold AWS certification." | AWS certification | CON | CON | Explicit cert denial contradicts; experience positive does not imply cert. | negative |
| M12 | "I hold AWS certification and am not proficient in AWS." | AWS certification | SUP | SUP | Cert positive grounds; proficiency denial is category-isolated. | positive |
| M13 | "I hold AWS certification and am not proficient in AWS." | AWS proficiency | CON | CON | Explicit proficiency denial contradicts; cert positive does not imply proficiency. | negative |

## 2. Adversarial dimensions A–H

| ID | Dimension | Input | Target claim | Expected | Actual | Rationale | Regression cat. |
|----|-----------|-------|--------------|----------|--------|-----------|-----------------|
| A01 | positive | "I have AWS experience." | AWS experience | SUP | SUP | Genuine experience positive. | positive |
| A04 | positive | "I worked with AWS." | AWS experience | SUP | SUP | Work-relation verb grounds experience without explicit "experience" token. | positive |
| A06 | positive | "I use Python." | Python | SUP | SUP | Bare skill grounded by use. | positive |
| B08 | negative | "I do not have AWS experience." (no positive anywhere) | AWS experience | CON | CON | Lone explicit denial is self-sufficient. | negative |
| C04 | conflict | "I use AWS. I do not have AWS experience." | AWS experience | CON | CON | "use" is not a genuine positive -> no conflict -> CONTRADICTED. | conflict |
| C05 | conflict | "I have AWS certification training. I do not hold AWS certification." | AWS certification | CON | CON | Training is not a genuine possession -> no conflict -> CONTRADICTED. | conflict |
| D04 | scope/list | "I hold AWS and PMP certifications." | AWS certification | SUP | SUP | Comma/list clause grounds each cert independently. | scope |
| D06 | scope/punct | "I do not, in fact, hold AWS certification." | AWS certification | CON | CON | Parenthetical interjection does not break negation scope. | scope |
| D08 | scope/contraction | "I do not hold AWS certification and hold PMP certification." | AWS certification | CON | CON | Contraction negation scoped to AWS only. | scope |
| E01 | cat-isolation | "I have AWS experience." | AWS certification | UNV | UNV | Experience does not imply certification possession. | category |
| E06 | cat-isolation | "I do not hold AWS certification, but I have AWS experience." | AWS experience | SUP | SUP | Cert denial does not contradict experience. | category |
| E08 | cat-isolation | "I am not proficient in AWS." | AWS experience | UNV | UNV | Proficiency denial does not contradict experience. | category |
| F07 | provenance | summary: "I hold AWS certification." skills: "I do not hold AWS certification." | AWS certification | UNV | UNV | Multi-field conflict on the exact claim -> UNVERIFIED. | provenance |
| F08 | provenance | summary: "I hold AWS certification." skills: "I do not have AWS experience." | AWS certification | SUP | SUP | Cross-field: cert positive in summary, experience denial in skills (different claim). | provenance |
| G01 | false-positive | "I use AWS certification management software." | AWS certification | UNV | UNV | Software-use context is not a held credential. | false-positive |
| G10 | false-positive | "My colleague holds AWS certification." | AWS certification | UNV | UNV | Third-party holder is not the candidate. | false-positive |
| G14 | false-positive | "Perhaps I hold AWS certification." | AWS certification | UNV | UNV | Hedge blocks genuine-positive grounding. | false-positive |
| G17 | false-positive | "I will obtain AWS certification." | AWS certification | UNV | UNV | Future modal = intent, not a held credential. | false-positive |
| G19 | false-positive | "I have AWS certification experience." | AWS certification | UNV | UNV | Credential-experience is not possession. | false-positive |
| H01 | regression | "I have Kubernetes experience." | K8s experience | SUP | SUP | Narrow alias equivalence (k8s -> kubernetes). | regression |
| H02 | regression | "I hold Google certification." | Google Cloud Platform certification | UNV | UNV | Multi-token subject incompleteness (subject identity). | regression |
| H03 | regression | "I hold the AWS Certified Solutions Architect credential." | AWS certification | SUP | SUP | Participle-modifier noun phrase grounded as possession. | regression |
| H04 | regression | "I am certified as an AWS Solutions Architect." | AWS certification | SUP | SUP | BE-verb + certification attribute is a genuine positive. | regression |
| H12 | regression | "I have AWS experience. I do not have AWS experience." (twice) | AWS experience | UNV | UNV | Deterministic: same input -> same status. | regression |

## 3. Corrected cases — Defect A (requirement extraction)

Verified against the production-exported `extractRequirements()`. `kind` = mandatory/preferred,
`cat` = category, `ctx` = context, `amb` = ambiguous flag.

| ID | Input (description) | Expected | Actual | Rationale |
|----|---------------------|----------|--------|-----------|
| R1 | "Must have 5 years of AWS experience." | mandatory / experience / text="AWS experience" / ctx="5 years" | same | Defect A: signal removed; qualification text isolated from the years context. |
| R2 | "At least 3 years of Python experience required." | mandatory / experience / text="Python experience" / ctx="3 years" | same | Defect A: leading filler + signal removed repeatedly; qualification isolated from years context. |
| R3 | "AWS certification is mandatory." | mandatory / certification | same | Signal phrase removed; certification isolated. |
| R4 | "Experience with Kubernetes is preferred." | preferred / experience | same | Preferred signal; no mandatory cap. |
| R5 | "A bachelor's degree is required." | mandatory / education | same | Signal removed; education isolated. |
| R6 | "Must be proficient in SQL." | mandatory / skill / text="SQL" / ctx="proficient" | same | Defect A: proficiency-level context separated from the skill qualification. |
| R7 | "No prior AWS experience required." | preferred / amb=true (NOT mandatory) | same | Negated requirement is not mandatory. |
| R8 | "Experience with AWS is a plus, not a requirement." | preferred / amb=true | same | Preferred; "not a requirement" flags ambiguity. |

## 3b. Corrected cases — Defect A (context verification)

Verified against the production-exported `assessRequirement()` via `extractRequirements()`
+ `buildCandidateEvidence()`.

| ID | Input (requirement / evidence) | Expected | Actual | Rationale |
|----|-------------------------------|----------|--------|-----------|
| A1 | req "Must have 5 years of AWS experience." / "I have AWS experience." | UNV | UNV | Qualification present, but "5 years" context not evidenced -> conservative UNVERIFIED, not SUPPORTED (SD-24). |
| A2 | req "Must have 5 years of AWS experience." / "I have 5 years of AWS experience." | SUP | SUP | Years context co-occurs with the subject -> context verified -> SUPPORTED. |
| A3 | req "Must have 3 years of Python experience." / "I have Python experience." | UNV | UNV | Generic experience does not prove the years requirement. |
| A4 | req "Must have 5 years of AWS experience." / "I have 5 years of Python experience." | UNV | UNV | Years evidence for a different subject does not satisfy the requirement. |
| A5 | req "Must have advanced AWS experience." / "I have advanced AWS experience." | SUP | SUP | Proficiency-level context co-occurs with the subject -> verified. |
| A6 | req "Must have advanced AWS experience." / "I have AWS experience." | UNV | UNV | Level context not evidenced -> conservative UNVERIFIED. |
| A7 | req "Must have 5 years of AWS experience." / "I do not have AWS experience." | CON | CON | A contradicted qualification stays CONTRADICTED despite unverifiable context. |

## 4. Corrected cases — Defect B (negation contractions)

Verified against the production-exported `assessClaim()` via `buildCandidateEvidence()`.

| ID | Input (evidence) | Target claim | Expected | Actual | Rationale |
|----|------------------|--------------|----------|--------|-----------|
| N1 | "I don't have AWS experience." | AWS experience | CON | CON | Contracted denial = spelled-out denial. |
| N2 | "I can't use Python." | Python | CON | CON | Inability to use a skill is a denial of that skill. |
| N3 | "I haven't obtained AWS certification." | AWS certification | CON | CON | Contracted present-perfect denial of possession. |
| N4 | "I won't claim AWS proficiency." | AWS proficiency | UNV | UNV | Speech-act negation is not a qualification denial. |
| N5 | "I do not have AWS experience." | AWS experience | CON | CON | Spelled-out denial consistent with N1. |
| N6 | "I won't obtain AWS certification." | AWS certification | UNV | UNV | Future intention, not a present denial (SD-20). |
| N7 | "I wouldn't say I have AWS certification." | AWS certification | UNV | UNV | Reported speech under a speech-act verb (SD-19). |
| N8 | "I don't have AWS certification. I won't obtain it next year." | AWS certification | CON | CON | Genuine denial not suppressed by a future statement. |
| N9 | "I wasn't certified in AWS." | AWS certification | CON | CON | Defect B: negated BE-verb "was certified" denies certification possession (SD-25). |
| N10 | "I was not certified in AWS." | AWS certification | CON | CON | Spelled-out BE-verb cert denial contradicts. |
| N11 | "I am not certified in AWS." | AWS certification | CON | CON | Present BE-verb cert denial contradicts. |
| N12 | "I hold AWS certification. I was not certified in AWS." | AWS certification | UNV | UNV | Genuine positive + genuine negative on the same claim -> conflict. |
| N13 | "I am not certified in AWS." | AWS experience | UNV | UNV | Cert denial does not contradict experience (category isolation). |
| N14 | "I hold AWS certification. I do not have AWS experience." | AWS certification | SUP | SUP | Cert positive not suppressed by unrelated experience denial. |

## 4b. Required regression matrix (positive/negative independence)

| ID | Input (evidence) | Target claim | Expected | Actual | Rationale |
|----|------------------|--------------|----------|--------|-----------|
| M1 | "I do not have AWS experience." | AWS experience | CON | CON | Lone explicit experience denial contradicts. |
| M2 | "I use AWS. I do not have AWS experience." | AWS experience | CON | CON | "Use" is not a genuine experience positive -> no conflict -> CONTRADICTED. |
| M3 | "I hold AWS certification. I do not have AWS experience." | AWS certification | SUP | SUP | Cert positive independent of the experience denial. |
| M4 | "I hold AWS certification. I do not have AWS experience." | AWS experience | CON | CON | Experience denial independent of the cert positive. |
| M5 | "I have Python experience. I do not have AWS experience." | Python experience | SUP | SUP | Cross-subject isolation; Python positive untouched. |
| M6 | "I have Python experience. I do not have AWS experience." | AWS experience | CON | CON | AWS denial self-sufficient; Python positive does not contaminate. |
| M7 | "I have AWS experience. I do not have AWS experience." | AWS experience | UNV | UNV | Same-claim genuine pos+neg -> conflict. |
| M8 | "I do not hold AWS certification and have AWS experience." | AWS certification | CON | CON | Cert-possession denial contradicts, independent of experience positive. |
| M9 | "I do not hold AWS certification and have AWS experience." | AWS experience | SUP | SUP | Cert denial does not touch experience. |
| M10 | "I have AWS experience. I do not have AWS certification." | AWS experience | SUP | SUP | Experience positive grounds; cert denial category-isolated. |
| M11 | "I have AWS experience. I do not have AWS certification." | AWS certification | CON | CON | Cert denial contradicts; experience positive does not imply cert. |
| M12 | "I hold AWS certification and do not have AWS proficiency." | AWS certification | SUP | SUP | Cert positive grounds; proficiency denial category-isolated. |
| M13 | "I hold AWS certification and do not have AWS proficiency." | AWS proficiency | CON | CON | Proficiency denial contradicts; cert positive does not imply proficiency. |


## 5. Corrected cases — Defect C (bare-skill conflicts)

| ID | Input (evidence) | Target claim | Expected | Actual | Rationale |
|----|------------------|--------------|----------|--------|-----------|
| C1 | "I use Python." | Python | SUP | SUP | Bare-skill genuine positive. |
| C2 | "I do not know Python." | Python | CON | CON | Explicit bare-skill denial. |
| C3 | "I use Python. I do not know Python." | Python | UNV | UNV | Same-claim pos+neg → conflict. |
| C4 | "I use Python. I do not have AWS experience." | Python | SUP | SUP | Different-category denial does not touch Python. |
| C5 | "I do not have AWS experience." | Python | UNV | UNV | No evidence about Python. |
| C6 | "I use Python. I do not know Java." | Python | SUP | SUP | Cross-skill isolation. |

## 5b. Corrected cases — Round 3 Defect A (skill assessment)

Verified against the production-exported `assessRequirement()` via `extractRequirements()`
+ `buildCandidateEvidence()`.

| ID | Requirement / evidence | Expected | Actual | Rationale |
|----|------------------------|----------|--------|-----------|
| S1 | req "Must be proficient in SQL." / "I am proficient in SQL." | SUP | SUP | Proficiency-level skill claim grounded by matching proficiency evidence (SD-26). |
| S2 | req "Must be proficient in SQL." / "I use SQL." | UNV | UNV | Use alone does not establish proficiency (SD-26). |
| S3 | req "Must be proficient in SQL." / "I am not proficient in SQL." | CON | CON | Exact proficiency denial contradicts (SD-26). |
| S4 | req "Must be proficient in SQL." / "I am proficient in SQL. I am not proficient in SQL." | UNV | UNV | Same-claim pos+neg conflict (SD-26). |
| S5 | req "Must have SQL skills." / "I use SQL." | SUP | SUP | General skill claim grounded by use; "skills" is a category marker (SD-26). |
| S6 | req "Must be proficient in SQL." / "I am proficient in Python." | UNV | UNV | Different-skill positive does not satisfy SQL (SD-26). |
| S7 | req "Must be proficient in SQL." / "I am not proficient in Python." | UNV | UNV | Different-skill denial does not contradict SQL (SD-26). |
| S8 | "I am proficient in SQL." / "SQL experience" / "SQL certification" | UNV / UNV | UNV / UNV | Proficiency evidence does not imply experience or certification (SD-26). |

## 5c. Corrected cases — Round 3 Defect B (negation scope)

Verified against the production-exported `assessClaim()` via `buildCandidateEvidence()`.

| ID | Input (evidence) | Target claim | Expected | Actual | Rationale |
|----|------------------|--------------|----------|--------|-----------|
| B1 | "I am not experienced in AWS." | AWS experience | CON | CON | Direct BE-verb qualification denial (SD-27). |
| B2 | "I do not have AWS experience." | AWS experience | CON | CON | Possession-verb denial (SD-27). |
| B3 | "I am not interested in AWS experience." | AWS experience | UNV | UNV | Attitude predicate negation is not a qualification denial (SD-27). |
| B4 | "I am unhappy with my AWS experience." | AWS experience | UNV | UNV | Attitude predicate is not a genuine positive (SD-27). |
| B5 | "I have AWS experience. I am not interested in AWS experience." | AWS experience | SUP | SUP | Positive grounds; attitude negation does not contradict (SD-27). |
| B6 | "I wasn't certified in AWS." | AWS certification | CON | CON | Direct BE-verb cert denial preserved (SD-25/SD-27). |
| B7 | "I am certified in AWS. I am not certified in AWS." | AWS certification | UNV | UNV | Same-claim pos+neg conflict preserved (SD-27). |
| B8 | "I hold AWS certification. I am not experienced in AWS." | AWS certification / AWS experience | SUP / CON | SUP / CON | Category independence preserved (SD-27). |

## 5d. Corrected cases — Round 4 (skill-level context, attitude adverbs, compound context)

Verified via `assessRequirement()` (Defect A/C) and `assessClaim()` (Defect B) against
`buildCandidateEvidence()`.

**Defect A — skill-level context (SD-28):**

| ID | Requirement | Evidence | Expected | Actual | Rationale |
|----|-------------|----------|----------|--------|-----------|
| A1 | Must have advanced SQL skills. | "I have advanced SQL skills." | SUP | SUP | Leveled predicate governs subject + carries level. |
| A2 | Must have advanced SQL skills. | "I use SQL. I have advanced Python skills." | UNV | UNV | Level not linked to SQL by any single predicate. |
| A3 | Must have expert SQL skills. | "I am an expert in SQL." | SUP | SUP | BE-verb leveled predicate governs SQL + carries expert. |
| A4 | Must have intermediate SQL skills. | "I have beginner SQL skills." | UNV | UNV | Level mismatch (beginner vs intermediate). |
| A5 | Must have advanced SQL skills. | "I use SQL." | UNV | UNV | Bare use is not a level. |
| A6 | Must have advanced SQL skills. | "I am not advanced in SQL." | CON | CON | Exact-level denial (SD-28). |
| A7 | Must have advanced SQL skills. | "I have advanced Python skills. I use SQL." | UNV | UNV | Level attached to a different subject. |
| A8 | Must have advanced SQL skills. | "I am advanced. I use SQL." | UNV | UNV | Level and subject not linked by a single predicate. |

**Defect B — attitude predicates with intervening adverbs (SD-29):**

| ID | Evidence | Target claim | Expected | Actual | Rationale |
|----|----------|--------------|----------|--------|-----------|
| B1 | "I am not interested in AWS experience." | AWS experience | UNV | UNV | Attitude complement head. |
| B2 | "I am not particularly interested in AWS experience." | AWS experience | UNV | UNV | Adverb skipped; "interested" is the head. |
| B3 | "I am not really interested in AWS experience." | AWS experience | UNV | UNV | Adverb skipped; "interested" is the head. |
| B4 | "I am not at all interested in AWS experience." | AWS experience | UNV | UNV | "at"/"all" skipped; "interested" is the head. |
| B5 | "I am not experienced in AWS." | AWS experience | CON | CON | "experienced" is a qualification, not an attitude. |
| B6 | "I am not certified in AWS." | AWS certification | CON | CON | "certified" is a qualification, not an attitude. |
| B7 | "I am unhappy with my AWS experience." | AWS experience | UNV | UNV | "unhappy" is an attitude. |
| B8 | "I have AWS experience. I am not particularly interested in AWS experience." | AWS experience | SUP | SUP | Positive grounds; adverb-attitude negation does not contradict. |

**Defect C — compound context preservation (SD-30):**

| ID | Requirement | Evidence | Expected | Actual | Rationale |
|----|-------------|----------|----------|--------|-----------|
| C1 | Must be proficient in SQL and Python. | "I am proficient in SQL. I am proficient in Python." | SUP | SUP | Each component retains proficiency context. |
| C2 | Must be proficient in SQL and Python. | "I am proficient in SQL. I use Python." | UNV | UNV | Python proficiency not grounded by use. |
| C3 | Must be proficient in SQL and Python. | "I am proficient in SQL. I am not proficient in Python." | CON | CON | Python component contradicted. |
| C4 | Must be proficient in SQL and Python. | "I am proficient in SQL. I am proficient in Python. I am not proficient in Python." | UNV | UNV | Python pos+neg conflict. |
| C5 | Must have advanced SQL and Python skills. | "I am advanced in SQL. I have beginner Python skills." | UNV | UNV | Python level mismatch. |
| C6 | Must be proficient in SQL and Python. | "I am proficient in Java." | UNV | UNV | Different skill satisfies neither component. |
| C7 | Must be proficient in SQL and Python. | "I am proficient in SQL. I am proficient in Python. These are separate statements." | SUP | SUP | Context verified per component, not in one sentence. |

## 5e. Corrected cases — Round 5 (predicate-level years context)

Verified via `assessRequirement()` against `buildCandidateEvidence()`.

| ID | Requirement | Evidence | Expected | Actual | Rationale |
|----|-------------|----------|----------|--------|-----------|
| A | Must have 5 years of AWS experience. | "I have 5 years of AWS experience." | SUP | SUP | Single predicate governs AWS + carries 5 years (SD-31). |
| B | Must have 5 years of AWS experience. | "I have 5 years of Python experience and AWS experience." | UNV | UNV | 5 years attaches to Python conjunct, not AWS (SD-31). |
| C | Must have 5 years of AWS experience. | "I have 5 years of Python experience. I have AWS experience." | UNV | UNV | No single predicate governs AWS with 5 years. |
| D | Must have 5 years of AWS experience. | "I have 5 years of AWS certification training." | UNV | UNV | Certification/training context, not work experience. |
| E | Must have 5 years of AWS experience. | "I have 3 years of AWS experience." | UNV | UNV | Duration mismatch (3 vs 5). |
| F | Must have 5 years of AWS and Python experience. | "I have 5 years of AWS experience. I have 5 years of Python experience." | SUP | SUP | Each component verified per component with shared attribute. |
| G | Must have 5 years of AWS and Python experience. | "I have 5 years of AWS experience. I have 2 years of Python experience." | UNV | UNV | Python duration insufficient. |
| H | Must have 5 years of AWS experience. | "I do not have AWS experience." | CON | CON | Explicit denial outranks unverifiable context. |
| I | AWS experience. | "I have AWS experience. I do not have AWS experience." | UNV | UNV | Pos+neg conflict preserved. |

## 6. Gate summary


| Gate | Command | Result |
|------|---------|--------|
| Typecheck | `npx tsc --noEmit` | PASS (exit 0) |
| Lint | `npx eslint src/lib/jobs/match.ts tests/mission06-*.test.ts` | PASS (exit 0, 0 errors, 0 warnings) |
| Build | `npm run build` | PASS (exit 0) |
| Tests (full, incl. checkpoint duplicates) | `npx vitest run` | 59 files, 768 tests, all pass (exit 0) |
| Tests (canonical `tests/`) | `npx vitest run --exclude 'checkpoints/**'` | 52 files, 518 tests, all pass (exit 0) |
| Tests (canonical Mission06 subset) | `npx vitest run tests/mission06 --exclude 'checkpoints/**'` | 10 files, 328 tests, all pass (exit 0) |
| Canonical suite | `npx vitest run tests/mission06-canonical-contradiction.test.ts` | PASS |
| Adversarial suite | `npx vitest run tests/mission06-adversarial-suite.test.ts` | PASS |
| Existing regression | `npx vitest run tests/match.test.ts` | PASS |
| Migrations | `ls supabase/migrations/*.sql` | 40 files (unchanged; NOT modified) |
| npm audit | `npm audit` | 1 critical (cross-spawn GHSA-ghv9-86vm-4v8m) — VISIBLE, not suppressed |

**Guardrail confirmations:** No hosted Supabase/migration/Stripe/deploy/push/merge actions. No
Dropbox. No destructive Git. No mock AI providers in production. No invented Mission07/08 specs.
