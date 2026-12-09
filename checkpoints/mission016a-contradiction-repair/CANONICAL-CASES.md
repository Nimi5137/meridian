# Mission016A — Canonical Contradiction Cases

All eight canonical cases from the Mission016A task spec, run against the production
`assessClaim()` via `buildCandidateEvidence()`. "Actual" columns reflect the
**corrected** implementation; all eight matched the accepted expectations **before**
the correction as well (the reported lone-negative regression was not reproduced).

Raw log: `logs/diagnose-canonical.log` (exit 0, ALL MATCH).

| # | Evidence statement | Claim | Expected (accepted) | Actual (before) | Actual (after) |
|---|--------------------|-------|---------------------|------------------|----------------|
| 1 | "I do not have AWS experience." | AWS experience | CONTRADICTED | contradicted | contradicted |
| 2 | "I use AWS. I do not have AWS experience." | AWS experience | CONTRADICTED | contradicted | contradicted |
| 3 | "I hold AWS certification. I do not have AWS experience." | AWS certification | SUPPORTED | supported | supported |
| 3 | "I hold AWS certification. I do not have AWS experience." | AWS experience | CONTRADICTED | contradicted | contradicted |
| 4 | "I have Python experience. I do not have AWS experience." | Python experience | SUPPORTED | supported | supported |
| 4 | "I have Python experience. I do not have AWS experience." | AWS experience | CONTRADICTED | contradicted | contradicted |
| 5 | "I have AWS experience. I do not have AWS experience." | AWS experience | UNVERIFIED (same-claim conflict) | unverified | unverified |
| 6 | "I do not hold AWS certification and have AWS experience." | AWS certification | CONTRADICTED | contradicted | contradicted |
| 6 | "I do not hold AWS certification and have AWS experience." | AWS experience | SUPPORTED | supported | supported |
| 7 | "I have AWS experience. I do not have AWS certification." | AWS experience | SUPPORTED | supported | supported |
| 7 | "I have AWS experience. I do not have AWS certification." | AWS certification | CONTRADICTED | contradicted | contradicted |
| 8 | "I hold AWS certification and do not have AWS proficiency." | AWS certification | SUPPORTED | supported | supported |
| 8 | "I hold AWS certification and do not have AWS proficiency." | AWS proficiency | CONTRADICTED | contradicted | contradicted |

**Result: 13/13 claim evaluations match the accepted expectations (before and after).**

## Additional confirmed violations (fixed in this task)

These were identified by inspecting the 49 recovered historical failures and are
covered by focused regression tests in `tests/mission016a-contradiction-repair.test.ts`.

| Case | Evidence statement | Claim | Expected (accepted rule) | Actual (before) | Actual (after) |
|------|--------------------|-------|--------------------------|------------------|----------------|
| Complement negation | "It is not true that I hold AWS certification." | AWS certification | CONTRADICTED (policy rule 1) | **supported** ❌ | contradicted ✅ |
| Complement negation | "It is not the case that I have AWS experience." | AWS experience | CONTRADICTED (policy rule 1) | **supported** ❌ | contradicted ✅ |
| Coordinated objects | "I hold AWS certification and AWS experience." | AWS certification | SUPPORTED (D04 independence) | **unverified** ❌ | supported ✅ |
| Coordinated objects | "I hold AWS certification and AWS experience." | AWS experience | SUPPORTED | **unverified** ❌ | supported ✅ |
| Coordinated objects | "I have AWS certification experience and PMP certification." | PMP certification | SUPPORTED | **unverified** ❌ | supported ✅ |
| Coordinated objects | "I have AWS certification experience and PMP certification." | AWS certification | UNVERIFIED (G19) | unverified ✅ | unverified ✅ |
| Bare-skill isolation | "I do not hold AWS certification and know AWS" | AWS skill | SUPPORTED (C1/SD-17) | **unverified** ❌ | supported ✅ |
| Bare-skill isolation | "I do not hold AWS certification and know AWS" | AWS certification | CONTRADICTED | contradicted ✅ | contradicted ✅ |

## Behavior-preservation guards (unchanged before and after)

| Case | Evidence statement | Claim | Expected | Actual |
|------|--------------------|-------|----------|--------|
| Credential-experience mention | "I have AWS certification experience." | AWS certification | UNVERIFIED (G19) | unverified |
| Training context | "I hold AWS certification training and PMP certification." | AWS certification | UNVERIFIED | unverified |
| Training context | "I hold AWS certification training and PMP certification." | PMP certification | SUPPORTED | supported |
| List clause | "I hold AWS and PMP certifications." | AWS certification | SUPPORTED (D04) | supported |
| Same-claim conflict | "I have AWS experience. I do not have AWS experience." | AWS experience | UNVERIFIED (M07) | unverified |
| Category isolation | "I have Python experience." | Python (bare skill) | UNVERIFIED | unverified |
