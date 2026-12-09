# Mission06 — Independent Acceptance Checklist

The reviewer should determine each item below from the actual packaged files.
**Arena does not answer these on the reviewer's behalf.** Each item lists the
relevant source/test/document references.

**Verdict reminder:** This package does not constitute an acceptance. The
independent reviewer decides whether Mission06 is correct, complete,
regression-safe, and suitable for eventual production integration.

---

### 1. Does requirement extraction isolate the correct qualification without losing meaningful information?
**References:** `01-engine-source/match.ts.txt` (`extractRequirements`, `isolateQualification`); `03-all-tests/mission06-requirement-extraction.test.ts.txt`; `05-requirement-and-negation-matrix/REGRESSION-MATRIX.md` cases 15–17; `06-semantic-decisions/mission06-semantic-decisions.md` SD-23.

### 2. Are years, experience duration, proficiency levels, and other context independently verified?
**References:** `01-engine-source/match.ts.txt` (`verifyRequirementContext`, `evidenceHasYearsForSubject`, `evidenceHasLevelForSubject`); `03-all-tests/mission06-context-separation.test.ts.txt`; SD-24.

### 3. Can unrelated evidence accidentally satisfy a context requirement?
**References:** `01-engine-source/match.ts.txt` (`verifyRequirementContext`); `03-all-tests/mission06-context-separation.test.ts.txt` (`years evidence for a different subject does not satisfy the requirement`); REGRESSION-MATRIX case 21.

### 4. Is negation scope correct at sentence, clause, and predicate level?
**References:** `01-engine-source/match.ts.txt` (`extractNegations`, `clauseNegatesSubject`, `negationContradictsClaim`, `splitClauses`); `03-all-tests/mission06-adversarial-suite.test.ts.txt` (scope/list/punct dimensions); `03-all-tests/mission06-negation-contractions.test.ts.txt`.

### 5. Are contractions, BE verbs, possession verbs, and reported predicates handled correctly?
**References:** `01-engine-source/match.ts.txt` (`normalizeToken` contraction expansion, `predicateNegatesCertPossession`, `POSSESSION_VERBS`, `BE_VERBS`, `reported` predicates); SD-18, SD-19, SD-25; `03-all-tests/mission06-negation-contractions.test.ts.txt`.

### 6. Are positive and negative statements about different categories kept independent?
**References:** `01-engine-source/match.ts.txt` (`assessQualificationClaim`, predicate-level grounding); `03-all-tests/mission06-context-separation.test.ts.txt` (required regression matrix M1–M13); `03-all-tests/mission06-canonical-contradiction.test.ts.txt`; SD-8, SD-17.

### 7. Does an exact same-claim positive/negative conflict produce `UNVERIFIED`?
**References:** `01-engine-source/match.ts.txt` (conflict logic in `assessQualificationClaim`); REGRESSION-MATRIX case 5; `03-all-tests/mission06-context-separation.test.ts.txt`; SD-5.

### 8. Can an explicit exact-claim denial produce `CONTRADICTED` without unrelated positive evidence?
**References:** `01-engine-source/match.ts.txt` (`negationContradictsClaim`); REGRESSION-MATRIX cases 1–2; `03-all-tests/mission06-canonical-contradiction.test.ts.txt` (C1–C4); SD-1, SD-2.

### 9. Are certification, education, experience, proficiency, skill, and responsibility claims distinguished correctly?
**References:** `01-engine-source/match.ts.txt` (`requirementCategory`, attribute families, `NON_POSSESSION_CONTEXT_TOKENS`); `03-all-tests/mission06-canonical-contradiction.test.ts.txt`; `03-all-tests/mission06-bare-skill-conflicts.test.ts.txt`; SD-7, SD-8, SD-12, SD-16, SD-22.

### 10. Are ambiguous requirements treated conservatively?
**References:** `01-engine-source/match.ts.txt` (`ambiguous` flag, `SIGNAL_PHRASES`, `MATCH_AMBIGUOUS_MANDATORY_CAP`); `03-all-tests/mission06-requirement-extraction.test.ts.txt`; `03-all-tests/mission06-evidence-guard.test.ts.txt`.

### 11. Are equivalence decisions evidence-based and appropriately scoped?
**References:** `01-engine-source/match.ts.txt` (`usesAlias`, alias maps, `equivalent` status); `03-all-tests/mission06-adversarial-suite.test.ts.txt` (H01 alias, H02 subject-incompleteness); SD-7.

### 12. Can the engine produce false positive support from token overlap?
**References:** `01-engine-source/match.ts.txt` (`isGenuinePositivePredicate`, `findGroundingItem`, predicate-level grounding); `03-all-tests/mission06-adversarial-suite.test.ts.txt` (G01, G10, G14, G17, G19); SD-12, SD-14, SD-15, SD-17.

### 13. Can it produce false contradictions from shared vocabulary or unrelated negatives?
**References:** `01-engine-source/match.ts.txt` (`negationContradictsClaim`, `clauseNegatesSubject`, subject-token scope); REGRESSION-MATRIX cases 6–8, 13; `03-all-tests/mission06-context-separation.test.ts.txt`.

### 14. Are score caps and evidence-sufficiency guards consistent with the semantic statuses?
**References:** `01-engine-source/match.ts.txt` (`applyEvidenceSufficiencyGuard`, `MATCH_CONTRADICTED_EVIDENCE_SCORE_CAP`, `MATCH_MISSING_REQUIREMENT_EVIDENCE_CAP`, `MATCH_AMBIGUOUS_MANDATORY_CAP`); `03-all-tests/mission06-evidence-guard.test.ts.txt`.

### 15. Do all tests genuinely test the claimed behavior?
**References:** `03-all-tests/` (all 8 files, verbatim); `03-all-tests/TEST-INVENTORY.md`; `05-requirement-and-negation-matrix/REGRESSION-MATRIX.md`.

### 16. Were any tests weakened or removed to obtain green results?
**References:** `07-change-history/CHANGE-HISTORY.md` §7 (every expectation change with original vs new assertion and justification); `06-semantic-decisions/mission06-semantic-decisions.md` SD-1–SD-25; compare against `07-change-history/round1-independent-review-package/` and `12-historical-checkpoints/06zc-recovered/`.

### 17. Does the complete test suite pass against the exact packaged source?
**References:** `09-validation-logs/` (all four gate logs); `13-file-manifests/filesystem-manifest.txt` (source hashes); `01-engine-source/README.md` (engine SHA256). Note the disclosed checkpoint-duplication count (56 files / 690 tests full run; 49 canonical files in `tests/`).

### 18. Are there TypeScript, lint, build, or runtime problems not covered by tests?
**References:** `09-validation-logs/01-tsc.txt`, `02-eslint.txt`, `04-build.txt`; `10-project-config/` (tsconfig, eslint, vitest, next config).

### 19. Is the production integration boundary correctly understood and documented?
**References:** `08-production-integration-boundary/PRODUCTION-INTEGRATION-BOUNDARY.md`; `08-production-integration-boundary/match-actions.ts.txt`; `01-engine-source/README.md` (exports table); verify no production import of engine functions.

### 20. Is the implementation sufficiently deterministic and explainable for production use?
**References:** `01-engine-source/match.ts.txt` (no AI inference, no mock providers, rationale strings); `06-semantic-decisions/mission06-semantic-decisions.md`; `08-production-integration-boundary/`.

### 21. Are known limitations clearly represented in the output rather than hidden?
**References:** `README-REVIEW-GUIDE.md` §7 (known limitations); `01-engine-source/match.ts.txt` (UNVERIFIED rationale for unverifiable context/skill); `09-validation-logs/README.md` (disclosed count discrepancy).

### 22. Is there any unresolved defect that should prevent acceptance?
**References:** the whole package; in particular `07-change-history/CHANGE-HISTORY.md`, `06-semantic-decisions/mission06-semantic-decisions.md`, `05-requirement-and-negation-matrix/REGRESSION-MATRIX.md`, and `09-validation-logs/`. The reviewer decides.

---

**Reviewer sign-off:** Fill in verdict (ACCEPT / REJECT / NEEDS-CHANGES) and
rationale per item. This checklist is a decision aid, not an acceptance.
