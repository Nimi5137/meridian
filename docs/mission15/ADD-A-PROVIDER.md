# Mission015 — Adding a Provider

## Step 1: Define the permission profile

Determine the provider's legal permissions for all nine dimensions.
Where terms are verified, set ALLOWED or CONDITIONAL with evidence.
Where unverified, leave UNKNOWN (fails closed).

```typescript
import { buildProfile, grant } from '@/lib/jobs/mission15/permissions';

const profile = buildProfile('my-provider', {
  automated_access: grant('automated_access', 'ALLOWED', 'Public API, verified 2026-11-21'),
  metadata_storage: grant('metadata_storage', 'ALLOWED', 'CC0 1.0 license'),
  // ... other dimensions
}, '2026-11-21T00:00:00.000Z');
```

## Step 2: Register the provider

```typescript
import { createProvider, ProviderRegistry } from '@/lib/jobs/mission15/provider-registry';

const registration = createProvider({
  id: 'my-provider',
  displayName: 'My Provider',
  category: 'feed',
  sourceType: 'json_feed',
  authType: 'api_key',
  syncMode: 'incremental_feed',
  paginationStrategy: 'cursor',
  removalCapability: 'snapshot_only',
  updateFrequency: 'hourly',
  maxBatch: 100,
  status: 'pilot',
  operationalReadiness: 'pilot',
  adapterId: 'my-adapter',
  credentialsEnv: ['MY_PROVIDER_API_KEY'],
  permissions: { /* grants */ },
});

const registry = new ProviderRegistry();
registry.register(registration);
```

## Step 3: Implement the adapter

Implement the `JobDataAdapter` contract
(`adapter-contract.ts`):

```typescript
class MyAdapter implements JobDataAdapter {
  readonly id = 'my-adapter';
  readonly syncMode: SyncMode = 'incremental_feed';
  readonly paginationStrategy: PaginationStrategy = 'cursor';

  async init() { /* resolve credentials from env */ }
  async health(): Promise<AdapterHealth> { /* check reachability */ }
  async fetch(ctx: AdapterContext): Promise<FetchPage> { /* page fetch */ }
  async delete(sourceJobId: string, ctx: AdapterContext): Promise<boolean> { /* ... */ }
  async getCheckpoint(scope: string): Promise<Cursor | null> { /* ... */ }
  async saveCheckpoint(scope: string, cursor: Cursor): Promise<void> { /* ... */ }
  async getRateLimits(): Promise<RateLimitInfo | null> { /* ... */ }
}
```

**Critical rules:**
- Adapters never write DB tables — return `FetchPage`, don't persist.
- Classify errors as retryable or non-retryable.
- Honor the cancel signal and deadline.
- Respect the pageSize bound.

## Step 4: Run contract tests

```typescript
import { runAdapterContractTests } from '@/lib/jobs/mission15/adapter-contract';

const result = await runAdapterContractTests({ adapter, makeContext });
if (result.failed.length > 0) {
  console.error('Contract test failures:', result.failed);
}
```

## Step 5: Run ingestion

```typescript
import { IngestionOrchestrator } from '@/lib/jobs/mission15/ingestion-orchestrator';

const orchestrator = new IngestionOrchestrator({
  repository, pageSize: 100, maxRetries: 3,
  backoffMs: 500, maxBackoffMs: 8000, fetchTimeoutMs: 30000,
});

const result = await orchestrator.runProvider(registration, adapter, meta);
```

The orchestrator checks guardrails before running. If permissions are
UNKNOWN or PROHIBITED, the provider is blocked.
