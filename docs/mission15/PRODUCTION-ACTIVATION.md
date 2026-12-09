# Mission015 — Production Activation Authorization

## Current status: NOT ACTIVATED

Mission015 infrastructure is implemented and tested locally. It is NOT
deployed, NOT pushed, NOT merged, and NOT activated in production.

## Prerequisites for production activation

Before Mission015 can be activated in production, the following must be
completed (none of these were done in this mission):

### 1. DB governance and migration

- Reconcile the 40-vs-50 migration discrepancy (unresolved).
- Obtain schema change approval for a migration that adds:
  - `lifecycle_status` column (Mission015 vocabulary)
  - `provenance` table with per-source withdrawal flags
  - `checkpoints` table
  - `dead_letter` table
- Backup/rollback plan for the migration.
- Apply the governed migration to the hosted database.

### 2. Supabase-backed JobRepository

- Implement `JobRepository` against the governed schema.
- Wire the `IngestionOrchestrator` to the Supabase-backed repository.
- Replace the `InMemoryJobRepository` test double in production paths.

### 3. Provider activation

- For each provider, verify and document all nine permission dimensions
  with evidence.
- Resolve all UNKNOWN dimensions (fail closed until resolved).
- Set provider `status` to `enabled` and `operationalReadiness` to
  `production` only after permissions are fully verified.
- Inject real credentials via environment variables (never in metadata).

### 4. Deployment review

- Deploy the Mission015 modules to the production environment.
- Configure rate limits, retry policies, and batch sizes per provider.
- Set up monitoring and alerting on the source quality metrics.
- Enable dead-letter queue monitoring.

### 5. Integration with Mission012

- Mission012 Phase 3 must be accepted (corrective Round 2 outstanding).
- A lifecycle mapping layer between Mission015 statuses and Mission012
  `JobStatus` must be designed and tested.

## Prohibited in this mission

Per the mission constraints, the following were NOT done and must not be
done without explicit authorization:

- Production deploy/publish
- `git push` / merge / remote branch modification
- Hosted Supabase schema changes
- Migration apply/repair/mark/reconcile
- `supabase db push`
- Modifying hosted production data
- Activating providers
- Beginning Mission016

## Final verdict

**READY FOR INDEPENDENT REVIEW** — the infrastructure is implemented,
tested, and documented to the acceptance criteria. Production activation
requires the governance steps above.
