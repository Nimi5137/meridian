/**
 * Mission012 scale benchmark (standalone).
 *
 * Runs the full ingestion pipeline (normalize → dedupe → lifecycle → store)
 * over a SYNTHETIC dataset of 100,000 records and reports throughput and memory
 * behavior. Synthetic records are benchmark fixtures only — they are NOT real
 * job listings and are never presented as such.
 *
 * Run: npm run bench:mission12
 */
import { processBatch, InMemoryRecordStore, type PipelineContext } from '../src/lib/jobs/pipeline';

const NOW = '2026-11-21T00:00:00.000Z';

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

async function main() {
  const total = 100_000;
  const duplicates = 10_000;
  const rawListings = Array.from({ length: total - duplicates }, (_, i) => syntheticRaw(i));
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
    meta: { source: 'greenhouse', board: 'synthetic', company: 'Synthetic Co', now: NOW },
    now: NOW,
  };

  const start = performance.now();
  const result = await processBatch(rawListings, store, ctx);
  const durationMs = performance.now() - start;
  const mem = process.memoryUsage();

  const perSecond = Math.round((rawListings.length / durationMs) * 1000);
  console.log('[mission12-benchmark] SYNTHETIC DATA — not real job listings');
  console.log(`records=${rawListings.length} stored=${store.size()} merged=${result.summary.merged} rejected=${result.summary.rejected}`);
  console.log(`durationMs=${durationMs.toFixed(0)} throughput=${perSecond} rec/s`);
  console.log(`heapUsedMb=${(mem.heapUsed / 1024 / 1024).toFixed(1)} rssMb=${(mem.rss / 1024 / 1024).toFixed(1)}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
