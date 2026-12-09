# MISSION06ZC Recovery Manifest

**Source of recovery:** `Mission06ZC_handoff.md` (user-uploaded read-only handoff,
`/tmp/arena-coding-uploads/Mission06ZC_handoff.md`, 2763 lines, 169,578 bytes).

**Date of recovery:** 2026-11-21.

**Purpose:** Preserve every artifact recoverable from the handoff after the
workspace was reset to the bare initial commit (`99017ee`). The handoff is a
transcript of the prior read-only handoff turn; it is **not** the complete
production source.

## 1. Recovered artifacts

### 1.1 `tests/mission06r-match-guard-adversarial.test.ts` — COMPLETE
- Path: `recovery-06zc/tests/mission06r-match-guard-adversarial.test.ts`
- Lines: 1276 (matches the original exactly)
- SHA256: `a675c779eb75ea07b6279eba39f50c238dde93614011829346c3fb613be2519a`
- Integrity: 228 `it(` test cases (matches the original 228); correct imports,
  describes (06T/06U, 06V-B, 06W-B, 06X, 06Y, 06Z, 06ZA, 06ZB) and ending.
- Status: **Complete, verbatim.**

### 1.2 `tests/mission06z-extended-adversarial.test.ts` — CONTENT-COMPLETE
- Path: `recovery-06zc/tests/mission06z-extended-adversarial.test.ts`
- Lines: 371 (transcript collapsed blank lines; the original was 569 lines)
- SHA256: `8e82cbdccf3457e61987b4272ea2fe21421203a8aa226c440518b36fd8d36bbf`
- Integrity: all 12 describe blocks (06ZC-A through 06ZC-L) present; all 76
  `it(` cases present and in order (A01–A03, B01–B12, C01–C07, D01–D05,
  E01–E13, F01–F05, G01–G03, H01–H11, I01–I08, J01–J03, K01–K03, L01–L03);
  correct imports, assertions, and ending at ZC-L03.
- Note: the earlier session memory and handoff narrative cited "116 cases"; the
  actual file contains **76** cases (3+12+7+5+13+5+3+11+8+3+3+3 = 76). The
  "116" figure was an arithmetic error. All 76 cases are present.
- Status: **Content-complete; blank-line formatting differs from the original
  (cosmetic, no semantic difference).**

### 1.3 `src/lib/jobs/match.ts` — PARTIAL EXCERPT (INCOMPLETE)
- Path: `recovery-06zc/match.ts.PART2-FINAL-822-LINES.INCOMPLETE.txt`
- Lines: 822 (the final 822 lines, original lines 1611–2432)
- SHA256: `447a4bb183d1a275f225a545c5955a847094ed8b8b8cf1ce31210883428d2cbd`
- Content: begins mid-comment (the `clauseHasPositivePredicate` doc block,
  original line 1611) and ends with the `assessMatch` function (original line
  2432). Contains `assessOneQualification`, `assessQualificationClaim`,
  `assessGeneralClaim`, `assessClaim`, `assessRequirement`,
  `applyEvidenceSufficiencyGuard`, and the schemas.
- **STATUS: INCOMPLETE.** The first 1610 lines of `match.ts` (all vocabulary
  sets, `splitClauses`, `clausePredicates`, `auxiliaryRegionFor`,
  `assessCredentialPossession`, negation-scope building, `explicitAssociationClauses`,
  `clauseNegatesSubject`, `isGenuinePositivePredicate`,
  `clauseHasPositivePredicate`, `negationSentence`, `hasFieldLevelGenuinePositive`,
  etc.) are **NOT** in this excerpt. Do not treat this file as the production
  source; do not overwrite any `match.ts` with it.

### 1.4 `DIFF_mission06zc_tests.patch` — COMPLETE
- Path: `recovery-06zc/DIFF_mission06zc_tests.patch.recovered`
- Lines: 26; SHA256: `a3aab09ce5f8fab9340d1ed5b6188d938243cdaa5882e350da4d3d6aa0775429`
- Content: the ZBB11/ZBB12 supersession (06ZB `unverified` → 06ZC `contradicted`).

### 1.5 `ACCEPTANCE_MATRIX_52.log` — COMPLETE
- Path: `recovery-06zc/ACCEPTANCE_MATRIX_52.log.recovered`
- Lines: 52; SHA256: `adb6e734eb2d6555322578e88b486e6575e3f284d7794dbf837cbecb1ccb489c`
- Content: all 52 PASS case records (A1–A6, B9–B14, C16–C32, D33a/b, D34a/b,
  E39a/b, E40a/b, E41, E42a/b, E43a/b, E44a/b, F48–F53, H61, H62).

## 2. What the handoff identifies as further recovery material

- **No further exact recovery location.** The handoff references
  `checkpoints/mission06zc-pre/` (`source.zip` sha256
  `36587512add543a3425232a834afe9158ce55757e6616d8b6e59b7c28cf821dd`, 603 files)
  and `meridian-06zc-artifacts/` (README, patches, SHA256_FINAL.txt,
  CHANGED_FILES_INVENTORY.txt, CHECKPOINT_VERIFICATION.txt,
  ACCEPTANCE_MATRIX_RUNNER.mjs, SELF_AUDIT_PROBE.mjs, gate-outputs) — but these
  are described as existing in the **now-lost local workspace**, not as
  downloadable locations. No Dropbox path, share link, or alternate source is
  given. The handoff explicitly states the review package "remains LOCAL-ONLY
  (no Dropbox uploads)".
- **Production patch content: NOT included.** `DIFF_mission06zc.patch` (920
  lines) is only **described** in the handoff narrative (a bullet list of its
  contents). Its actual diff text is not present in the handoff.
- **No additional source artifact.** No other match.ts content, no checkpoint
  archive, no matrix runner source is included.

## 3. What remains missing (required for the semantic correction)

1. **`src/lib/jobs/match.ts` lines 1–1610** — the first ~1610 lines of the
   production source, including all helper functions the correction must modify
   (`assessOneQualification`'s experience branch is in the recovered excerpt,
   but its dependencies — `clauseHasPositivePredicate`,
   `hasFieldLevelGenuinePositive`, `negationContradictsClaim`,
   `claimCategoryTokenSet`, vocabulary sets, `splitClauses`,
   `clausePredicates`, `auxiliaryRegionFor`, `assessCredentialPossession`,
   negation-scope building, `explicitAssociationClauses`,
   `clauseNegatesSubject`, `isGenuinePositivePredicate`, etc. — are in the
   missing first 1610 lines).
2. **`DIFF_mission06zc.patch`** — the complete production diff (920 lines),
   needed to reconstruct the exact pre-correction production state.
3. **`meridian-06zc-artifacts/ACCEPTANCE_MATRIX_RUNNER.mjs`** — the 52-case
   matrix runner source (the matrix *output* is recovered, but not the runner).
4. **`checkpoints/mission06zc-pre/`** — the pre-mission checkpoint
   (`source.zip`, `manifest.json`, `PRE_HASHES.txt`), referenced by hash but
   not included.

## 4. Constraints observed

- The four-line `match.ts` stub on the remote branch was **not** overwritten;
  no `src/lib/jobs/match.ts` exists in the working tree.
- No semantic correction has been implemented.
- No hosted Supabase changes, migrations, deployments, pushes, merges, or
  Mission07 work.
