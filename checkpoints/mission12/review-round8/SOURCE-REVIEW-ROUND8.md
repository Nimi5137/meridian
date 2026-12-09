# Mission012 Review Round 8 — Source-Review Evidence (Verbatim Excerpts)

**Purpose:** Independently readable, verbatim source evidence for the Round 8
keyset-pagination implementation. Every code/SQL/text excerpt below is copied
**verbatim** from the repository files listed, with the original line range and
the file's SHA-256 hash. This document is a **review aid**, not a substitute for
the original source files.

**Round 8 execution date:** 2026-12-06 (UTC)
**Baseline commit:** `99017ee9ac2119e3680400809bf65040892c68ff` (`main`)
**Branch:** `arena/260b01b3-meridian`

No application code, tests, configuration, dependencies, migrations, or runtime
behavior were modified to produce this document.

---

## Represented files and integrity

| # | Repository path | SHA-256 |
|---|-----------------|---------|
| 1 | `src/lib/jobs/store-supabase.ts` | `aabe63eaa0a66c861feaef0b9aebaa504cac84b390757eb8d60055e340282178` |
| 2 | `tests/mission12-store.test.ts` | `06bff007ab99a74ed6c236fdb5692329f236fd534bfff4058c7f7fc0351a93b1` |
| 3 | `tests/mission12-sql-pgmem.test.ts` | `280f4cf87b0a154e8a618e7b06e64ffcc077cdea599b627511e677f7e94c2304` |
| 4 | `docs/mission12/proposed-migrations/20261122000000_job_lifecycle_and_discovery.sql` | `96b8b90dc04e216a76003145166f87d7320ad168ee720b391a9eb3c537ad4df3` |
| 5 | `docs/mission12/ARCHITECTURE.md` | `ed02d70099009826fcee04832c92d5e1381bb82325b2c0d9f232acc66c681f37` |
| 6 | `docs/mission12/INGESTION-AND-SCALING.md` | `34a49c9198d70604d5d0fd0be04d7a07ea62d67094e155a2fa00e2512c934506` |

All excerpts below are **verbatim** from the files above at the stated line
ranges (1-based). Surrounding code that changes the meaning of an excerpt is
included.

---

## A. Actual production implementation

### File 1: `src/lib/jobs/store-supabase.ts`
(SHA-256 `aabe63eaa0a66c861feaef0b9aebaa504cac84b390757eb8d60055e340282178`)

#### A1. Relevant imports and types (lines 49, 55–101)

```ts
import type { JobRecord, RecordStore, CandidateQuery } from './pipeline';
```

```ts
export interface RowResult {
  data: unknown;
  error: unknown;
}

export interface SupabaseLike {
  from(table: string): QueryBuilder;
}

/** A thenable upsert builder: chainable (`.select()`) and awaitable. */
export interface UpsertBuilder extends PromiseLike<RowResult> {
  select(columns?: string): PromiseLike<RowResult>;
}

export interface QueryBuilder {
  select(columns: string): Filterable;
  insert(values: unknown): WriteBuilder;
  update(values: unknown): Filterable;
  upsert(values: unknown, options?: { onConflict?: string }): UpsertBuilder;
  eq(column: string, value: unknown): Filterable;
  not(column: string, operator: string, value: unknown): Filterable;
  in(column: string, values: unknown[]): Filterable;
  gt(column: string, value: unknown): Filterable;
  order(column: string, options?: { ascending?: boolean }): Filterable;
  limit(count: number): Filterable;
  range(from: number, to: number): Filterable;
  maybeSingle(): PromiseLike<RowResult | null>;
  single(): PromiseLike<RowResult>;
}

export interface Filterable extends PromiseLike<RowResult> {
  eq(column: string, value: unknown): Filterable;
  not(column: string, operator: string, value: unknown): Filterable;
  in(column: string, values: unknown[]): Filterable;
  gt(column: string, value: unknown): Filterable;
  order(column: string, options?: { ascending?: boolean }): Filterable;
  limit(count: number): Filterable;
  range(from: number, to: number): Filterable;
  count(opts: { exact: boolean; head: boolean }): PromiseLike<RowResult>;
  maybeSingle(): PromiseLike<RowResult | null>;
  single(): PromiseLike<RowResult>;
}

interface WriteBuilder {
  eq(column: string, value: unknown): Filterable;
  select(): PromiseLike<RowResult>;
}
```

**Note:** `gt(column: string, value: unknown): Filterable` is the Round 8
addition, present in **both** `QueryBuilder` and `Filterable`.

#### A2. Helper functions used by `findBySourceBoard()`

`splitKey` (lines 117–122):

```ts
function splitKey(key: string): { source_id: string; source_job_id: string } {
  const idx = key.indexOf('::');
  return {
    source_id: key.slice(0, idx),
    source_job_id: key.slice(idx + 2),
  };
}
```

`asRows` (lines 145–149):

```ts
function asRows(res: RowResult, op: string): Record<string, unknown>[] {
  if (res.error) {
    const detail = res.error instanceof Error ? res.error.message : String(res.error);
    throw new Error(`${op} failed: ${detail}`);
  }
  if (!Array.isArray(res.data)) {
    throw new Error(`${op} failed: expected a row array`);
  }
  return res.data as Record<string, unknown>[];
}
```

`requireUuid` (lines 157–160):

```ts
function requireUuid(value: unknown, op: string): string {
  if (typeof value !== 'string' || !UUID_RE.test(value)) {
    throw new Error(`${op} failed: expected a valid UUID job id`);
  }
  return value;
}
```

`rowToRecord` (lines 205–275):

```ts
function rowToRecord(row: Record<string, unknown>): JobRecord {
  return {
    internal_id: (row.id as string) ?? null,
    // The real `jobs` schema uses `source` for the provider identifier and
    // `source_id` for the source-specific job identifier. Map them correctly.
    source_id: (row.source as string) ?? '',
    source_job_id: (row.source_id as string) ?? '',
    canonical_url: (row.canonical_url as string) ?? '',
    // The jobs row carries only `listing_url`; the original listing URL is
    // preserved in provenance links (see loadRecord). Fall back to listing_url.
    original_url: (row.listing_url as string) ?? '',
    employer_name: (row.company as string) ?? '',
    employer_id: (row.employer_id as string) ?? null,
    first_discovered_at: (row.first_discovered_at as string) ?? '',
    title_original: (row.title as string) ?? '',
    title_normalized: (row.title_normalized as string) ?? '',
    occupation: (row.occupation as string) ?? null,
    seniority: (row.seniority as JobRecord['seniority']) ?? 'unknown',
    department: (row.department as string) ?? null,
    location: {
      country: (row.location_country as string) ?? null,
      region: null,
      city: null,
      postal_code: null,
      remote_eligible: false,
      remote_geography: null,
      workplace: 'unknown',
      original: (row.location as string) ?? '',
    },
    employment_type: (row.employment_type as JobRecord['employment_type']) ?? 'unknown',
    contract_duration: (row.contract_duration as string) ?? null,
    working_hours: (row.working_hours as string) ?? null,
    compensation: {
      currency: null,
      period: 'unknown',
      min: null,
      max: null,
      frequency: null,
    },
    benefits: (row.benefits as string) ?? null,
    skills: (row.skills as string[]) ?? [],
    required_experience: (row.required_experience as string) ?? null,
    education: (row.education as string) ?? null,
    certifications: (row.certifications as string[]) ?? [],
    licenses: (row.licenses as string[]) ?? [],
    languages: (row.languages as JobRecord['languages']) ?? [],
    other_requirements: (row.other_requirements as string) ?? null,
    preferred_qualifications: (row.preferred_qualifications as string) ?? null,
    description_original: (row.description_original as string) ?? '',
    description_clean: (row.description as string) ?? '',
    posted_at: (row.published_at as string) ?? null,
    discovered_at: (row.discovered_at as string) ?? '',
    last_fetched_at: (row.last_fetched_at as string) ?? null,
    last_verified_at: (row.last_verified_at as string) ?? null,
    last_changed_at: (row.last_changed_at as string) ?? null,
    next_verification_at: (row.next_verification_at as string) ?? null,
    source_confidence: (row.source_confidence as number) ?? 1,
    source_updated_at: (row.source_updated_at as string) ?? null,
    status: (row.status as JobRecord['status']) ?? 'ACTIVE_UNVERIFIED',
    miss_count: (row.miss_count as number) ?? 0,
    outage_count: (row.outage_count as number) ?? 0,
    closure_evidence: (row.closure_evidence as string) ?? null,
    change_count: (row.change_count as number) ?? 0,
    provenance: [],
    dedupe_key: (row.dedupe_key as string) ?? '',
    // Enrichment is NOT a column on `jobs`: it lives in the `job_enrichments`
    // side table (keyed on jobs.id + content_hash). It is loaded separately
    // by `loadEnrichment` / `loadEnrichmentsForRows` and attached below. Reading
    // `row.enrichment` here would always be null (the column does not exist).
    enrichment: null,
  };
}
```

`rowToSourceLink` (lines 279–287):

```ts
function rowToSourceLink(row: Record<string, unknown>): JobRecord['provenance'][number] {
  return {
    source_id: (row.source_id as string) ?? '',
    source_job_id: (row.source_job_id as string) ?? '',
    canonical_url: (row.canonical_url as string) ?? '',
    original_url: (row.original_url as string) ?? '',
    first_seen_at: (row.first_seen_at as string) ?? '',
    last_seen_at: (row.last_seen_at as string) ?? '',
  };
}
```

`attachProvenance` (lines 296–302):

```ts
function attachProvenance(record: JobRecord): void {
  const own = record.provenance.find(
    (l) => l.source_id === record.source_id && l.source_job_id === record.source_job_id,
  );
  if (own && own.original_url) record.original_url = own.original_url;
}
```

`loadEnrichmentsForRows` (lines 408–445):

```ts
  private async loadEnrichmentsForRows(
    rows: Record<string, unknown>[],
  ): Promise<Map<string, JobRecord['enrichment']>> {
    const out = new Map<string, JobRecord['enrichment']>();
    const ids: string[] = [];
    const idToHash = new Map<string, string>();
    for (const row of rows) {
      const id = row.id;
      if (typeof id !== 'string') continue;
      const hash = row.content_hash;
      if (typeof hash !== 'string' || hash.length === 0) continue;
      ids.push(id);
      idToHash.set(id, hash);
    }
    if (ids.length === 0) return out;
    const res = await this.db
      .from('job_enrichments')
      .select('job_id, content_hash, provider, model, degraded, enriched_at')
      .in('job_id', ids);
    assertNoError(res, 'loadEnrichmentsForRows');
    const enrichRows = asRows(res, 'loadEnrichmentsForRows');
    // Group by job id, then select the row whose content_hash matches the
    // job's current hash (the unique index guarantees at most one such row).
    const byJob = new Map<string, Record<string, unknown>[]>();
    for (const er of enrichRows) {
      const jid = er.job_id;
      if (typeof jid !== 'string') continue;
      const arr = byJob.get(jid) ?? [];
      arr.push(er);
      byJob.set(jid, arr);
    }
    for (const [jid, hash] of idToHash) {
      const candidates = byJob.get(jid) ?? [];
      const match = candidates.find((c) => c.content_hash === hash);
      if (match) out.set(jid, enrichmentFromRow(match));
    }
    return out;
  }
```

#### A3. The complete `SupabaseRecordStore.findBySourceBoard()` method (lines 497–583)

```ts
  /**
   * Bounded, paginated, MEMORY-BOUNDED retrieval of all records for a
   * source+board. Yields records one page at a time via an async generator so
   * the consumer can process a large board incrementally WITHOUT accumulating
   * every job in memory. Pages through the DISTINCT canonical-ID view
   * `job_source_board_canonical` (exact source+board scoping) using TRUE
   * KEYSET pagination, and fetches the referenced jobs + their provenance in
   * bounded batches — no N+1 per-job requests, no loading the whole dataset.
   * Supports boards larger than any single page.
   *
   * Keyset cursor: pages are ordered by the unique canonical `job_id`
   * (ascending) and every page after the first filters `job_id` strictly
   * greater than the last job id yielded by the previous page (PostgREST
   * `.gt()`). Unlike OFFSET/RANGE pagination, a concurrent insert or delete
   * before the cursor cannot shift rows and cause a duplicate or skip within
   * one crawl. The cursor is the single highest canonical job id yielded; no
   * board-wide set of ids is retained, so memory stays bounded by the page
   * size.
   *
   * Concurrency policy (per-row keyset, NOT a snapshot): records inserted
   * AFTER the cursor (job_id sorts greater than the cursor) are picked up in
   * the CURRENT crawl; records inserted BEFORE the cursor are deferred to the
   * NEXT crawl. This provides keyset stability (no offset shift) but does NOT
   * provide a transactionally consistent snapshot — see the Mission012
   * architecture docs.
   */
  async *findBySourceBoard(sourceId: string, board: string): AsyncIterable<JobRecord> {
    const LINK_PAGE = 500;
    const JOB_BATCH = 100;
    // Cursor holds the single highest canonical job id yielded so far. The
    // first page (cursor === null) has no greater-than filter.
    let cursor: string | null = null;

    for (;;) {
      // Page the DISTINCT canonical-ID view `job_source_board_canonical`, which
      // collapses every canonical job to a single (source_id, board, job_id)
      // tuple at the database level. This guarantees each canonical jobs.id is
      // yielded AT MOST ONCE across the whole board, even when the same job has
      // multiple job_source_links rows (e.g. several source job ids mapping to
      // one vacancy).
      //
      // TRUE KEYSET PAGINATION: order by the unique canonical job_id ascending
      // and, for every page after the first, filter job_id strictly greater
      // than the last job id yielded (`.gt()`). The moving cursor is immune to
      // the row shifting caused by concurrent inserts/deletes before it, so no
      // canonical is yielded twice or skipped within one crawl.
      const pageQuery = this.db
        .from('job_source_board_canonical')
        .select('source_id, board, job_id')
        .eq('source_id', sourceId)
        .eq('board', board);
      const res =
        cursor === null
          ? await pageQuery.order('job_id', { ascending: true }).limit(LINK_PAGE)
          : await pageQuery
              .gt('job_id', cursor)
              .order('job_id', { ascending: true })
              .limit(LINK_PAGE);
      const rows = asRows(res, 'findBySourceBoard canonical');
      if (rows.length === 0) break;

      // The view already returns distinct canonical job ids for this page.
      const ids = rows
        .map((r) => r.job_id)
        .filter((id): id is string => typeof id === 'string');
      // No valid canonical ids means the cursor cannot advance; terminate.
      if (ids.length === 0) break;

      // Advance the keyset cursor to the highest canonical job id on this page
      // (rows are ordered ascending, so the last id is the maximum).
      cursor = ids[ids.length - 1];

      // Fetch the jobs in bounded batches, and each batch's full provenance in
      // one additional bounded query (no N+1). Yield records incrementally so
      // the consumer's working set stays bounded by the batch size.
      for (let i = 0; i < ids.length; i += JOB_BATCH) {
        const batch = ids.slice(i, i + JOB_BATCH);
        const jobsRes = await this.db.from('jobs').select('*').in('id', batch);
        const jobRows = asRows(jobsRes, 'findBySourceBoard jobs');
        const linksRes = await this.db
          .from('job_source_links')
          .select('job_id, source_id, source_job_id, board, canonical_url, original_url, first_seen_at, last_seen_at')
          .in('job_id', batch);
        const linkRows = asRows(linksRes, 'findBySourceBoard links batch');
        const byJob = new Map<string, JobRecord['provenance']>();
        for (const lr of linkRows) {
          const jid = lr.job_id as string;
          const arr = byJob.get(jid) ?? [];
          arr.push(rowToSourceLink(lr));
          byJob.set(jid, arr);
        }
        // Load enrichment for the whole batch in ONE bounded query (no N+1),
        // alongside provenance, each matched to its own current content hash.
        const enrichments = await this.loadEnrichmentsForRows(jobRows);
        for (const jr of jobRows) {
          const record = rowToRecord(jr);
          record.provenance = byJob.get(jr.id as string) ?? [];
          attachProvenance(record);
          record.enrichment = enrichments.get(jr.id as string) ?? null;
          yield record;
        }
      }

      // A short (or empty) final page means the board has been fully read.
      if (rows.length < LINK_PAGE) break;
    }
  }
```

---

## B. Actual concurrency tests

### File 2: `tests/mission12-store.test.ts`
(SHA-256 `06bff007ab99a74ed6c236fdb5692329f236fd534bfff4058c7f7fc0351a93b1`)

#### B1. Mock query-builder: `buildFilter` (lines 70–82)

```ts
  const buildFilter = (
    rows: Record<string, unknown>[],
    filters: Array<{ kind: 'eq' | 'in' | 'notin' | 'gt'; col: string; val: unknown }>,
  ) =>
    rows.filter((r) =>
      filters.every((f) => {
        if (f.kind === 'eq') return r[f.col] === f.val;
        if (f.kind === 'gt') return String(r[f.col]) > String(f.val);
        const list = Array.isArray(f.val) ? f.val : String(f.val).replace(/[()]/g, '').split(',').map((x) => x.trim()).filter(Boolean);
        if (f.kind === 'in') return list.includes(r[f.col]);
        return !list.includes(r[f.col]);
      }),
    );
```

#### B2. Mock query-builder: `chain` — `.gt()`, `.order()`, `.limit()`, `.then()` (lines 84–176)

```ts
  const chain = (
    table: string,
    rows: Record<string, unknown>[],
    filters: Array<{ kind: 'eq' | 'in' | 'notin' | 'gt'; col: string; val: unknown }> = [],
  ) => {
    let orderCol: string | null = null;
    let orderAsc = true;
    let limitN = 100;
    let limited = false;
    let rangeFrom: number | null = null;
    let rangeTo: number | null = null;

    const api = {
      eq(col: string, val: unknown) {
        return chain(table, rows, [...filters, { kind: 'eq', col, val }]);
      },
      in(col: string, val: unknown[]) {
        return chain(table, rows, [...filters, { kind: 'in', col, val }]);
      },
      gt(col: string, val: unknown) {
        return chain(table, rows, [...filters, { kind: 'gt', col, val }]);
      },
      not(col: string, op: string, val: unknown) {
        if (op === 'in') return chain(table, rows, [...filters, { kind: 'notin', col, val }]);
        return chain(table, rows, filters);
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orderCol = col;
        orderAsc = opts?.ascending ?? true;
        return api;
      },
      limit(n: number) {
        limitN = n;
        limited = true;
        return api;
      },
      range(from: number, to: number) {
        rangeFrom = from;
        rangeTo = to;
        return api;
      },
      count() {
        if (selectErrors.has(table)) {
          return Promise.resolve({ data: null, error: selectErrors.get(table) });
        }
        const filtered = buildFilter(rows, filters);
        return Promise.resolve({ data: { count: filtered.length }, error: null });
      },
      maybeSingle() {
        if (selectErrors.has(table)) {
          return Promise.resolve({ data: null, error: selectErrors.get(table) });
        }
        const filtered = buildFilter(rows, filters);
        return Promise.resolve({ data: filtered[0] ?? null, error: null });
      },
      single() {
        if (selectErrors.has(table)) {
          return Promise.resolve({ data: null, error: selectErrors.get(table) });
        }
        const filtered = buildFilter(rows, filters);
        return Promise.resolve({
          data: filtered[0] ?? null,
          error: filtered.length === 0 ? 'no rows' : null,
        });
      },
      then(res: (r: unknown) => void) {
        if (selectErrors.has(table)) {
          res({ data: null, error: selectErrors.get(table) });
          return undefined;
        }
        queryCount += 1;
        let filtered = buildFilter(rows, filters);
        if (orderCol !== null) {
          const col = orderCol;
          filtered = [...filtered].sort((a, b) =>
            (String(a[col]) < String(b[col]) ? -1 : 1) * (orderAsc ? 1 : -1),
          );
        }
        if (rangeFrom !== null) {
          filtered = filtered.slice(rangeFrom, rangeTo === null ? undefined : rangeTo + 1);
        } else if (limited) {
          // PostgREST returns ALL matching rows unless an explicit .limit() was
          // applied. Only slice when the query builder asked for a limit.
          filtered = filtered.slice(0, limitN);
        }
        res({ data: filtered, error: null });
        return undefined;
      },
    };
    return api;
  };
```

**Note on `.then()` limit behavior:** when no `.limit()` was called and no
`.range()` was called, `filtered` is returned **unsliced** (all matching rows),
mirroring PostgREST. The `.limit()` slice applies only when `limited === true`.

#### B3. Mock `from()` materializing the canonical view (lines 213–252)

```ts
  const canonicalViewRows = (): Record<string, unknown>[] => {
    const seen = new Set<string>();
    const out: Record<string, unknown>[] = [];
    for (const r of tables.job_source_links ?? []) {
      const key = `${r.source_id}\\u0000${r.board}\\u0000${r.job_id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ source_id: r.source_id, board: r.board, job_id: r.job_id });
    }
    return out;
  };

  const db = {
    from(table: string) {
      tableCalls[table] = (tableCalls[table] ?? 0) + 1;
      const sourceRows =
        table === 'job_source_board_canonical' ? canonicalViewRows() : (tables[table] ?? []);
      return {
        select: () => chain(table, sourceRows),
        upsert: (values: unknown, options?: { onConflict?: string }) => {
          const tag = `upsert:${table}`;
          if (errors.has(tag)) {
            const err = errors.get(tag);
            const errBuilder = {
              select: () => Promise.resolve({ data: null, error: err }),
              then: (res: (r: unknown) => void) => {
                res({ data: null, error: err });
                return undefined;
              },
            };
            return errBuilder as never;
          }
          const onConflict = (options?.onConflict ?? '').split(',').filter(Boolean);
          return upsertBuilder(table, values, onConflict) as never;
        },
        insert: (values: unknown) => {
          const rowsArr = values as Array<Record<string, unknown>>;
          for (const r of rowsArr) tables[table].push({ id: makeUuid(idSeq++), ...r });
          return Promise.resolve({ data: rowsArr, error: null });
        },
      };
    },
  };
```

#### B4. Round 8 concurrency test block (lines 899–1249)

Helpers (lines 899–1000) and all nine tests (lines 1001–1248):

```ts
describe('SupabaseRecordStore — keyset pagination under concurrent changes (round 8)', () => {
  let linkSeq = 40000;

  function seedJob(
    tables: Record<string, Record<string, unknown>[]>,
    opts: {
      id: string;
      source?: string;
      source_id: string;
      title?: string;
      company?: string;
      location?: string;
      listing_url: string;
      miss_count?: number;
      status?: string;
      dedupe_key?: string;
    },
  ): void {
    tables.jobs.push({
      id: opts.id,
      source: opts.source ?? 'greenhouse',
      source_id: opts.source_id,
      title: opts.title ?? 'Role',
      company: opts.company ?? 'Example Co',
      location: opts.location ?? 'Berlin',
      description: 'd',
      listing_url: opts.listing_url,
      canonical_url: opts.listing_url,
      active: true,
      status: opts.status ?? 'ACTIVE_UNVERIFIED',
      miss_count: opts.miss_count ?? 0,
      dedupe_key: opts.dedupe_key ?? '',
    });
  }

  function seedLink(
    tables: Record<string, Record<string, unknown>[]>,
    opts: { job_id: string; source_id: string; source_job_id: string; board: string },
  ): void {
    tables.job_source_links.push({
      id: makeUuid(linkSeq++),
      job_id: opts.job_id,
      source_id: opts.source_id,
      source_job_id: opts.source_job_id,
      board: opts.board,
      canonical_url: `https://example.com/${opts.source_job_id}`,
      original_url: `https://example.com/${opts.source_job_id}`,
      first_seen_at: NOW,
      last_seen_at: NOW,
    });
  }

  /** Seed `count` distinct canonicals, each with one link row, ids ascending
   *  by makeUuid order. Returns the ordered list of canonical ids. */
  function seedCanonicals(
    tables: Record<string, Record<string, unknown>[]>,
    count: number,
    start = 1,
    board = 'example',
    sourceId = 'greenhouse',
  ): string[] {
    const ids: string[] = [];
    for (let i = 0; i < count; i += 1) {
      const id = makeUuid(start + i);
      ids.push(id);
      seedJob(tables, {
        id,
        source_id: `example:${String(start + i).padStart(4, '0')}`,
        listing_url: `https://example.com/${start + i}`,
        dedupe_key: `k-${start + i}`,
      });
      seedLink(tables, {
        job_id: id,
        source_id: sourceId,
        source_job_id: `example:${String(start + i).padStart(4, '0')}`,
        board,
      });
    }
    return ids;
  }

  /** Collect a stream, running a hook after each full 500-record page is
   *  yielded — simulating a concurrent DB change between page requests. */
  async function collectWithPageHook(
    iter: AsyncIterable<JobRecord>,
    onAfterPage: (yielded: number, soFar: JobRecord[]) => void | Promise<void>,
  ): Promise<JobRecord[]> {
    const out: JobRecord[] = [];
    let n = 0;
    for await (const r of iter) {
      out.push(r);
      n += 1;
      if (n % 500 === 0) {
        await onAfterPage(n, out);
      }
    }
    return out;
  }

  const idsOf = (records: JobRecord[]): string[] =>
    records.map((r) => r.internal_id).filter((x): x is string => typeof x === 'string');

  it('1. insert BEFORE the cursor does not repeat or skip any canonical', async () => {
    const { db, tables } = makeDb();
    const store = new SupabaseRecordStore(db as never);
    // 600 canonicals, ids makeUuid(1..600) ascending.
    const ids = seedCanonicals(tables, 600, 1);
    // Cursor after page 1 = makeUuid(500). Insert a new canonical whose id
    // sorts BEFORE the cursor (makeUuid(0) < makeUuid(1)).
    const insertedId = makeUuid(0);

    const records = await collectWithPageHook(
      store.findBySourceBoard('greenhouse', 'example'),
      (n) => {
        if (n !== 500) return;
        seedJob(tables, { id: insertedId, source_id: 'example:0000', listing_url: 'https://example.com/inserted', dedupe_key: 'inserted' });
        seedLink(tables, { job_id: insertedId, source_id: 'greenhouse', source_job_id: 'example:0000', board: 'example' });
      },
    );

    // The inserted canonical sorts before the cursor → deferred to the next
    // crawl, NOT yielded now. No previously yielded canonical repeats, and no
    // later canonical is skipped.
    expect(idsOf(records)).not.toContain(insertedId);
    expect(records).toHaveLength(600);
    for (const id of ids) {
      expect(idsOf(records).filter((x) => x === id)).toHaveLength(1);
    }
  });

  it('2. insert AFTER the cursor is picked up in the current crawl (policy)', async () => {
    const { db, tables } = makeDb();
    const store = new SupabaseRecordStore(db as never);
    const ids = seedCanonicals(tables, 600, 1);
    // Cursor after page 1 = makeUuid(500). Insert a canonical sorting AFTER it.
    const insertedId = makeUuid(601);

    const records = await collectWithPageHook(
      store.findBySourceBoard('greenhouse', 'example'),
      (n) => {
        if (n !== 500) return;
        seedJob(tables, { id: insertedId, source_id: 'example:0601', listing_url: 'https://example.com/inserted', dedupe_key: 'inserted' });
        seedLink(tables, { job_id: insertedId, source_id: 'greenhouse', source_job_id: 'example:0601', board: 'example' });
      },
    );

    // POLICY: inserts after the cursor are included in the CURRENT crawl.
    expect(idsOf(records)).toContain(insertedId);
    expect(records).toHaveLength(601);
    for (const id of [...ids, insertedId]) {
      expect(idsOf(records).filter((x) => x === id)).toHaveLength(1);
    }
  });

  it('3. delete BEFORE the cursor does not skip any later canonical', async () => {
    const { db, tables } = makeDb();
    const store = new SupabaseRecordStore(db as never);
    const ids = seedCanonicals(tables, 600, 1);
    // After page 1, delete an already-passed canonical (makeUuid(1), page 1).
    const deletedId = ids[0];

    const records = await collectWithPageHook(
      store.findBySourceBoard('greenhouse', 'example'),
      (n) => {
        if (n !== 500) return;
        const jobIdx = tables.jobs.findIndex((j) => j.id === deletedId);
        tables.jobs.splice(jobIdx, 1);
        const linkIdx = tables.job_source_links.findIndex((l) => l.job_id === deletedId);
        tables.job_source_links.splice(linkIdx, 1);
      },
    );

    // The deleted canonical was already yielded in page 1 (before the delete),
    // so it appears exactly once; every remaining canonical is yielded once and
    // none is skipped.
    expect(idsOf(records).filter((x) => x === deletedId)).toHaveLength(1);
    expect(records).toHaveLength(600);
    for (const id of ids) {
      expect(idsOf(records).filter((x) => x === id)).toHaveLength(1);
    }
  });

  it('4. delete AFTER the cursor does not cause another canonical to repeat', async () => {
    const { db, tables } = makeDb();
    const store = new SupabaseRecordStore(db as never);
    const ids = seedCanonicals(tables, 600, 1);
    // After page 1, delete a not-yet-read canonical (makeUuid(501), page 2).
    const deletedId = ids[500];

    const records = await collectWithPageHook(
      store.findBySourceBoard('greenhouse', 'example'),
      (n) => {
        if (n !== 500) return;
        const jobIdx = tables.jobs.findIndex((j) => j.id === deletedId);
        tables.jobs.splice(jobIdx, 1);
        const linkIdx = tables.job_source_links.findIndex((l) => l.job_id === deletedId);
        tables.job_source_links.splice(linkIdx, 1);
      },
    );

    // The deleted canonical is absent; no other canonical repeats.
    expect(idsOf(records)).not.toContain(deletedId);
    expect(records).toHaveLength(599);
    for (const id of ids) {
      if (id === deletedId) continue;
      expect(idsOf(records).filter((x) => x === id)).toHaveLength(1);
    }
  });

  it('5. page boundary: 1001 canonicals with a straddling alias across 3 pages', async () => {
    const { db, tables, tableCalls } = makeDb();
    const store = new SupabaseRecordStore(db as never);
    // 1000 canonicals + 1 dupe with 2 alias link rows (straddling the boundary).
    const dupeId = makeUuid(1500);
    seedJob(tables, { id: dupeId, source_id: 'example:1500', listing_url: 'https://example.com/dupe', dedupe_key: 'dupe' });
    seedLink(tables, { job_id: dupeId, source_id: 'greenhouse', source_job_id: 'example:0500', board: 'example' });
    seedCanonicals(tables, 1000, 1);
    seedLink(tables, { job_id: dupeId, source_id: 'greenhouse', source_job_id: 'example:9999', board: 'example' });

    const records = await collectRecords(store.findBySourceBoard('greenhouse', 'example'));
    // 1001 distinct canonicals (dupe counted once), across 3 pages.
    expect(records).toHaveLength(1001);
    expect(idsOf(records).filter((x) => x === dupeId)).toHaveLength(1);
    expect(new Set(idsOf(records)).size).toBe(1001);
    expect(tableCalls['job_source_board_canonical']).toBe(3);
  });

  it('6. exact source and board filtering excludes other boards and sources', async () => {
    const { db, tables } = makeDb();
    const store = new SupabaseRecordStore(db as never);
    const exampleIds = seedCanonicals(tables, 10, 1, 'example', 'greenhouse');
    seedCanonicals(tables, 10, 100, 'other-board', 'greenhouse');
    seedCanonicals(tables, 10, 200, 'example', 'lever');

    const records = await collectRecords(store.findBySourceBoard('greenhouse', 'example'));
    expect(records).toHaveLength(10);
    // Yielded canonicals are exactly the example-board greenhouse set, each
    // with a green-house source link (other sources/boards excluded).
    expect(idsOf(records).sort()).toEqual(exampleIds.slice().sort());
    for (const r of records) {
      expect(r.provenance.some((l) => l.source_id === 'greenhouse')).toBe(true);
    }
  });

  it('7. bounded memory: 2000 canonicals paged in 4 pages, each yielded once', async () => {
    const { db, tables, tableCalls } = makeDb();
    const store = new SupabaseRecordStore(db as never);
    const ids = seedCanonicals(tables, 2000, 1);

    // Collect incrementally; assert the canonical view is paged (4 queries),
    // never fetched as one full-board query.
    const records = await collectRecords(store.findBySourceBoard('greenhouse', 'example'));
    expect(records).toHaveLength(2000);
    expect(new Set(idsOf(records)).size).toBe(2000);
    // 2000 canonicals → 4 full pages + 1 empty terminating probe = 5 page queries.
    expect(tableCalls['job_source_board_canonical']).toBe(5);
    for (const id of ids) {
      expect(idsOf(records).filter((x) => x === id)).toHaveLength(1);
    }
  });

  it('8. round-6 compatibility: buffered provenance merged before yield', async () => {
    const { db, tables } = makeDb();
    const base = new SupabaseRecordStore(db as never);
    const jId = makeUuid(38001);
    seedJob(tables, { id: jId, source_id: 'example:AAAA', listing_url: 'https://example.com/j', dedupe_key: 'shared-dedupe' });
    seedLink(tables, { job_id: jId, source_id: 'greenhouse', source_job_id: 'example:0000', board: 'example' });
    for (let i = 1; i <= 500; i += 1) {
      const sid = `example:${String(i).padStart(4, '0')}`;
      const id = makeUuid(38100 + i);
      seedJob(tables, { id, source_id: sid, listing_url: `https://example.com/${i}`, dedupe_key: `f-${i}` });
      seedLink(tables, { job_id: id, source_id: 'greenhouse', source_job_id: sid, board: 'example' });
    }
    seedLink(tables, { job_id: jId, source_id: 'lever', source_job_id: 'example:LLLL', board: 'example' });

    const collecting = new CollectingRecordStore(base);
    // Buffer a record with the same dedupe_key as J but incomplete provenance.
    await collecting.upsert(
      makeRecord({
        source_id: 'greenhouse',
        source_job_id: 'example:BBBB',
        canonical_url: 'https://example.com/buffered',
        dedupe_key: 'shared-dedupe',
        provenance: [
          {
            source_id: 'greenhouse',
            source_job_id: 'example:BBBB',
            canonical_url: 'https://example.com/buffered',
            original_url: 'https://example.com/buffered',
            first_seen_at: NOW,
            last_seen_at: NOW,
          },
        ],
      }),
    );

    const yielded = await collectRecords(collecting.findBySourceBoard('greenhouse', 'example'));
    // The buffered canonical (example:BBBB) is merged with base canonical J
    // (same dedupe_key) and yielded once; the lever confirmation is merged in
    // before yield.
    const buffered = yielded.filter((r) => r.source_job_id === 'example:BBBB');
    expect(buffered).toHaveLength(1);
    expect(buffered[0].provenance.some((l) => l.source_id === 'lever')).toBe(true);
  });

  it('9. reconciliation safety: no canonical reconciled twice despite a mid-crawl insert', async () => {
    const { db, tables } = makeDb();
    const base = new SupabaseRecordStore(db as never);
    const ids = seedCanonicals(tables, 600, 1);
    // A mid-crawl insert BEFORE the cursor (deferred, must not double-count).
    const insertedId = makeUuid(0);

    const baseStream = base.findBySourceBoard('greenhouse', 'example');
    const hooked = (async function* () {
      let n = 0;
      for await (const r of baseStream) {
        yield r;
        n += 1;
        if (n === 500) {
          seedJob(tables, { id: insertedId, source_id: 'example:0000', listing_url: 'https://example.com/i', dedupe_key: 'i' });
          seedLink(tables, { job_id: insertedId, source_id: 'greenhouse', source_job_id: 'example:0000', board: 'example' });
        }
      }
    })();
    // Wrap the base so reconcileCrawl's store stream carries the page hook.
    const wrappedBase = {
      ...base,
      findBySourceBoard: () => hooked,
    } as unknown as typeof base;
    const collecting = new CollectingRecordStore(wrappedBase);
    const ctx: PipelineContext = {
      meta: { source: 'greenhouse', board: 'example', company: 'Example Co', now: NOW },
      now: LATER,
    };
    const { missed } = await reconcileCrawl(collecting, 'greenhouse', 'example', new Set(), ctx);

    // The inserted-before canonical is deferred (not reconciled now): 600
    // reconciled, each original exactly once. No canonical has miss_count > 1.
    expect(missed).toBe(600);
    const buffered = collecting.clear();
    expect(buffered).toHaveLength(600);
    expect(buffered.find((r) => r.internal_id === insertedId)).toBeUndefined();
    for (const r of buffered) {
      expect(r.miss_count).toBeLessThanOrEqual(1);
    }
    for (const id of ids) {
      expect(buffered.some((r) => r.internal_id === id)).toBe(true);
    }
  });
});
```

**Test setup note (inserts/deletes between page requests):** the
`collectWithPageHook` helper consumes the async generator incrementally and
invokes `onAfterPage` after every 500-record page is yielded. Tests 1–4 mutate
`tables.jobs` / `tables.job_source_links` inside that hook, so the mutation
occurs **between actual page requests** (after page 1's query, before page 2's
query). Test 9 wraps the base store's stream in a generator that mutates after
the 500th yield, then drives `reconcileCrawl` over it.

---

## C. SQL behavior tests

### File 3: `tests/mission12-sql-pgmem.test.ts`
(SHA-256 `280f4cf87b0a154e8a618e7b06e64ffcc077cdea599b627511e677f7e94c2304`)

#### C1. Round 8 keyset-pagination test block (lines 424–554)

```ts
describe('proposed migration — keyset pagination semantics (pg-mem, round 8)', () => {
  // These tests validate the SQL pattern the store relies on for TRUE keyset
  // pagination over `job_source_board_canonical`:
  //   SELECT job_id FROM job_source_board_canonical
  //   WHERE source_id = $1 AND board = $2 AND job_id > $cursor
  //   ORDER BY job_id ASC LIMIT 500
  // pg-mem executes this for real; it is NOT live PostgreSQL/Supabase.

  // Deterministic UUIDs that sort ascending by `n` (fixed prefix, last 12 hex
  // chars = zero-padded n), so cursor ordering is controllable in tests.
  const uuidFor = (n: number): string =>
    `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

  function seedCanonical(db: ReturnType<typeof makePg>, jobId: string, sourceJobId: string): void {
    db.public.none(
      `insert into public.jobs (id, source, source_id, title, company, listing_url)
       values ('${jobId}','greenhouse','${sourceJobId}','T','C','https://x')`,
    );
    db.public.none(
      `insert into public.job_source_links (id, job_id, source_id, source_job_id, board)
       values ('${randomUUID()}','${jobId}','greenhouse','${sourceJobId}','example')`,
    );
  }

  it('pages by job_id > cursor with no duplicates or omissions', () => {
    const db = makePg();
    applyMigrationDdl(db);
    const ids: string[] = [];
    for (let i = 1; i <= 600; i += 1) {
      const id = uuidFor(i);
      ids.push(id);
      seedCanonical(db, id, `example:${i}`);
    }
    let cursor: string | null = null;
    const yielded: string[] = [];
    for (;;) {
      const res = db.public.query(
        `select job_id from public.job_source_board_canonical
         where source_id = 'greenhouse' and board = 'example'
         ${cursor === null ? '' : `and job_id > '${cursor}'`}
         order by job_id asc limit 500`,
      );
      if (res.rows.length === 0) break;
      for (const r of res.rows) yielded.push(r.job_id as string);
      cursor = yielded[yielded.length - 1];
      if (res.rows.length < 500) break;
    }
    expect(yielded).toHaveLength(600);
    expect(new Set(yielded).size).toBe(600);
    expect(yielded.sort()).toEqual(ids.slice().sort());
  });

  it('insert BEFORE the cursor is deferred (not re-yielded, no skip)', () => {
    const db = makePg();
    applyMigrationDdl(db);
    for (let i = 1; i <= 600; i += 1) seedCanonical(db, uuidFor(i), `example:${i}`);
    // Read page 1 (500): ids 1..500.
    const page1 = db.public.query(
      `select job_id from public.job_source_board_canonical
       where source_id = 'greenhouse' and board = 'example'
       order by job_id asc limit 500`,
    );
    const cursor = page1.rows[page1.rows.length - 1].job_id as string;
    // Insert a canonical sorting BEFORE the cursor (id 0 < 1).
    const inserted = uuidFor(0);
    seedCanonical(db, inserted, 'example:inserted');
    const page2 = db.public.query(
      `select job_id from public.job_source_board_canonical
       where source_id = 'greenhouse' and board = 'example' and job_id > '${cursor}'
       order by job_id asc limit 500`,
    );
    const yielded = [...page1.rows.map((r: { job_id: string }) => r.job_id), ...page2.rows.map((r: { job_id: string }) => r.job_id)];
    expect(yielded).not.toContain(inserted);
    expect(yielded).toHaveLength(600);
    expect(new Set(yielded).size).toBe(600);
  });

  it('insert AFTER the cursor is included in the current crawl (policy)', () => {
    const db = makePg();
    applyMigrationDdl(db);
    for (let i = 1; i <= 600; i += 1) seedCanonical(db, uuidFor(i), `example:${i}`);
    const page1 = db.public.query(
      `select job_id from public.job_source_board_canonical
       where source_id = 'greenhouse' and board = 'example'
       order by job_id asc limit 500`,
    );
    const cursor = page1.rows[page1.rows.length - 1].job_id as string;
    // Insert a canonical sorting AFTER the cursor (id 601 > 500).
    const inserted = uuidFor(601);
    seedCanonical(db, inserted, 'example:inserted');
    const page2 = db.public.query(
      `select job_id from public.job_source_board_canonical
       where source_id = 'greenhouse' and board = 'example' and job_id > '${cursor}'
       order by job_id asc limit 500`,
    );
    const yielded = [...page1.rows.map((r: { job_id: string }) => r.job_id), ...page2.rows.map((r: { job_id: string }) => r.job_id)];
    expect(yielded).toContain(inserted);
    expect(yielded).toHaveLength(601);
    expect(new Set(yielded).size).toBe(601);
  });

  it('deletes before/after the cursor cause no skip or repeat', () => {
    const db = makePg();
    applyMigrationDdl(db);
    for (let i = 1; i <= 600; i += 1) seedCanonical(db, uuidFor(i), `example:${i}`);
    const page1 = db.public.query(
      `select job_id from public.job_source_board_canonical
       where source_id = 'greenhouse' and board = 'example'
       order by job_id asc limit 500`,
    );
    const cursor = page1.rows[page1.rows.length - 1].job_id as string;
    const beforeCursor = page1.rows[0].job_id as string; // already passed (id 1)
    db.public.none(`delete from public.job_source_links where job_id = '${beforeCursor}'`);
    db.public.none(`delete from public.jobs where id = '${beforeCursor}'`);
    const afterCursor = uuidFor(501); // not yet read
    db.public.none(`delete from public.job_source_links where job_id = '${afterCursor}'`);
    db.public.none(`delete from public.jobs where id = '${afterCursor}'`);

    const page2 = db.public.query(
      `select job_id from public.job_source_board_canonical
       where source_id = 'greenhouse' and board = 'example' and job_id > '${cursor}'
       order by job_id asc limit 500`,
    );
    const yielded = [...page1.rows.map((r: { job_id: string }) => r.job_id), ...page2.rows.map((r: { job_id: string }) => r.job_id)];
    expect(yielded.filter((x) => x === beforeCursor)).toHaveLength(1);
    expect(yielded).not.toContain(afterCursor);
    expect(new Set(yielded).size).toBe(yielded.length);
    expect(yielded.length).toBe(599);
  });
});
```

#### C2. SQL statements actually executed by those tests

Each test executes the following SQL (via `db.public.query` / `db.public.none`).
These are the **actual** statements, reproduced verbatim from the test code:

**Seed inserts** (in `seedCanonical`):

```sql
insert into public.jobs (id, source, source_id, title, company, listing_url)
       values ('<jobId>','greenhouse','<sourceJobId>','T','C','https://x')
```

```sql
insert into public.job_source_links (id, job_id, source_id, source_job_id, board)
       values ('<randomUUID>','<jobId>','greenhouse','<sourceJobId>','example')
```

**Page-1 query (no cursor predicate):**

```sql
select job_id from public.job_source_board_canonical
       where source_id = 'greenhouse' and board = 'example'
       order by job_id asc limit 500
```

**Page-2 / subsequent query (keyset cursor predicate):**

```sql
select job_id from public.job_source_board_canonical
       where source_id = 'greenhouse' and board = 'example' and job_id > '<cursor>'
       order by job_id asc limit 500
```

**Loop query (test 1, cursor-conditional predicate):**

```sql
select job_id from public.job_source_board_canonical
         where source_id = 'greenhouse' and board = 'example'
         and job_id > '<cursor>'
         order by job_id asc limit 500
```

(the first iteration omits the `and job_id > '<cursor>'` line because
`cursor === null`).

**Deletes (test 4):**

```sql
delete from public.job_source_links where job_id = '<beforeCursor>'
```

```sql
delete from public.jobs where id = '<beforeCursor>'
```

```sql
delete from public.job_source_links where job_id = '<afterCursor>'
```

```sql
delete from public.jobs where id = '<afterCursor>'
```

---

## D. Canonical view

### File 4: `docs/mission12/proposed-migrations/20261122000000_job_lifecycle_and_discovery.sql`
(SHA-256 `96b8b90dc04e216a76003145166f87d7320ad168ee720b391a9eb3c537ad4df3`)
(**Proposed only — NOT applied.**)

#### D1. The `job_source_board_canonical` view (lines 110–125)

```sql
-- Distinct canonical (source_id, board, job_id) tuples for stable,
-- duplicate-free, memory-bounded paginated source-board retrieval.
--
-- A single canonical job (jobs.id) can be referenced by MULTIPLE
-- job_source_links rows for the same source+board (e.g. several source job
-- ids mapping to one vacancy). Paging job_source_links directly would yield
-- the same canonical job once per link row, i.e. across page boundaries.
-- This view collapses each canonical job to a single (source_id, board,
-- job_id) tuple at the database level, so each canonical job is retrieved
-- exactly once per source+board regardless of how many link rows it has.
-- DISTINCT is evaluated by PostgreSQL, so application memory stays bounded
-- (no application-side set of every job id for the whole board is needed).
CREATE OR REPLACE VIEW "job_source_board_canonical" AS
SELECT DISTINCT "source_id", "board", "job_id"
FROM "job_source_links";
```

#### D2. `job_source_links` table and constraints (lines 86–108)

The unique index is on `(source_id, source_job_id)` — **not** on
`(job_id, source_id, board)` — so a single canonical job may have multiple link
rows for the same source+board. `job_id` is a foreign key to the canonical
`jobs.id`.

```sql
CREATE TABLE IF NOT EXISTS "job_source_links" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "job_id" uuid NOT NULL REFERENCES "jobs"("id") ON DELETE CASCADE,
  "source_id" text NOT NULL,
  "source_job_id" text NOT NULL,
  "board" text,
  "canonical_url" text,
  "original_url" text,
  "first_seen_at" timestamptz NOT NULL DEFAULT now(),
  "last_seen_at" timestamptz NOT NULL DEFAULT now(),
  "fetched_at" timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS "job_source_links_identity_idx"
  ON "job_source_links" ("source_id", "source_job_id");

-- Exact source+board scoping for bounded, indexed board retrieval (avoids
-- unsafe LIKE prefix matching, since board ids may contain '_').
CREATE INDEX IF NOT EXISTS "job_source_links_source_board_idx"
  ON "job_source_links" ("source_id", "board", "source_job_id");

CREATE INDEX IF NOT EXISTS "job_source_links_job_idx"
  ON "job_source_links" ("job_id");
```

#### D3. The canonical job identifier: `jobs` table (lines 37–52)

The `jobs` table pre-exists in the schema; this migration only adds lifecycle
columns. `jobs.id` is the canonical job identifier (it is the referenced
primary key of `job_source_links.job_id` via the foreign key above). The
migration's `ALTER TABLE "jobs"`:

```sql
ALTER TABLE "jobs"
  ADD COLUMN IF NOT EXISTS "status" text NOT NULL DEFAULT 'ACTIVE_UNVERIFIED',
  ADD COLUMN IF NOT EXISTS "employer_name" text,
  ADD COLUMN IF NOT EXISTS "title_normalized" text,
  ADD COLUMN IF NOT EXISTS "location_country" text,
  ADD COLUMN IF NOT EXISTS "first_discovered_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "last_fetched_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "last_verified_active_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "last_changed_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "expires_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "next_verification_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "closure_evidence" text,
  ADD COLUMN IF NOT EXISTS "miss_count" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "source_updated_at" timestamptz;
```

---

## E. Documentation (exact updated paragraphs)

### File 5: `docs/mission12/ARCHITECTURE.md`
(SHA-256 `ed02d70099009826fcee04832c92d5e1381bb82325b2c0d9f232acc66c681f37`)
(lines 118–127)

```markdown
- **Bounded source-board retrieval**: `findBySourceBoard` pages the DISTINCT
  canonical-ID view `job_source_board_canonical` (exact `source_id` + `board`
  scoping) using **true keyset pagination** on the unique canonical `job_id`,
  and fetches jobs in bounded batches — no N+1, no full-dataset load. The
  cursor is the highest canonical `job_id` yielded so far; each subsequent page
  filters `job_id` strictly greater than the cursor (PostgREST `.gt()`), so a
  concurrent insert or delete before the cursor cannot shift rows and cause a
  duplicate or skip within one crawl. No board-wide set of ids is retained, so
  memory is bounded by the page size. This is **keyset stability**, not a
  transactionally consistent snapshot (see INGESTION-AND-SCALING.md).
```

### File 6: `docs/mission12/INGESTION-AND-SCALING.md`
(SHA-256 `34a49c9198d70604d5d0fd0be04d7a07ea62d67094e155a2fa00e2512c934506`)
(lines 33–55)

```markdown
- **Source-board retrieval**: `findBySourceBoard` pages the DISTINCT
  canonical-ID view `job_source_board_canonical` (500 canonical IDs/page) using
  **true keyset pagination** and fetches jobs in bounded batches (100/batch) —
  no N+1, no full-dataset load, supports boards larger than a single page.

  **Keyset cursor semantics.** Pages are ordered by the unique canonical
  `job_id` ascending; every page after the first filters `job_id` strictly
  greater than the last job id yielded (PostgREST `.gt()`). This moving cursor
  is immune to the row shifting that OFFSET/RANGE pagination suffers under
  concurrent changes: an insert or delete before the cursor cannot cause a
  canonical to be yielded twice or skipped in one crawl.

  **Concurrency policy (per-row keyset, NOT a snapshot).** Records inserted
  **after** the cursor (`job_id` sorts greater than the cursor) are picked up
  in the **current** crawl; records inserted **before** the cursor are deferred
  to the **next** crawl. Deletes before the cursor affect only already-passed
  rows; deletes after the cursor simply make a not-yet-read canonical absent.
  Keyset pagination provides **keyset stability** (no offset shift) but does
  **not** provide a transactionally consistent snapshot — each page is read at
  its own time, so a row may be inserted and deleted between page requests
  without the crawl observing a consistent point-in-time view. Snapshot
  isolation is NOT implemented and NOT claimed.
```

---

## Explicit questions answered against the actual code

**1. Is the cursor updated from the final canonical `job_id` in each ascending page?**
**Yes.** In `findBySourceBoard()` (lines 543–545):

```ts
      // Advance the keyset cursor to the highest canonical job id on this page
      // (rows are ordered ascending, so the last id is the maximum).
      cursor = ids[ids.length - 1];
```

`ids` is derived from `rows` (the page's view rows, ordered by `job_id`
ascending), so `ids[ids.length - 1]` is the maximum canonical `job_id` of the
page.

**2. Is `.gt('job_id', cursor)` applied to every page after the first?**
**Yes.** The page query is built with `.eq('source_id', …).eq('board', …)`, then
conditionally `.gt('job_id', cursor)` when `cursor !== null` (lines 525–534):

```ts
      const res =
        cursor === null
          ? await pageQuery.order('job_id', { ascending: true }).limit(LINK_PAGE)
          : await pageQuery
              .gt('job_id', cursor)
              .order('job_id', { ascending: true })
              .limit(LINK_PAGE);
```

The first page (`cursor === null`) omits the `.gt()` filter; every subsequent
page applies it.

**3. Is the cursor column guaranteed unique in the view result after source and board filtering?**
**Yes, within a `(source_id, board)` scope.** The view is
`SELECT DISTINCT "source_id", "board", "job_id" FROM "job_source_links"`, so for
a fixed `source_id` and `board` the `(source_id, board, job_id)` tuples are
distinct — i.e. each `job_id` appears at most once per source+board. The query
further applies `.eq('source_id', …).eq('board', …)`, so within the filtered
result each `job_id` is unique. (The `jobs.id` referenced by `job_source_links.job_id`
is the canonical job identifier, via the foreign key
`job_id uuid NOT NULL REFERENCES "jobs"("id")`.)

**4. Is there any remaining `.range()` or offset-based pagination in this retrieval path?**
**No.** `findBySourceBoard()` contains no `.range(...)` call and no `offset`
variable. The only paging constructs are `.order('job_id', …)`, `.gt('job_id', cursor)`,
and `.limit(LINK_PAGE)`. (`range` remains in the `QueryBuilder`/`Filterable`
interfaces and the mock for other code paths, but it is **not** used by
`findBySourceBoard()`.)

**5. Can a canonical job appear more than once because it has multiple provenance links?**
**No.** The `DISTINCT` view collapses every `(source_id, board, job_id)` to one
tuple regardless of how many `job_source_links` rows a canonical job has, so
each canonical `job_id` is yielded at most once per source+board. The
`canonical_viewRows()` mock reproduces this `DISTINCT` semantics over raw link
rows, so the store logic is exercised against possibly-duplicate link rows.

**6. Do the insert-before, insert-after, delete-before, and delete-after tests mutate the underlying data between actual page requests?**
**Yes.** Tests 1–4 use `collectWithPageHook`, which invokes `onAfterPage` after
the 500th record of a page is yielded — i.e. after page 1's query completes and
before page 2's query runs. The hook mutates `tables.jobs` /
`tables.job_source_links` (insert in tests 1–2, `splice` delete in tests 3–4).
The mock's `from('job_source_board_canonical')` re-materializes
`canonicalViewRows()` from the (now mutated) raw link rows on each page query,
so the mutation is observed by the next page request. Test 9 wraps the base
stream in a generator that mutates after the 500th yield, then drives
`reconcileCrawl` over it.

**7. Do the tests consume the async generator incrementally, rather than only testing a precomputed array?**
**Yes.** `collectWithPageHook` and `collectRecords` consume the async generator
with `for await (const r of iter)`, yielding records incrementally. The page
hook fires at yield boundaries, so page-by-page behavior (and mid-crawl
mutation) is exercised. Tests 5–8 use `collectRecords` (also incremental
`for await` consumption). No test feeds a precomputed array to the store.

**8. Does the mock faithfully implement the production query semantics, especially `.gt()` and the absence of an implicit limit?**
**Yes, with one disclosed caveat.** The mock's `buildFilter` implements `gt` as
`String(r[f.col]) > String(f.val)` (lexicographic, matching the production
`job_id` UUID ordering). The mock's `.then()` applies `.limit()` **only** when
`.limit()` was explicitly called (`limited === true`); when no `.limit()` /
`.range()` is applied it returns **all** matching rows, mirroring PostgREST.
This was a Round 8 mock correction: previously the mock applied a default
`limit(100)` to every query, which would have dropped provenance links for a
100-job batch with >100 links. The mock's `canonicalViewRows()` faithfully
materializes the view's `DISTINCT` over raw link rows. **Caveat:** the mock is
an in-memory simulation of PostgREST filter/sort/limit semantics, not a live
PostgREST/PostgreSQL server; it validates the store's query-builder usage, not
live database execution (the pg-mem SQL tests cover the SQL execution side).

**9. Does the implementation make any claim of snapshot isolation that it does not provide?**
**No.** The implementation and docs explicitly state that keyset pagination
provides **keyset stability** but **not** a transactionally consistent snapshot.
The method docstring (lines 518–522) and both docs paragraphs state this
explicitly, and the INGESTION-AND-SCALING.md paragraph ends with "Snapshot
isolation is NOT implemented and NOT claimed." No snapshot-isolation claim is
made anywhere in the Round 8 implementation, tests, or docs.

**Disclosure on test-name-vs-behavior fidelity:** All nine Round 8 store tests
and all four pg-mem tests exercise the behavior their names claim. Tests 1–4
mutate data between real page requests (via `collectWithPageHook`); test 9
mutates between page requests via the wrapped generator. No test is a
precomputed-array-only check. The mock's limit behavior was corrected in Round 8
to be PostgREST-faithful (no implicit limit), and this is disclosed above.

---

## Provenance

- All excerpts are verbatim copies from the files listed in "Represented files
  and integrity" at the stated line ranges.
- SHA-256 hashes are the Round 8 baseline hashes for those files.
- This document was produced by evidence packaging only; no application source,
  tests, migrations, configuration, dependencies, or hosted services were
  changed to create it.
