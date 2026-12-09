# Mission007 Architecture

## Overview

Mission007 integrates the accepted Mission006 deterministic qualification/evidence
engine into Meridian's real job-matching workflow. The engine
(`src/lib/jobs/match.ts`) is the **sole authority** for qualification status. A
thin integration layer (`src/lib/jobs/match-result.ts`) combines the engine with
the existing AI match flow so that AI can only explain a result the
deterministic engine has already assessed.

The engine file is **not modified**. Mission007 adds an integration wrapper, a
production caller, and UI rendering only.

## Components

### 1. Engine — `src/lib/jobs/match.ts` (protected, unmodified)

The Mission006 deterministic engine. Exports used by Mission007:

- `buildCandidateEvidence(input)` — maps a real candidate profile + career
  entries into the engine's `CandidateEvidence` structure, preserving explicit,
  inferred, missing, and conflicting evidence without fabrication.
- `extractRequirements(description)` — maps a real job description into
  `ExtractedRequirement[]`, preserving wording, category, and
  required-vs-preferred.
- `assessRequirement(requirement, evidence)` — deterministic per-requirement
  assessment returning one of `supported | equivalent | contradicted | unverified`.
- `applyEvidenceSufficiencyGuard({description, analysis, candidateEvidence})` —
  runs the deterministic guard over a raw AI analysis, capping the score and
  producing the `MatchEvidence` buckets.
- `matchEvidenceSchema`, `matchSchema`, `MatchAnalysis`, `CandidateEvidence`,
  `ExtractedRequirement`, `AssessmentStatus`.

SHA256 of the engine (unchanged from baseline):
`f2c038d0067b6ef233fe7b6efcbd97343b43c93687e58fab72dc9131570e85a5`.

### 2. Integration layer — `src/lib/jobs/match-result.ts` (new)

A thin, typed wrapper. It does **not** reimplement qualification logic.

- `matchResultSchema` — `matchSchema` extended with optional `evidence`,
  `qualifications`, `coverage`, `deterministicSummary`, and nullable
  `aiCommentary`. All new fields are optional so pre-Mission007 plain rows
  still parse and render.
- `buildMatchResult({description, analysis, candidateEvidence, aiUsed})` —
  calls `applyEvidenceSufficiencyGuard` (score cap + evidence buckets),
  derives a per-requirement `qualifications` array via the engine's
  `assessRequirement`, runs the coverage audit, builds the authoritative
  `deterministicSummary` and evidence-backed lists, and stores AI output
  separately as `aiCommentary` (null when AI was not used).
- `detectCoverage(description, requirements)` — transparent coverage audit
  (see below).
- `buildDeterministicSummary(qualifications, coverage)` — the authoritative
  narrative.
- `DETERMINISTIC_ONLY_ANALYSIS` — fallback analysis when AI is unavailable.
- `STATUS_LABELS`, `requirementStatus`, `requirementNote` — pure, deterministic
  helpers for the UI.

The per-requirement `qualifications` carry the precise deterministic status
(including `equivalent`), so the UI can show all four statuses distinctly. The
engine's `evidence` buckets remain available for backward compatibility.

### 2b. Coverage audit (transparent; never invents a status)

`detectCoverage` scans the job description for likely requirement statements in
recognizable requirement sections (headings such as "Requirements",
"Qualifications", "Required", "Essential", "Mandatory", "Preferred") and bullet
lists. Each candidate statement is checked against the engine's extracted
requirements:

- A statement is **represented** (assessed) if the engine extracted a requirement
  whose exact quote appears in it, whose qualification tokens are all present in
  it, or which covers a bare single-token statement.
- A statement that is requirement-like (carries a requirement signal or a
  qualification/skill token) but is **not** represented is returned as
  **unassessed**.

Unassessed statements carry **no** deterministic status — they are never labeled
Supported, Contradicted, Equivalent or Unverified. The UI shows them in a
separate "Coverage audit" section as "Not assessed by the qualification
engine", with their original wording and an explanation. When any statement is
unassessed, `coverage.complete` is `false` and the UI labels the overall
assessment as **incomplete coverage** so the score is not presented as though
every requirement was assessed. Non-requirement statements (benefits, about-us
prose, perks) are not treated as requirements and are not flagged.

### 2c. Authoritative deterministic summary + separated AI commentary

- `deterministicSummary` is generated from the actual qualification results and
  coverage. It reports contradictions, unconfirmed mandatory/preferred
  requirements, and incomplete coverage. It is the authoritative narrative.
- The top-level `explanation` and the four lists (`strengths`, `gaps`,
  `eligibility_concerns`, `opportunities`) are **evidence-backed**, derived
  purely from the deterministic qualification results.
- `aiCommentary` holds the raw AI output (`score`, `explanation`, and the four
  lists) separately, always marked `nonAuthoritative: true`. AI commentary can
  never replace, conceal or contradict the deterministic summary. The UI renders
  it in a distinct "AI commentary (non-authoritative)" block.

### 3. Production caller — `src/app/jobs/match-actions.ts` (rewritten)

`analyzeMatch(form)` server action. Data flow:

1. `requireUser()` — authenticate; candidate identity comes from server-side
   auth (`user.id`), never from the client form.
2. Validate `job_id` (UUID). Malformed → redirect to `/jobs?error=Invalid job`.
3. `Promise.all` fetch: `jobs` (active, by id), `profiles` (by `user_id`),
   `career_entries` (by `user_id`, ordered, limited to 51).
4. Validate presence: missing job → redirect; missing/empty profile with no
   career entries → redirect to add-profile-first.
5. `buildCandidateEvidence({profile:{summary,skills}, careerEntries})` —
   deterministic candidate evidence from the REAL profile.
6. Strip HTML from the job description.
7. Build a **minimal candidate payload** for the AI provider, containing only
   fields genuinely relevant to job-fit analysis: `summary`, `skills`,
   `headline`, `location`, `desired_roles`, `work_preferences`, and career-entry
   details (`kind`, `title`, `organization`, `start_date`, `end_date`,
   `description`). Identity fields (`full_name`), profile timestamps
   (`updated_at`), email, and internal identifiers are deliberately excluded so
   the AI provider never receives unnecessary personal or account metadata.
   The deterministic `buildCandidateEvidence` mapping is unchanged.
8. AI is **optional and strictly downstream**: gated by `hasAiAccess`. If
   available, `aiForTask('matching')` → `trackedAdapter` → `generateStructured`
   with `matchSchema`, serializing the minimal candidate payload. Any failure
   (no config, provider error, invalid JSON, invalid structure) is caught and
   falls back to `DETERMINISTIC_ONLY_ANALYSIS`. AI never throws into the result
   path.
9. `buildMatchResult({description, analysis, candidateEvidence})` —
   deterministic guard + per-requirement assessment.
10. `matchResultSchema.safeParse` — validate the stored shape; invalid → redirect.
11. `job_matches.upsert(...)` with `provider`/`model` set to `deterministic`
    when AI was not used. Save failure → redirect (no silent success).
12. `revalidatePath` + redirect to the job with `?analyzed=1`.

### 4. UI — `src/app/jobs/[id]/page.tsx` (rewritten) and `src/app/jobs/page.tsx`

- `[id]/page.tsx` parses `matchResultSchema`. It renders the existing
  score/explanation/lists plus a new **Qualification assessment** section: one
  row per requirement with a deterministic status badge
  (`STATUS_LABELS`), the requirement text, a `Preferred requirement` marker for
  preferred requirements, an `Ambiguous wording` marker, and a
  `requirementNote`. It also renders the authoritative **deterministic
  summary**, a **coverage audit** listing unassessed statements as "Not
  assessed by the qualification engine", and a separate **AI commentary
  (non-authoritative)** block. When coverage is incomplete, the warning states
  unambiguously that the score shown is based only on requirements assessed by
  the qualification engine and does not account for the unassessed statements
  (the score is still rendered; it is never hidden).
- `page.tsx` (jobs list) uses `matchResultSchema` for recent-match rendering so
  the richer stored shape parses.

## Determinism vs AI separation

- **Deterministic engine**: sole authority for qualification status and score
  cap. Every extracted requirement is assessed by `assessRequirement`; the score
  is capped by `applyEvidenceSufficiencyGuard`.
- **Coverage**: likely requirement statements the engine did not extract are
  surfaced transparently as unassessed (no invented status); incomplete coverage
  is labeled, so the score is never presented as complete.
- **Authoritative summary**: `deterministicSummary` is generated from the actual
  qualification results and coverage, and is displayed prominently.
- **AI**: may only supply commentary (`explanation`, `strengths`, `gaps`,
  `eligibility_concerns`, `opportunities`, and a raw `score` that the guard
  caps). AI commentary is stored separately in `aiCommentary`, marked
  non-authoritative, and rendered in a distinct block. AI cannot
  upgrade/downgrade/replace a status, invent evidence, hide contradictions,
  manufacture years, convert preference→requirement, or replace/conceal the
  deterministic summary.
- **AI failure**: malformed JSON, invalid structure, provider error, missing
  config, or an access-check failure all fall back to
  `DETERMINISTIC_ONLY_ANALYSIS`; the deterministic assessment still runs and is
  stored (`provider: 'deterministic'`). The `hasAiAccess` check is wrapped so an
  access-check failure cannot prevent the deterministic-only assessment.

## Data flow diagram

```
Form(job_id)
   │
   ▼
requireUser() ──► user.id (server-side identity)
   │
   ▼
fetch jobs / profiles(user_id) / career_entries(user_id)
   │
   ▼
buildCandidateEvidence(profile, careerEntries)  ─── deterministic ───┐
   │                                                              │
   ▼                                                              │
AI (optional) ──► generateStructured(matchSchema) ──► analysis ────┤
   │  (failure → DETERMINISTIC_ONLY_ANALYSIS)                      │
   ▼                                                              │
buildMatchResult(description, analysis, candidateEvidence) ◄─────┘
   │   • applyEvidenceSufficiencyGuard → score + evidence
   │   • assessRequirement per requirement → qualifications
   ▼
matchResultSchema.safeParse → job_matches.upsert → UI
```

## No parallel engine / no duplication

- No second qualification-status system. Statuses come only from the engine.
- No AI-prompt contradiction logic. The engine assesses; AI explains.
- No duplicate qualification logic in the integration layer — it delegates to
  engine functions (`extractRequirements`, `assessRequirement`,
  `applyEvidenceSufficiencyGuard`).

## Config / scope notes

- `tsconfig.json`, `vitest.config.mts`, `eslint.config.mjs`: added `checkpoints`
  to the existing `exclude`/`ignores` lists (mirrors the pre-existing
  `recovery-06zc` exclusion). This excludes only duplicate evidence mirrors
  under `checkpoints/`; the canonical source and tests under `src/` and `tests/`
  are unaffected and fully type-checked, linted, and tested. No canonical test
  was removed, skipped, or weakened.
