import {
  careerEntryProposalSchema,
  careerEntryProviderSchema,
  normalizeCareerEntryKind,
  type CareerEntryProvider,
  type CareerEntryProposal,
} from './schemas';
import { normalizeExtractedDate } from './date-precision';
import { partitionSupportedCareerEntries } from './evidence';

function bulletDescription(
  evidenceExcerpt: string,
  entryTitle: string,
  kind: ReturnType<typeof normalizeCareerEntryKind>,
): { found: boolean; text: string } {
  // PDF text extraction can place several visual bullet points on one line.
  // Split on bullet glyphs anywhere, while treating hyphen/asterisk bullets
  // as bullets only at the beginning of a parsed line.
  const markers = /(?:^|\n)[\t ]*[-*][\t ]+|(?:^|\s)[•●▪◦][\t ]*/gu;
  const starts = [...evidenceExcerpt.matchAll(markers)].map((match) => ({
    start: match.index! + match[0].length,
    markerStart: match.index!,
  }));
  const bullets = starts.map((marker, index) => {
    const end = starts[index + 1]?.markerStart ?? evidenceExcerpt.length;
    return evidenceExcerpt.slice(marker.start, end).replace(/\s+/gu, ' ').trim();
  }).filter(Boolean);

  if (starts.length === 0) return { found: false, text: '' };

  const normalize = (value: string) =>
    value.normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/gu, ' ').trim().toLocaleLowerCase('en-US');
  const title = normalize(entryTitle.replace(/^(?:honou?rs?\s+)?thesis\s*[:—-]\s*/iu, ''));

  const meaningful = [...new Set(bullets)].filter((bullet) => {
    const normalized = normalize(bullet);
    // An explicitly labelled thesis-title bullet repeats the project title; it is not a description.
    if (kind === 'project' && /^(?:honou?rs?\\s+)?thesis\\s*[:—-]/iu.test(bullet)) return false;
    // These are bibliographic/academic metadata, not project descriptions.
    if (/^(?:(?:honou?rs?\s+)?thesis\s+)?(?:supervisor|advisor|adviser|mentor|referee|reference)\b/u.test(normalized)) return false;
    if (/^(?:relevant\s+)?courses?(?:\s+completed)?\b/u.test(normalized)) return false;
    // Do not repeat a thesis/project title as its own description.
    if (kind === 'project' && title.length >= 16 && normalized === title) return false;
    return true;
  });

  return { found: true, text: meaningful.join(' ') };
}

function sourceBackedDescription(
  evidenceExcerpt: string,
  proposedDescription: string,
  entryTitle: string,
  kind: ReturnType<typeof normalizeCareerEntryKind>,
): string {
  const bullets = bulletDescription(evidenceExcerpt, entryTitle, kind);
  // If the quote has bullets but all are metadata or title repetition, keep
  // the description empty instead of falling back to a model summary.
  if (bullets.found) return bullets.text;

  const description = proposedDescription.trim();
  if (!description) return '';

  const normalize = (value: string) =>
    value.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLocaleLowerCase('en-US');
  const excerpt = normalize(evidenceExcerpt);
  const proposed = normalize(description);

  // With no quoted bullets, only retain a description that is itself present
  // in the quote. Do not infer award criteria or completion status from titles.
  return proposed.length >= 12 && excerpt.includes(proposed) ? description : '';
}

export function normalizeExtractedLocation(value: string): string {
  let location = value.normalize('NFKC').replace(/\s+/gu, ' ').trim();
  // Keep profile location at city/region/country granularity. Postal codes and
  // street addresses are unnecessary for career matching and overly precise.
  location = location
    .replace(/\b[A-Z]\d[A-Z][ -]?\d[A-Z]\d\b/giu, ' ')
    .replace(/\b\d{5}(?:-\d{4})?\b/gu, ' ')
    .replace(/^\s*\d{1,6}\s+[\p{L}\p{N}.'#/-]+(?:\s+[\p{L}\p{N}.'#/-]+){0,5}\s+(?:street|st|avenue|ave|road|rd|drive|dr|boulevard|blvd|lane|ln|court|ct|crescent|cres|terrace|ter|trail|trl|highway|hwy)\.?\s*,?\s*/iu, '');
  return location.replace(/\s+/gu, ' ').replace(/^[,\s]+|[,\s]+$/gu, '').trim();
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
  if (/\b(thesis|capstone|dissertation)\b/.test(title) && initial !== 'presentation') return 'project';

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

function deduplicateIdenticalEntries(entries: CareerEntryProposal[]): CareerEntryProposal[] {
  const seen = new Set<string>();
  return entries.filter((entry) => {
    const key = [
      entry.kind,
      entry.title,
      entry.organization,
      entry.start_date,
      entry.end_date,
    ].map((part) => part.trim().toLocaleLowerCase('en-US')).join('::');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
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
    // Prefer exact CV bullet text whenever the quote contains bullets. When
    // it does not, retain provider wording only if it is literally present in
    // the source excerpt; unsupported paraphrases are not persisted.
    const description = sourceBackedDescription(entry.evidence_excerpt, entry.description, entry.title, kind);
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

  const deduplicated = deduplicateIdenticalEntries(accepted);
  const evidence = partitionSupportedCareerEntries(deduplicated, sourceText);
  return {
    entries: evidence.supported,
    rejectedCount,
    evidenceRejectedCount: evidence.unsupported.length,
  };
}
