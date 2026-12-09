# Migration & Git Provenance

## Migrations (preservation check only — NOT modified)

| Field | Value |
|-------|-------|
| Migration directory | `supabase/migrations` |
| File count | **40** |
| Deterministic digest | `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d` |
| Digest method | `find supabase/migrations -type f \| sort \| xargs cat \| sha256sum` (concatenate all migration files in sorted filename order, then SHA-256) |
| Changed during Mission06? | **No.** No migration file was created, modified, deleted, renamed, or moved. |

**Historical baseline discrepancy (preserved, NOT reconciled):**

| Record | Files | Digest | Source |
|--------|------:|--------|--------|
| Current on-disk workspace | 40 | `f7395af0…` | this package (live observation) |
| Historical approved baseline | 50 | `666b7a52aabc62a4aafab3d5c52b90acb42190a356387d28177777c01c8d75d5` | prior handoff note; **no supporting repo artifact** |

The "50 / `666b7a52…`" figure appears **only** in
`checkpoints/campaign-pre/STATE_REPORT.md` (a self-referential note), with no
migration file, checkpoint manifest, or other repo artifact referencing it. The 10
"absent" files cannot be enumerated from available evidence. This discrepancy is
**preserved as-is and not reconciled, restored, or fabricated**. Full evidence-based
resolution: `../07-change-history/round1-independent-review-package/README.md` §3.

The complete sorted migration filename list is in `migration-provenance.md`.

## Git & filesystem

| Field | Value |
|-------|-------|
| Branch | `arena/260b01b3-meridian` |
| Current commit | `99017ee9ac2119e3680400809bf65040892c68ff` |
| Commit message | `Initial commit` |
| Tracked files | **1** (`README.md`, modified) |
| Git tracks complete project? | **No.** `src/`, `tests/`, `docs/`, `supabase/`, `checkpoints/`, etc. are all **untracked** on disk. Git diff alone is insufficient; the on-disk filesystem is the source of truth. |

**Anomaly [documented fact]:** the workspace was reset/re-cloned between turns. The
prior-turn baseline commit `e6f1941` (218 tracked files) is no longer a valid object
in this checkout; HEAD is now `99017ee` (1 tracked file). All project files persist
on disk as untracked. Restoring `e6f1941` was **not** attempted (would violate the
no-destructive-Git / frozen-review constraints).

See `git-provenance.md` for the full `git status --porcelain`, `git diff --name-only`,
and untracked-file listing. The full relevant filesystem manifest (paths, sizes,
SHA256) is in `../13-file-manifests/`.

## Mission06 checkpoint paths and hashes

| Checkpoint | Path | SHA256 |
|------------|------|--------|
| Pre-correction (Round 1) | `checkpoints/mission06-pre-correction/mission06-pre-correction.zip` | `e1fe77f3eecfb0f732d171474d06f768d1191996bbe95b9a7342cf9319aee674` |
| Implementation (Round 1) | `checkpoints/mission06-impl/mission06-impl.zip` | `6b46323d36cecdcae11ec00e2967c985c1631d6080ed3730f2686f46365619b3` |
| Post-correction (Round 1) | `checkpoints/mission06-post-correction/mission06-post-correction.zip` | `8b82d54015412bc94a3653375e8740dffa625cce716250de1efcde682f1d12b4` |
| Independent review (Round 1) | `checkpoints/mission06-review/mission06-review.zip` | `8dd2f6ff850fbb3491c499f8700a50afc6de0a5d2e4d7069ac14cecf501609e2` |
| Post-correction (Round 2) | `checkpoints/mission06-post-correction-round2/mission06-post-correction-round2.zip` | `c3facb63c8c5f8b0af88a198cf5b3e6bcce536a8f4fe5141ebb771728c117636` |

**Original 06ZC checkpoint:** **not available** as a standalone archive. Only the
partial `recovery-06zc/` artifacts (recovered test files + an incomplete `match.ts`
excerpt) survive. See `../12-historical-checkpoints/06zc-recovered/RECOVERY_MANIFEST.md`.
