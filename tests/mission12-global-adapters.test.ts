/**
 * Mission012 Phase 3 — global pilot adapter integration tests.
 *
 * Covers: registry registration and disabled-by-default behavior, the NAV
 * AI-enrichment restriction at every boundary, the full local flow
 * (provider response → adapter → normalize → pipeline → dedupe → lifecycle →
 * persistence), and worker wiring (partial-crawl reporting, enrichment
 * blocking). All HTTP is mocked; no real network access.
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { SourceRegistry, globalPilotRegistrations, validateSource } from '../src/lib/jobs/source-registry';
import { listAdapters, getAdapter, resolveAdapterFetch } from '../src/lib/jobs/sources';
import { createJobtechAdapter } from '../src/lib/jobs/jobtech';
import { createUsajobsAdapter } from '../src/lib/jobs/usajobs';
import { createNavAdapter } from '../src/lib/jobs/nav';
import { BlockedSourceError } from '../src/lib/jobs/blocked-source';
import { isAiEnrichmentAllowed, assertAiEnrichmentAllowed, partitionForAiEnrichment } from '../src/lib/jobs/ai-policy';
import { enrichListing, enrichBatch } from '../src/lib/jobs/enrichment';
import { processBatch, InMemoryRecordStore, type PipelineContext } from '../src/lib/jobs/pipeline';
import { normalizeListing, type RawListing } from '../src/lib/jobs/normalize';
import { runMission12Ingestion } from '../src/lib/jobs/worker';
import type { Adapter, GenerateResult } from '../src/lib/ai/service';
import { jsonResponse, urlString, type MockTransport } from './helpers/provider-mocks';

const NOW = '2026-11-21T00:00:00.000Z';
const FAST_RETRY = { maxAttempts: 2, backoffMs: 0 };

function mockAdapter(payload: unknown): Adapter {
  return {
    capabilities: { text: true, structured: true, streaming: false, tools: false, vision: false, embeddings: false },
    generate: vi.fn(async (): Promise<GenerateResult> => ({
      text: JSON.stringify(payload),
      provider: 'groq',
      model: 'mock-model',
    })),
  };
}

function normalizeMeta(source: string, board: string, company: string) {
  return { source, board, company, now: NOW };
}

// ---------------------------------------------------------------------------
// Registry: registered, disabled by default
// ---------------------------------------------------------------------------

describe('global pilot registry', () => {
  it('registers all three adapters', () => {
    const ids = listAdapters().map((a) => a.id);
    expect(ids).toContain('jobtech');
    expect(ids).toContain('usajobs');
    expect(ids).toContain('nav');
  });

  it('registers the three pilot sources disabled by default', () => {
    const regs = globalPilotRegistrations();
    expect(regs).toHaveLength(3);
    expect(regs.map((r) => r.adapterId).sort()).toEqual(['jobtech', 'nav', 'usajobs']);
    for (const reg of regs) {
      expect(reg.schedule.enabled).toBe(false);
      expect(reg.kind).toBe('official_api');
    }
    expect(regs.find((r) => r.adapterId === 'jobtech')!.requiresAuthorization).toBe(false);
    expect(regs.find((r) => r.adapterId === 'usajobs')!.requiresAuthorization).toBe(true);
    expect(regs.find((r) => r.adapterId === 'nav')!.requiresAuthorization).toBe(true);
  });

  it('enables a source only when the operator explicitly does so', () => {
    const registry = new SourceRegistry();
    const regs = globalPilotRegistrations();
    for (const reg of regs) registry.register(reg);
    expect(registry.enabled()).toHaveLength(0);
    registry.register({ ...regs[0], schedule: { intervalMinutes: 60, enabled: true } });
    expect(registry.enabled().map((r) => r.id)).toEqual(['jobtech:sweden']);
  });

  it('validates official_api registrations', () => {
    const reg = globalPilotRegistrations()[0];
    expect(validateSource(reg).ok).toBe(true);
  });

  it('exposes adapters through the registry resolver', () => {
    const adapter = getAdapter('jobtech');
    expect(adapter.id).toBe('jobtech');
    const fetchFn = resolveAdapterFetch(adapter);
    expect(typeof fetchFn).toBe('function');
  });
});

// ---------------------------------------------------------------------------
// NAV AI-enrichment restriction
// ---------------------------------------------------------------------------

function makeListing(source: string, id: string): ReturnType<typeof normalizeListing> {
  const board = source === 'jobtech' ? 'sweden' : source === 'usajobs' ? 'united-states' : 'norway';
  return normalizeListing(
    {
      id,
      url: `https://example.com/${source}/${id}`,
      title: `Role ${id}`,
      location: { country: 'NO', city: 'Oslo' },
      description: `Description for ${source} role ${id}.`,
      postedAt: '2026-11-01T00:00:00.000Z',
    },
    normalizeMeta(source, board, 'Company'),
  );
}

describe('NAV AI-enrichment restriction', () => {
  it('allows Sweden (jobtech) and USAJOBS listings to enter AI enrichment', () => {
    expect(isAiEnrichmentAllowed('jobtech')).toBe(true);
    expect(isAiEnrichmentAllowed('usajobs')).toBe(true);
    expect(assertAiEnrichmentAllowed('jobtech')).toBeUndefined();
    expect(assertAiEnrichmentAllowed('usajobs')).toBeUndefined();
  });

  it('blocks NAV listings from AI enrichment', () => {
    expect(isAiEnrichmentAllowed('nav')).toBe(false);
    expect(() => assertAiEnrichmentAllowed('nav')).toThrow(BlockedSourceError);
  });

  it('enrichListing refuses a NAV record even when called directly', async () => {
    const adapter = mockAdapter({});
    const navListing = makeListing('nav', 'nav-1');
    await expect(enrichListing(adapter, navListing)).rejects.toThrow(BlockedSourceError);
    // The AI adapter must never have been called.
    expect(adapter.generate).not.toHaveBeenCalled();
  });

  it('enrichListing succeeds for Sweden and USAJOBS listings', async () => {
    const adapter = mockAdapter({ skills: ['Go'] });
    const jobtech = await enrichListing(adapter, makeListing('jobtech', 'se-1'));
    expect(jobtech.ok).toBe(true);
    const usajobs = await enrichListing(adapter, makeListing('usajobs', 'us-1'));
    expect(usajobs.ok).toBe(true);
    expect(adapter.generate).toHaveBeenCalledTimes(2);
  });

  it('enrichBatch never forwards NAV listings to the AI adapter and reports blocked', async () => {
    const adapter = mockAdapter({});
    const listings = [makeListing('jobtech', 'se-1'), makeListing('nav', 'nav-1'), makeListing('usajobs', 'us-1')];
    const { results, summary } = await enrichBatch(adapter, listings, new Map(), 2);
    expect(summary.blocked).toBe(1);
    expect(summary.enriched).toBe(2);
    // The NAV listing got an explicit blocked outcome; the AI adapter was
    // called only for the two allowed listings.
    expect(results.get('norway:nav-1')!.ok).toBe(false);
    expect((results.get('norway:nav-1') as { error: string }).error).toMatch(/blocked/);
    expect(adapter.generate).toHaveBeenCalledTimes(2);
  });

  it('partitionForAiEnrichment separates allowed and blocked records', () => {
    const records = [makeListing('jobtech', 'se-1'), makeListing('nav', 'nav-1')];
    const { allowed, blocked } = partitionForAiEnrichment(records);
    expect(allowed.map((r) => r.source_id)).toEqual(['jobtech']);
    expect(blocked.map((r) => r.source_id)).toEqual(['nav']);
  });
});

// ---------------------------------------------------------------------------
// Full local flow: provider response → adapter → pipeline → persistence
// ---------------------------------------------------------------------------

describe('full local ingestion flow', () => {
  it('ingests a Sweden listing end-to-end and enriches it', async () => {
    const transport: MockTransport = async () =>
      jsonResponse({
        hits: [
          {
            id: 'se-1',
            headline: 'Backend Engineer',
            employer: { name: 'Acme', organization_number: '5560566258' },
            publication_date: '2026-11-01T00:00:00Z',
            workplace_address: { country: 'SE', city: 'Stockholm' },
            description: { text: 'Backend role.' },
            url: 'https://arbetsformedlingen.se/platsbanken/annonser/se-1',
          },
        ],
        total: { value: 1 },
      });
    const adapter = createJobtechAdapter({ ...FAST_RETRY });
    const raw = await adapter.fetch({ board: 'sweden', company: 'Arbetsförmedlingen', transport });

    const store = new InMemoryRecordStore();
    const aiAdapter = mockAdapter({ skills: ['Go'] });
    const ctx: PipelineContext = {
      meta: normalizeMeta('jobtech', 'sweden', 'Arbetsförmedlingen'),
      now: NOW,
      enrichment: { adapter: aiAdapter, concurrency: 2 },
    };
    const { summary } = await processBatch(raw, store, ctx);
    expect(summary.created).toBe(1);
    expect(summary.enriched).toBe(1);
    expect(summary.enrichment_blocked).toBe(0);
    expect(store.size()).toBe(1);
    const record = store.all()[0];
    expect(record.source_id).toBe('jobtech');
    expect(record.source_job_id).toBe('sweden:se-1');
    expect(record.location.country).toBe('SE');
    expect(record.source_meta).toMatchObject({ employer_org_number: '5560566258' });
  });

  it('ingests a USAJOBS listing end-to-end and enriches it', async () => {
    const transport: MockTransport = async () =>
      jsonResponse({
        LanguageCode: 'EN',
        SearchResult: {
          SearchResultCount: 1,
          SearchResultCountAll: 1,
          SearchResultItems: [
            {
              MatchedObjectId: 'us-1',
              MatchedObjectDescriptor: {
                PositionTitle: 'IT Specialist',
                OrganizationName: 'OPM Agency',
                PositionLocationDisplay: 'Washington, DC',
                PositionURI: 'https://www.usajobs.gov/job/us-1',
                PublicationStartDate: '2026-11-01T00:00:00Z',
                JobSummary: 'Federal role.',
              },
            },
          ],
        },
      });
    const adapter = createUsajobsAdapter({ ...FAST_RETRY });
    const raw = await adapter.fetch({
      board: 'united-states',
      company: 'OPM',
      transport,
      env: { USAJOBS_API_KEY: 'key-1234', USAJOBS_USER_AGENT: 'dev@example.com' },
    });

    const store = new InMemoryRecordStore();
    const aiAdapter = mockAdapter({});
    const ctx: PipelineContext = {
      meta: normalizeMeta('usajobs', 'united-states', 'OPM'),
      now: NOW,
      enrichment: { adapter: aiAdapter, concurrency: 2 },
    };
    const { summary } = await processBatch(raw, store, ctx);
    expect(summary.created).toBe(1);
    expect(summary.enriched).toBe(1);
    expect(store.all()[0].location.original).toBe('Washington, DC');
  });

  it('ingests a NAV listing end-to-end but blocks it from AI enrichment', async () => {
    const feedItem = {
      id: 'nav-1',
      url: '/api/v1/feedentry/nav-1',
      content_text: 'Norwegian role.',
      date_modified: '2026-11-01T00:00:00Z',
      _feed_entry: { uuid: 'uuid-nav-1', status: 'ACTIVE', title: 'Nurse', businessName: 'Helse', municipal: 'BERGEN' },
    };
    const detail = {
      uuid: 'uuid-nav-1',
      ad_content: {
        published: '2026-10-01T00:00:00Z',
        updated: '2026-11-01T00:00:00Z',
        workLocations: [{ country: 'NO', city: 'Bergen', address: 'Hosp veien 1' }],
        employer: { name: 'Helse', orgnr: '973255177' },
        jobtitle: 'Nurse',
        link: 'https://arbeidsplassen.nav.no/stilling/uuid-nav-1',
      },
    };
    const transport: MockTransport = async (input) => {
      const url = urlString(input);
      if (url.includes('feedentry')) return jsonResponse(detail);
      return jsonResponse({ version: '1.0', next_url: null, next_id: null, items: [feedItem] });
    };
    const adapter = createNavAdapter({ ...FAST_RETRY });
    const raw = await adapter.fetch({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: 'token-1234' } });

    const store = new InMemoryRecordStore();
    const aiAdapter = mockAdapter({});
    const ctx: PipelineContext = {
      meta: normalizeMeta('nav', 'norway', 'NAV'),
      now: NOW,
      enrichment: { adapter: aiAdapter, concurrency: 2 },
    };
    const { summary } = await processBatch(raw, store, ctx);
    // The NAV listing is ingested and persisted (permitted non-AI operation),
    // but enrichment is blocked and the AI adapter is never called.
    expect(summary.created).toBe(1);
    expect(summary.enrichment_blocked).toBe(1);
    expect(summary.enriched).toBe(0);
    expect(store.size()).toBe(1);
    expect(store.all()[0].source_id).toBe('nav');
    expect(store.all()[0].source_job_id).toBe('norway:uuid-nav-1');
    expect(store.all()[0].location.country).toBe('NO');
    expect(store.all()[0].source_meta).toMatchObject({ employer_org_number: '973255177' });
    expect(aiAdapter.generate).not.toHaveBeenCalled();
  });

  it('processBatch without enrichment still ingests NAV listings', async () => {
    const raw: RawListing[] = [
      {
        id: 'nav-2',
        url: 'https://arbeidsplassen.nav.no/stilling/uuid-nav-2',
        title: 'Engineer',
        location: { country: 'NO', city: 'Oslo' },
        description: 'Role.',
        postedAt: '2026-11-01T00:00:00Z',
      },
    ];
    const store = new InMemoryRecordStore();
    const ctx: PipelineContext = { meta: normalizeMeta('nav', 'norway', 'NAV'), now: NOW };
    const { summary } = await processBatch(raw, store, ctx);
    expect(summary.created).toBe(1);
    expect(summary.enrichment_blocked).toBe(0);
    expect(store.size()).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Worker wiring: partial-crawl reporting and enrichment blocking
// ---------------------------------------------------------------------------

function mockDb(handlers: Record<string, (...args: unknown[]) => Promise<unknown>>) {
  const rpc = vi.fn(async (name: string, args?: Record<string, unknown>) => {
    if (!handlers[name] && name !== 'record_source_ingestion_event') {
      throw new Error(`unexpected rpc: ${name}`);
    }
    const handler = handlers[name] ?? (async () => true);
    return { data: await handler(args), error: null };
  });
  return { rpc } as unknown as import('@supabase/supabase-js').SupabaseClient;
}

function commitInto(store: InMemoryRecordStore) {
  return async (args: unknown) => {
    const jobs = (args as Record<string, unknown>).p_jobs as Record<string, unknown>[];
    for (const job of jobs) {
      const source = String(job.source ?? '');
      const sourceJobId = String(job.source_id ?? '');
      const title = String(job.title ?? '');
      const record = {
        internal_id: null,
        source_id: source,
        source_job_id: sourceJobId,
        canonical_url: String(job.listing_url ?? ''),
        original_url: String(job.listing_url ?? ''),
        employer_name: String(job.company ?? ''),
        employer_id: null,
        first_discovered_at: String(job.last_verified_at ?? job.published_at ?? ''),
        title_original: title,
        title_normalized: title.toLowerCase(),
        occupation: null,
        seniority: 'unknown',
        department: null,
        location: { country: null, region: null, city: null, postal_code: null, remote_eligible: false, remote_geography: null, workplace: 'unknown', original: String(job.location ?? '') },
        employment_type: 'unknown',
        contract_duration: null,
        working_hours: null,
        compensation: {},
        benefits: null,
        skills: [],
        required_experience: null,
        education: null,
        certifications: [],
        licenses: [],
        languages: [],
        other_requirements: null,
        preferred_qualifications: null,
        description_original: String(job.description ?? ''),
        description_clean: String(job.description ?? ''),
        posted_at: job.published_at ? String(job.published_at) : null,
        discovered_at: String(job.last_verified_at ?? job.published_at ?? ''),
        last_fetched_at: job.last_verified_at ? String(job.last_verified_at) : null,
        last_verified_at: job.last_verified_at ? String(job.last_verified_at) : null,
        last_changed_at: null,
        next_verification_at: null,
        source_confidence: 1,
        source_updated_at: null,
        status: 'ACTIVE_UNVERIFIED',
        miss_count: 0,
        outage_count: 0,
        closure_evidence: null,
        change_count: 0,
        provenance: [],
        dedupe_key: `${source}::${sourceJobId}`,
        enrichment: null,
      };
      await store.upsert(record as never);
    }
    return jobs.length;
  };
}

describe('worker integration with global pilot adapters', () => {
  it('ingests Sweden + NAV tasks, enriches only Sweden, and reports blocked count', async () => {
    const store = new InMemoryRecordStore();
    const aiAdapter = mockAdapter({});

    const jobtechTransport: MockTransport = async () =>
      jsonResponse({
        hits: [
          {
            id: 'w-se-1',
            headline: 'Engineer',
            publication_date: '2026-11-01T00:00:00Z',
            workplace_address: { country: 'SE', city: 'Stockholm' },
            description: { text: 'Role.' },
            url: 'https://arbetsformedlingen.se/platsbanken/annonser/w-se-1',
          },
        ],
        total: { value: 1 },
      });
    const navTransport: MockTransport = async (input) => {
      const url = urlString(input);
      if (url.includes('feedentry')) {
        return jsonResponse({
          uuid: 'uuid-w-nav-1',
          ad_content: {
            published: '2026-10-01T00:00:00Z',
            updated: '2026-11-01T00:00:00Z',
            workLocations: [{ country: 'NO', city: 'Bergen' }],
            jobtitle: 'Nurse',
            link: 'https://arbeidsplassen.nav.no/stilling/uuid-w-nav-1',
          },
        });
      }
      return jsonResponse({
        next_url: null,
        next_id: null,
        items: [
          {
            id: 'w-nav-1',
            url: '/api/v1/feedentry/w-nav-1',
            content_text: 'Role.',
            date_modified: '2026-11-01T00:00:00Z',
            _feed_entry: { uuid: 'uuid-w-nav-1', status: 'ACTIVE', title: 'Nurse', businessName: 'Helse', municipal: 'BERGEN' },
          },
        ],
      });
    };

    const registry = new SourceRegistry();
    for (const reg of globalPilotRegistrations()) registry.register(reg);
    registry.register({ ...globalPilotRegistrations()[0], schedule: { intervalMinutes: 60, enabled: true } });
    registry.register({ ...globalPilotRegistrations()[2], schedule: { intervalMinutes: 60, enabled: true } });

    const resolveFetch = (reg: { adapterId: string }) => {
      const adapter = getAdapter(reg.adapterId);
      const transport = reg.adapterId === 'jobtech' ? jobtechTransport : navTransport;
      const env = reg.adapterId === 'nav' ? { NAV_FEED_TOKEN: 'token-1234' } : undefined;
      return (board: string, company: string) =>
        adapter.fetchDetailed!({ board, company, transport, env });
    };

    const tasks = [
      { task_id: '11111111-1111-4111-8111-111111111111', token: '22222222-2222-4222-8222-222222222222', source: 'jobtech', board: 'sweden', company: 'Swedish Public Employment Service (Arbetsförmedlingen)' },
      { task_id: '33333333-3333-4333-8333-333333333333', token: '44444444-4444-4444-8444-444444444444', source: 'nav', board: 'norway', company: 'Norwegian Labour and Welfare Administration (NAV)' },
    ];
    let claimIndex = 0;
    const db = mockDb({
      enqueue_due_boards: async () => true,
      claim_ingestion_task: async () => (claimIndex < tasks.length ? [tasks[claimIndex++]] : []),
      commit_ingestion_batch: commitInto(store),
      finish_ingestion_task: async () => true,
    });

    const result = await runMission12Ingestion(db, {
      store,
      registry,
      resolveFetch,
      enrichment: { adapter: aiAdapter, concurrency: 2 },
      now: () => NOW,
    });

    expect(result.processed).toBe(2);
    expect(result.imported).toBe(2);
    expect(result.created).toBe(2);
    expect(result.enriched).toBe(1); // Sweden only
    expect(result.enrichment_blocked).toBe(1); // NAV blocked
    expect(store.size()).toBe(2);
    // The AI adapter was called exactly once (Sweden), never for NAV.
    expect(aiAdapter.generate).toHaveBeenCalledTimes(1);
  });

  it('records a partial crawl when the adapter reports an incomplete fetch', async () => {
    const store = new InMemoryRecordStore();
    // A jobtech response that hits the record limit (partial).
    const transport: MockTransport = async () =>
      jsonResponse({
        hits: Array.from({ length: 100 }, (_, i) => ({
          id: `p-${i}`,
          headline: `Role ${i}`,
          publication_date: '2026-11-01T00:00:00Z',
          workplace_address: { country: 'SE', city: 'Stockholm' },
          description: { text: 'Role.' },
          url: `https://arbetsformedlingen.se/platsbanken/annonser/p-${i}`,
        })),
        total: { value: 500 },
      });
    const adapter = createJobtechAdapter({ maxRecords: 150, ...FAST_RETRY });

    const registry = new SourceRegistry();
    registry.register({ ...globalPilotRegistrations()[0], schedule: { intervalMinutes: 60, enabled: true } });
    const resolveFetch = () => (board: string, company: string) =>
      adapter.fetchDetailed!({ board, company, transport });

    const task = { task_id: '55555555-5555-4555-8555-555555555555', token: '66666666-6666-4666-8666-666666666666', source: 'jobtech', board: 'sweden', company: 'Swedish Public Employment Service (Arbetsförmedlingen)' };
    let claimed = false;
    const events: Array<{ event: string; error: unknown }> = [];
    const db = mockDb({
      enqueue_due_boards: async () => true,
      claim_ingestion_task: async () => (claimed ? [] : (claimed = true, [task])),
      commit_ingestion_batch: commitInto(store),
      finish_ingestion_task: async () => true,
      record_source_ingestion_event: async (args: unknown) => {
        events.push({ event: (args as Record<string, unknown>).p_event as string, error: (args as Record<string, unknown>).p_error });
        return true;
      },
    });

    const result = await runMission12Ingestion(db, {
      store,
      registry,
      resolveFetch,
      now: () => NOW,
    });

    expect(result.processed).toBe(1);
    expect(result.imported).toBe(100);
    // The crawl was recorded as PARTIAL with the incomplete-fetch reason.
    expect(events[0].event).toBe('crawl_partial');
    expect(String(events[0].error)).toMatch(/record limit|offset ceiling|page limit/);
  });
});

// ---------------------------------------------------------------------------
// Regression: existing ATS adapters remain registered and functional
// ---------------------------------------------------------------------------

describe('existing ATS adapter regression', () => {
  it('keeps the five ATS adapters registered', () => {
    const ids = listAdapters().map((a) => a.id);
    for (const id of ['greenhouse', 'lever', 'lever_eu', 'ashby', 'smartrecruiters']) {
      expect(ids).toContain(id);
    }
  });

  it('greenhouse adapter still fetches through the shared registry path', async () => {
    const transport: MockTransport = async () =>
      jsonResponse({
        jobs: [
          {
            id: 'g-1',
            title: 'Engineer',
            absolute_url: 'https://boards-api.greenhouse.io/v1/boards/acme/jobs/g-1',
            location: { name: 'Berlin, Germany' },
            updated_at: '2026-11-01T00:00:00Z',
          },
        ],
      });
    const adapter = getAdapter('greenhouse');
    const listings = await adapter.fetch({ board: 'acme', company: 'Acme', transport });
    expect(listings).toHaveLength(1);
    expect(listings[0].id).toBe('g-1');
  });
});
