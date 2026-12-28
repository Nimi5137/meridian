import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import type { Adapter, GenerateRequest, GenerateResult } from '../src/lib/ai/service';
import {
  createHeadcountDescriptionProcessor,
  containsCopiedPhrase,
  isHeadcountDescriptionProcessingAllowed,
  redactJobDescriptionPii,
  validateHeadcountSummary,
  type StructuredGenerator,
} from '../src/lib/jobs/headcount-job-description-intelligence';
import { headcountDescriptionPresentationSchema } from '../src/lib/jobs/headcount-job-description-intelligence-schema';

const APPROVED_ENV = {
  HEADCOUNTLABS_DESCRIPTION_RIGHTS_APPROVED: 'true',
  HEADCOUNTLABS_DESCRIPTION_TDM_APPROVED: 'true',
  HEADCOUNTLABS_DESCRIPTION_AI_PROCESSING_APPROVED: 'true',
  HEADCOUNTLABS_DESCRIPTION_ALLOWED_SOURCES: 'employer',
};

const DESCRIPTION = [
  'Candidates should bring five years of TypeScript experience and strong teamwork.',
  'The position supports scalable systems and cross-functional collaboration.',
  'You will build backend services and work alongside distributed product teams.',
  'Full time employment is offered.',
  'Benefits include private health insurance and an annual learning budget.',
].join(' ');

const extraction = {
  claims: [
    {
      category: 'required_qualification',
      text: 'TypeScript background at five years or more',
      evidence: 'five years of TypeScript experience',
    },
    {
      category: 'responsibility',
      text: 'Backend service development',
      evidence: 'build backend services',
    },
    {
      category: 'benefit',
      text: 'Private health insurance',
      evidence: 'private health insurance',
    },
  ],
  unknown_fields: ['salary', 'education_level'],
};

const summary = {
  blocks: [
    {
      section: 'requirements',
      text: 'Applicants should have five years working with TypeScript.',
      fact_refs: ['required_qualification:0'],
    },
    {
      section: 'responsibilities',
      text: 'The role includes developing backend services.',
      fact_refs: ['responsibility:0'],
    },
    {
      section: 'benefits',
      text: 'Private medical cover is listed as a benefit.',
      fact_refs: ['benefit:0'],
    },
  ],
};

function fakeAdapter(): Adapter {
  return {
    capabilities: {
      text: true,
      structured: true,
      streaming: false,
      tools: false,
      vision: false,
      embeddings: false,
    },
    generate: vi.fn(async (_request: GenerateRequest): Promise<GenerateResult> => ({
      text: '{}',
      provider: 'groq',
      model: 'mock-model',
    })),
  };
}

function fakeGenerator() {
  return vi.fn()
    .mockResolvedValueOnce({
      value: extraction,
      usage: { text: JSON.stringify(extraction), provider: 'groq', model: 'mock-model' },
    })
    .mockResolvedValueOnce({
      value: summary,
      usage: { text: JSON.stringify(summary), provider: 'groq', model: 'mock-model' },
    }) as unknown as StructuredGenerator & ReturnType<typeof vi.fn>;
}

function sampleInput(description = DESCRIPTION) {
  return {
    description,
    title: 'Senior Backend Engineer',
    employer: 'Example Employer',
    currentness: 'current',
    stale: false,
    providerJobId: 'hc-job-123',
    sourcePostingId: 'source-posting-456',
    postingUrl: 'https://employer.example/jobs/backend',
    sourceId: 'employer',
  };
}

describe('Headcount description eligibility', () => {
  it('fails closed unless all three independent approvals are true', () => {
    expect(isHeadcountDescriptionProcessingAllowed({})).toBe(false);
    expect(isHeadcountDescriptionProcessingAllowed({
      ...APPROVED_ENV,
      HEADCOUNTLABS_DESCRIPTION_TDM_APPROVED: 'false',
    })).toBe(false);
    expect(isHeadcountDescriptionProcessingAllowed(APPROVED_ENV, 'employer')).toBe(true);
    expect(isHeadcountDescriptionProcessingAllowed(APPROVED_ENV, 'unapproved-source')).toBe(false);
    expect(isHeadcountDescriptionProcessingAllowed(APPROVED_ENV)).toBe(false);
  });

  it('does not call AI when rights approval is missing', async () => {
    const generate = fakeGenerator();
    const processor = createHeadcountDescriptionProcessor(fakeAdapter(), {
      env: { ...APPROVED_ENV, HEADCOUNTLABS_DESCRIPTION_AI_PROCESSING_APPROVED: 'false' },
      generate,
    });
    const result = await processor(sampleInput());
    expect(result.status).toBe('blocked');
    expect(generate).not.toHaveBeenCalled();
  });

  it('does not call AI for missing or stale descriptions', async () => {
    const generate = fakeGenerator();
    const processor = createHeadcountDescriptionProcessor(fakeAdapter(), { env: APPROVED_ENV, generate });
    expect((await processor(sampleInput(''))).status).toBe('unavailable');
    expect((await processor({ ...sampleInput(), currentness: 'not_current' })).status).toBe('unavailable');
    expect((await processor({ ...sampleInput(), stale: true })).status).toBe('unavailable');
    expect(generate).not.toHaveBeenCalled();
  });
});

describe('Headcount two-stage job intelligence', () => {
  it('grounds facts, then generates a summary from facts only', async () => {
    const generate = fakeGenerator();
    const processor = createHeadcountDescriptionProcessor(fakeAdapter(), {
      env: APPROVED_ENV,
      generate,
      now: () => new Date('2026-12-28T12:00:00.000Z'),
    });

    const result = await processor(sampleInput());
    expect(result.status).toBe('ready');
    if (result.status !== 'ready') return;

    expect(generate).toHaveBeenCalledTimes(2);
    const firstRequest = generate.mock.calls[0][1] as GenerateRequest;
    const secondRequest = generate.mock.calls[1][1] as GenerateRequest;

    expect(firstRequest.prompt).toContain(DESCRIPTION);
    expect(secondRequest.prompt).not.toContain(DESCRIPTION);
    expect(secondRequest.prompt).not.toContain('five years of TypeScript experience');
    expect(JSON.parse(secondRequest.prompt)).toMatchObject({
      role_title: 'Senior Backend Engineer',
      facts: [
        { id: 'required_qualification:0', category: 'required_qualification' },
        { id: 'responsibility:0', category: 'responsibility' },
        { id: 'benefit:0', category: 'benefit' },
      ],
    });

    const serialized = JSON.stringify(result.presentation);
    expect(serialized).not.toContain(DESCRIPTION);
    expect(serialized).not.toContain('evidence');
    expect(result.presentation.rights_review).toEqual({
      description_rights_approved: true,
      tdm_eligibility_approved: true,
      ai_processing_approved: true,
    });
    expect(headcountDescriptionPresentationSchema.safeParse(result.presentation).success).toBe(true);
  });

  it('redacts contact details before the extraction call', async () => {
    const privateDescription = [
      DESCRIPTION,
      'Contact details: Jane Smith, jane.smith@example.com, +36 30 123 4567',
      'Recruiter: Alex Example',
    ].join('\n');
    const generate = fakeGenerator();
    const processor = createHeadcountDescriptionProcessor(fakeAdapter(), { env: APPROVED_ENV, generate });
    const result = await processor(sampleInput(privateDescription));
    expect(result.status).toBe('ready');
    const prompt = generate.mock.calls[0][1].prompt as string;
    expect(prompt).not.toContain('jane.smith@example.com');
    expect(prompt).not.toContain('+36 30 123 4567');
    expect(prompt).not.toContain('Jane Smith');
    expect(redactJobDescriptionPii(privateDescription)).not.toContain('jane.smith@example.com');
  });

  it('fails closed when no fact has a verifiable evidence fragment', async () => {
    const invalidExtraction = {
      claims: [{
        category: 'skill',
        text: 'Advanced C++ skill',
        evidence: 'this phrase is not present in the source',
      }],
      unknown_fields: [],
    };
    const generate = vi.fn().mockResolvedValue({
      value: invalidExtraction,
      usage: { text: '{}', provider: 'groq', model: 'mock-model' },
    });
    const processor = createHeadcountDescriptionProcessor(fakeAdapter(), {
      env: APPROVED_ENV,
      generate: generate as unknown as StructuredGenerator,
    });
    const result = await processor(sampleInput());
    expect(result).toMatchObject({ status: 'failed', reason: 'no_evidence_grounded_facts' });
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('rejects summaries with unsupported numeric claims or unknown fact references', () => {
    const facts = [{
      id: 'required_qualification:0',
      category: 'required_qualification' as const,
      text: 'Experience with TypeScript',
    }];
    const unsupportedNumber = validateHeadcountSummary({
      blocks: [{
        section: 'requirements',
        text: 'Applicants must have 10 years of experience.',
        fact_refs: ['required_qualification:0'],
      }],
    }, facts, DESCRIPTION);
    expect(unsupportedNumber.ok).toBe(false);
    expect(unsupportedNumber.blocks).toHaveLength(0);

    const unknownRef = validateHeadcountSummary({
      blocks: [{
        section: 'requirements',
        text: 'Candidates need TypeScript experience.',
        fact_refs: ['missing:fact'],
      }],
    }, facts, DESCRIPTION);
    expect(unknownRef.ok).toBe(false);
  });

  it('rejects long copied phrases from the original source', () => {
    const original = 'We are looking for a highly motivated person who can work independently and communicate effectively with colleagues.';
    expect(containsCopiedPhrase(
      'We are looking for a highly motivated person who can work independently.',
      original,
    )).toBe(true);
  });

  it('returns a generic failure reason without exposing provider response details', async () => {
    const generate = vi.fn().mockRejectedValue(new Error('provider echoed source text: ' + DESCRIPTION));
    const processor = createHeadcountDescriptionProcessor(fakeAdapter(), {
      env: APPROVED_ENV,
      generate: generate as unknown as StructuredGenerator,
    });
    const result = await processor(sampleInput());
    expect(result).toMatchObject({ status: 'failed', reason: 'description_intelligence_failed' });
    expect(JSON.stringify(result)).not.toContain(DESCRIPTION);
  });
});
