# Mission06 — Round 5 Post-Correction Checkpoint

This checkpoint captures the Round 5 correction of the remaining independently
identified defect in Mission06. Mission06 remains **NOT ACCEPTED** pending
independent review.

## Contents

- `src/lib/jobs/match.ts.txt` — complete corrected engine source.
- `tests/` — all Mission06 test files (canonical, `.txt` copies) plus
  `match.test.ts`.
- `docs/` — the four Mission06 documents, updated with Round 5.
- `validation-logs/` — raw output + exit codes for the validation gates:
  - `01-tsc.txt` — `npx tsc --noEmit`
  - `02-eslint.txt` — `npx eslint src/lib/jobs/match.ts tests/mission06-*.test.ts`
  - `03-vitest-full.txt` — `npx vitest run` (full, incl. checkpoint duplicates)
  - `04-vitest-canonical.txt` — `npx vitest run --exclude 'checkpoints/**'`
  - `05-build.txt` — `npm run build`
- `config/` — project configuration files (`.txt` copies).
- `env/versions.txt` — Node/npm/Next.js/lockfile/config version evidence.
- `MANIFEST.sha256` — SHA256 manifest of every file in this checkpoint.

## Round 5 defect corrected

`evidenceHasYearsForSubject()` verified years of experience by checking whether
the required subject and the year count occurred anywhere in the same evidence
statement, permitting years associated with one skill to be attributed to another
(e.g. `Must have 5 years of AWS experience.` falsely satisfied by `I have 5
years of Python experience and AWS experience.`).

**Correction:** replaced statement-level years matching with conservative
predicate-level, segment-scoped matching. A single predicate must govern the
complete required subject AND carry the years duration in the same conjunct
segment of its object span (`predicateObjectCarriesYearsForSubject`, with
`OBJECT_CONJUNCTION_TOKENS` / `YEARS_UNIT_TOKENS`). Years attached to another
subject, in another predicate, or in an unrelated clause never satisfy the
requirement; natural equivalent constructions are preserved.

**Supporting compound fixes:** `assessQualificationClaim()` inherits the compound
claim's qualification category for bare-subject components, and the experience
branch uses `experienceFamily = claimFamily ?? 'experience'` for bare subjects
(SD-31).

## Gate results (Round 5)

| Gate | Result |
|------|--------|
| `npx tsc --noEmit` | PASS (exit 0) |
| `npx eslint src/lib/jobs/match.ts tests/mission06-*.test.ts` | PASS (exit 0, 0 errors) |
| `npx vitest run` (full, incl. checkpoint duplicates) | 59 files / 768 tests PASS (exit 0) |
| `npx vitest run --exclude 'checkpoints/**'` (canonical tests/) | 52 files / 518 tests PASS (exit 0) |
| `npx vitest run tests/mission06 --exclude 'checkpoints/**'` (canonical Mission06) | 10 files / 328 tests PASS (exit 0) |
| `npm run build` | PASS (exit 0) |

## Verification

The checkpoint ZIP was extracted and every `MANIFEST.sha256` entry verified
against the extracted files. See the final report for the ZIP SHA256 and size.

## Guardrails

No production integration, no Supabase/migration/DB/billing/Stripe changes, no
deploy/publish/push/merge, no destructive Git, no Mission07/08. All earlier
checkpoints (Round 1–4, pre-correction, impl, review, evidence package) are
preserved unchanged.
