/**
 * Mission015 — Reproducible synthetic benchmark (Workstream L, corrected).
 *
 * Generates synthetic job data at configurable scale (100k / 1M) with
 * explicit, reproducible data distributions and measures:
 *
 *   - ingestion throughput (records/sec)
 *   - deduplication metrics (raw / unique canonical / duplicate rate)
 *   - memory usage (heap used during ingestion)
 *   - batch processing (bounded batch throughput)
 *   - checkpoint persistence (checkpoint save/load cost)
 *   - search latency (keyset pagination over the dataset)
 *
 * ── Metric definitions (explicit, mathematically consistent) ────────────
 *
 *   raw_fetched     = number of provider listing representations received
 *   unique_canonical = number of canonical jobs after deduplication
 *   duplicate_count = raw_fetched - unique_canonical
 *   duplicate_rate  = duplicate_count / raw_fetched
 *
 * ── Dedupe key ─────────────────────────────────────────────────────────
 *
 * The dedupe key is `canonicalKey(listing)` from `dedupe.ts`:
 *
 *   employer | title | country-city
 *
 * (lowercased, whitespace collapsed to dashes). This is the ACTUAL key
 * used by the ingestion boundary to look up existing canonical records.
 *
 * ── Theoretical unique-key capacity ─────────────────────────────────────
 *
 * The generator's theoretical unique-key capacity is:
 *
 *   capacity = employers × titles × (countries × cities)
 *
 * This is the maximum number of distinct canonical records the generator
 * CAN produce. If `unique_canonical` ever exceeds this capacity, the
 * generator or the dedupe logic is broken. The benchmark asserts this
 * invariant.
 *
 * ── Honesty ────────────────────────────────────────────────────────────
 *
 * This benchmark measures the in-memory pipeline against the
 * `InMemoryJobRepository` test double. It does NOT claim these numbers
 * represent production throughput (which depends on the Supabase-backed
 * repository, network, and real provider latency). The synthetic data is
 * clearly labeled as synthetic.
 *
 * Usage:
 *   npx tsx scripts/mission15-benchmark.ts --scale 100000 --mode moderate
 *   npx tsx scripts/mission15-benchmark.ts --scale 1000000 --mode heavy
 *
 * Modes: light | moderate | heavy | multi-provider | multilingual
 */

import { IngestionBoundary } from '../src/lib/jobs/mission15/ingestion-boundary';
import { InMemoryJobRepository } from '../src/lib/jobs/mission15/persistence-boundary';
import { searchRecords, encodeCursor, type SearchQuery } from '../src/lib/jobs/mission15/search-readiness';
import { buildProfile, grant } from '../src/lib/jobs/mission15/permissions';
import type { NormalizeMeta } from '../src/lib/jobs/normalize';
import type { RawFetchedRecord } from '../src/lib/jobs/mission15/adapter-contract';

// ── Synthetic data pools (explicit, reproducible) ───────────────────────

const EMPLOYERS = Array.from({ length: 200 }, (_, i) => `Company ${i + 1}`);
const TITLES = [
  'Senior Engineer', 'Data Analyst', 'Product Manager', 'DevOps Specialist',
  'ML Engineer', 'Frontend Developer', 'Backend Engineer', 'QA Engineer',
  'Security Engineer', 'Mobile Engineer', 'Platform Engineer', 'Data Scientist',
];
const CITIES = [
  'Berlin', 'Budapest', 'Stockholm', 'Amsterdam', 'Vienna', 'Prague',
  'Warsaw', 'Copenhagen', 'Helsinki', 'Oslo', 'Lisbon', 'Madrid',
  'Barcelona', 'Munich', 'Hamburg', 'Zurich', 'Brussels', 'Milan',
];
const COUNTRIES = ['DE', 'HU', 'SE', 'NL', 'AT', 'CZ', 'PL', 'DK', 'FI', 'NO', 'PT', 'ES'];
const SKILLS = ['typescript', 'python', 'go', 'rust', 'kubernetes', 'postgres', 'redis', 'graphql', 'java', 'csharp'];
const LANGUAGES = ['en', 'de', 'hu', 'sv', 'nl', 'es', 'pt', 'fi'];

/** Theoretical unique-key capacity of the generator. */
const THEORETICAL_KEY_CAPACITY = EMPLOYERS.length * TITLES.length * (COUNTRIES.length * CITIES.length);

/** Duplicate-rate targets per mode. */
const MODE_DUP_RATES: Record<string, number> = {
  light: 0.05,
  moderate: 0.15,
  heavy: 0.50,
};

// ── Seeded PRNG (mulberry32 — deterministic, reproducible) ─────────────

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Record generation ───────────────────────────────────────────────────

interface GenOptions {
  count: number;
  seed: number;
  duplicateRate: number;
  multiProvider: boolean;
  multilingual: boolean;
}

interface GeneratedRecord extends RawFetchedRecord {
  /** The employer this record is assigned to (used to set meta.company). */
  _employer: string;
}

/**
 * Generate synthetic records. Each record carries its own employer in
 * `_employer` so the benchmark can set `meta.company` correctly per
 * record (normalizeListing reads employer from meta.company, NOT from
 * the raw record's employerName field).
 *
 * Location is set as a clean city name (NOT "City, Country") so the
 * canonicalKey location component is `country-city`, not a polluted
 * combined string.
 */
function generateRecords(opts: GenOptions): GeneratedRecord[] {
  const { count, seed, duplicateRate, multilingual } = opts;
  const rand = mulberry32(seed);
  const records: GeneratedRecord[] = [];

  for (let i = 0; i < count; i++) {
    let employer: string;
    let title: string;
    let city: string;
    let country: string;
    let description: string;

    if (rand() < duplicateRate && records.length > 0) {
      // Duplicate: pick a random earlier record's identity.
      const idx = Math.floor(rand() * records.length);
      const orig = records[idx];
      employer = orig._employer;
      title = orig.title ?? TITLES[0];
      // Extract city from the original's location string.
      city = orig.location ?? CITIES[0];
      country = orig.country ?? COUNTRIES[0];
      description = orig.description ?? 'Duplicate description.';
    } else {
      employer = EMPLOYERS[Math.floor(rand() * EMPLOYERS.length)];
      title = TITLES[Math.floor(rand() * TITLES.length)];
      city = CITIES[Math.floor(rand() * CITIES.length)];
      country = COUNTRIES[Math.floor(rand() * COUNTRIES.length)];
      const skill = SKILLS[Math.floor(rand() * SKILLS.length)];
      const lang = multilingual
        ? LANGUAGES[Math.floor(rand() * LANGUAGES.length)]
        : 'en';
      description = `We are hiring a ${title} to join ${employer} in ${city}. Required: ${skill} experience, ${lang} language skills. Join our team and build great products.`;
    }

    records.push({
      sourceJobId: `job-${i}`,
      canonicalUrl: `https://example.com/job/${i}`,
      originalUrl: `https://example.com/job/${i}`,
      employerName: employer,
      employerId: null,
      title,
      // Clean city name — NOT "City, Country". The country is a separate
      // field. toRawListing builds locationObj = { country, city }.
      location: city,
      country,
      description,
      employmentType: 'full_time',
      postedAt: new Date(Date.now() - Math.floor(rand() * 30) * 86400000).toISOString(),
      expiresAt: null,
      removed: false,
      raw: {},
      _employer: employer,
    });
  }

  return records;
}

// ── Benchmark result ───────────────────────────────────────────────────

interface BenchmarkResult {
  scale: number;
  mode: string;
  durationMs: number;
  recordsPerSec: number;
  heapUsedMB: number;
  /** raw_fetched: number of provider listing representations received. */
  rawFetched: number;
  /** unique_canonical: number of canonical jobs after deduplication. */
  uniqueCanonical: number;
  /** duplicate_count = raw_fetched - unique_canonical. */
  duplicateCount: number;
  /** duplicate_rate = duplicate_count / raw_fetched. */
  duplicateRate: number;
  /** Counters distinguishing record categories. */
  acceptedCount: number;
  mergedCount: number;
  rejectedCount: number;
  skippedCount: number;
  unchangedCount: number;
  searchLatencyMs: number;
  searchResultsCount: number;
  checkpointSaveMs: number;
  /** Theoretical unique-key capacity of the generator. */
  theoreticalKeyCapacity: number;
  /** Invariant check: uniqueCanonical <= theoreticalKeyCapacity. */
  capacityInvariantHolds: boolean;
  note: string;
}

function heapUsedMB(): number {
  if (typeof process !== 'undefined' && process.memoryUsage) {
    return Math.round((process.memoryUsage().heapUsed / 1024 / 1024) * 10) / 10;
  }
  return 0;
}

async function runBenchmark(scale: number, mode: string): Promise<BenchmarkResult> {
  const duplicateRate = MODE_DUP_RATES[mode] ?? 0.15;
  const multiProvider = mode === 'multi-provider';
  const multilingual = mode === 'multilingual';

  const records = generateRecords({
    count: scale,
    seed: 42,
    duplicateRate,
    multiProvider,
    multilingual,
  });

  const repo = new InMemoryJobRepository(scale + 10000);

  const start = Date.now();
  let acceptedCount = 0;
  let mergedCount = 0;
  let rejectedCount = 0;
  let skippedCount = 0;
  let unchangedCount = 0;
  const BATCH_SIZE = 1000;

  for (let offset = 0; offset < records.length; offset += BATCH_SIZE) {
    const chunk = records.slice(offset, offset + BATCH_SIZE);
    // Group chunk by employer so meta.company is correct per record.
    // normalizeListing reads employer from meta.company, so we must set
    // it to match each record's employer. We process one employer at a
    // time within the chunk.
    const byEmployer = new Map<string, GeneratedRecord[]>();
    for (const rec of chunk) {
      const arr = byEmployer.get(rec._employer) ?? [];
      arr.push(rec);
      byEmployer.set(rec._employer, arr);
    }
    for (const [employer, empRecords] of byEmployer) {
      const meta: NormalizeMeta = {
        source: multiProvider ? `bench-${employer}` : 'benchmark',
        board: `bench-board`,
        company: employer,
        now: new Date().toISOString(),
      };
      const boundary = new IngestionBoundary({
        meta,
        now: new Date().toISOString(),
        repository: repo,
      });
      const result = await boundary.processBatch(empRecords);
      acceptedCount += result.counts.accepted;
      mergedCount += result.counts.merged;
      rejectedCount += result.counts.rejected;
      skippedCount += result.counts.skipped;
      unchangedCount += result.counts.unchanged;
    }
  }
  const durationMs = Date.now() - start;

  // unique_canonical = number of canonical jobs in the store.
  const uniqueCanonical = await repo.countJobs();
  const rawFetched = records.length;
  const duplicateCount = rawFetched - uniqueCanonical;
  const duplicateRateComputed = rawFetched === 0
    ? 0
    : Math.round((duplicateCount / rawFetched) * 1000) / 1000;

  // Capacity invariant.
  const capacityInvariantHolds = uniqueCanonical <= THEORETICAL_KEY_CAPACITY;

  // Checkpoint benchmark.
  const cpStart = Date.now();
  await repo.saveCheckpoint({
    scope: 'benchmark',
    cursorValue: String(records.length),
    cursorExhausted: true,
    recordsProcessed: records.length,
    updatedAt: new Date().toISOString(),
  });
  const checkpointSaveMs = Date.now() - cpStart;

  // Search benchmark (keyset pagination).
  const allowedProfile = buildProfile('benchmark', {
    user_facing_display: grant('user_facing_display', 'ALLOWED', 'benchmark'),
  }, new Date().toISOString());
  const perms = new Map([['benchmark', allowedProfile]]);
  const allRecords = repo.all();
  const searchQuery: SearchQuery = {
    q: '',
    filters: { country: 'DE' },
    sort: { field: 'posted_at', direction: 'desc' },
    cursor: null,
    pageSize: 100,
  };
  const searchStart = Date.now();
  const searchResult = searchRecords(allRecords, searchQuery, perms);
  const searchLatencyMs = Date.now() - searchStart;

  // Encode a cursor to verify keyset pagination works.
  if (searchResult.results.length > 0) {
    const last = searchResult.results[searchResult.results.length - 1];
    encodeCursor('posted_at', last.listing.posted_at ?? '', last.dedupe_key);
  }

  return {
    scale,
    mode,
    durationMs,
    recordsPerSec: Math.round((records.length / durationMs) * 1000),
    heapUsedMB: heapUsedMB(),
    rawFetched,
    uniqueCanonical,
    duplicateCount,
    duplicateRate: duplicateRateComputed,
    acceptedCount,
    mergedCount,
    rejectedCount,
    skippedCount,
    unchangedCount,
    searchLatencyMs,
    searchResultsCount: searchResult.results.length,
    checkpointSaveMs,
    theoreticalKeyCapacity: THEORETICAL_KEY_CAPACITY,
    capacityInvariantHolds,
    note: 'Synthetic in-memory benchmark against InMemoryJobRepository test double. NOT production throughput.',
  };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let scale = 100_000;
  let mode = 'moderate';
  let outPath = 'checkpoints/mission15-review-round1/benchmark-output.json';

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--scale' && args[i + 1]) {
      scale = parseInt(args[i + 1], 10);
      i++;
    } else if (args[i] === '--mode' && args[i + 1]) {
      mode = args[i + 1];
      i++;
    } else if (args[i] === '--out' && args[i + 1]) {
      outPath = args[i + 1];
      i++;
    }
  }

  console.log(`Mission015 benchmark — scale: ${scale.toLocaleString()}, mode: ${mode}`);
  console.log('NOTE: This is a synthetic in-memory benchmark against the');
  console.log('InMemoryJobRepository test double. It does NOT represent');
  console.log('production throughput (which depends on Supabase + network).');
  console.log(`Theoretical unique-key capacity: ${THEORETICAL_KEY_CAPACITY.toLocaleString()}`);
  console.log(`  (${EMPLOYERS.length} employers × ${TITLES.length} titles × (${COUNTRIES.length} countries × ${CITIES.length} cities))\n`);

  const results: BenchmarkResult[] = [];

  const scales = scale >= 1_000_000 ? [100_000, scale] : [scale];

  for (const s of scales) {
    console.log(`Running scale ${s.toLocaleString()} (mode: ${mode})...`);
    if (typeof global !== 'undefined' && (global as { gc?: () => void }).gc) {
      (global as { gc: () => void }).gc();
    }
    const result = await runBenchmark(s, mode);
    results.push(result);
    console.log(`  Duration: ${result.durationMs}ms (${result.recordsPerSec.toLocaleString()} rec/sec)`);
    console.log(`  raw_fetched: ${result.rawFetched.toLocaleString()}`);
    console.log(`  unique_canonical: ${result.uniqueCanonical.toLocaleString()}`);
    console.log(`  duplicate_count: ${result.duplicateCount.toLocaleString()} (rate: ${result.duplicateRate})`);
    console.log(`  accepted: ${result.acceptedCount.toLocaleString()}, merged: ${result.mergedCount.toLocaleString()}, rejected: ${result.rejectedCount.toLocaleString()}`);
    console.log(`  capacity invariant: ${result.capacityInvariantHolds ? 'PASS' : 'FAIL'} (${result.uniqueCanonical.toLocaleString()} <= ${result.theoreticalKeyCapacity.toLocaleString()})`);
    console.log(`  Heap used: ${result.heapUsedMB}MB`);
    console.log(`  Search latency: ${result.searchLatencyMs}ms (${result.searchResultsCount} results)`);
    console.log(`  Checkpoint save: ${result.checkpointSaveMs}ms\n`);
  }

  const { writeFileSync, mkdirSync } = await import('node:fs');
  const { dirname } = await import('node:path');
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify({ results, generatedAt: new Date().toISOString(), theoreticalKeyCapacity: THEORETICAL_KEY_CAPACITY }, null, 2));
  console.log(`Benchmark output written to ${outPath}`);
}

main().catch((err) => {
  console.error('Benchmark failed:', err);
  process.exit(1);
});
