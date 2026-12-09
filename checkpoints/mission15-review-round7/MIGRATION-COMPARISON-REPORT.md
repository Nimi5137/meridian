# Mission015 Round 7 — Migration Reconciliation Report (Defect 3)

## Date
2026-12-07

## Method

**Deterministic comparison method:**

1. Collect all `*.sql` files from `supabase/migrations/` sorted by filename.
2. Compute per-file SHA256 using `sha256sum`.
3. Compare exact filename-to-SHA256 mappings across inventories (not
   merely sorted hash sets).
4. Detect renames even if file contents are identical.
5. Recompute aggregate digests from actual files using independently
   executed commands.

## Inventories Compared

| Inventory | Source | File Count |
|-----------|--------|------------|
| Pre-Mission007 baseline | `checkpoints/pre-mission007-integration/baseline/migration-inventory.txt` | 40 |
| Round 5 | `checkpoints/mission15-review-round5/MIGRATION-INVENTORY.txt` | 40 |
| Round 6 | `checkpoints/mission15-review-round6/MIGRATION-INVENTORY.txt` | 40 |
| Round 7 (current) | `checkpoints/mission15-review-round7/MIGRATION-INVENTORY.txt` | 40 |

## Filename-to-Hash Comparison

**All 40 filenames are identical across all inventories.**

**All 40 per-file SHA256 hashes are IDENTICAL across all inventories.**

No additions, deletions, renames, or content changes detected.

The `diff` command comparing the sorted filename lists and per-file
hash lists from the pre-Mission007 baseline and the current Round 7
inventory produced no output — every filename and hash matches exactly.

## Recomputed Aggregate Digests

All digests recomputed from actual files on disk using the commands below.

### Method A: sha256 of sorted sha256sums

```
find supabase/migrations -name '*.sql' | sort | xargs sha256sum | sha256sum
```

**Result:** `a70a42b4fb28fac9d5333456cdaf097c2fd53908c4794a3f841e707503db5d81`

### Method B: sha256 of concatenated file contents (filename order)

```
find supabase/migrations -name '*.sql' | sort | xargs cat | sha256sum
```

**Result:** `f7395af07933743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d`

## Digest Value Analysis

### `f7395af07933743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d`

**Source:** Pre-Mission007 baseline inventory, explicitly documented as:
> "## Canonical content digest (cat of all migration files, in filename order, then sha256)
> f7395af07933743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d  -"

**Reproduced:** YES. Independently recomputed using Method B from the
current 40 files. The value matches exactly.

**Conclusion:** This is the Method B (concatenation) digest of the
same 40 files. It is NOT a 50-file inventory. The value is correctly
reproduced and verified.

### `a70a42b4fb28fac9d5333456cdaf097c2fd53908c4794a3f841e707503db5d81`

**Source:** Pre-Mission007 baseline inventory, documented as:
> "## Alternative aggregate digest (sha256 of concatenated per-file checksum lines)
> a70a42b4fb28fac9d5333456cdaf097c2fd53908c4794a3f841e707503db5d81  -"

**Reproduced:** YES. Independently recomputed using Method A from the
current 40 files. The value matches exactly.

**Conclusion:** This is the Method A (sorted sha256sums) digest of
the same 40 files. Correctly reproduced and verified.

### `c7bd356b3aa3bd3b1ae7e9f393dc4a7bc41398852bd0b4f08fc24babe56a4efe`

**Source:** Round 4 EXECUTIVE-REPORT.md and Round 4 HANDOFF.md.

**Reproduced:** NO. This value was tested against the following
independently executed methods:

1. `find supabase/migrations -name '*.sql' | sort | xargs sha256sum | sha256sum` → `a70a42b4...`
2. `find supabase/migrations -name '*.sql' | sort | xargs cat | sha256sum` → `f7395af0...`
3. `find supabase/migrations -name '*.sql' | xargs sha256sum | sha256sum` → `a70a42b4...`
4. `find supabase/migrations -name '*.sql' | xargs cat | sha256sum` → `f7395af0...`
5. `find supabase/migrations -name '*.sql' | sort | sha256sum` → `4732fc71...`
6. `find supabase/migrations -name '*.sql' | sha256sum` → `4732fc71...`
7. `find supabase/migrations -name '*.sql' | sort | while read f; do cat "$f"; echo; done | sha256sum` → `89d4bf79...`
8. `find supabase/migrations -name '*.sql' | sort | xargs sha256sum | awk '{print $1}' | sort | sha256sum` → `5ab8299d...`

None of these produce `c7bd356b...`.

**Conclusion:** `c7bd356b...` CANNOT be reproduced by any standard
digest method from the current 40 migration files. It is a
**documentation error** in the Round 4 executive report and handoff.
The Round 4 PROTECTED-HASHES.txt correctly recorded `a70a42b4...` (Method A).
The `c7bd...` value in the EXECUTIVE-REPORT.md and HANDOFF.md is an
unexplained error that could not be reconciled.

**Status:** UNRESOLVED — the `c7bd...` value cannot be reproduced or
explained. It remains an unexplained documentation error in the Round 4
reports. It is NOT a valid digest of the current 40 migration files.

### `666b7a52aabc62a4aafab3d5c52b90acb42190a356387d28177777c01c8d75d5`

**Source:** Historical approved 50-migration baseline, referenced in
Mission006 independent acceptance evidence.

**Reproduced:** NO. This value was never reproducible from the current
workspace. The Mission006 independent review documented:
> "The '50 / `666b7a52…`' figure is unrecoverable and self-referential."

**Conclusion:** The 50-migration baseline is UNRECOVERABLE. The
`666b7a52...` value cannot be independently reproduced from the
current 40 files. The 40-vs-50 discrepancy remains **UNRESOLVED** —
it is NOT resolved by the Round 6 report's claim that `f739...` and
`a70...` differ only by digest algorithm. That claim is correct for
those two values, but it does NOT explain the `666b7a52...` value
or the missing 10 files.

**Status:** UNRESOLVED — the historical 50-migration baseline and its
digest cannot be independently recovered or reproduced.

## Summary of Digest Status

| Digest | Value | Reproduced? | Status |
|--------|-------|-------------|--------|
| Method A (sorted sha256sums) | `a70a42b4fb28fac9d5333456cdaf097c2fd53908c4794a3f841e707503db5d81` | YES | VERIFIED |
| Method B (concatenation) | `f7395af07933743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d` | YES | VERIFIED |
| Round 4 EXECUTIVE-REPORT | `c7bd356b3aa3bd3b1ae7e9f393dc4a7bc41398852bd0b4f08fc24babe56a4efe` | NO | UNRESOLVED (documentation error) |
| Historical 50-migration | `666b7a52aabc62a4aafab3d5c52b90acb42190a356387d28177777c01c8d75d5` | NO | UNRESOLVED (unrecoverable) |

## Correction to Round 6 Report

Round 6's MIGRATION-COMPARISON-REPORT.md stated:
> "The 40-vs-50 discrepancy is RESOLVED — it was a digest-algorithm
> difference, not a file-count difference."

This statement is **INCORRECT** as a resolution of the 40-vs-50
discrepancy. What Round 6 correctly identified is that `f739...`
(Method B) and `a70...` (Method A) are two valid digests of the SAME
40 files using different algorithms. This explains why two different
digest values exist for the same 40 files. However, it does NOT
resolve the 40-vs-50 discrepancy:

- The `666b7a52...` value (historical 50-migration baseline) remains
  unreproducible and unrecoverable.
- The `c7bd...` value (Round 4 EXECUTIVE-REPORT) remains unreproducible.
- The missing 10 files (50 vs 40) are not accounted for.

**The 40-vs-50 discrepancy is UNRESOLVED.** The Round 6 claim of
resolution is retracted.

## Migration File Preservation

All 40 `supabase/migrations/*.sql` files are byte-for-byte identical
to the pre-Mission007 baseline. No migration files were created,
deleted, renamed, modified, or reconciled. No hosted DB operations
were performed.
