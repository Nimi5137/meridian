# Engine Source

`match.ts.txt` is the **verbatim, complete** current version of
`src/lib/jobs/match.ts` (the Round-2 corrected deterministic qualification/evidence
engine). It is stored with a `.txt` suffix so that the repository's TypeScript/Vitest/
ESLint globs do not re-collect this packaging copy (which would break the validation
gates — see `README-REVIEW-GUIDE.md` "Packaging convention"). The content is byte-for-byte
identical to the live file.

**SHA256 of the live `src/lib/jobs/match.ts`:**
`9f4196a59edb03c568a2e57f0d4fb6b11a2622949e81d82f971aeca57c97c6ae`
(1677 lines). Confirm with `sha256sum src/lib/jobs/match.ts`.

## Exports

| Export | Purpose | Used in production? |
|--------|---------|---------------------|
| `assessClaim` | Assess one claim against candidate evidence → SUPPORTED/EQUIVALENT/CONTRADICTED/UNVERIFIED | No |
| `buildCandidateEvidence` | Normalize a candidate profile + career entries into `CandidateEvidence` | No |
| `assessRequirement` | Assess an extracted requirement (with context) against evidence | No |
| `extractRequirements` | Extract qualification requirements (text/context/quote) from a job description | No |
| `applyEvidenceSufficiencyGuard` | Apply score caps / evidence-sufficiency guards | No |
| `matchSchema` | zod schema for the AI matcher's structured output (compat export) | **Yes** — imported by production |
| `matchInstruction` | System-prompt instruction string for the AI matcher (compat export) | **Yes** — imported by production |

The deterministic engine functions (`assessClaim`, `buildCandidateEvidence`,
`extractRequirements`, `assessRequirement`, `applyEvidenceSufficiencyGuard`) are
**NOT imported or invoked by any production code**. See
`../08-production-integration-boundary/` for the full integration boundary and call graph.
