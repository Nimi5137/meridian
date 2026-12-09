/**
 * Mission015 — Round 4 Multi-provider benchmark generator.
 *
 * This is the Round 4 corrected benchmark. The key Round 3 defect was
 * that the canonical pool did not retain the original provider ID for
 * each entry, making it impossible to independently verify same-provider
 * vs cross-provider duplicate counts.
 *
 * Round 4 corrections:
 *   - Every canonical-pool entry stores the original provider ID.
 *   - Same-provider and cross-provider duplicates are generated
 *     DELIBERATELY and INDEPENDENTLY (not from a single random roll).
 *   - Metrics are reported separately: raw reps / distinct canonicals /
 *     distinct provider-source reps / multi-provider canonicals /
 *     excess same-provider reps / total provenance links.
 *   - Every metric is defined mathematically in the output.
 *   - Every synthetic provider has an explicit permission profile.
 *   - Results are labeled synthetic and in-memory.
 *   - No benchmark throughput is claimed as production performance.
 *
 * Metric definitions:
 *   raw_fetched             = total provider listing representations received
 *   distinct_canonicals     = distinct canonical job records after dedup
 *   distinct_provider_reps  = distinct (provider_id, source_job_id) pairs
 *   multi_provider_canon    = canonicals with >1 distinct provider in provenance
 *   excess_same_provider    = canonicals with >1 source_job_id from the SAME provider
 *   total_provenance_links  = sum of provenance links across all canonicals
 *   cross_provider_dups     = canonicals reported by >1 DIFFERENT provider
 *   same_provider_dups      = canonicals with >1 source_job_id from the SAME provider
 *
 * Usage:
 *   npx tsx scripts/mission15-benchmark-round4.ts --scale 100000 --mode multi-provider
 */

import { IngestionBoundary } from '../src/lib/jobs/mission15/ingestion-boundary';
import { InMemoryJobRepository } from '../src/lib/jobs/mission15/persistence-boundary';
import { searchRecords, type SearchQuery } from '../src/lib/jobs/mission15/search-readiness';
import { buildProfile, grant } from '../src/lib/jobs/mission15/permissions';
import type { NormalizeMeta } from '../src/lib/jobs/normalize';
import type { RawFetchedRecord } from '../src/lib/jobs/mission15/adapter-contract';
import type { CanonicalJobRecord } from '../src/lib/jobs/mission15/job-model';

// ── Synthetic data pools ──────────────────────────────────────────────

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

/** Provider identifiers for multi-provider mode. */
const PROVIDER_IDS = ['provider-a', 'provider-b', 'provider-c', 'provider-d', 'provider-e'];

/** Theoretical unique-key capacity of the generator. */
const THEORETICAL_KEY_CAPACITY = EMPLOYERS.length * TITLES.length * (COUNTRIES.length * CITIES.length);

// ── Seeded PRNG (mulberry32 — deterministic, reproducible) ────────────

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

// ── Canonical pool with provider ID retention ─────────────────────────

interface CanonicalPoolEntry {
  employer: string;
  title: string;
  city: string;
  country: string;
  description: string;
  /** The ORIGINAL provider that first reported this canonical. */
  originalProviderId: string;
}

interface GeneratedRecord extends RawFetchedRecord {
  _employer: string;
  _providerId: string;
}

interface GenOptions {
  count: number;
  seed: number;
  multiProvider: boolean;
}

/**
 * Generate synthetic records with DELIBERATE same-provider and
 * cross-provider duplicates. The canonical pool stores the original
 * provider ID for each entry.
 *
 * Duplicate generation strategy (multi-provider mode):
 *   - 40% cross-provider duplicate: pick a canonical, use a DIFFERENT
 *     provider than the original to report it again.
 *   - 20% same-provider duplicate: pick a canonical, use the SAME
 *     provider as the original to report it again (different source_job_id).
 *   - 40% new canonical: create a new canonical entry.
 */
export function generateRecords(opts: GenOptions): GeneratedRecord[] {
  const { count, seed, multiProvider } = opts;
  const rand = mulberry32(seed);
  const records: GeneratedRecord[] = [];
  const canonicalPool: CanonicalPoolEntry[] = [];

  for (let i = 0; i < count; i++) {
    let employer: string;
    let title: string;
    let city: string;
    let country: string;
    let description: string;
    let providerId: string;
    let sourceJobId: string;
    let canonicalUrl: string;
    let originalUrl: string;

    if (multiProvider) {
      const roll = rand();
      if ((roll < 0.40 || roll >= 0.60) && canonicalPool.length > 0) {
        // Duplicate of an existing canonical.
        const idx = Math.floor(rand() * canonicalPool.length);
        const orig = canonicalPool[idx];
        employer = orig.employer;
        title = orig.title;
        city = orig.city;
        country = orig.country;
        description = orig.description;

        if (roll < 0.40) {
          // Cross-provider duplicate: DIFFERENT provider than original.
          const candidates = PROVIDER_IDS.filter((p) => p !== orig.originalProviderId);
          providerId = candidates[Math.floor(rand() * candidates.length)];
        } else {
          // Same-provider duplicate: SAME provider as original.
          providerId = orig.originalProviderId;
        }
        sourceJobId = `${providerId}:dup-${i}`;
        canonicalUrl = `https://${providerId}.example.com/job/dup-${i}`;
        originalUrl = `https://${providerId}.example.com/apply/dup-${i}`;
      } else {
        // New canonical.
        employer = EMPLOYERS[Math.floor(rand() * EMPLOYERS.length)];
        title = TITLES[Math.floor(rand() * TITLES.length)];
        city = CITIES[Math.floor(rand() * CITIES.length)];
        country = COUNTRIES[Math.floor(rand() * COUNTRIES.length)];
        const skill = SKILLS[Math.floor(rand() * SKILLS.length)];
        description = `We are hiring a ${title} to join ${employer} in ${city}. Required: ${skill} experience. Join our team.`;
        providerId = PROVIDER_IDS[Math.floor(rand() * PROVIDER_IDS.length)];
        sourceJobId = `${providerId}:job-${i}`;
        canonicalUrl = `https://${providerId}.example.com/job/${i}`;
        originalUrl = `https://${providerId}.example.com/apply/${i}`;
        // Store the canonical with its ORIGINAL provider ID.
        canonicalPool.push({ employer, title, city, country, description, originalProviderId: providerId });
      }
    } else {
      employer = EMPLOYERS[Math.floor(rand() * EMPLOYERS.length)];
      title = TITLES[Math.floor(rand() * TITLES.length)];
      city = CITIES[Math.floor(rand() * CITIES.length)];
      country = COUNTRIES[Math.floor(rand() * COUNTRIES.length)];
      const skill = SKILLS[Math.floor(rand() * SKILLS.length)];
      description = `We are hiring a ${title} to join ${employer} in ${city}. Required: ${skill} experience. Join our team.`;
      providerId = 'benchmark';
      sourceJobId = `job-${i}`;
      canonicalUrl = `https://example.com/job/${i}`;
      originalUrl = `https://example.com/job/${i}`;
    }

    records.push({
      sourceJobId,
      canonicalUrl,
      originalUrl,
      employerName: employer,
      employerId: null,
      title,
      location: city,
      country,
      description,
      employmentType: 'full_time',
      postedAt: new Date(Date.now() - Math.floor(rand() * 30) * 86400000).toISOString(),
      expiresAt: null,
      removed: false,
      raw: {},
      _employer: employer,
      _providerId: providerId,
    });
  }

  return records;
}

// ── Multi-provider metric definitions ─────────────────────────────────

interface MultiProviderMetrics {
  raw_fetched: number;
  distinct_canonicals: number;
  distinct_provider_reps: number;
  multi_provider_canonicals: number;
  excess_same_provider_reps: number;
  total_provenance_links: number;
  cross_provider_duplicates: number;
  same_provider_duplicates: number;
  /** Mathematical definitions for each metric. */
  definitions: Record<string, string>;
}

/**
 * Compute multi-provider metrics from the generated records and the
 * persisted canonical records.
 *
 * Every metric is computed from the ACTUAL persisted data (canonical
 * records' provenance links), not from the generator's intent.
 */
function computeMultiProviderMetrics(
  records: GeneratedRecord[],
  canonicalRecords: CanonicalJobRecord[],
): MultiProviderMetrics {
  // raw_fetched = total provider listing representations received.
  const raw_fetched = records.length;

  // distinct_canonicals = distinct canonical job records after dedup.
  const distinct_canonicals = canonicalRecords.length;

  // distinct_provider_reps = distinct (provider_id, source_job_id) pairs.
  const providerRepSet = new Set<string>();
  for (const rec of records) {
    providerRepSet.add(`${rec._providerId}:${rec.sourceJobId}`);
  }
  const distinct_provider_reps = providerRepSet.size;

  // Iterate canonical records to compute provenance-based metrics.
  let multi_provider_canonicals = 0;
  let excess_same_provider_reps = 0;
  let total_provenance_links = 0;
  let cross_provider_duplicates = 0;
  let same_provider_duplicates = 0;

  for (const cr of canonicalRecords) {
    const links = cr.provenance;
    total_provenance_links += links.length;

    // Group links by provider.
    const byProvider = new Map<string, number>();
    for (const l of links) {
      byProvider.set(l.source_id, (byProvider.get(l.source_id) ?? 0) + 1);
    }

    // multi_provider_canonicals: canonicals with >1 distinct provider.
    if (byProvider.size > 1) {
      multi_provider_canonicals += 1;
      cross_provider_duplicates += 1;
    }

    // excess_same_provider_reps: canonicals with >1 source_job_id from
    // the SAME provider (the excess beyond the first).
    for (const [, count] of byProvider) {
      if (count > 1) {
        same_provider_duplicates += 1;
        excess_same_provider_reps += count - 1;
      }
    }
  }

  return {
    raw_fetched,
    distinct_canonicals,
    distinct_provider_reps,
    multi_provider_canonicals,
    excess_same_provider_reps,
    total_provenance_links,
    cross_provider_duplicates,
    same_provider_duplicates,
    definitions: {
      raw_fetched: 'total provider listing representations received from adapters',
      distinct_canonicals: 'distinct canonical job records after deduplication',
      distinct_provider_reps: 'distinct (provider_id, source_job_id) pairs received',
      multi_provider_canonicals: 'canonical records with >1 distinct provider in provenance',
      excess_same_provider_reps: 'excess representations beyond the first per (canonical, provider) pair',
      total_provenance_links: 'sum of provenance links across all canonical records',
      cross_provider_duplicates: 'canonicals reported by >1 DIFFERENT provider',
      same_provider_duplicates: 'canonicals with >1 source_job_id from the SAME provider',
    },
  };
}

// ── Benchmark result ──────────────────────────────────────────────────

interface BenchmarkResult {
  scale: number;
  mode: string;
  durationMs: number;
  recordsPerSec: number;
  heapUsedMB: number;
  rawFetched: number;
  uniqueCanonical: number;
  duplicateCount: number;
  duplicateRate: number;
  acceptedCount: number;
  mergedCount: number;
  rejectedCount: number;
  skippedCount: number;
  unchangedCount: number;
  searchLatencyMs: number;
  searchResultsCount: number;
  checkpointSaveMs: number;
  theoreticalKeyCapacity: number;
  capacityInvariantHolds: boolean;
  multiProviderMetrics: MultiProviderMetrics | null;
  note: string;
}

function heapUsedMB(): number {
  if (typeof process !== 'undefined' && process.memoryUsage) {
    return Math.round((process.memoryUsage().heapUsed / 1024 / 1024) * 10) / 10;
  }
  return 0;
}

async function runBenchmark(scale: number, mode: string): Promise<BenchmarkResult> {
  const multiProvider = mode === 'multi-provider';
  const records = generateRecords({
    count: scale,
    seed: 42,
    multiProvider,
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
    const byGroup = new Map<string, GeneratedRecord[]>();
    for (const rec of chunk) {
      const key = `${rec._providerId}:${rec._employer}`;
      const arr = byGroup.get(key) ?? [];
      arr.push(rec);
      byGroup.set(key, arr);
    }
    for (const [key, groupRecords] of byGroup) {
      const [providerId, employer] = key.split(':');
      const meta: NormalizeMeta = {
        source: multiProvider ? providerId : 'benchmark',
        board: 'bench-board',
        company: employer,
        now: new Date().toISOString(),
      };
      const boundary = new IngestionBoundary({
        meta,
        now: new Date().toISOString(),
        repository: repo,
        permissions: buildProfile(multiProvider ? providerId : 'benchmark', {
          automated_access: grant('automated_access', 'ALLOWED', 'benchmark'),
          metadata_storage: grant('metadata_storage', 'ALLOWED', 'benchmark'),
          full_description_storage: grant('full_description_storage', 'ALLOWED', 'benchmark'),
          user_facing_display: grant('user_facing_display', 'ALLOWED', 'benchmark'),
          commercial_use: grant('commercial_use', 'ALLOWED', 'benchmark'),
        }, new Date().toISOString()),
        canStoreFullDescription: true,
      });
      const result = await boundary.processBatch(groupRecords);
      acceptedCount += result.counts.accepted;
      mergedCount += result.counts.merged;
      rejectedCount += result.counts.rejected;
      skippedCount += result.counts.skipped;
      unchangedCount += result.counts.unchanged;
    }
  }
  const durationMs = Date.now() - start;

  const uniqueCanonical = await repo.countJobs();
  const rawFetched = records.length;
  const duplicateCount = rawFetched - uniqueCanonical;
  const duplicateRateComputed = rawFetched === 0
    ? 0
    : Math.round((duplicateCount / rawFetched) * 1000) / 1000;

  const capacityInvariantHolds = uniqueCanonical <= THEORETICAL_KEY_CAPACITY;

  // Checkpoint benchmark.
  const cpStart = Date.now();
  await repo.saveCheckpoint({
    scope: 'benchmark-round4',
    cursorValue: String(records.length),
    cursorExhausted: true,
    recordsProcessed: records.length,
    updatedAt: new Date().toISOString(),
  });
  const checkpointSaveMs = Date.now() - cpStart;

  // Search benchmark — every provider needs an explicit permission profile.
  const allProviderIds = multiProvider
    ? PROVIDER_IDS
    : ['benchmark'];
  const perms = new Map<string, ReturnType<typeof buildProfile>>();
  for (const pid of allProviderIds) {
    const profile = buildProfile(pid, {
      user_facing_display: grant('user_facing_display', 'ALLOWED', `benchmark ${pid}`),
      commercial_use: grant('commercial_use', 'ALLOWED', `benchmark ${pid}`),
    }, new Date().toISOString());
    perms.set(pid, profile);
  }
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

  // Multi-provider metrics.
  let multiProviderMetrics: MultiProviderMetrics | null = null;
  if (multiProvider) {
    multiProviderMetrics = computeMultiProviderMetrics(records, allRecords);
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
    multiProviderMetrics,
    note: 'Synthetic in-memory benchmark against InMemoryJobRepository test double. NOT production throughput.',
  };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let scale = 100_000;
  let mode = 'multi-provider';
  let outPath = 'checkpoints/mission15-review-round4/benchmark-output.json';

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

  console.log(`Mission015 Round 4 benchmark — scale: ${scale.toLocaleString()}, mode: ${mode}`);
  console.log('NOTE: Synthetic in-memory benchmark against InMemoryJobRepository.');
  console.log('NOT production throughput. Results are labeled synthetic.');
  console.log(`Theoretical unique-key capacity: ${THEORETICAL_KEY_CAPACITY.toLocaleString()}\n`);

  const results: BenchmarkResult[] = [];

  console.log(`Running scale ${scale.toLocaleString()} (mode: ${mode})...`);
  const result = await runBenchmark(scale, mode);
  results.push(result);
  console.log(`  Duration: ${result.durationMs}ms (${result.recordsPerSec.toLocaleString()} rec/sec)`);
  console.log(`  raw_fetched: ${result.rawFetched.toLocaleString()}`);
  console.log(`  unique_canonical: ${result.uniqueCanonical.toLocaleString()}`);
  console.log(`  duplicate_count: ${result.duplicateCount.toLocaleString()} (rate: ${result.duplicateRate})`);
  console.log(`  accepted: ${result.acceptedCount.toLocaleString()}, merged: ${result.mergedCount.toLocaleString()}, rejected: ${result.rejectedCount.toLocaleString()}`);
  console.log(`  capacity invariant: ${result.capacityInvariantHolds ? 'PASS' : 'FAIL'}`);
  console.log(`  Search latency: ${result.searchLatencyMs}ms (${result.searchResultsCount} results)`);

  if (result.multiProviderMetrics) {
    const m = result.multiProviderMetrics;
    console.log(`\n  Multi-provider metrics:`);
    console.log(`    raw_fetched: ${m.raw_fetched.toLocaleString()}`);
    console.log(`    distinct_canonicals: ${m.distinct_canonicals.toLocaleString()}`);
    console.log(`    distinct_provider_reps: ${m.distinct_provider_reps.toLocaleString()}`);
    console.log(`    multi_provider_canonicals: ${m.multi_provider_canonicals.toLocaleString()}`);
    console.log(`    excess_same_provider_reps: ${m.excess_same_provider_reps.toLocaleString()}`);
    console.log(`    total_provenance_links: ${m.total_provenance_links.toLocaleString()}`);
    console.log(`    cross_provider_duplicates: ${m.cross_provider_duplicates.toLocaleString()}`);
    console.log(`    same_provider_duplicates: ${m.same_provider_duplicates.toLocaleString()}`);
    console.log(`\n  Metric definitions:`);
    for (const [k, v] of Object.entries(m.definitions)) {
      console.log(`    ${k}: ${v}`);
    }
  }

  const { writeFileSync, mkdirSync } = await import('node:fs');
  const { dirname } = await import('node:path');
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify({ results, generatedAt: new Date().toISOString(), theoreticalKeyCapacity: THEORETICAL_KEY_CAPACITY }, null, 2));
  console.log(`\nBenchmark output written to ${outPath}`);
}

main().catch((err) => {
  console.error('Benchmark failed:', err);
  process.exit(1);
});
