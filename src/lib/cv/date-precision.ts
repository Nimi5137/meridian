export const CAREER_DATE_PRECISIONS = ['unknown', 'day', 'month', 'year'] as const;
export type CareerDatePrecision = (typeof CAREER_DATE_PRECISIONS)[number];
export type CareerEndDatePrecision = CareerDatePrecision | 'present_at_document_date';

const MONTHS = [
  ['january', 'jan'],
  ['february', 'feb'],
  ['march', 'mar'],
  ['april', 'apr'],
  ['may'],
  ['june', 'jun'],
  ['july', 'jul'],
  ['august', 'aug'],
  ['september', 'sep', 'sept'],
  ['october', 'oct'],
  ['november', 'nov'],
  ['december', 'dec'],
] as const;

function evidenceText(value: string): string {
  return value.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLocaleLowerCase('en-US');
}

function hasYearEvidence(year: number, evidence: string): boolean {
  return new RegExp('(?:^|\\D)' + year + '(?:$|\\D)').test(evidence);
}

function hasMonthYearEvidence(year: number, month: number, evidence: string): boolean {
  const aliases = MONTHS[month - 1].join('|');
  const namedMonthBeforeYear = new RegExp('\\b(?:' + aliases + ')\\.?\\s*,?\\s+' + year + '\\b', 'i');
  const namedMonthAfterYear = new RegExp('\\b' + year + '\\s+(?:' + aliases + ')\\.?\\b', 'i');
  const numericYearMonth = new RegExp('\\b' + year + '[-/.]' + String(month).padStart(2, '0') + '\\b');
  const numericMonthYear = new RegExp('\\b' + String(month).padStart(2, '0') + '[-/.]' + year + '\\b');
  const sharedMonthYears = new RegExp('\\b(?:' + aliases + ')\\.?\\s+(\\d{4}(?:\\s*,\\s*\\d{4})+)\\b', 'i');
  const sharedYears: string[] = sharedMonthYears.exec(evidence)?.[1]?.match(/\d{4}/g) ?? [];
  return namedMonthBeforeYear.test(evidence) || namedMonthAfterYear.test(evidence) ||
    numericYearMonth.test(evidence) || numericMonthYear.test(evidence) ||
    sharedYears.includes(String(year));
}

function hasDayEvidence(year: number, month: number, day: number, evidence: string): boolean {
  const aliases = MONTHS[month - 1].join('|');
  const namedBeforeYear = new RegExp(
    '\\b(?:' + aliases + ')\\.?\\s+' + day + '(?:st|nd|rd|th)?[,]?\\s+' + year + '\\b',
    'i',
  );
  const namedAfterYear = new RegExp(
    '\\b' + day + '(?:st|nd|rd|th)?\\s+(?:' + aliases + ')\\.?[,]?\\s+' + year + '\\b',
    'i',
  );
  const iso = new RegExp('\\b' + year + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0') + '\\b');
  const monthDayYear = new RegExp(
    '\\b0?' + month + '[-/.]0?' + day + '[-/.]' + year + '\\b|\\b0?' + day + '[-/.]0?' + month + '[-/.]' + year + '\\b',
  );
  return namedBeforeYear.test(evidence) || namedAfterYear.test(evidence) ||
    iso.test(evidence) || monthDayYear.test(evidence);
}

function parseDateParts(value: string): { year: number; month: number; day: number; representedPrecision: CareerDatePrecision } | null {
  const raw = value.trim();
  let match = /^(\d{4})$/.exec(raw);
  if (match) return { year: Number(match[1]), month: 1, day: 1, representedPrecision: 'year' };
  match = /^(\d{4})-(\d{2})$/.exec(raw);
  if (match) {
    const year = Number(match[1]), month = Number(match[2]);
    return month >= 1 && month <= 12
      ? { year, month, day: 1, representedPrecision: 'month' }
      : null;
  }
  match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return { year, month, day, representedPrecision: 'day' };
}

const PRECISION_RANK: Record<CareerDatePrecision, number> = {
  unknown: 0,
  year: 1,
  month: 2,
  day: 3,
};

function isoForPrecision(year: number, month: number, day: number, precision: CareerDatePrecision): string {
  if (precision === 'year') return year + '-01-01';
  if (precision === 'month') return year + '-' + String(month).padStart(2, '0') + '-01';
  if (precision === 'day') return year + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
  return '';
}

/**
 * Normalize a provider date to a storage-safe ISO sentinel while recording
 * only the precision actually supported by the quoted CV evidence.
 */
export function normalizeExtractedDate(
  value: string,
  requestedPrecision: CareerEndDatePrecision,
  excerpt: string,
  allowPresent = false,
): { value: string; precision: CareerEndDatePrecision } {
  const raw = value.trim().toLowerCase();
  const evidence = evidenceText(excerpt);

  if (allowPresent && (/^(present|current|currently|ongoing|to date|until now)$/i.test(raw) || requestedPrecision === 'present_at_document_date')) {
    const presentEvidence = /\b(present|currently|current|ongoing|to date|until now)\b/i.test(evidence);
    return presentEvidence
      ? { value: '', precision: 'present_at_document_date' }
      : { value: '', precision: 'unknown' };
  }

  if (!raw) return { value: '', precision: 'unknown' };
  const parts = parseDateParts(raw);
  if (!parts) return { value: '', precision: 'unknown' };

  const monthSupported = hasMonthYearEvidence(parts.year, parts.month, evidence);
  const yearSupported = hasYearEvidence(parts.year, evidence);
  if (!yearSupported) return { value: '', precision: 'unknown' };

  const requested = requestedPrecision === 'present_at_document_date' ? 'unknown' : requestedPrecision;
  const requestedRank = requested === 'unknown' ? PRECISION_RANK[parts.representedPrecision] : PRECISION_RANK[requested];
  const evidencePrecision: CareerDatePrecision = parts.representedPrecision === 'day' &&
    hasDayEvidence(parts.year, parts.month, parts.day, evidence)
    ? 'day'
    : monthSupported
      ? 'month'
      : 'year';
  const finalRank = Math.min(requestedRank, PRECISION_RANK[evidencePrecision]);
  const precision = (Object.keys(PRECISION_RANK) as CareerDatePrecision[])
    .find((candidate) => PRECISION_RANK[candidate] === finalRank) ?? 'unknown';

  if (precision === 'unknown') return { value: '', precision: 'unknown' };
  return {
    value: isoForPrecision(parts.year, parts.month, parts.day, precision),
    precision,
  };
}

export function formatCareerDate(
  value: string | null | undefined,
  precision: CareerEndDatePrecision | null | undefined,
  locale = 'en',
): string {
  if (precision === 'present_at_document_date') return 'Present (as stated on CV)';
  if (!value) return '';
  if (!precision || precision === 'unknown') return 'Date found; precision unknown';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return '';
  const year = Number(match[1]);
  if (precision === 'year') return String(year);
  if (precision === 'month') {
    const date = new Date(Date.UTC(year, Number(match[2]) - 1, 1));
    return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
  }
  const date = new Date(Date.UTC(year, Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(date);
}
