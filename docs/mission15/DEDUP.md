# Mission015 — Layered Deduplication

## Three layers

### Layer 1 — Exact identity
Canonical URL match or composite (source, source_job_id) identity.
Highest confidence (1.0); always merges.

### Layer 2 — Strong deterministic similarity
Multi-signal scoring (employer, title, location, description Jaccard,
posted date) using the existing `findDuplicate` logic. Merges only when
confidence exceeds the threshold AND corroborating evidence exists
(URL or strong description match). Never merges different employers.

### Layer 3 — Optional probabilistic candidate matching
Configurable, explicitly-enabled layer that produces candidate matches
with a score and recommendation. **Never auto-merges** — candidates are
surfaced for review. Off by default.

## Rules

- **Never auto-merge uncertain matches.** Layer 3 candidates require
  explicit confirmation.
- **Preserve all provenance.** Every merge appends the candidate's
  source representation; no representation is discarded.
- **Reversible / auditable.** Every merge records the decision (signals,
  confidence, reason).
- **Explainable.** Every decision reports which signals matched.

## Confidence

`isConfidentMerge()` returns true only for Layer 1 or Layer 2 decisions
that meet the merge threshold. Layer 3 is never auto-confident.
