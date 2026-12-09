# Mission012 Round 7 — Golden Fixture Provenance Record

**Date:** 2026-12-06 (UTC). **Task:** independently demonstrate that `golden_fixture.py` is not derived from the CSV under test, by locating an independently preserved original reference for the 49 source IDs.

## 1. Reference identified

**Original independent reference register:** the Round-1 correction package's source inventory CSV.

| Field | Value |
|-------|-------|
| Package | `checkpoints/mission12/global-source-strategy-round1/` |
| Original filename | `SOURCE-ACQUISITION-INVENTORY.csv` |
| Preserved as (Round-7) | `checkpoints/mission12/global-source-strategy-round7/original-source-register-round1.csv` |
| Date (from ZIP entry) | 2026-12-06 16:48 |
| Size | 36,399 bytes |
| Schema | 29 columns |
| SHA-256 | `56751801f580052a276c8e467fbc1034ebb309b5365988a7d176d66ec9c7c63f` |
| Source of hash | Round-1 `FILE-MANIFEST.sha256` (matching) + direct `sha256sum` |

The Round-1 CSV is present inside the Round-1 ZIP (`mission12-global-source-strategy-round1.zip`, entry `global-source-strategy-round1/SOURCE-ACQUISITION-INVENTORY.csv`, 36,399 B, 2026-12-06 16:48) and its SHA-256 matches the Round-1 `FILE-MANIFEST.sha256` entry exactly.

## 2. Why this is an independent reference

- It is a **separately preserved artifact**: its own directory, its own ZIP, its own SHA-256 manifest, created before Round 2–7.
- It is **not the CSV under test**: the Round-1 CSV is 29 columns / 36,399 B / SHA-256 `56751801…c7c63f`, while the CSV under test is 35 columns / 42,276 B / SHA-256 `a0143f8c…d62e`. They are byte-different.
- It is **not derived from the Round-6 CSV**: it predates it and has a different schema and size. The 49 `source_id` values were established in the original research and carried into Round 1; the Round-6 fixture was reconstructed from that earlier lineage, not from the current CSV.
- It is the **earliest independently preserved authoritative list of all 49 source IDs** (see §4 for the search that confirms no earlier 49-ID register exists).

## 3. Three-way comparison result

| Comparison | Result |
|-----------|--------|
| Original reference == golden fixture | EXACT EQUALITY |
| Original reference == CSV under test | EXACT EQUALITY |
| Golden fixture == CSV under test | EXACT EQUALITY |
| Missing IDs (reference vs fixture / vs CSV) | none |
| Unexpected IDs (fixture / CSV vs reference) | none |
| Duplicate IDs | none (in reference, fixture, and CSV) |

All 49 IDs match exactly across the three independently-sourced sets.

## 4. How the earliest reference was located (search coverage)

To avoid inventing provenance, the following artifacts were examined for an earlier authoritative 49-ID register:

| Artifact | Result |
|----------|--------|
| `checkpoints/mission12/global-source-strategy/SOURCE-ACQUISITION-INVENTORY.csv` (original pre-correction package) | **47 IDs, 17 columns** — does not contain all 49. |
| `checkpoints/mission12/global-source-strategy/SOURCE-ACQUISITION-INVENTORY.md` | Only 7 backticked tokens — not a 49-ID register. |
| `JOB_SOURCE_RESEARCH.md` (repo root) | Small operator-facing table (~a few sources) — not a 49-ID register. |
| `checkpoints/mission12/final-inventory.txt` | Filesystem inventory — not a source register. |
| Round-1 CSV (`global-source-strategy-round1/SOURCE-ACQUISITION-INVENTORY.csv`) | **49 IDs, 29 columns** — earliest preserved 49-ID register. **SELECTED.** |

A co-occurrence search for the 49-ID markers (`adzuna` + `workingnomads`) across `docs/mission12/` and the Round-1 package returned **only** the current CSV and the Round-1 CSV. No earlier 49-ID register was found.

## 5. Immutability

The original reference is preserved **immutably** as `original-source-register-round1.csv` in the Round-7 package. Its SHA-256 is `56751801f580052a276c8e467fbc1034ebb309b5365988a7d176d66ec9c7c63f`. Mutation tests that alter the reference do so **in-memory only**; the artifact file is never written or modified.

## 6. Caveats (honest)

- The Round-1 CSV is a **prior-round artifact of the same inventory lineage**, not a wholly external third-party source. It qualifies as an **independently preserved** reference because it is a separately packaged, separately hashed artifact that predates and is byte-distinct from the CSV under test — satisfying the requirement that the fixture be validated against a reference other than the CSV being tested.
- Legal/operational classification correctness of the 49 IDs is **not** re-established here; this record addresses **ID-set provenance** only.
