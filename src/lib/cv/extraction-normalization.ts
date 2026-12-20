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

function normalizedText(value: string): string {
  return value.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLocaleLowerCase('en-US');
}

function nearbySectionHeading(title: string, evidenceExcerpt: string, sourceText: string): string {
  const lines = sourceText.split(/\r?\n/u);
  const titleNeedle = normalizedText(title).slice(0, 40);
  const excerptNeedle = normalizedText(evidenceExcerpt).slice(0, 40);
  const itemIndex = lines.findIndex((line) => {
    const candidate = normalizedText(line);
    return (titleNeedle.length >= 12 && candidate.includes(titleNeedle)) ||
      (excerptNeedle.length >= 12 && candidate.includes(excerptNeedle));
  });
  if (itemIndex < 0) return '';

  for (let index = itemIndex - 1; index >= 0 && itemIndex - index <= 14; index -= 1) {
    const candidate = lines[index].trim();
    if (!candidate || candidate.length > 100) continue;
    const letters = candidate.replace(/[^A-Za-z]/g, '');
    if (letters.length >= 5 && candidate === candidate.toUpperCase()) {
      return candidate.toLocaleLowerCase('en-US');
    }
  }
  return '';
}

/** Use section headings and item context to correct frequent category mistakes. */
function inferCareerEntryKind(entry: CareerEntryProvider, sourceText: string): ReturnType<typeof normalizeCareerEntryKind> {
  const initial = normalizeCareerEntryKind(entry.kind);
  if (!initial) return null;
  const heading = nearbySectionHeading(entry.title, entry.evidence_excerpt, sourceText);
  const title = normalizedText(entry.title);
  const organization = normalizedText(entry.organization);
  const context = normalizedText([entry.title, entry.organization, entry.evidence_excerpt].join(' '));

  if (/membership|professional affiliation|affiliations/.test(heading)) return 'membership';
  if (/papers presented|conference presentations|presentations/.test(heading)) return 'presentation';

  if (
    /student affiliate|professional member|membership/.test(title) &&
    /association|society|professional body|institute|council/.test(organization)
  ) return 'membership';

  if (
    (initial === 'publication' || initial === 'experience') &&
    /conference|symposium/.test(context) &&
    /presented|presentation|paper/.test(context)
  ) return 'presentation';

  return initial;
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
 * Date precision is checked against the quoted source, category aliases and
 * section context are normalized, and bullet details are retained when the
 * model omitted a description even though its supporting quotation contains
 * bullet points.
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
    const kind = inferCareerEntryKind(entry, sourceText);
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
