# Mission 06 — Acceptance Matrix (Fresh Rebuild)

**Status:** MISSION06 CANDIDATE (pending final gate).
**Implementation:** `src/lib/jobs/match.ts` (fresh implementation; NOT a correction of the lost 06ZC code).
**Method:** Each row is verified against the **production-exported `assessClaim()`** via
`buildCandidateEvidence()`. The matrix is an independent acceptance artifact — it does not
merely duplicate the test files; it records the contract the engine must satisfy.

**Status legend:** `SUP` = supported/equivalent, `CON` = contradicted, `UNV` = unverified.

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

## 3. Gate summary

| Gate | Command | Result |
|------|---------|--------|
| Typecheck | `npx tsc --noEmit` | PASS (exit 0) |
| Lint | `npm run lint` | PASS (exit 0, 0 errors) |
| Build | `npm run build` | PASS (exit 0) |
| Tests (full) | `npx vitest run` | 262 passed (incl. 151 Mission06) |
| Migrations | `ls supabase/migrations/*.sql` | 40 files (unchanged; NOT modified) |
| npm audit | `npm audit` | 1 critical (cross-spawn GHSA-ghv9-86vm-4v8m) — VISIBLE, not suppressed |

**Guardrail confirmations:** No hosted Supabase/migration/Stripe/deploy/push/merge actions. No
Dropbox. No destructive Git. No mock AI providers in production. No invented Mission07/08 specs.
