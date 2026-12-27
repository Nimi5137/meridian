import { describe, expect, it } from 'vitest';
import {
  assertAiEnrichmentAllowed,
  isAiEnrichmentAllowed,
  partitionForAiEnrichment,
} from '../src/lib/jobs/ai-policy';
import { BlockedSourceError } from '../src/lib/jobs/blocked-source';

describe('source-specific AI enrichment permissions', () => {
  it('keeps NAV excluded even when another provider has an AI approval flag', () => {
    expect(isAiEnrichmentAllowed('nav', {
      CORESIGNAL_AI_PROCESSING_APPROVED: 'true',
    })).toBe(false);
  });

  it('requires a separate Coresignal AI-processing approval in addition to its online-use gate', () => {
    expect(isAiEnrichmentAllowed('coresignal', {
      CORESIGNAL_COMMERCIAL_REUSE_APPROVED: 'true',
      CORESIGNAL_TERMS_ACCEPTED: 'true',
    })).toBe(false);

    expect(isAiEnrichmentAllowed('coresignal', {
      CORESIGNAL_AI_PROCESSING_APPROVED: 'false',
    })).toBe(false);

    expect(isAiEnrichmentAllowed('coresignal', {
      CORESIGNAL_AI_PROCESSING_APPROVED: 'true',
    })).toBe(true);
  });

  it('fails closed at the enrichment boundary when Coresignal AI permission is absent', () => {
    expect(() => assertAiEnrichmentAllowed('coresignal', {})).toThrow(BlockedSourceError);
    expect(() => assertAiEnrichmentAllowed('coresignal', {
      CORESIGNAL_AI_PROCESSING_APPROVED: 'true',
    })).not.toThrow();
  });

  it('partitions Coresignal records out of AI enrichment until the separate flag is present', () => {
    const records = [
      { source_id: 'coresignal', id: 'cs-1' },
      { source_id: 'jobtech', id: 'jt-1' },
      { source_id: 'nav', id: 'nav-1' },
    ];

    expect(partitionForAiEnrichment(records)).toEqual({
      allowed: [{ source_id: 'jobtech', id: 'jt-1' }],
      blocked: [
        { source_id: 'coresignal', id: 'cs-1' },
        { source_id: 'nav', id: 'nav-1' },
      ],
    });
  });
});
