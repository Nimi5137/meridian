# MISSION012 — Security & Compliance

## Source access ethics

- **Permitted access only.** Adapters are implemented only for sources with a
  documented, permitted route (public ATS JSON APIs, permitted public JSON
  feeds).
- **No auth bypass, CAPTCHA solving, or paywall bypass.** None of these are
  attempted or implemented.
- **No credentialed scraping.** No credentials are stored or used for source
  access. The generic feed adapter is HTTPS-only.
- **Rate limits & bounds.** Fetch is bounded by bytes (8 MiB), buffer
  (32 MiB), records (10,000), and pages (200), and source-level failures are
  recorded with backoff rather than hammered.
- **Provenance recorded.** Every record carries its origin
  (`source_id`, `source_job_id`, `canonical_url`, `original_url`), so provenance
  is traceable end-to-end.

## Data safety

- **No secrets in source, logs, or evidence.** No credentials, tokens, or
  provider keys are written into Mission012 code, logs, or the evidence
  package. The AI gateway is configured through the existing environment
  (`.env.example` only; no `.env` present in this environment).
- **Malformed/adversarial input is bounded.** URL safety (HTTPS +
  no-credentials) rejects credential-bearing links; schema limits bound field
  sizes; invalid model responses are treated as failures, never coerced.
- **No production data modifications.** This mission adds no writes to a live
  database. Application-side code is exercised against local fixtures and
  in-memory stores.

## Protected baselines (unchanged)

- **Mission006** deterministic engine `src/lib/jobs/match.ts` — SHA-256
  `f2c038d0067b6ef233fe7b6efcbd9743b43c93687e58fab72dc9131570e85a5`, verified
  unchanged.
- **Mission007** matching integration + privacy/deterministic-authority
  guarantees — preserved; no matching behavior modified.
- **Mission008 / Mission013** audit findings and evidence — preserved.

## Schema governance

- The workspace `supabase/migrations/` has **40 files** against a historically
  approved baseline of **50** — an unresolved discrepancy.
- **No files were edited, deleted, renamed, reordered, or created** under
  `supabase/migrations/`. `supabase db push` was not run; no migration repair,
  "mark applied", or hosted-schema modification occurred; no migrations were
  applied to any hosted environment.
- All Mission012 schema changes are **proposed only**, under
  `docs/mission12/proposed-migrations/`, with an explicit note requiring
  separate governance review and reconciliation of the 40-vs-50 discrepancy.

## Scope boundaries honored

- No production deployment or publishing.
- No production data modifications, no real job applications, no employer
  submissions.
- No Stripe/billing changes, no auth/permission changes.
- No destructive git operations (no `git clean`/`reset`/`stash`); existing
  untracked files and prior mission evidence preserved.
- No secrets in any artifact.

## Honest disclosure

- No live external integration has been verified in this environment. The
  sandbox network cannot reach real ATS endpoints, so all adapter behavior is
  fixture-tested.
- No claim is made that millions of real current active jobs exist; the
  benchmark uses synthetic data.
