# Mission015 Round 6 — Migration Provenance Comparison Report (Defect 3)

## Summary

This report documents the per-file SHA256 comparison of the 40 Supabase
migration files across the pre-Mission007 baseline, Round 4, and Round 5
inventories. The comparison identifies additions, deletions, renames,
content changes, and digest-algorithm differences.

## Method

**Deterministic comparison method:**

1. Collect all `*.sql` files from `supabase/migrations/` sorted by filename.
2. Compute per-file SHA256 using `sha256sum`.
3. Sort the per-file hashes alphabetically.
4. Compare the sorted hash sets across inventories.
5. Compute two aggregate digests using documented methods:
   - **Method A (sorted sha256sum digest):** `find supabase/migrations -name '*.sql' | sort | xargs sha256sum | sha256sum`
   - **Method B (concatenation digest):** `find supabase/migrations -name '*.sql' | sort | xargs cat | sha256sum`

## Inventories Compared

| Inventory | Source | File Count |
|-----------|--------|------------|
| Pre-Mission007 baseline | `checkpoints/pre-mission007-integration/baseline/migration-inventory.txt` | 40 |
| Round 4 | `checkpoints/mission15-review-round4/` (PROTECTED-HASHES.txt) | 40 |
| Round 5 | `checkpoints/mission15-review-round5/MIGRATION-INVENTORY.txt` | 40 |
| Round 6 (current) | `checkpoints/mission15-review-round6/MIGRATION-INVENTORY.txt` | 40 |

## Per-File Comparison Results

**All 40 per-file SHA256 hashes are IDENTICAL across all four inventories.**

No additions, deletions, renames, or content changes detected.

The `diff` command comparing the sorted per-file hash lists from the
pre-Mission007 baseline and the current Round 6 inventory produced no
output — every hash matches exactly.

## Aggregate Digest Comparison

| Inventory | Method A (sorted sha256sum digest) | Method B (concatenation digest) |
|-----------|-----------------------------------|-------------------------------|
| Pre-Mission007 baseline | `a70a42b4fb28fac9d5333456cdaf097c2fd53908c4794a3f841e707503db5d81` | `f7395af07933743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d` |
| Round 4 (PROTECTED-HASHES.txt) | `a70a42b4fb28fac9d5333456cdaf097c2fd53908c4794a3f841e707503db5d81` | (not recorded) |
| Round 4 (EXECUTIVE-REPORT.md) | (not recorded) | (not recorded) |
| Round 5 | `a70a42b4fb28fac9d5333456cdaf097c2fd53908c4794a3f841e707503db5d81` | (not recorded) |
| Round 6 (current) | `a70a42b4fb28fac9d5333456cdaf097c2fd53908c4794a3f841e707503db5d81` | `f7395af07933743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d` |

## Digest-Algorithm Difference Explanation

The Round 3 protected value `f7395af07933743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d`
is NOT a 50-file inventory. It is the **Method B (concatenation digest)**
of the same 40 files:

```
find supabase/migrations -name '*.sql' | sort | xargs cat | sha256sum
→ f7395af07933743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d
```

The pre-Mission007 baseline file explicitly documents this:
> "## Canonical content digest (cat of all migration files, in filename order, then sha256)
> f7395af07933743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d  -
> ## This matches the documented baseline digest f7395af0…"

The `a70a42b4...` digest (Method A) is the SHA256 of sorted per-file
sha256sum output — a different algorithm that produces a different
digest for the same 40 files.

**Conclusion:** The `f739...` value is NOT evidence of a 50-file
inventory. It is the concatenation digest of the same 40 files, computed
using a different (also valid) algorithm. The 40-vs-50 discrepancy is
RESOLVED — it was a digest-algorithm difference, not a file-count
difference.

## Round 4 EXECUTIVE-REPORT.md Error

Round 4's `EXECUTIVE-REPORT.md` cited `c7bd356b3aa3bd3b1ae7e9f393dc4a7bc41398852bd0b4f08fc24babe56a4efe`
as the migration digest. This value does NOT match either Method A or
Method B for the current 40 files. It appears to be an error in the
Round 4 executive report — the Round 4 `PROTECTED-HASHES.txt` correctly
records `a70a42b4...` (Method A). This is a documentation error in the
Round 4 report, not a migration content difference.

## Path-Ordering and Line-Ending Verification

- **Path ordering:** All inventories use `sort` on filenames before
  computing hashes. No path-ordering differences detected.
- **Line endings:** All files use Unix line endings (LF). No
  CRLF/LF differences detected.
- **Digest algorithm:** Two methods documented above; both produce
  consistent results across inventories.

## Conclusion

All 40 migration files are byte-for-byte identical across the
pre-Mission007 baseline, Round 4, Round 5, and Round 6. No migration
files were created, deleted, renamed, or modified. The previously
unresolved `f739...` vs `a70a...` discrepancy is RESOLVED as a
digest-algorithm difference (concatenation vs sorted-sha256sums), not
a file-count difference.
