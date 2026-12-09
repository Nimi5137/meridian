# Mission007 Testing

## Scope

Mission007 tests verify that the deterministic Mission006 engine is genuinely
integrated into the production matching workflow, that AI is strictly
downstream, that all four statuses are produced deterministically, and that
failure and security behavior is correct. No existing test was deleted,
skipped, or weakened.

## Gates (all pass, exit 0)

| Gate | Command | Result |
| --- | --- | --- |
| Typecheck | `tsc --noEmit` | exit 0, no errors |
| Lint | `eslint .` | exit 0, no errors |
| Full suite | `vitest run` | 565 tests / 53 files passed |
| Production build | `next build` | exit 0 |

Real command output is captured in
`checkpoints/mission07/validation-logs/` (`01-tsc.txt`, `02-eslint.txt`,
`03-vitest.txt`, `04-build.txt`).

## Regression (Mission006 preserved)

`tests/mission06-*.test.ts` + `tests/match.test.ts` — **330 tests / 11 files
passed** (captured in `validation-logs/regression-mission06.txt`). The engine
file is byte-identical to baseline, so all Mission006 behavior is preserved:

- 8 mandatory contradiction cases (explicit negative, conflicting, cert vs
  experience, etc.).
- Year-of-experience cases not satisfied by unrelated years.
- Compound requirements assessed per component.
- Category independence.

Engine SHA256 before == after:
`f2c038d0067b6ef233fe7b6efcbd97343b43c93687e58fab72dc9131570e85a5`.

## New integration tests — `tests/mission07-integration.test.ts` (47 tests)

### Candidate mapping
- Maps profile summary + skills into engine evidence without fabrication.
- Preserves explicit negative statements as contradicted evidence.
- Maps career entries (experience, certification, education) into evidence.
- Keeps missing evidence UNVERIFIED (never treated as negative).

### Job mapping
- Extracts mandatory and preferred requirements with correct categories.
- Does not fabricate requirements from an empty description.

### All four deterministic statuses
- Contradicted mandatory → `Contradicted`.
- Supported requirement → `Supported`.
- Unsupported/missing requirement → `Unverified`.
- `STATUS_LABELS` exposes all four labels.
- `requirementNote` derives a user-facing note per status.

### Compound requirements
- AWS experience and AWS certification assessed as separate requirements
  (cert contradicted, experience supported — not conflated).
- An unrelated years duration does not satisfy a years requirement.

### AI separation (deterministic authority)
- AI analysis claiming full support still yields a deterministic `contradicted`
  status and a capped score.
- A high AI score lacking evidence is capped.
- `DETERMINISTIC_ONLY_ANALYSIS` fallback still assesses requirements
  deterministically.

### Coverage audit (no silent omission)
- A bullet `5 years of AWS experience` under a `Requirements:` heading is flagged
  as unassessed (the engine does not extract it) — the statement is asserted to
  actually exist in `coverage.unassessed`; an undefined value never passes.
- Bare skill bullets (`Python`, `Kubernetes`) under a recognized requirements
  heading are flagged as unassessed.
- Explicitly required/preferred statements the engine already extracts are **not**
  flagged (`coverage.complete` is true).
- Non-requirement statements (benefits, about-us prose, perks) are not
  misclassified.
- A description where every likely requirement is accounted for reports
  `complete: true`.
- A description where some likely requirements remain unassessed reports
  `complete: false`.

### Authoritative deterministic summary & separated AI commentary
- Adversarial: AI returns score 100 and "Perfect match, fully qualified" while
  the candidate contradicts a mandatory requirement → status stays `contradicted`,
  score stays capped, `deterministicSummary` reports the contradiction, the
  top-level `explanation` equals the deterministic summary (not the AI text), and
  `aiCommentary` is stored separately with `nonAuthoritative: true`.
- AI-invented eligibility concerns and gaps appear **only** in `aiCommentary`,
  never in the evidence-backed lists.
- No AI commentary is stored when AI was not used.

### Schema
- New analysis (with `evidence`, `qualifications`, `coverage`,
  `deterministicSummary`, `aiCommentary`) parses.
- Pre-Mission007 plain row (no `evidence`/`qualifications`) still parses.
- Out-of-range score rejected.

### Production caller `analyzeMatch`
- Invokes the deterministic engine and upserts a `matchResultSchema` row.
- Scopes profile/career-entry queries to the authenticated user (no cross-user
  access); candidate identity from server-side auth.
- Redirects to add-profile when the profile is missing and there are no
  career entries (no save).
- Redirects on a malformed job id without querying the DB.
- Requires authentication before any DB access.
- Redirects when the job is unavailable.
- Still stores a deterministic result when AI fails after access is granted
  (`provider: 'deterministic'`).
- Still stores a deterministic result when the **access check itself fails**
  (the check is failure-tolerant and cannot prevent deterministic-only
  assessment).
- Falls back to deterministic when AI returns invalid JSON structure.
- Sends a **minimal candidate payload** to the AI provider: a test captures the
  actual serialized prompt and asserts relevant matching information (summary,
  skills, headline, location, work preferences, career-entry description) is
  present while unnecessary personal fields (`full_name`, email, profile
  timestamps, internal identifiers) are absent.
- Surfaces a save failure instead of silently succeeding.

### UI rendering
- Renders each deterministic status label (Supported / Contradicted /
  Unverified / Equivalent) for its requirement.
- Renders requirement text and the preferred-requirement marker.
- Renders the authoritative deterministic summary and the incomplete-coverage
  warning.
- Labels the incomplete-coverage warning so the score is unambiguously based on
  an incomplete assessment (asserts the exact wording that the score shown is
  based only on assessed requirements and does not account for the unassessed
  statements; asserts the misleading "score below" wording is gone while the
  score is still rendered).
- Renders unassessed requirement statements as "Not assessed", with no invented
  status.
- Renders AI commentary separately, labeled non-authoritative, alongside
  evidence-backed lists.
- Renders the deterministic disclaimer and a score capped at /100.
- Does not render the assessment when no analysis exists.

## Coverage of acceptance criteria

- Engine integration: candidate/job mapping tests + caller test.
- All four statuses: status tests + UI render test.
- AI disagreement: AI separation tests (status unchanged, score capped).
- AI failure fallback: `DETERMINISTIC_ONLY_ANALYSIS` + caller AI-failure tests.
- Security: unauth, cross-user scoping, malformed id, missing-profile.
- Failure behavior: job unavailable, save failure, AI failure — all covered.

## Test count integrity

Full suite: 518 (pre-Mission007) + 47 (new) = 565 tests, 53 files. No test was
removed or skipped. The weak compound assertion
(`expect(q?.status).not.toBe('supported')`) was strengthened to assert the
requirement actually exists and is assessed. The only config change is adding
`checkpoints/**` to the existing exclude/ignore lists (duplicate evidence
mirrors only); the canonical `tests/` directory is unaffected.
