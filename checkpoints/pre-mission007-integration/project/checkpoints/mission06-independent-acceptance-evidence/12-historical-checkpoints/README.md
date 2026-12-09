# Historical Checkpoints

All archives are **copies** placed in this evidence package. The originals in
`checkpoints/` were **not modified, renamed, or deleted**. Each original was
hash-verified before copying.

| Archive | Original path | SHA256 (verified) | Size | Notes |
|---------|---------------|-------------------|-----:|-------|
| Pre-correction (Round 1) | `checkpoints/mission06-pre-correction/mission06-pre-correction.zip` | `e1fe77f3eecfb0f732d171474d06f768d1191996bbe95b9a7342cf9319aee674` | 34337 | Round-1 pre-correction state |
| Implementation (Round 1) | `checkpoints/mission06-impl/mission06-impl.zip` | `6b46323d36cecdcae11ec00e2967c985c1631d6080ed3730f2686f46365619b3` | 28487 | Implementation-stage checkpoint |
| Post-correction (Round 1) | `checkpoints/mission06-post-correction/mission06-post-correction.zip` | `8b82d54015412bc94a3653375e8740dffa625cce716250de1efcde682f1d12b4` | 45303 | **Required** Round-1 archive — verified unchanged |
| Independent review (Round 1) | `checkpoints/mission06-review/mission06-review.zip` | `8dd2f6ff850fbb3491c499f8700a50afc6de0a5d2e4d7069ac14cecf501609e2` | 196305 | Round-1 independent-review package (source of Defect A/B findings) |
| Post-correction (Round 2) | `checkpoints/mission06-post-correction-round2/mission06-post-correction-round2.zip` | `c3facb63c8c5f8b0af88a198cf5b3e6bcce536a8f4fe5141ebb771728c117636` | 51628 | **Required** Round-2 archive — verified unchanged |

## Required archives

- **Round 1** (`mission06-post-correction.zip`): SHA256 `8b82d540…` ✅ matches expected.
- **Round 2** (`mission06-post-correction-round2.zip`): SHA256 `c3facb63…` ✅ matches expected.

Both were **not rebuilt or overwritten** during this packaging task.

## 06ZC recovery artifacts

The **original 06ZC checkpoint archive is not available** as a standalone file. The
workspace was reset to the bare initial commit and the original production source
became unrecoverable. The surviving artifacts are in
`06zc-recovered/` (copied from `recovery-06zc/`):

- `RECOVERY_MANIFEST.md` — recovery manifest documenting what was recovered.
- `mission06r-match-guard-adversarial.test.ts.txt` — recovered test (228 cases).
- `mission06z-extended-adversarial.test.ts.txt` — recovered test (76 cases).
- `match.ts.PART2-FINAL-822-LINES.INCOMPLETE.txt` — **partial** `match.ts` excerpt
  (final 822 lines only; the original is unrecoverable).

**Documented explicitly:** the original 06ZC production source and its checkpoint are
**not reconstructed** — only the recovered fragments above are preserved.

## Historical review findings and resolution status

| Round | Findings | Resolution status |
|-------|----------|-------------------|
| 06ZC original | expectations contradicted mandatory semantics (SD-1–SD-6) | rejected; corrected in fresh rebuild |
| Fresh rebuild (Round 1) | residual defects A/B/C found by independent review | corrected in Round-1 post-correction |
| Round-1 independent review | Defect A (context in text), Defect B (BE-verb cert denial) | corrected in Round-2 (SD-23–SD-25) |
| Round 2 | (this package) — pending independent acceptance | **not accepted here** |
