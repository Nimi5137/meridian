import type { z } from 'zod';
import { careerEntryProposalSchema } from './schemas';

export type CareerEntryProposal = z.infer<typeof careerEntryProposalSchema>;

function normalizeEvidenceText(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\u00ad\u200b\uFEFF]/gu, '')
    .toLocaleLowerCase('en-US')
    // Treat typographic dashes and punctuation differences as separators.
    // The ordered word sequence still has to match exactly.
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

/**
 * Keep only structured career entries whose quoted excerpt is present in the
 * isolated parser output. This is a conservative evidence-integrity check:
 * uncertain matches are omitted rather than accepted as document evidence.
 */
export function partitionSupportedCareerEntries(
  entries: CareerEntryProposal[],
  sourceText: string,
): { supported: CareerEntryProposal[]; unsupported: CareerEntryProposal[] } {
  const source = normalizeEvidenceText(sourceText);
  const supported: CareerEntryProposal[] = [];
  const unsupported: CareerEntryProposal[] = [];

  for (const entry of entries) {
    const excerpt = normalizeEvidenceText(entry.evidence_excerpt);
    if (excerpt.length >= 12 && source.includes(excerpt)) {
      supported.push(entry);
    } else {
      unsupported.push(entry);
    }
  }

  return { supported, unsupported };
}
