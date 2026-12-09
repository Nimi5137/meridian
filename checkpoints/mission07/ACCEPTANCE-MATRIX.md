# Mission007 Acceptance Report

## Summary

Mission007 integrates the accepted Mission006 deterministic qualification/evidence
engine into Meridian's real job-matching workflow. The engine is the sole
authority for qualification status; AI is strictly downstream and validated.
This report reflects the **independent-review correction round**, which added a
transparent coverage audit (no silent omission of likely requirements) and an
authoritative deterministic summary with separated, non-authoritative AI
commentary, and the **final privacy and UI polish**, which minimizes the
personal data sent to the AI provider and corrects the incomplete-coverage score
wording. All gates pass. The protected engine is byte-identical to baseline.

## Correction round — issues addressed

**Issue 1 — Requirements can be silently omitted.** Added a transparent
coverage audit (`detectCoverage`) in the integration layer. Likely requirement
statements in recognizable requirement sections and bullet lists that the engine
did not extract are surfaced as **unassessed** — with original wording and an
explanation — and shown in a dedicated UI "Coverage audit" section as "Not
assessed by the qualification engine". No deterministic status is invented for
them, and when coverage is incomplete the overall assessment is visibly labeled
incomplete. A weak test was strengthened so an undefined value can never make it
pass. Strong coverage tests added.

**Issue 2 — AI explanation can contradict the deterministic result.** Added an
authoritative `deterministicSummary` generated from the actual qualification
results, displayed prominently. AI output is stored separately in
`aiCommentary` (marked `nonAuthoritative`), rendered in a distinct block, and
cannot replace, conceal or contradict the deterministic summary. The
evidence-backed lists are derived from the deterministic results; AI-invented
concerns/gaps stay in `aiCommentary`. The `hasAiAccess` check is now
failure-tolerant. Adversarial and invention tests added.

## Final privacy and UI polish — corrections addressed

**Privacy — minimize personal data sent to the AI provider.** The AI prompt no
longer serializes the entire `profile.data` object. It now sends an explicit
minimal candidate payload with only fields genuinely relevant to job-fit
analysis: `summary`, `skills`, `headline`, `location`, `desired_roles`,
`work_preferences`, and career-entry details (`kind`, `title`, `organization`,
`start_date`, `end_date`, `description`). `full_name`, email, profile
timestamps (`updated_at`), and internal identifiers are excluded. The
deterministic `buildCandidateEvidence` mapping is unchanged. A test captures the
actual serialized prompt and asserts the unnecessary personal fields are absent
while the relevant matching information remains present.

**UI — correct incomplete-coverage score wording.** The incomplete-coverage
warning no longer implies the score is "below" the warning. It now states
unambiguously that the score shown is based only on requirements assessed by the
qualification engine and does not account for the unassessed statements listed
below. The score is still rendered (never hidden) and the warning is preserved.
A UI test asserts the exact new wording and that the misleading wording is gone.

## Acceptance criteria

| # | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Spec + architecture + testing + security + acceptance docs | ✅ | `docs/mission07-spec.md`, `mission07-architecture.md`, `mission07-testing.md`, `mission07-security-review.md`, `mission07-acceptance-report.md` |
| 2 | Engine integration using `match.ts` APIs only; no parallel engine/duplicate logic/second status system | ✅ | `src/lib/jobs/match-result.ts` delegates to `extractRequirements`, `assessRequirement`, `applyEvidenceSufficiencyGuard`; engine unmodified |
| 2 | Map real candidate profile → `CandidateEvidence`; preserve explicit/inferred/missing/conflicting; never fabricate | ✅ | `buildCandidateEvidence` in caller + candidate-mapping tests |
| 2 | Map real job `description` → `ExtractedRequirement`; preserve wording/category/required-vs-preferred | ✅ | `extractRequirements` + job-mapping tests |
| 2 | Compound requirements per-component (AWS exp ≠ cert; cert ≠ proficiency; degree ≠ years) | ✅ | compound tests + engine regression |
| 2 | Missing evidence → UNVERIFIED (not negative); explicit negative preserved; conflict → UNVERIFIED | ✅ | status + compound tests + engine regression |
| 2 | Coverage: likely requirements in requirement sections/bullets not extracted are surfaced as unassessed (no invented status); incomplete coverage labeled | ✅ | `detectCoverage` + coverage tests + UI coverage-audit rendering |
| 3 | Production caller actually invokes deterministic assessment and stores/returns result | ✅ | `analyzeMatch` rewritten; caller test verifies upsert |
| 3 | Documented data flow | ✅ | architecture doc + code comments |
| 4 | AI separation: deterministic engine sole authority; authoritative `deterministicSummary`; AI commentary separate + non-authoritative | ✅ | AI separation + authoritative-summary tests; `aiCommentary` schema |
| 4 | AI must not upgrade/downgrade/replace status, invent evidence, hide contradictions, manufacture years, convert pref→req, or contradict the summary | ✅ | engine is authority; guard caps score; adversarial + invention tests |
| 4 | AI failure/malformed JSON/empty/access-check failure still return deterministic results; validate AI response | ✅ | `generateStructured` validates `matchSchema`; `hasAiAccess` failure-tolerant; fallback tests |
| 5 | Handle missing/incomplete profile, missing job desc, missing requirements, engine input failure, AI failure, DB failure, unauth, malformed input, exceptions | ✅ | caller failure tests (profile, job, AI, save, unauth, malformed) |
| 5 | Distinguish UNVERIFIED assessment vs technical failure; no stack traces/secrets/private data leaked; no silent failure→success | ✅ | opaque error redirects; save-failure test; no secrets in browser |
| 6 | UX: per-requirement name/status/evidence/job-req/explanation/missing-conflicting; clear labels; no misleading percentages; required vs preferred | ✅ | `[id]/page.tsx` Qualification assessment; UI render tests |
| 6 | Preserve existing job search/filters/details/profile-edit/auth/matching/responsive/loading/error states | ✅ | jobs list/detail pages preserved; only analysis section added |
| 7 | Every match request authenticated; candidate ID server-side; no cross-user access; service creds server-only; no unnecessary private data to browser; AI prompts free of unrelated private info and send only a minimal candidate payload; errors don't leak secrets; user content untrusted; rate limiting intact | ✅ | security review + minimal-AI-payload test + tests |
| 7 | Do not modify hosted DB policies/migrations | ✅ | migrations digest unchanged (`f7395af0…`, 40 files) |
| 8 | Run all Mission006 tests; verify 8 mandatory regression + year-of-experience + compound + category independence | ✅ | 330 regression tests pass; engine byte-identical |
| 8 | Integration tests: candidate mapping, job mapping, all 4 statuses, coverage audit, AI disagreement, authoritative summary, minimal AI payload, security, UI rendering | ✅ | `tests/mission07-integration.test.ts` (47 tests) |
| 8 | Full existing suite, no deleted/skipped/weakened tests | ✅ | 565 tests / 53 files pass |
| 8 | `tsc` + lint clean (no broad any/suppressions); production build passes | ✅ | tsc exit 0, eslint exit 0, `next build` exit 0 |
| 9 | No duplicate logic/circular imports/server-client boundary mistakes/N+1/unbounded data/unsafe assertions/unvalidated AI | ✅ | thin wrapper; bounded queries (limit 51); AI validated |
| 9 | Safe caching only if identity-safe; no new external infra | ✅ | no caching added; no new infra |
| 10 | Evidence package `checkpoints/mission07/` (13 files) + locally-built archive with SHA256 manifest; recovery-archive hash, engine before/after, changed-source hashes, archive SHA256 | ✅ | see `checkpoints/mission07/` |
| 11 | Restrictions (Part 2/9): no hosted Supabase/migration/Stripe/deploy/push/merge/real applications/secret changes/Mission008; no destructive git | ✅ | none performed |
| DoD | Engine hash preserved OR justified exception documented | ✅ | engine SHA256 unchanged: `f2c038d0…` |

## Verification results (real command output)

- Typecheck: `tsc --noEmit` → **exit 0**
- Lint: `eslint .` → **exit 0**
- Full suite: `vitest run` → **565 tests / 53 files passed**
- Regression: `vitest run tests/mission06-*.test.ts tests/match.test.ts` →
  **330 tests / 11 files passed**
- Integration: `vitest run tests/mission07-integration.test.ts` →
  **47 tests passed**
- Production build: `next build` → **exit 0**

Logs: `checkpoints/mission07/validation-logs/`.

## Protected-asset integrity

| Asset | SHA256 | Status |
| --- | --- | --- |
| Engine `src/lib/jobs/match.ts` (before correction) | `f2c038d0067b6ef233fe7b6efcbd97343b43c93687e58fab72dc9131570e85a5` | **baseline** |
| Engine `src/lib/jobs/match.ts` (after correction) | `f2c038d0067b6ef233fe7b6efcbd97343b43c93687e58fab72dc9131570e85a5` | **unchanged** |
| Recovery archive `checkpoints/pre-mission007-integration.zip` | `51a3247ca8bf683165750ea0d41fbfd3476c2a7e4906c1dcdc6eba01bc740a8a` | **unchanged** |
| Migrations digest (40 files) | `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d` | **unchanged** |

The protected Mission006 engine SHA-256 is identical before and after the
correction round — no engine change was required or made.

## Conclusion

All acceptance criteria are met. The Mission006 engine is integrated as the
sole qualification authority, AI is downstream and validated, the production
caller invokes the deterministic assessment and stores the result, the UI
renders per-requirement deterministic status, and all gates pass with the
protected engine and recovery archive byte-identical to baseline.
