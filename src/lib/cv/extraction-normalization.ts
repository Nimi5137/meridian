import {
  careerEntryProposalSchema,
  careerEntryProviderSchema,
  normalizeCareerEntryKind,
  type CareerEntryProvider,
  type CareerEntryProposal,
} from './schemas';
import { normalizeExtractedDate } from './date-precision';
import { partitionSupportedCareerEntries } from './evidence';

function bulletDescription(evidenceExcerpt: string): string {
  const lines = evidenceExcerpt.split(/\r?\n/u);
  const bullets = lines.flatMap((line) => {
    const match = /^\s*[•●▪◦*-]\s*(.+?)\s*$/u.exec(line);
    if (!match) return [];
    const value = match[1].replace(/\s+/gu, ' ').trim();
    return value ? [value] : [];
  });
  return [...new Set(bullets)].join(' ');
}

function mergeDuplicateEntries(entries: CareerEntryProposal[]): CareerEntryProposal[] {
  const byKey = new Map<string, CareerEntryProposal>();
  for (const entry of entries) {
    const key = [entry.kind, entry.title, entry.organization]
      .map((part) => part.trim().toLocaleLowerCase('en-US'))
      .join('::');
    const previous = byKey.get(key);
    if (!previous) {
      byKey.set(key, entry);
      continue;
    }

    const descriptions = [...new Set([previous.description, entry.description].filter(Boolean))];
    const excerpts = [previous.evidence_excerpt, entry.evidence_excerpt].sort((a, b) => b.length - a.length);
    const datedEntries = [previous, entry].filter((candidate) => candidate.start_date);
    datedEntries.sort((a, b) => a.start_date.localeCompare(b.start_date));
    const earliest = datedEntries[0];

    byKey.set(key, {
      ...previous,
      start_date: earliest?.start_date ?? '',
      start_date_precision: earliest?.start_date_precision ?? 'unknown',
      end_date: '',
      end_date_precision: 'unknown',
      description: descriptions.join(' ').slice(0, 6000),
      evidence_excerpt: excerpts[0],
    });
  }
  return [...byKey.values()];
}

export interface NormalizedCareerEntries {
  entries: CareerEntryProposal[];
  rejectedCount: number;
  evidenceRejectedCount: number;
}

/**
 * Convert loosely generated provider output into the canonical stored model.
 * Date precision is checked against the quoted source, category aliases are
 * normalized, and bullet details are retained when the model omitted a
 * description even though its supporting quotation contains bullets.
 */
export function normalizeExtractedCareerEntries(
  rawEntries: CareerEntryProvider[],
  sourceText: string,
): NormalizedCareerEntries {
  const accepted: CareerEntryProposal[] = [];
  let rejectedCount = 0;

  for (const raw of rawEntries) {
    const providerEntry = careerEntryProviderSchema.safeParse(raw);
    if (!providerEntry.success) {
      rejectedCount += 1;
      continue;
    }

    const entry = providerEntry.data;
    const kind = normalizeCareerEntryKind(entry.kind);
    if (!kind) {
      rejectedCount += 1;
      continue;
    }

    const start = normalizeExtractedDate(
      entry.start_date,
      entry.start_date_precision,
      entry.evidence_excerpt,
    );
    const end = normalizeExtractedDate(
      entry.end_date,
      entry.end_date_precision,
      entry.evidence_excerpt,
      true,
    );
    const description = entry.description.trim() || bulletDescription(entry.evidence_excerpt);
    const canonical = careerEntryProposalSchema.safeParse({
      ...entry,
      kind,
      start_date: start.value,
      start_date_precision: start.precision,
      end_date: end.value,
      end_date_precision: end.precision,
      description,
    });

    if (canonical.success) accepted.push(canonical.data);
    else rejectedCount += 1;
  }

  const deduplicated = mergeDuplicateEntries(accepted);
  const evidence = partitionSupportedCareerEntries(deduplicated, sourceText);
  return {
    entries: evidence.supported,
    rejectedCount,
    evidenceRejectedCount: evidence.unsupported.length,
  };
}
