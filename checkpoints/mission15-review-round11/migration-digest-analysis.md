# Mission015 Round 11 — Migration Digest Analysis

## 1. Migration File Enumeration

**Total files:** 40 (all `.sql` in `supabase/migrations/`)

All 40 files enumerated with individual SHA-256 in `migration-file-hashes.txt`.

## 2. Raw-Concatenation Digest — Two Independent Implementations

### Method 1: Bash `cat` + `sha256sum`

```bash
cat $(ls -1 supabase/migrations/*.sql | sort) | sha256sum | awk '{print $1}'
```

**Result:** `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d`

### Method 2: Python `hashlib.sha256`

```python
import hashlib, glob
files = sorted(glob.glob('/home/user/meridian/supabase/migrations/*.sql'))
h = hashlib.sha256()
for f in files:
    with open(f, 'rb') as fh:
        h.update(fh.read())
print(h.hexdigest())
```

**Result:** `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d`

### Verification

Both independent implementations produce the **identical** 64-character digest:

```
f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d
```

- Length: 64 characters (correct for SHA-256)
- Both methods concatenate file contents in sorted filename order with NO separator
- Method 1 uses shell tools; Method 2 uses Python's hashlib — independent code paths

## 3. Historical Baseline Comparison

The Round 10 evidence package recorded the following digest:

- **Round 10 Method 1 (raw concatenation):** `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d`
- **Round 10 Method 2 (hash-of-hashes):** `f130cc74ceb61b6e76a20ffb3cc1ee2ca5eda315f28c62b17b35bd8e1bed0889`

**Comparison result:** The Round 11 raw-concatenation digest matches the Round 10 Method 1 digest **exactly**.

Each of the 40 file hashes in `migration-file-hashes.txt` is computed fresh from the actual file contents. The digest is computed from the actual concatenated bytes, not from a copied digest string.

## 4. `...8d6b1d` vs `...8d1b1d` Explanation

The disputed suffix `...8d1b1d` differs from the verified `...8d6b1d` at **position 61** (0-indexed):

| Position | `...8d6b1d` | `...8d1b1d` |
|----------|------------|------------|
| 61       | `6`        | `1`        |

**Conclusion:** `...8d1b1d` is a **transcription error** at position 61. The character `1` was incorrectly recorded where `6` belongs. Both independent Round 11 implementations produce `...8d6b1d`, confirming this is the correct digest. The `...8d1b1d` variant is not reproducible by any implementation and is therefore erroneous.

## 5. 40-vs-50 File Count — UNRESOLVED

The 40-vs-50 file count discrepancy remains **unresolved**. The workspace contains exactly 40 migration files. No evidence of a 50-file baseline has been found. The count of 40 is verified by `ls supabase/migrations/*.sql | wc -l` = 40.

No additional migration files exist in the repository. The discrepancy is noted and remains unresolved per the Round 11 task requirements.

## 6. Migration File Contents — Preserved in Evidence

All 40 migration file contents are preserved verbatim in the evidence package. No migration files were edited or applied.
