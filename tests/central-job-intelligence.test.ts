import { describe, expect, it, vi, beforeEach } from 'vitest';

const aiMocks = vi.hoisted(() => ({
  aiForTask: vi.fn(),
  generateStructured: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('../src/lib/ai/service', () => ({
  aiForTask: aiMocks.aiForTask,
  generateStructured: aiMocks.generateStructured,
}));

import {
  buildDeterministicCentralJobIntelligence,
  DETERMINISTIC_CENTRAL_INTELLIGENCE_MODEL,
  ensureCentralJobIntelligence,
  normalizeCentralCategory,
  readCentralJobIntelligence,
} from '../src/lib/jobs/central-job-intelligence';
import type { SupabaseClient } from '@supabase/supabase-js';
import { contentHash } from '../src/lib/jobs/enrichment';

describe('central job requirement category normalization', () => {
  it('preserves canonical categories', () => {
    expect(normalizeCentralCategory('skill')).toBe('skill');
    expect(normalizeCentralCategory('employment_type')).toBe('employment_type');
    expect(normalizeCentralCategory('work_preference')).toBe('work_preference');
  });

  it('maps common model synonyms into the controlled taxonomy', () => {
    expect(normalizeCentralCategory('technical skills')).toBe('skill');
    expect(normalizeCentralCategory('certification')).toBe('license');
    expect(normalizeCentralCategory('responsibilities')).toBe('responsibility');
    expect(normalizeCentralCategory('salary')).toBe('compensation');
  });

  it('maps unrecognized model labels to other instead of failing the entire listing', () => {
    expect(normalizeCentralCategory('miscellaneous qualification')).toBe('other');
    expect(normalizeCentralCategory('')).toBe('other');
  });
});


describe('deterministic central job intelligence fallback', () => {
  it('extracts only explicit, unambiguous requirements and stays below definitive confidence', () => {
    const value = buildDeterministicCentralJobIntelligence(
      'Must have 5 years of AWS experience. AWS certification is mandatory. Python experience is preferred.',
    );

    expect(value.extraction_method).toBe('deterministic');
    expect(value.requirements.length).toBeGreaterThanOrEqual(2);
    expect(value.requirements).toEqual(expect.arrayContaining([
      expect.objectContaining({
        text: 'AWS experience',
        category: 'experience',
        mandatory: true,
        quote: 'Must have 5 years of AWS experience.',
        context: '5 years',
      }),
      expect.objectContaining({
        text: 'AWS certification',
        category: 'license',
        mandatory: true,
        quote: 'AWS certification is mandatory.',
      }),
    ]));
    expect(value.jobCoverageConfidence).toBeGreaterThan(0);
    expect(value.jobCoverageConfidence).toBeLessThan(0.85);
    expect(value.seniority).toBe('unknown');
    expect(value.workplace_arrangement).toBe('unknown');
    expect(value.job_family).toBe('');
    expect(value.industry_tags).toEqual([]);
  });

  it('extracts grounded Swedish requirements while keeping deterministic confidence non-definitive', () => {
    const value = buildDeterministicCentralJobIntelligence(
      'Flytande svenska i tal och skrift är ett krav. Krav: Gymnasieutbildning eller motsvarande. B-körkort krävs. Erfarenhet av lagerarbete är meriterande.',
    );

    expect(value.requirements).toEqual(expect.arrayContaining([
      expect.objectContaining({
        text: 'Flytande svenska i tal och skrift',
        category: 'skill',
        mandatory: true,
        quote: 'Flytande svenska i tal och skrift är ett krav.',
      }),
      expect.objectContaining({
        text: 'Gymnasieutbildning eller motsvarande',
        category: 'education',
        mandatory: true,
        quote: 'Krav: Gymnasieutbildning eller motsvarande.',
      }),
      expect.objectContaining({
        text: 'B-körkort',
        category: 'license',
        mandatory: true,
        quote: 'B-körkort krävs.',
      }),
      expect.objectContaining({
        text: 'Erfarenhet av lagerarbete',
        category: 'experience',
        mandatory: false,
        quote: 'Erfarenhet av lagerarbete är meriterande.',
      }),
    ]));
    expect(value.jobCoverageConfidence).toBeGreaterThan(0);
    expect(value.jobCoverageConfidence).toBeLessThan(0.85);
  });

  it('keeps negated Swedish requirement statements out of the extracted assessment set', () => {
    const value = buildDeterministicCentralJobIntelligence(
      'Tidigare erfarenhet är inget krav. Vi bygger användbara produkter för våra kunder.',
    );
    expect(value.requirements).toHaveLength(0);
    expect(value.jobCoverageConfidence).toBe(0);
  });

  it('bounds extracted skill labels to the schema limit without truncating requirement evidence', () => {
    const longSkill = Array.from({ length: 30 }, (_, index) => `specialty${index}`).join(' ');
    const value = buildDeterministicCentralJobIntelligence(
      `Must have ${longSkill}. This role supports an international product team.`,
    );

    expect(value.requirements[0]?.text.length).toBeGreaterThan(120);
    expect(value.requirements[0]?.quote).toMatch(/^Must have specialty0/);
    expect(value.requirements[0]?.quote.length).toBeLessThanOrEqual(200);
    expect(value.skills).toHaveLength(1);
    expect(value.skills[0].length).toBeLessThanOrEqual(120);
  });

  it('does not turn a negated or ambiguous requirement into a mandatory qualification', () => {
    const value = buildDeterministicCentralJobIntelligence(
      'No prior AWS experience required. We build useful products for customers.',
    );

    expect(value.extraction_method).toBe('deterministic');
    expect(value.requirements).toHaveLength(0);
    expect(value.jobCoverageConfidence).toBe(0);
  });

  it('leaves short or low-signal descriptions without a scoreable requirement set', () => {
    const value = buildDeterministicCentralJobIntelligence('Join our growing team. Apply now.');

    expect(value.requirements).toHaveLength(0);
    expect(value.jobCoverageConfidence).toBe(0);
    expect(value.extraction_method).toBe('deterministic');
  });
});


describe('central evaluation uses local fallback without provider calls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function databaseStub() {
    const writes: Array<{ operation: string; value: Record<string, unknown> }> = [];
    const db = {
      from: () => {
        let operation = 'read';
        const query: {
          select: (...args: unknown[]) => unknown;
          eq: (...args: unknown[]) => unknown;
          lt: (...args: unknown[]) => unknown;
          insert: (...args: unknown[]) => unknown;
          update: (...args: unknown[]) => unknown;
          maybeSingle: (...args: unknown[]) => unknown;
          then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => Promise<unknown>;
        } = {
          select: () => query,
          eq: () => query,
          lt: () => query,
          insert: (value: unknown) => {
            operation = 'insert';
            writes.push({ operation, value: value as Record<string, unknown> });
            return query;
          },
          update: (value: unknown) => {
            operation = 'update';
            writes.push({ operation, value: value as Record<string, unknown> });
            return query;
          },
          maybeSingle: async () => operation === 'insert'
            ? { data: { id: '00000000-0000-4000-8000-000000000001' }, error: null }
            : { data: null, error: null },
          then: (resolve, reject) => Promise.resolve({ data: null, error: null }).then(resolve, reject),
        };
        return query;
      },
    };
    return { db: db as unknown as SupabaseClient, writes };
  }

  it('persists deterministic central intelligence when extraction AI is disabled', async () => {
    aiMocks.aiForTask.mockImplementation(() => {
      throw new Error('AI task extraction is disabled.');
    });
    const { db, writes } = databaseStub();
    const result = await ensureCentralJobIntelligence(db, {
      id: '00000000-0000-4000-8000-000000000002',
      title: 'Cloud Engineer',
      company: 'Example',
      location: 'Remote',
      source: 'jobtech',
      description: 'Must have 5 years of AWS experience. AWS certification is mandatory.',
    });

    expect(result.status).toBe('ready');
    if (result.status !== 'ready') throw new Error('Expected deterministic central evaluation.');
    expect(result.value.extraction_method).toBe('deterministic');
    expect(result.value.requirements.length).toBeGreaterThan(0);
    expect(result.value.jobCoverageConfidence).toBeLessThan(0.85);
    expect(result.providerCalled).toBe(false);
    expect(aiMocks.generateStructured).not.toHaveBeenCalled();

    const persisted = writes.find((item) => item.operation === 'update')?.value;
    expect(persisted).toMatchObject({
      provider: 'meridian',
      model: DETERMINISTIC_CENTRAL_INTELLIGENCE_MODEL,
      degraded: false,
      quality_ok: true,
    });
    expect((persisted?.payload as { central_intelligence?: { extraction_method?: string } })?.central_intelligence?.extraction_method)
      .toBe('deterministic');
  });

  it('never even resolves an AI provider for NAV listings', async () => {
    aiMocks.aiForTask.mockImplementation(() => {
      throw new Error('The provider resolver must not run for NAV.');
    });
    const { db } = databaseStub();
    const result = await ensureCentralJobIntelligence(db, {
      id: '00000000-0000-4000-8000-000000000003',
      title: 'Role',
      company: 'Example',
      location: '',
      source: 'nav',
      description: 'Must have professional experience in the relevant discipline. The role supports important teams.',
    });

    expect(aiMocks.aiForTask).not.toHaveBeenCalled();
    expect(aiMocks.generateStructured).not.toHaveBeenCalled();
    expect(result.status).toBe('ready');
    if (result.status === 'ready') {
      expect(result.value.extraction_method).toBe('deterministic');
      expect(result.providerCalled).toBe(false);
    }
  });
});

describe('deterministic central intelligence cache versioning', () => {
  it('does not count v2 deterministic rows as completed after the rule set is upgraded', async () => {
    expect(DETERMINISTIC_CENTRAL_INTELLIGENCE_MODEL).toBe('deterministic-requirements-v3');
    const jobId = '00000000-0000-4000-8000-000000000099';
    const description = 'Must have AWS experience. The role supports a product team.';
    const row: Record<string, unknown> = {
      job_id: jobId,
      content_hash: contentHash(description),
      model: 'deterministic-requirements-v2',
      quality_ok: true,
      degraded: false,
      payload: { central_intelligence: buildDeterministicCentralJobIntelligence(description) },
      enriched_at: '2026-12-20T12:00:00.000Z',
    };

    const readWithRow = async () => {
      const query: {
        select: (...args: unknown[]) => unknown;
        in: (...args: unknown[]) => unknown;
        eq: (...args: unknown[]) => unknown;
        order: (...args: unknown[]) => unknown;
        then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => Promise<unknown>;
      } = {
        select: () => query,
        in: () => query,
        eq: () => query,
        order: () => query,
        then: (resolve, reject) => Promise.resolve({ data: [row], error: null }).then(resolve, reject),
      };
      return { from: () => query } as unknown as SupabaseClient;
    };

    const oldVersion = await readCentralJobIntelligence(
      await readWithRow(),
      [jobId],
      new Map([[jobId, description]]),
    );
    expect(oldVersion.has(jobId)).toBe(false);

    row.model = DETERMINISTIC_CENTRAL_INTELLIGENCE_MODEL;
    const currentVersion = await readCentralJobIntelligence(
      await readWithRow(),
      [jobId],
      new Map([[jobId, description]]),
    );
    expect(currentVersion.has(jobId)).toBe(true);
  });
});

