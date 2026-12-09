# Mission015 — Synthetic Benchmarks

## Reproducibility

Benchmarks are reproducible via:

```bash
npx tsx scripts/mission15-benchmark.ts --scale 100000 --out checkpoints/mission15/benchmark-output-100k.json
npx tsx scripts/mission15-benchmark.ts --scale 1000000 --out checkpoints/mission15/benchmark-output-1m.json
```

For 1M+ scale, increase the Node heap:
```bash
NODE_OPTIONS="--max-old-space-size=4096" npx tsx scripts/mission15-benchmark.ts --scale 1000000
```

## Methodology

The benchmark generates synthetic job data with a configurable duplicate
rate (15% by default), realistic field distributions (employers, titles,
cities, countries, skills, languages), and measures:

- **Ingestion throughput** (records/sec)
- **Dedup performance** (unique records, merge count, duplicate rate)
- **Memory usage** (heap used during ingestion)
- **Search latency** (keyset pagination over the dataset)
- **Checkpoint persistence** (checkpoint save cost)

## Results (2026-12-07)

### 100k scale
- Duration: ~3.5s
- Throughput: ~28,700 rec/sec
- Unique records: 85,862
- Duplicate rate: 14.1%
- Heap used: ~279 MB
- Search latency: ~60ms (100 results)

### 1M scale
- Duration: ~46s
- Throughput: ~21,700 rec/sec
- Unique records: 532,783
- Duplicate rate: 46.7% (higher at 1M due to the synthetic key space
  saturating — the dedupe key is employer|title|location, so at 1M
  scale the combination space is exhausted)
- Heap used: ~2.05 GB
- Search latency: ~503ms (100 results)

### 10M scale — NOT COMPLETED

The 10M run was attempted with `--max-old-space-size=8192` but was
killed by the sandbox memory limit (exit 137). The 10M scale requires
approximately 20+ GB of heap, which exceeds the sandbox capacity. This
is an **honest limitation**: the in-memory test double does not scale
to 10M within the sandbox. Production would use a paginated
Supabase-backed repository with server-side filtering, avoiding the
need to hold the full dataset in memory.

## Honest labeling

These benchmarks measure the **in-memory pipeline against the
`InMemoryJobRepository` test double**. They do NOT represent production
throughput, which depends on the Supabase-backed repository, network
latency, and real provider response times. The synthetic data is
clearly labeled as synthetic.
