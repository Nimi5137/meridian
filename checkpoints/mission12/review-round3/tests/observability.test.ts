import { describe, it, expect } from 'vitest';
import { computeMetrics } from '../src/lib/jobs/observability';
import { processBatch, InMemoryRecordStore, type JobRecord, type PipelineContext } from '../src/lib/jobs/pipeline';

const now = '2026-11-21T00:00:00.000Z';
const ctx: PipelineContext = {
  meta: { source: 'greenhouse', board: 'example', company: 'Example Co', now },
  now,
};

function raw(id: string, country: string, city: string, title = 'Engineer', description = 'Build pipelines and ship products.') {
  return {
    id,
    url: `https://example.com/job/${id}`,
    title,
    location: { country, city },
    description,
    postedAt: '2026-11-01T00:00:00.000Z',
  };
}

async function buildRecords(): Promise<JobRecord[]> {
  const store = new InMemoryRecordStore();
  await processBatch(
    [
      raw('1', 'DE', 'Berlin', 'Backend Engineer', 'Backend services and data pipelines.'),
      raw('2', 'US', 'NYC', 'Frontend Engineer', 'Frontend UI and component work.'),
      raw('3', 'US', 'SF', 'DevOps Engineer', 'Cloud infrastructure and automation.'),
      raw('4', 'JP', 'Tokyo', 'Site Reliability Engineer', 'Reliability and on-call operations.'),
      raw('5', 'DE', 'Berlin', 'Data Engineer', 'Data platform and analytics pipelines.'),
    ],
    store,
    ctx,
  );
  // Merge a second source onto the first Berlin listing to exercise duplicate_rate.
  await processBatch(
    [raw('1', 'DE', 'Berlin', 'Backend Engineer', 'Backend services and data pipelines.')],
    store,
    { ...ctx, meta: { ...ctx.meta, source: 'lever' } },
  );
  const records = store.all();
  // Mark one enriched, one degraded, and one verified for metric coverage.
  records[0].enrichment = { description_hash: 'x', enriched_at: now, provider: 'groq', model: 'm', degraded: false };
  records[1].enrichment = { description_hash: 'y', enriched_at: now, provider: 'groq', model: 'm', degraded: true };
  records[2].status = 'ACTIVE_VERIFIED';
  records[2].last_verified_at = now;
  records[3].status = 'CLOSED';
  return records;
}

describe('computeMetrics', () => {
  it('computes dataset and per-source metrics deterministically', async () => {
    const records = await buildRecords();
    const metrics = computeMetrics(records, {
      now,
      events: [
        { source_id: 'greenhouse', type: 'fetch_failure', at: '2026-11-20T00:00:00.000Z' },
        { source_id: 'greenhouse', type: 'crawl_complete', at: now },
      ],
    });
    expect(metrics.total).toBe(5);
    expect(metrics.byStatus.CLOSED).toBe(1);
    expect(metrics.byStatus.ACTIVE_VERIFIED).toBe(1);
    expect(metrics.byCountry.DE).toBe(2);
    expect(metrics.byCountry.US).toBe(2);
    expect(metrics.byCountry.JP).toBe(1);
    // One merged record carries two source links.
    expect(metrics.duplicate_rate).toBeGreaterThan(0);
    expect(metrics.enrichment_success_rate).toBe(0.5);
    expect(metrics.avg_age_days).not.toBeNull();
    // last_successful_crawl comes ONLY from crawl_complete, not the failure.
    expect(metrics.last_successful_crawl).toBe(now);
    // The success after the failure resets consecutive_failures.
    const greenhouse = metrics.bySource.find((s) => s.source_id === 'greenhouse');
    expect(greenhouse?.consecutive_failures).toBe(0);
    expect(greenhouse?.failed).toBe(1);
  });

  it('does not reset consecutive_failures on a partial crawl', () => {
    const metrics = computeMetrics([], {
      now,
      events: [
        { source_id: 'greenhouse', type: 'fetch_failure', at: '2026-11-20T00:00:00.000Z' },
        { source_id: 'greenhouse', type: 'crawl_partial', at: '2026-11-20T01:00:00.000Z' },
      ],
    });
    const greenhouse = metrics.bySource.find((s) => s.source_id === 'greenhouse');
    // A partial crawl is not a success: the failure counter is not reset.
    expect(greenhouse?.consecutive_failures).toBe(1);
    expect(metrics.last_successful_crawl).toBeNull();
  });

  it('reports per-source counts', async () => {
    const records = await buildRecords();
    const metrics = computeMetrics(records, { now });
    const greenhouse = metrics.bySource.find((s) => s.source_id === 'greenhouse');
    expect(greenhouse?.discovered).toBe(5);
    expect(greenhouse?.duplicates).toBe(1);
  });

  it('handles an empty snapshot without dividing by zero', () => {
    const metrics = computeMetrics([], { now });
    expect(metrics.total).toBe(0);
    expect(metrics.duplicate_rate).toBe(0);
    expect(metrics.enrichment_success_rate).toBe(0);
    expect(metrics.avg_age_days).toBeNull();
  });
});
