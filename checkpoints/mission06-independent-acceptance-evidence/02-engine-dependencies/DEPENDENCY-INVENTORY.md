# Dependency Inventory

`src/lib/jobs/match.ts` is a **self-contained module**. Its only runtime import is
`zod`. There are **no** local modules, NLP packages, or text-processing libraries
imported by the engine.

## 1. External runtime dependency

| File / package | Why it matters | Mission06 functions that depend on it | Type |
|----------------|----------------|---------------------------------------|------|
| `zod` (v4.6.7) | Runtime schema validation for `matchSchema`, `requirementSchema`, `matchEvidenceSchema`, and the engine's output schema. Used to define and validate structured outputs. | `matchSchema`, `matchInstruction` (compat exports), `requirementSchema`, `matchEvidenceSchema`, `assessMatch` output | external dependency |

## 2. Local modules

**None.** `match.ts` does not import from any local `src/` module. All of the
following engine concerns are implemented **inside** `src/lib/jobs/match.ts` itself:

| Engine concern | Location (inside `match.ts`) |
|-----------------|------------------------------|
| Tokenization and normalization | `normalizeToken`, `canonicalToken`, `canonicalSet`, `tokenize`, `contraction` expansion |
| Sentence and clause splitting | `splitSentences`, `splitClauses` |
| Negation detection and scope | `extractNegations`, `negatesPossession`, `predicateNegatesCertPossession`, `clauseNegatesSubject`, `negationContradictsClaim` |
| Predicate extraction | `clausePredicates`, predicate types (`Predicate`, `isPossession`, `objectSpan`, `negated`, `intent`) |
| Qualification-category classification | `requirementCategory`, attribute families (`certification`/`experience`/`proficiency`/`education`) |
| Requirement extraction | `extractRequirements`, `isolateQualification`, `extractRequirementContext` |
| Context extraction and verification | `extractRequirementContext`, `verifyRequirementContext`, `evidenceHasYearsForSubject`, `evidenceHasLevelForSubject` |
| Evidence collection and normalization | `buildCandidateEvidence`, evidence items (field/origin/statement/entryId) |
| Equivalence handling | `usesAlias`, alias maps (k8s→kubernetes, etc.), `equivalent` status |
| Contradiction handling | `assessQualificationClaim`, `assessGeneralClaim`, `negationContradictsClaim` |
| Scoring and score caps | `applyEvidenceSufficiencyGuard`, `MATCH_CONTRADICTED_EVIDENCE_SCORE_CAP`, `MATCH_MISSING_REQUIREMENT_EVIDENCE_CAP`, `MATCH_AMBIGUOUS_MANDATORY_CAP` |
| Evidence sufficiency guards | `applyEvidenceSufficiencyGuard`, `matchEvidenceSchema` |
| Ambiguity handling | `ambiguous` flag, `SIGNAL_PHRASES`, mandatory/preferred classification |

## 3. Type definitions and schemas

All TypeScript types and zod schemas used by the engine are defined **inside**
`match.ts`: `ClaimAssessment`, `QualificationCategory`, `ExtractedRequirement`,
`CandidateEvidence`, `EvidenceItem`, `NegationStatement`, `Predicate`,
`requirementSchema`, `matchEvidenceSchema`, `matchSchema`.

## 4. Shared constants and vocabularies

Defined inside `match.ts`: `POSSESSION_VERBS`, `BE_VERBS`, `CERTIFICATION_TERMS`,
`LEVEL_CONTEXT_TOKENS`, `CONTEXT_PHRASE_RE`, `LEADING_FILLER_RE`, `SIGNAL_PHRASES`,
`NON_POSSESSION_CONTEXT_TOKENS`, attribute-family token sets, alias maps, and the
three score-cap constants.

## 5. Relevant package versions (runtime behavior)

| Package | Version | Role |
|---------|---------|------|
| TypeScript | 5.9.3 (installed; `^5.8.2` in package.json) | typecheck gate |
| Vitest | 5.1.1 (`^5.1.1`) | test runner |
| Node | v22.22.3 (`.nvmrc` = 22; engines `^22.13.0 || ^24.0.0 || >=26.0.0`) | runtime |
| npm | 10.9.8 | package manager |
| zod | 4.6.7 (`^4.6.7`) | only runtime dependency of the engine |
| Next.js | 15.5.29 (installed; `^15.2.4`) | build gate (production app) |
| ESLint | 9.x (`^9.22.0`) + `eslint-config-next` | lint gate |

**There are no NLP or text-processing packages.** The engine is pure TypeScript
plus `zod`.
