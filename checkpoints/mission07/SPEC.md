# Mission007 — Specification: Production Integration of the Mission006 Qualification Engine

**Status:** Implementation specification (authored for Mission007).
**Baseline:** Branch `arena/260b01b3-meridian` @ `99017ee9ac2119e3680400809bf65040892c68ff`.
**Protected engine:** `src/lib/jobs/match.ts` SHA256 `f2c038d0067b6ef233fe7b6efcbd97343b43c93687e58fab72dc9131570e85a5`.

## 1. Objective

Integrate the accepted Mission006 deterministic qualification and evidence engine into
Meridian's real job-matching workflow. The deterministic engine becomes the authority for
qualification status; AI becomes a downstream explainer that can never override a
deterministic result. The real production matching action must invoke the engine, the real
candidate profile and job description must feed it, and the user interface must expose the
resulting qualification assessment.

## 2. Architecture

```
Browser (jobs/[id]) ── form POST ──▶ analyzeMatch (server action, src/app/jobs/match-actions.ts)
                                           │
                                           ├─ requireUser()            → authenticated db + user
                                           ├─ fetch job + profile + career_entries
                                           ├─ buildCandidateEvidence()  → CandidateEvidence  (deterministic)
                                           ├─ AI call (optional)        → raw MatchAnalysis (explanation only)
                                           ├─ applyEvidenceSufficiencyGuard() → deterministic MatchResult
                                           └─ upsert job_matches.analysis = MatchResult

jobs/[id] page ── reads job_matches.analysis ──▶ matchResultSchema.parse ──▶ renders score + qualification assessment
```

- The engine (`src/lib/jobs/match.ts`) is **not modified**. A new integration module
  `src/lib/jobs/match-result.ts` defines the combined result schema and a thin
  `buildMatchResult()` wrapper around the engine's `applyEvidenceSufficiencyGuard()`.
- The production server action `analyzeMatch` is the single production invocation point.
- AI is strictly downstream: it supplies an explanation and a raw score that the guard caps.

## 3. Input data

**Candidate (real application data):**
- `profiles`: `summary`, `skills` (the qualification-relevant text fields).
- `career_entries`: `kind` (experience/education/project/certification/volunteering/award/
  publication), `title`, `description` — mapped directly into the engine's evidence items.

**Job (real application data):**
- `jobs.description` — the job description text used for requirement extraction.

Mapping rules:
- Only fields the engine actually consumes are mapped. No profile field is turned into a
  positive claim when absent. Missing information stays missing (UNVERIFIED).
- Career-entry `description` text is the structured evidence source; `kind`/`title` supply
  provenance.

## 4. Output data

`MatchResult` (stored in `job_matches.analysis`):
- The six `matchSchema` fields: `score`, `explanation`, `strengths`, `gaps`,
  `eligibility_concerns`, `opportunities`.
- `evidence` (optional, present for Mission007 analyses): the engine's `matchEvidenceSchema`
  — extracted `requirements` (kind, category, text, quote, context, ambiguous) plus
  deterministic buckets `unverifiedMandatory`, `contradictedMandatory`,
  `contradictedClaims`, `unverifiedClaims`, `unsupportedClaims`, and the deterministic
  `scoreCap` + `reasons`.

## 5. Deterministic assessment behavior

- Statuses: `supported`, `equivalent`, `contradicted`, `unverified`.
- Explicit exact-claim denial → CONTRADICTED.
- Positive + negative for the same exact claim → UNVERIFIED.
- Positive evidence for a different claim/category never creates or erases a contradiction.
- Years/duration evidence must associate with the correct subject and predicate.
- Compound requirements are assessed component by component.
- Missing evidence → UNVERIFIED (never fabricated, never treated as a negative).
- The score is deterministically capped; a contradicted mandatory qualification can never
  produce a high score.

## 6. AI responsibilities

AI may explain: why evidence supports a requirement, equivalence, contradiction, why
information is unverified, missing evidence, and what could clarify an assessment.

AI must NOT: upgrade UNVERIFIED to supported, downgrade CONTRADICTED, replace a
deterministic result, invent evidence, hide contradictory evidence, manufacture years, or
convert a preference into a hard requirement.

The AI explanation is stored but the deterministic `evidence` and capped `score` are the
authoritative result. If AI is unavailable or returns invalid data, a deterministic-only
result is still produced and saved.

## 7. User-facing behavior

The job-detail analysis panel displays the fit score and the existing lists, plus a
**Qualification assessment** section listing each extracted requirement with its deterministic
status (Supported / Equivalent / Contradicted / Unverified), the requirement text/quote, and
a note when information is missing or contradicted. An overall score never conceals a
contradicted mandatory qualification.

## 8. Security requirements

- Every matching request is authenticated (`requireUser`).
- Candidate identity comes from server-side authentication (`user.id`), never a client
  parameter.
- Profile/career data is fetched scoped to `user_id = user.id` under existing RLS.
- Service-role credentials and AI keys remain server-only.
- Errors redirect to safe messages; no stack traces or secrets reach the browser.
- User/job content is treated as untrusted data in prompts.

## 9. Testing requirements

- Mission006 regression suite (all existing tests) must pass.
- The eight mandatory semantic cases and year-of-experience behavior must pass.
- Integration tests for candidate mapping, job requirement mapping, all four statuses,
  compound requirements, AI separation, AI failure, and security boundaries.
- Schema tests for `matchResultSchema` (new and legacy analyses).

## 10. Regression requirements

- The engine file `src/lib/jobs/match.ts` is not modified; its SHA256 is preserved.
- Existing `matchSchema`/`matchInstruction` exports and all Mission006 tests remain intact.
- Existing jobs search, filters, job details, profile editing, authentication, and matching
  display behavior remain intact.

## 11. Explicit exclusions

- No hosted Supabase modification, migration creation/application, or `supabase db push`.
- No Stripe/billing changes.
- No production deployment or remote Git push/merge.
- No real job applications or employer submissions.
- No Mission008 work.
- No rewrite of the Mission006 engine.
- No new external infrastructure dependency.

## 12. Acceptance criteria

1. `analyzeMatch` invokes the deterministic engine via `buildMatchResult`/
   `applyEvidenceSufficiencyGuard`; the stored analysis contains deterministic evidence.
2. Real candidate profile + career entries and the real job description drive the assessment.
3. All four deterministic statuses survive the full workflow.
4. AI cannot change a deterministic status; AI failure still yields a deterministic result.
5. The job-detail UI displays requirement-level qualification status.
6. Mission006 regression suite passes; the eight mandatory cases pass.
7. Integration tests pass; TypeScript, lint, full tests, and production build pass.
8. `match.ts` SHA256 is preserved.
9. Checkpoint archive is complete and its manifest verifies.

## 13. Correction round (independent review) — addendum

This addendum records the requirements added by the independent-review correction
round. The protected Mission006 engine remains byte-for-byte unchanged.

### 13.1 Assessment coverage (no silent omission)

- A transparent coverage mechanism identifies likely requirement statements in
  recognizable job-description requirement sections and bullet lists that the
  engine's `extractRequirements` did **not** extract.
- Such statements are surfaced as **unassessed**: shown separately in the UI as
  "Not assessed by the qualification engine", with their original wording and an
  explanation that the parser did not extract them.
- **No** deterministic qualification status is invented for a statement the
  engine has not assessed — it is never labeled Supported, Contradicted,
  Equivalent or Unverified without an actual deterministic assessment.
- When coverage is incomplete, the overall assessment is visibly labeled
  **incomplete**, and its score is not presented as though every requirement was
  assessed.
- No second qualification engine and no change to Mission006's semantic rules.

### 13.2 Authoritative deterministic summary + separated AI commentary

- The deterministic assessment remains the sole authority.
- An authoritative `deterministicSummary` is generated from the actual
  qualification results and displayed prominently, including contradictions,
  missing evidence and incomplete coverage.
- AI commentary is stored separately from deterministic conclusions and is
  clearly labeled AI-generated and **non-authoritative** in both the schema and
  the UI.
- AI commentary can never replace, conceal or contradict the authoritative
  deterministic summary.
- AI-generated suggestions are clearly distinguished from evidence-backed
  findings in the existing lists.
- The deterministic score cap and all four statuses are preserved.
- The `hasAiAccess` check is failure-tolerant so an access-check failure cannot
  prevent a deterministic-only assessment.

### 13.3 Validation

TypeScript, ESLint, the full Vitest suite, all Mission006 regression tests, the
Mission007 integration tests, and the production build all pass. The engine
SHA256 (`f2c038d0…`) is verified unchanged before and after the correction.
