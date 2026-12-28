import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { processBatch, InMemoryRecordStore } from '../src/lib/jobs/pipeline';
import type { RawListing } from '../src/lib/jobs/normalize';
import type { HeadcountDescriptionInput, HeadcountDescriptionPresentation } from '../src/lib/jobs/headcount-job-description-intelligence-schema';

const RAW_DESCRIPTION = 'This original employer-owned text must never enter durable job storage.';
const PRESENTATION: HeadcountDescriptionPresentation = {
  schema_version: 1,
  source: 'headcountlabs',
  source_provenance: {
    provider_job_id: 'hc-123',
    source_id: 'employer',
    source_posting_id: 'posting-456',
    posting_url: 'https://employer.example/jobs/123',
  },
  description_hash: 'a'.repeat(64),
  generated_at: '2026-12-28T12:00:00.000Z',
  provider: 'groq',
  model: 'mock-model',
  rights_review: {
    description_rights_approved: true,
    tdm_eligibility_approved: true,
    ai_processing_approved: true,
  },
  facts: {
    items: [{
      id: 'required_qualification:0',
      category: 'required_qualification',
      text: 'Experience with TypeScript',
    }],
    unknown_fields: ['salary'],
  },
  summary: {
    blocks: [{
      section: 'requirements',
      text: 'Candidates need TypeScript experience.',
      fact_refs: ['required_qualification:0'],
    }],
  },
};

function headcountListing(): RawListing {
  return {
    id: 'hc-123',
    url: 'https://employer.example/jobs/123',
    title: 'Backend Engineer',
    company: 'Example Employer',
    location: { country: 'HU', city: 'Budapest' },
    description: RAW_DESCRIPTION,
    description_for_intelligence: RAW_DESCRIPTION,
    source_meta: {
      currentness: 'current',
      stale: false,
      original_posting_url: 'https://employer.example/jobs/123',
      description_source_id: 'employer',
      description_source_rights_approved: true,
      postings: [{ source: 'employer', source_posting_id: 'posting-456' }],
    },
    postedAt: '2026-12-20T10:00:00.000Z',
  } as RawListing;
}

function context() {
  return {
    meta: {
      source: 'headcountlabs',
      board: 'global',
      company: 'Headcount Labs',
      now: '2026-12-28T12:00:00.000Z',
    },
    now: '2026-12-28T12:00:00.000Z',
  };
}

describe('Headcount ingestion description boundary', () => {
  it('strips employer text before normalization and stores only the generated presentation', async () => {
    const store = new InMemoryRecordStore();
    const processor = vi.fn(async (_input: HeadcountDescriptionInput) => ({
      status: 'ready' as const,
      descriptionHash: 'a'.repeat(64),
      presentation: PRESENTATION,
    }));

    const { summary, outcomes } = await processBatch(
      [headcountListing()],
      store,
      { ...context(), headcountDescriptionProcessor: processor },
    );

    expect(summary.created).toBe(1);
    expect(summary.enriched).toBe(1);
    expect(processor).toHaveBeenCalledTimes(1);
    expect(processor.mock.calls[0][0]).toMatchObject({
      description: RAW_DESCRIPTION,
      currentness: 'current',
      stale: false,
      sourceId: 'employer',
    });

    const record = outcomes[0].record!;
    expect(record.description_clean).toBe('');
    expect(record.description_original).toBe('');
    expect(record.enrichment?.description_presentation).toEqual(PRESENTATION);
    const persistedShape = JSON.stringify(store.all());
    expect(persistedShape).not.toContain(RAW_DESCRIPTION);
    expect(persistedShape).not.toContain('description_for_intelligence');
  });

  it('never stores raw descriptions when rights approval/processor is unavailable', async () => {
    const store = new InMemoryRecordStore();
    const { summary, outcomes } = await processBatch([headcountListing()], store, context());

    expect(summary.created).toBe(1);
    expect(summary.enrichment_blocked).toBe(1);
    expect(outcomes[0].record?.description_clean).toBe('');
    expect(outcomes[0].record?.description_original).toBe('');
    expect(outcomes[0].record?.enrichment).toBeNull();
    expect(JSON.stringify(store.all())).not.toContain(RAW_DESCRIPTION);
  });

  it('does not forward Headcount records into the legacy quote-retaining enricher', async () => {
    const store = new InMemoryRecordStore();
    const legacyAdapter = {
      capabilities: {
        text: true,
        structured: true,
        streaming: false,
        tools: false,
        vision: false,
        embeddings: false,
      },
      generate: vi.fn(async () => ({
        text: '{}',
        provider: 'groq' as const,
        model: 'mock-model',
      })),
    };

    await processBatch(
      [headcountListing()],
      store,
      { ...context(), enrichment: { adapter: legacyAdapter } },
    );

    expect(legacyAdapter.generate).not.toHaveBeenCalled();
    expect(JSON.stringify(store.all())).not.toContain(RAW_DESCRIPTION);
  });
});
