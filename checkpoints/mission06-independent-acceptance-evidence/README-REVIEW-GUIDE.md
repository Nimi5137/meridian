# Mission06 — Complete Independent Acceptance Evidence Package

**Branch:** `arena/260b01b3-meridian` (status `pr_open`)
**Commit:** `99017ee9ac2119e3680400809bf65040892c68ff` ("Initial commit")
**Prepared:** 2026-12-03 (UTC)
**Status:** Evidence package only. **Mission06 is NOT accepted here.** The acceptance
decision belongs to the independent reviewer.

This package is **self-contained**: it contains the actual source and test files
(verbatim), not just summaries. It does **not** depend on access to the live Arena
workspace.

---

## 1. What Mission06 is intended to do

Mission06 implements a **deterministic, explainable qualification/evidence engine**
in `src/lib/jobs/match.ts`. It assesses a candidate's profile against job-description
requirements and produces one of four statuses per claim:

- **SUPPORTED** — genuine positive evidence for the claim.
- **EQUIVALENT** — an equivalent/alias form grounds the claim.
- **CONTRADICTED** — an explicit exact-claim negative statement.
- **UNVERIFIED** — insufficient evidence, or a genuine positive + genuine negative
  conflict on the same claim, or an unverifiable requirement context.

The engine implements the campaign's **mandatory contradiction semantics**:
1. an explicit exact-claim negative → CONTRADICTED (no positive required);
2. a positive about another category neither required for nor creates contradiction;
3. positive and negative assessed independently per claim;
4. same exact claim with genuine pos+neg → UNVERIFIED;
5. different claims/categories do not contaminate.

## 2. What Mission06 is NOT intended to do

- It is **not** integrated into production. No production code imports the engine
  functions (`assessClaim`, `buildCandidateEvidence`, `extractRequirements`,
  `assessRequirement`, `applyEvidenceSufficiencyGuard`). Production uses a separate
  **AI** matcher that imports only the `matchSchema`/`matchInstruction` compatibility
  exports. See `08-production-integration-boundary/`.
- It is **not** a probabilistic/AI inference system. It is deterministic, rule-based,
  with no mock providers and no permissive silent fallback.
- It is **not** a replacement for the production matcher, and no deployment/publish/
  push/merge/real-job-application action is associated with it.

## 3. Current implementation boundary

- **Engine:** `src/lib/jobs/match.ts` — a single self-contained module; only runtime
  dependency is `zod`. All tokenization, clause splitting, negation detection,
  predicate extraction, category classification, requirement/context extraction,
  evidence normalization, equivalence, contradiction, scoring/caps, and ambiguity
  handling live inside this file.
- **Tests:** 8 Mission06-relevant test files (252 tests) in `tests/`.
- **Production:** untouched; the engine is exported but not wired in.
- **Round 2** corrected Defect A (qualification text vs context) and Defect B
  (BE-verb certification denials). See `07-change-history/` and
  `06-semantic-decisions/`.

## 4. Semantic contract (summary)

See `05-requirement-and-negation-matrix/REGRESSION-MATRIX.md` for the 21 required
cases mapped to actual tests, and `06-semantic-decisions/mission06-semantic-decisions.md`
for the full decision log (SD-1–SD-25).

## 5. How to run the tests

```bash
cd /home/user/meridian
npm ci --no-audit --no-fund   # restore deps if node_modules is absent
npx vitest run                 # full suite
npx vitest run tests/         # canonical tests/ directory only
```

The Mission06 tests are self-contained (no shared fixtures/helpers).

## 6. How to reproduce all validation gates

```bash
npx tsc --noEmit
npx eslint src/lib/jobs/match.ts tests/mission06-*.test.ts
npx vitest run
npm run build
```

Raw outputs (with exit codes, timestamps, Node/npm versions) are in
`09-validation-logs/`. All four gates passed (exit 0) against the exact current
source state. See `09-validation-logs/README.md` for the authoritative counts and
the disclosed checkpoint-duplication detail.

## 7. Known limitations

- **Context verification model:** a years/level context is verified only when the
  value and the qualification subject co-occur in the same evidence statement.
  Indirectly-phrased context (e.g. "for half a decade") is conservatively
  UNVERIFIED rather than verified.
- **`skill`-category claims** are not assessable as qualification claims by
  `assessQualificationClaim()` (returns UNVERIFIED at baseline); Defect A's SQL
  case is conservative by construction.
- **Heuristic extraction:** requirement extraction is rule-based and conservative;
  sentences whose qualification cannot be cleanly isolated are flagged ambiguous.

## 8. Known unresolved historical discrepancies

- **Migrations:** current on-disk = **40 files**, digest `f7395af0…`; historical
  baseline note = **50 files**, digest `666b7a52…` (self-referential, no supporting
  artifact). Preserved, not reconciled.
- **Test inventory:** current canonical `tests/` = **49 files**; historical note =
  **103 files / 1,543 tests** (self-referential, no supporting artifact). Preserved,
  not reconciled.
- **Git:** HEAD is `99017ee` with 1 tracked file; the prior baseline `e6f1941`
  (218 tracked files) is not a valid object in this checkout. All project files
  persist on disk as untracked.

## 9. What evidence is missing

- **Original 06ZC production source and its checkpoint archive** — unrecoverable.
  Only partial recovered fragments survive (`12-historical-checkpoints/06zc-recovered/`).
- **The "50 migrations / `666b7a52…`" baseline** — no supporting repo artifact.
- **The "103 files / 1,543 tests" inventory** — no supporting repo artifact.

## 10. Packaging convention

Code files (`.ts`, `.tsx`, and `next.config.ts`) are stored with a **`.txt`
suffix** (e.g. `match.ts.txt`). The content is **byte-for-byte identical** to the
live file. This suffix prevents the repository's TypeScript/Vitest/ESLint globs
from re-collecting these packaging copies, which would otherwise break the
validation gates (the globs use `**/*.ts` / `**/*.tsx`). To use a file, rename it
back to its original extension. SHA256 hashes are recorded in
`13-file-manifests/` and the per-file manifest so integrity can be verified.

## 11. Directory index

| Directory | Contents |
|-----------|----------|
| `01-engine-source/` | Verbatim `match.ts` (the complete engine) + README |
| `02-engine-dependencies/` | Dependency inventory + versions |
| `03-all-tests/` | All 8 Mission06/match test files (verbatim) + test inventory |
| `04-test-fixtures-and-helpers/` | Confirmation: no shared fixtures/helpers |
| `05-requirement-and-negation-matrix/` | Consolidated 21-case regression matrix |
| `06-semantic-decisions/` | Current change report, semantic decisions, acceptance matrix, acceptance report, Mission07/08 readiness |
| `07-change-history/` | Full historical decision record + Round-1 independent review package |
| `08-production-integration-boundary/` | Production call graph + boundary files |
| `09-validation-logs/` | Raw tsc/eslint/vitest/build outputs |
| `10-project-config/` | package.json, lockfile, tsconfig, eslint, vitest, next config, .nvmrc |
| `11-migration-and-git-provenance/` | Migration + Git provenance evidence |
| `12-historical-checkpoints/` | All checkpoint archives + 06ZC recovery artifacts |
| `13-file-manifests/` | Full filesystem manifest + package SHA256 manifest |
| `14-independent-review-questions/` | Reviewer acceptance checklist |

**Integrity:** `13-file-manifests/PACKAGE-MANIFEST.sha256` lists every file in this
package (excluding the manifest itself). See the final delivery report for the ZIP
SHA256 and size.
