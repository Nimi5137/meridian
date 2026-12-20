import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { toStructuredJsonSchema } from '../src/lib/ai/service';
import { partitionSupportedCareerEntries } from '../src/lib/cv/evidence';
import {
  careerEntryProposalSchema,
  extractionProviderSchema,
  extractionSchema,
  normalizeCareerEntryKind,
  storedExtractionSchema,
} from '../src/lib/cv/schemas';

const supportedEntry = {
  kind: 'experience' as const,
  title: 'Software Engineer',
  organization: 'Example Ltd',
  start_date: '2021-01-01',
  start_date_precision: 'day' as const,
  end_date: '',
  end_date_precision: 'unknown' as const,
  description: 'Built internal tools.',
  evidence_excerpt: 'Software Engineer at Example Ltd',
};

describe('structured CV career entry extraction', () => {
  it('accepts a bounded, dated, evidence-backed career entry', () => {
    expect(careerEntryProposalSchema.safeParse(supportedEntry).success).toBe(true);
  });

  it('rejects invalid date ranges and short evidence snippets', () => {
    expect(
      careerEntryProposalSchema.safeParse({
        ...supportedEntry,
        start_date: '2024-01-01',
        end_date: '2023-12-31',
      }).success,
    ).toBe(false);

    expect(
      careerEntryProposalSchema.safeParse({
        ...supportedEntry,
        evidence_excerpt: 'Engineer',
      }).success,
    ).toBe(false);
  });

  it('rejects invalid calendar dates while allowing the empty date sentinel', () => {
    expect(
      careerEntryProposalSchema.safeParse({
        ...supportedEntry,
        start_date: '2021-02-29',
      }).success,
    ).toBe(false);

    expect(
      careerEntryProposalSchema.safeParse({
        ...supportedEntry,
        start_date: '2020-02-29',
      }).success,
    ).toBe(true);

    expect(
      careerEntryProposalSchema.safeParse({
        ...supportedEntry,
        start_date: '',
        start_date_precision: 'unknown',
      }).success,
    ).toBe(true);
  });

  it('generates one Groq-compatible string schema for optional career-entry dates', () => {
    const jsonSchema = toStructuredJsonSchema(extractionSchema);
    const topLevelProperties = jsonSchema.properties as Record<string, unknown>;
    const careerEntries = topLevelProperties.career_entries as {
      items?: { properties?: Record<string, unknown> };
    };
    const properties = careerEntries.items?.properties;
    const startDateSchema = properties?.start_date as Record<string, unknown>;
    const endDateSchema = properties?.end_date as Record<string, unknown>;

    // The provider sanitizer strips maxLength but preserves the primitive type.
    expect(startDateSchema).toEqual({ type: 'string' });
    expect(endDateSchema).toEqual({ type: 'string' });
    expect(startDateSchema).not.toHaveProperty('anyOf');
    expect(endDateSchema).not.toHaveProperty('anyOf');
  });


  it('accepts provider category aliases and normalizes them to canonical storage values', () => {
    expect(normalizeCareerEntryKind('work_experience')).toBe('experience');
    expect(normalizeCareerEntryKind('Professional Experience')).toBe('experience');
    expect(normalizeCareerEntryKind('certificate')).toBe('certification');
    expect(normalizeCareerEntryKind('volunteer-work')).toBe('volunteering');
    expect(normalizeCareerEntryKind('unknown_category')).toBeNull();

    expect(
      careerEntryProposalSchema.safeParse({
        ...supportedEntry,
        kind: normalizeCareerEntryKind('work_experience'),
      }).success,
    ).toBe(true);
    expect(
      careerEntryProposalSchema.safeParse({
        ...supportedEntry,
        kind: 'unknown_category',
      }).success,
    ).toBe(false);
  });

  it('uses a bounded string for provider category output while keeping canonical storage strict', () => {
    const jsonSchema = toStructuredJsonSchema(extractionProviderSchema);
    const properties = jsonSchema.properties as Record<string, unknown>;
    const careerEntries = properties.career_entries as {
      items?: { properties?: Record<string, unknown> };
    };
    const kindSchema = careerEntries.items?.properties?.kind as Record<string, unknown>;

    expect(kindSchema).toEqual({ type: 'string' });
    expect(kindSchema).not.toHaveProperty('enum');
    expect(extractionSchema.safeParse({
      full_name: '',
      headline: '',
      location: '',
      summary: '',
      skills: '',
      career_entries: [{ ...supportedEntry, kind: 'work_experience' }],
    }).success).toBe(false);
  });

  it('keeps only excerpts found in the parsed source text', () => {
    const invented = {
      ...supportedEntry,
      title: 'Director of Engineering',
      evidence_excerpt: 'Director of Engineering at Imaginary Company',
    };

    const result = partitionSupportedCareerEntries(
      [supportedEntry, invented],
      'Candidate\nSoftware Engineer\nat Example Ltd\nBuilt internal tools.',
    );

    expect(result.supported).toEqual([supportedEntry]);
    expect(result.unsupported).toEqual([invented]);
  });

  it('normalizes whitespace and Unicode before checking an excerpt', () => {
    const result = partitionSupportedCareerEntries(
      [{ ...supportedEntry, evidence_excerpt: 'Software Engineer at Example Ltd' }],
      'Software Engineer\n at Example Ltd',
    );

    expect(result.supported).toHaveLength(1);
    expect(result.unsupported).toHaveLength(0);
  });

  it('keeps older scalar-only imports reviewable', () => {
    const legacy = storedExtractionSchema.parse({
      full_name: 'Candidate',
      headline: '',
      location: '',
      summary: '',
      skills: '',
    });

    expect(legacy.career_entries).toEqual([]);
    expect(legacy.evidence_rejected_count).toBe(0);
    expect(legacy.normalization_rejected_count).toBe(0);
  });


  it('keeps legacy pending imports reviewable without inventing date precision', () => {
    const { start_date_precision: _startPrecision, end_date_precision: _endPrecision, ...legacyEntry } = supportedEntry;
    const parsed = storedExtractionSchema.parse({
      full_name: 'John Doe',
      headline: '',
      location: 'Toronto, ON',
      summary: '',
      skills: '',
      career_entries: [legacyEntry],
    });
    expect(parsed.career_entries[0].start_date_precision).toBe('unknown');
    expect(parsed.career_entries[0].end_date_precision).toBe('unknown');
  });

  it('rejects more than the supported number of career entries', () => {
    const result = storedExtractionSchema.safeParse({
      full_name: '',
      headline: '',
      location: '',
      summary: '',
      skills: '',
      career_entries: Array.from({ length: 51 }, (_, index) => ({
        ...supportedEntry,
        title: 'Entry ' + index,
      })),
    });

    expect(result.success).toBe(false);
  });
});
