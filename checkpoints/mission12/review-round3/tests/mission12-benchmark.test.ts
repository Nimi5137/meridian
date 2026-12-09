/**
 * Mission012 scale benchmark.
 *
 * Synthetic, clearly-labeled dataset — NOT real job listings. Measures batch
 * ingestion throughput (normalize → dedupe → lifecycle → store) at 100,000
 * records, including a duplicate set to exercise the deduplication path.
 */
import { describe, it, expect } from 'vitest';
import { processBatch, InMemoryRecordStore, type PipelineContext } from '../src/lib/jobs/pipeline';

const now = '2026-11-21T00:00:00.000Z';

function syntheticRaw(i: number) {
  return {
    id: String(i),
    url: `https://synthetic.example.com/job/${i}`,
    title: `Synthetic Role ${i}`,
    location: { country: 'US', region: 'CA', city: `City ${i % 1000}` },
    description: `This is a synthetic job description for benchmark record ${i}. It mentions Python and AWS.`,
    postedAt: '2026-11-01T00:00:00.000Z',
  };
}

describe('scale benchmark (synthetic, 100k records)', () => {
  it('ingests 100,000 synthetic records with deduplication and reports throughput', async () => {
    const total = 100_000;
    const duplicates = 10_000;
    const rawListings = Array.from({ length: total - duplicates }, (_, i) => syntheticRaw(i));
    // Reuse the first `duplicates` canonical URLs as duplicate postings from a
    // second source, exercising the dedupe/merge path.
    for (let i = 0; i < duplicates; i += 1) {
      rawListings.push({
        id: `dup-${i}`,
        url: `https://synthetic.example.com/job/${i}`,
        title: `Synthetic Role ${i}`,
        location: { country: 'US', region: 'CA', city: `City ${i % 1000}` },
        description: `This is a synthetic job description for benchmark record ${i}. It mentions Python and AWS.`,
        postedAt: '2026-11-01T00:00:00.000Z',
      });
    }

    const store = new InMemoryRecordStore();
    const ctx: PipelineContext = {
      meta: { source: 'greenhouse', board: 'synthetic', company: 'Synthetic Co', now },
      now,
    };

    const start = performance.now();
    const result = await processBatch(rawListings, store, ctx);
    const durationMs = performance.now() - start;

    // Correctness: every unique canonical URL is stored exactly once.
    expect(result.summary.processed).toBe(rawListings.length);
    expect(store.size()).toBe(total - duplicates);
    expect(result.summary.created).toBe(total - duplicates);
    expect(result.summary.merged).toBe(duplicates);
    expect(result.summary.rejected).toBe(0);

    // Throughput is recorded; this is a benchmark, not a correctness gate.
    const perSecond = Math.round((rawListings.length / durationMs) * 1000);
    console.log(
      `[mission12-benchmark] records=${rawListings.length} stored=${store.size()} merged=${result.summary.merged} durationMs=${durationMs.toFixed(0)} throughput=${perSecond} rec/s`,
    );
    expect(perSecond).toBeGreaterThan(0);
  }, 120_000);
});
