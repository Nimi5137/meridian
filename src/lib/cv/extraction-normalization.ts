import type { z } from 'zod';
import {
  careerEntryProposalSchema,
  careerEntryProviderSchema,
  normalizeCareerEntryKind,
  type CareerEntryProvider,
} from './schemas';
import { normalizeExtractedDate } from './date-precision';
import type { CareerEntryProposal } from './schemas';

function bulletDescription(evidenceExcerpt: string): string {
  const lines = evidenceExcerpt.split(/\\r?\\n/u);
  const bullets = lines.flatMap((line) => {
    const match = /^\\s*[•●▪◦*-]\\s*(.+?)\\s*$/u.exec(line);
    if (!match) return [];
    const value = match[1].replace(/\\s+/gu, ' ').trim();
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
    const excerpts = [previous.evidence_excerpt, entry.evidence_excerpt]
      .sort((a, b) => b.length - a.length);
    const earlierDate = [previous.start_date, entry.start_date].filter(Boolean).sort()[0] ?? '';
    const earlierPrecision = earlierDate
      ? (previous.start_date === earlierDate ? previous.start_date_precision : entry.start_date_precision)
      : 'unknown';
    byKey.set(key, {
      ...previous,
      start_date: earlierDate,
      start_date_precision: earlierPrecision,
      // Repeated awards/memberships are represented as one entry; all dates
      // and the repeated-event context are retained in the combined details.
      end_date: '',
      end_date_precision: 'unknown',
      description: descriptions.join(' ').slice(0, 6000),
      evidence_excerpt: excerpts[0],
    });
  }
  return [...byKey.values()];
}

export function normalizeExtractedCareerEntries(
  rawEntries: CareerEntryProvider[],
  sourceText: string,
): { entries: CareerEntryProposal[]; rejected: CareerEntryProvider[] } {
  const accepted: CareerEntryProposal[] = [];
  const rejected: CareerEntryProvider[] = [];

  for (const raw of rawEntries) {
    const providerEntry = careerEntryProviderSchema.safeParse(raw);
    if (!providerEntry.success) {
      rejected.push(raw);
      continue;
    }

    const entry = providerEntry.data;
    const kind = normalizeCareerEntryKind(entry.kind);
    if (!kind) {
      rejected.push(raw);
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
    else rejected.push(raw);
  }

  return { entries: mergeDuplicateEntries(accepted), rejected };
}
