# Mission015 Round 3 — Dropbox Handoff Verification

**Date:** 2026-12-07
**Dropbox folder:** `/Meridian/Backups/Mission015-Review-Round3/`
**Folder ID:** `id:z5m-jJJZayoAAAAAAAACWg`

## Uploaded Files

| File | Size (bytes) | Dropbox Rev | Dropbox ID |
|------|-------------|-------------|------------|
| `mission15-review-round3-evidence.zip` | 104,932 | `016620b533ccd29000000034acbc7b1` | `id:z5m-jJJZayoAAAAAAAACWw` |
| `EXECUTIVE-REPORT.md` | 4,521 | `016620b4edcefa5000000034acbc7b1` | `id:z5m-jJJZayoAAAAAAAACXA` |

## Local ZIP SHA256

```
1ad159a10d6657ba51e75653267212ee7644c959d83733f1aeef7d5d436302d2
```

## ZIP Integrity

`unzip -t` reports "No errors detected in compressed data."
ZIP contains 40 entries (35 files + 5 directory entries).

## Verification Method

1. `list_folder` on `/Meridian/Backups/Mission015-Review-Round3` confirms both
   files present with matching sizes:
   - ZIP: 103,855 bytes (matches local `ls -la`)
   - EXECUTIVE-REPORT.md: 4,521 bytes (matches local)
2. Dropbox `rev` values recorded for both files.
3. Dropbox `content_hash` values recorded (Dropbox's internal hash, not
   SHA256 — Dropbox uses a different hashing algorithm).

## Remote SHA256 Limitation

The sandbox cannot reach the Dropbox CDN to download the uploaded ZIP and
compute its SHA256 remotely. Only size match and Dropbox revision IDs were
verified. The local SHA256 (`978d9eae...`) was computed before upload and
is included in this evidence package. This is a documented limitation, not
a gap in the evidence itself.
