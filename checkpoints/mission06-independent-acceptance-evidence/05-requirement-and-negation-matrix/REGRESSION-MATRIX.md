# Consolidated Semantic Regression Matrix

Each required case is mapped to its actual test file and test name. All results
come from the final validation run in `../09-validation-logs/03-vitest.txt`
(49 canonical test files in `tests/`; the full run also re-collects 7 duplicate
checkpoint copies — see `README-REVIEW-GUIDE.md`).

Status legend: `CON` = CONTRADICTED, `SUP` = SUPPORTED, `UNV` = UNVERIFIED.

## A. Contradiction and negation (cases 1–8)

| # | Input → expected | Actual test file | Test name | Result | Assessment | Type |
|---|-------------------|------------------|-----------|--------|------------|------|
| 1 | `"I do not have AWS experience."` → AWS experience CON | `mission06-context-separation.test.ts` | `"I do not have AWS experience." -> AWS experience CONTRADICTED` | PASS | CON | assessment |
| 2 | `"I use AWS. I do not have AWS experience."` → AWS experience CON | `mission06-context-separation.test.ts` | `"I use AWS. I do not have AWS experience." -> CONTRADICTED` | PASS | CON | assessment |
| 3 | `"I hold AWS certification. I do not have AWS experience."` → cert SUP / exp CON | `mission06-context-separation.test.ts` | `"I hold AWS certification. I do not have AWS experience." -> cert SUPPORTED / exp CONTRADICTED` | PASS | SUP / CON | assessment |
| 4 | `"I have Python experience. I do not have AWS experience."` → Python SUP / AWS exp CON | `mission06-context-separation.test.ts` | `"I have Python experience. I do not have AWS experience." -> Python SUPPORTED / AWS exp CONTRADICTED` | PASS | SUP / CON | assessment |
| 5 | `"I have AWS experience. I do not have AWS experience."` → AWS experience UNV | `mission06-context-separation.test.ts` | `"I have AWS experience. I do not have AWS experience." -> UNVERIFIED` | PASS | UNV | assessment |
| 6 | `"I do not hold AWS certification and have AWS experience."` → cert CON / exp SUP | `mission06-context-separation.test.ts` | `"I do not hold AWS certification and have AWS experience." -> cert CONTRADICTED / exp SUPPORTED` | PASS | CON / SUP | assessment |
| 7 | `"I have AWS experience. I do not have AWS certification."` → exp SUP / cert CON | `mission06-context-separation.test.ts` | `"I have AWS experience. I do not have AWS certification." -> exp SUPPORTED / cert CONTRADICTED` | PASS | SUP / CON | assessment |
| 8 | `"I hold AWS certification and do not have AWS proficiency."` → cert SUP / proficiency CON | `mission06-context-separation.test.ts` | `"I hold AWS certification and do not have AWS proficiency." -> cert SUPPORTED / proficiency CONTRADICTED` | PASS | SUP / CON | assessment |

Additional canonical coverage for the same semantics lives in
`mission06-canonical-contradiction.test.ts` (72 tests, cases M01–M13) and
`mission06-adversarial-suite.test.ts` (79 tests, dimensions A–H).

## B. BE-verb certification denial (cases 9–14)

| # | Input → expected | Actual test file | Test name | Result | Assessment | Type |
|---|-------------------|------------------|-----------|--------|------------|------|
| 9 | `"I wasn't certified in AWS."` → AWS certification CON | `mission06-negation-contractions.test.ts` | `"I wasn't certified in AWS." -> AWS certification CONTRADICTED` | PASS | CON | assessment |
| 10 | `"I was not certified in AWS."` → AWS certification CON | `mission06-negation-contractions.test.ts` | `"I was not certified in AWS." -> AWS certification CONTRADICTED` | PASS | CON | assessment |
| 11 | `"I am not certified in AWS."` → AWS certification CON | `mission06-negation-contractions.test.ts` | `"I am not certified in AWS." -> AWS certification CONTRADICTED` | PASS | CON | assessment |
| 12 | genuine positive + negative about same AWS certification → UNV | `mission06-context-separation.test.ts` | `a positive and a negative about the same certification cancel to UNVERIFIED` | PASS | UNV | assessment |
| 13 | certification denial must not contradict AWS experience or proficiency | `mission06-context-separation.test.ts` | `a cert denial does NOT contradict AWS experience or AWS proficiency` | PASS | UNV (both) | assessment |
| 14 | positive certification not suppressed by unrelated experience denial | `mission06-context-separation.test.ts` | `a positive certification is not suppressed by an unrelated experience denial` | PASS | SUP (cert) / CON (exp) | assessment |

Additional BE-verb/contraction coverage: `mission06-negation-contractions.test.ts`
(case `contracted and spelled-out BE-verb cert denials are consistent`).

## C. Requirement extraction and context (cases 15–21)

| # | Input → expected | Actual test file | Test name | Result | Assessment | Type |
|---|-------------------|------------------|-----------|--------|------------|------|
| 15 | `"Must have 5 years of AWS experience."` → text `"AWS experience"`, context `"5 years"` | `mission06-requirement-extraction.test.ts` | `1. "Must have 5 years of AWS experience." -> mandatory, experience, "5 years"` | PASS | text/ctx as stated | extraction |
| 15b | same → quote preserved, text/context separation | `mission06-context-separation.test.ts` | `case 1: "Must have 5 years of AWS experience." separates text / context / quote` | PASS | text/ctx/quote | extraction |
| 16 | `"At least 3 years of Python experience required."` → text `"Python experience"`, context `"3 years"` | `mission06-requirement-extraction.test.ts` | `2. "At least 3 years of Python experience required." -> mandatory, experience, "3 years"` | PASS | text/ctx as stated | extraction |
| 16b | same → quote preserved | `mission06-context-separation.test.ts` | `case 2: "At least 3 years of Python experience required." separates text / context` | PASS | text/ctx/quote | extraction |
| 17 | `"Must be proficient in SQL."` → text `"SQL"`, context `"proficient"` | `mission06-requirement-extraction.test.ts` | `6. "Must be proficient in SQL." -> mandatory, skill (proficiency level in context)` | PASS | text/ctx as stated | extraction |
| 17b | same → quote preserved | `mission06-context-separation.test.ts` | `case 3: "Must be proficient in SQL." isolates SQL and captures the level` | PASS | text/ctx/quote | extraction |
| 18 | generic AWS experience without evidence of five years → not fully SUPPORTED | `mission06-context-separation.test.ts` | `case 4: AWS experience WITHOUT evidence of five years is NOT fully supported` | PASS | UNV (not SUP) | assessment |
| 19 | explicit evidence of five years of AWS experience → may be SUPPORTED | `mission06-context-separation.test.ts` | `case 5: explicit evidence of five years satisfies the years context` | PASS | SUP | assessment |
| 20 | proficiency-level requirement not satisfied by generic skill exposure | `mission06-context-separation.test.ts` | `proficiency-level context is verified against the subject in the evidence` | PASS | UNV (generic) / SUP (level evidenced) | assessment |
| 21 | unrelated mention of the same number/duration/level must not satisfy context | `mission06-context-separation.test.ts` | `years evidence for a different subject does not satisfy the requirement` | PASS | UNV | assessment |

## Cases not separately tested

All 21 required cases are represented by at least one actual test. No required
case is missing. Case 20 is covered by the level-context test above; case 21 by
the different-subject years test. Cases 15–17 each have both an extraction
assertion and a quote/context assertion.

## Note on "do not silently add or modify tests"

No tests were added or modified during this evidence-packaging task. The matrix
maps the **existing** Round-2 test suite (the state after the Round-2 correction,
which is the current source state) to the required cases.
