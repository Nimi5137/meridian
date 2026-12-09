# Mission15 Round12 — Migration Digest Reconciliation

**UTC timestamp:** 2026-12-07T23:40:15Z
**Constraint:** Do NOT edit/apply migrations. Preserve contents unchanged.

## 1. Current Migration Directory Enumeration

**Directory:** `supabase/migrations/`
**File count:** 40 (`.sql` files)
**Method:** `ls supabase/migrations/*.sql | wc -l` → 40

## 2. Raw-Concatenation Digest — Two Independent Implementations

**Byte semantics:** Concatenate all `.sql` files in sorted filename order, raw bytes (no separator, no newline insertion). SHA-256 of the concatenated byte stream.

| Implementation | Method | SHA-256 |
|---|---|---|
| Shell `find\|sort\|xargs cat\|sha256sum` | Sort by filename, cat raw, sha256sum | `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d` |
| Python hashlib | `sorted(os.listdir('.'))`, read raw bytes, update | `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d` |
| Shell loop `for f in $(ls *.sql \| sort); do cat "$f"; done` | Sort by filename, cat raw, sha256sum | `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d` |

**Result:** All three implementations agree exactly. Digest: `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d`

**Newline-separated variant (different semantics, NOT the primary digest):** `89d4bf79aaa73b77a637808524789961579ef0a82314ec8974c8d712cab0d8d3` — this adds a newline after each file, which is a different byte stream. Recorded for completeness.

## 3. Filename-to-Hash Mapping — Current SHA-256

All 40 files, current SHA-256:

See `migration-file-hashes.txt` for the complete mapping.

## 4. Historical Baseline Comparison

### 4a. Pre-mission007 checkpoint (`checkpoints/pre-mission007-integration/project/supabase/migrations/`)

**File count:** 40
**Comparison:** All 40 files MATCH current SHA-256 exactly. No file was created, modified, deleted, renamed, or moved.

| Status | Count |
|---|---|
| MATCH | 40 |
| MISMATCH | 0 |
| MISSING-IN-HIST | 0 |

### 4b. Mission12 review snapshot (`checkpoints/mission12/review/source-snapshots/integration-context/supabase-migrations/`)

**File count:** 7 (subset)
**Comparison:** All 6 files that exist in current also MATCH. 1 file (`PROPOSED_20261122000000_job_lifecycle_and_discovery.sql`) is a PROPOSED file not in the current directory — it was never applied.

### 4c. Mission13 source-review (`checkpoints/mission13/source-review/supabase/migrations/`)

**File count:** 5 (subset)
**Comparison:** All 5 files MATCH current SHA-256 exactly.

### 4d. Mission13 archive (`checkpoints/mission13/archive/source-review/supabase/migrations/`)

**File count:** 5 (subset)
**Comparison:** All 5 files match the mission13 source-review copies (and therefore match current).

## 5. The `...8d6b1d` vs `...8d1b1d` Dispute

The digest `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d` ends in `...8d6b1d`.

Round 10 reported the digest as ending in `...8d1b1d` (with a `1` instead of `6` at the final differing position).

**Round 12 finding:** The current on-disk bytes produce `...8d6b1d` consistently across three independent implementations. The Round 10 `...8d1b1d` figure **cannot be called a transcription error** without original historical proof. The Round 10 report may have contained a transcription error, but no original historical source (checkpoint, git object, or archive) has been found that independently confirms `...8d1b1d`. This remains a **disputed discrepancy** — the current value is `...8d6b1d`, verified by three implementations against actual bytes.

## 6. The 40-vs-50 File Count Discrepancy

**Current on-disk count:** 40 files (verified by `ls supabase/migrations/*.sql | wc -l`).

**50-file claim origin:** The mission06 independent acceptance evidence (`checkpoints/mission06-independent-acceptance-evidence/11-migration-and-git-provenance/README.md`) documents:

| Record | Files | Digest | Source |
|---|---|---|---|
| Current on-disk workspace | 40 | `f7395af0…` | Live observation |
| Historical approved baseline | 50 | `666b7a52aabc62a4aafab3d5c52b90acb42190a356387d28177777c01c8d75d5` | Prior handoff note; **no supporting repo artifact** |

The "50 / `666b7a52…`" figure appears **only** in `checkpoints/campaign-pre/STATE_REPORT.md` (a self-referential note), with no migration file, checkpoint manifest, or other repo artifact referencing it.

**Round 12 investigation:**
- No checkpoint directory contains more than 40 migration files.
- No git commit history contains migration files (they are untracked on disk).
- The `pre-mission007-integration` checkpoint has exactly 40 files, all matching current.
- The mission06 acceptance evidence explicitly states the 10 "absent" files "cannot be enumerated from available evidence."

**Status:** The 50-file baseline is **UNRECOVERABLE**. No evidence of 50 migration files exists in any checkpoint, archive, git object, or filesystem manifest. The 40-file count is the only verifiable state. The governance discrepancy remains **UNRESOLVED** — it cannot be resolved because the 50-file baseline cannot be recovered.

## 7. Deliverable Table

| # | Filename | Current SHA-256 | Historical SHA-256 | Comparison Status |
|---|---|---|---|---|
| 1 | 20261121142105_foundation.sql | 02839a89... | 02839a89... | MATCH (pre-mission007) |
| 2 | 20261121142236_job_search_vector.sql | 7001f7ed... | 7001f7ed... | MATCH (pre-mission007) |
| 3 | 20261121142608_application_documents.sql | cf3e1ec3... | cf3e1ec3... | MATCH (pre-mission007) |
| 4 | 20261121142803_original_cvs.sql | af756c7d... | af756c7d... | MATCH (pre-mission007, mission13) |
| 5 | 20261121142916_api_grants.sql | 4639e741... | 4639e741... | MATCH (pre-mission007, mission13) |
| 6 | 20261121142929_ingestion_grants.sql | d6abdba2... | d6abdba2... | MATCH (pre-mission007, mission12, mission13) |
| 7 | 20261121161340_profile_imports_and_matches.sql | eda38639... | eda38639... | MATCH (pre-mission007) |
| 8 | 20261121161408_atomic_profile_import_review.sql | 4e4198cd... | 4e4198cd... | MATCH (pre-mission007) |
| 9 | 20261121161620_career_entries.sql | 7b30051b... | 7b30051b... | MATCH (pre-mission007) |
| 10 | 20261121161753_durable_ingestion_queue.sql | fabf629f... | fabf629f... | MATCH (pre-mission007, mission12) |
| 11 | 20261121161955_billing_foundation.sql | 0eeea3ba... | 0eeea3ba... | MATCH (pre-mission007) |
| 12 | 20261121162015_checkout_reservations.sql | 6909de4e... | 6909de4e... | MATCH (pre-mission007) |
| 13 | 20261121162043_billing_event_order.sql | bbae6901... | bbae6901... | MATCH (pre-mission007) |
| 14 | 20261121162543_integration_checks.sql | 3e5dfef3... | 3e5dfef3... | MATCH (pre-mission007) |
| 15 | 20261121162804_safe_career_entry_cascade.sql | 37c24512... | 37c24512... | MATCH (pre-mission007) |
| 16 | 20261121163152_manual_application_workflow.sql | 7250e529... | 7250e529... | MATCH (pre-mission007) |
| 17 | 20261121163330_approval_version_guards.sql | 9f3e7031... | 9f3e7031... | MATCH (pre-mission007) |
| 18 | 20261121163509_application_statuses.sql | 68edb182... | 68edb182... | MATCH (pre-mission007) |
| 19 | 20261121163645_application_questions.sql | da8d2823... | da8d2823... | MATCH (pre-mission007) |
| 20 | 20261121163724_limit_application_updates.sql | 190a266f... | 190a266f... | MATCH (pre-mission007) |
| 21 | 20261121163858_fenced_ingestion_batches.sql | d16a75be... | d16a75be... | MATCH (pre-mission007, mission12) |
| 22 | 20261121164026_strict_lease_clock.sql | 51d3152c... | 51d3152c... | MATCH (pre-mission007, mission12) |
| 23 | 20261121164214_serialize_documents_and_question_review.sql | 3ab11843... | 3ab11843... | MATCH (pre-mission007) |
| 24 | 20261121164234_approve_expected_question_version.sql | 38243b23... | 38243b23... | MATCH (pre-mission007) |
| 25 | 20261121165237_ai_usage_observations.sql | 1b58fde1... | 1b58fde1... | MATCH (pre-mission007) |
| 26 | 20261121165940_profile_conflicts_and_provenance.sql | e8e052d2... | e8e052d2... | MATCH (pre-mission007) |
| 27 | 20261121170014_profile_source_conflict_fix.sql | 4ce60487... | 4ce60487... | MATCH (pre-mission007) |
| 28 | 20261121170831_google_readonly_connections.sql | 5840fb78... | 5840fb78... | MATCH (pre-mission007) |
| 29 | 20261121171446_microsoft_readonly_connections.sql | 14eb31f5... | 14eb31f5... | MATCH (pre-mission007) |
| 30 | 20261121172412_account_deletion_guards.sql | f9fc6503... | f9fc6503... | MATCH (pre-mission007, mission13) |
| 31 | 20261121172500_account_deletion_leases.sql | 21e890bd... | 21e890bd... | MATCH (pre-mission007) |
| 32 | 20261121172515_account_deletion_lease_release.sql | 07792616... | 07792616... | MATCH (pre-mission007) |
| 33 | 20261121172539_account_deletion_reconciliation.sql | d41bcf67... | d41bcf67... | MATCH (pre-mission007) |
| 34 | 20261121172930_fence_oauth_finish_during_deletion.sql | 728578d1... | 728578d1... | MATCH (pre-mission007) |
| 35 | 20261121173739_manual_interviews.sql | 74bb31aa... | 74bb31aa... | MATCH (pre-mission007) |
| 36 | 20261121174443_bound_user_written_records.sql | f56b84d8... | f56b84d8... | MATCH (pre-mission007) |
| 37 | 20261121174535_revoke_dangerous_table_privileges.sql | 31f5740d... | 31f5740d... | MATCH (pre-mission007, mission13) |
| 38 | 20261121232237_career_entry_versions.sql | eb59aaff... | eb59aaff... | MATCH (pre-mission007) |
| 39 | 20261121232404_lever_eu_board_source.sql | 12acea72... | 12acea72... | MATCH (pre-mission007) |
| 40 | 20261121232604_interview_ai_usage.sql | d7ce3a6f... | d7ce3a6f... | MATCH (pre-mission007) |

**Summary:** 40/40 MATCH against pre-mission007 baseline. 0 mismatches. 0 missing.

## 8. Conclusion

- Current migration digest: `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d` (verified by 3 implementations).
- All 40 files match the pre-mission007 historical baseline exactly — no migration was modified.
- The `...8d6b1d` ending is the verified current value. The Round 10 `...8d1b1d` figure **cannot be called a transcription error** without original historical proof — this is a disputed discrepancy.
- The 40-vs-50 file count: the 50-file baseline is **UNRECOVERABLE**. No evidence of 50 files exists in any checkpoint, archive, or git object. The governance discrepancy remains **UNRESOLVED**.
