/**
 * Meridian professional profile data model.
 *
 * A single, validated shape for the comprehensive professional profile used by
 * the eligibility engine, the matching engine and the UI. Structured fields
 * (languages, licenses, employment history) carry their own provenance so the
 * engine can distinguish verified information from AI-extracted suggestions.
 *
 * This module is deliberately free of database and React dependencies so it can
 * be unit-tested in isolation.
 */

// =============================================================================
// Types
// =============================================================================

/** A language with a CEFR proficiency level (A1–C2). */
export interface ProfileLanguage {
  language: string;
  /** CEFR level: A1, A2, B1, B2, C1, C2 (case-insensitive on input). */
  level: string;
  /** True when the user manually confirmed this language/level. */
  verified?: boolean;
}

/** A professional license or certification with an optional expiry date. */
export interface ProfileLicense {
  name: string;
  /** ISO date string (YYYY-MM-DD) when known. */
  expires_at?: string | null;
  /** True when the user manually confirmed this license. */
  verified?: boolean;
}

/** A single employment/education entry with dates. */
export interface ProfileEntry {
  kind: 'experience' | 'education' | 'certification' | 'license' | 'volunteering' | 'project' | 'award' | 'publication' | 'presentation' | 'membership';
  title: string;
  organization: string;
  start_date?: string | null;
  end_date?: string | null;
  /** Precision retained from the source CV; sentinels must not be shown as exact days. */
  start_date_precision?: 'unknown' | 'day' | 'month' | 'year';
  end_date_precision?: 'unknown' | 'day' | 'month' | 'year' | 'present_at_document_date';
  description?: string;
  /** True when the user manually confirmed this entry. */
  verified?: boolean;
}

/** Work authorization: countries/regions the candidate may work in. */
export interface WorkAuthorization {
  /** Raw authorization text as provided by the user (e.g. "EU citizen", "Work visa required"). */
  text: string;
  /** Specific country/region codes the candidate is authorized for, if listed. */
  countries: string[];
  verified?: boolean;
}

/** Employment preferences. */
export interface EmploymentPreferences {
  /** Remote, hybrid, onsite — free text or comma-separated list. */
  workplace_type: string;
  /** Employment type: full-time, part-time, contract, etc. */
  employment_type: string;
  /** Preferred countries/locations. */
  preferred_countries: string[];
  /** Willing to relocate. */
  relocation: boolean;
}

/** The comprehensive professional profile. */
export interface CandidateProfile {
  full_name: string;
  headline: string;
  location: string;
  summary: string;
  skills: string;
  desired_roles: string;
  work_preferences: string;
  /** Structured professional profile sections. */
  education: ProfileEntry[];
  experience: ProfileEntry[];
  certifications: ProfileLicense[];
  licenses: ProfileLicense[];
  languages: ProfileLanguage[];
  work_authorization: WorkAuthorization | null;
  employment_preferences: EmploymentPreferences;
  salary_expectations: string;
  career_goals: string;
  additional_qualifications: string;
  /** Provenance per top-level field: 'manual' | 'cv_import' | 'unknown'. */
  sources?: Record<string, string>;
}

// =============================================================================
// CEFR language framework
// =============================================================================

/** CEFR levels ordered from lowest to highest. */
export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export type CefrLevel = (typeof CEFR_LEVELS)[number];

const CEFR_INDEX: Record<string, number> = {
  a1: 0, a2: 1, b1: 2, b2: 3, c1: 4, c2: 5,
};

/** Normalize a level string to a canonical CEFR level, or null if invalid. */
export function normalizeCefrLevel(level: string): CefrLevel | null {
  const key = level.trim().toLowerCase();
  return CEFR_INDEX[key] !== undefined ? (CEFR_LEVELS[CEFR_INDEX[key]] as CefrLevel) : null;
}

/** Numeric rank of a CEFR level (0–5); null for invalid levels. */
export function cefrRank(level: string): number | null {
  const idx = CEFR_INDEX[level.trim().toLowerCase()];
  return idx === undefined ? null : idx;
}

/**
 * Does the candidate's held level meet a required level? A requirement of
 * "at least B2" is satisfied by B2 or higher. Unknown levels never satisfy.
 */
export function languageMeetsRequirement(held: string, required: string): boolean {
  const h = cefrRank(held);
  const r = cefrRank(required);
  if (h === null || r === null) return false;
  return h >= r;
}

/**
 * Compare a candidate's languages against a required language + level.
 * Returns the best matching language's level, or null when the language is
 * absent or the level is insufficient.
 */
export function bestLanguageLevel(
  languages: ProfileLanguage[],
  language: string,
  requiredLevel: string,
): CefrLevel | null {
  const want = language.trim().toLowerCase();
  const best = languages
    .filter((l) => l.language.trim().toLowerCase() === want)
    .map((l) => normalizeCefrLevel(l.level))
    .filter((l): l is CefrLevel => l !== null)
    .sort((a, b) => cefrRank(b)! - cefrRank(a)!)[0];
  if (!best) return null;
  return languageMeetsRequirement(best, requiredLevel) ? best : null;
}

// =============================================================================
// Date helpers
// =============================================================================

/** Parse an ISO date (YYYY-MM-DD or full ISO) to a Date, or null if invalid. */
export function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Whole months between two dates (can be negative). */
export function monthsBetween(start: Date, end: Date): number {
  return (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth());
}

export interface DateRange {
  start: Date;
  end: Date;
}

/**
 * Total unique months of experience across entries, merging overlapping date
 * ranges so overlapping employment is never double-counted. Entries without
 * dates are ignored (they cannot contribute a duration).
 */
export function uniqueExperienceMonths(
  entries: ProfileEntry[],
  now: Date = new Date(),
): number {
  const ranges: DateRange[] = [];
  for (const entry of entries) {
    // Year-only dates cannot support a precise month count. A CV's
    // "Present" only describes the document date, not the current date.
    if (
      entry.start_date_precision === 'year' ||
      entry.start_date_precision === 'unknown' ||
      entry.end_date_precision === 'year' ||
      entry.end_date_precision === 'unknown' ||
      entry.end_date_precision === 'present_at_document_date'
    ) continue;
    const start = parseDate(entry.start_date);
    if (!start) continue;
    const endRaw = parseDate(entry.end_date);
    const end = endRaw && endRaw < start ? start : endRaw ?? now;
    ranges.push({ start, end });
  }
  if (ranges.length === 0) return 0;
  ranges.sort((a, b) => a.start.getTime() - b.start.getTime());
  const merged: DateRange[] = [ranges[0]];
  for (let i = 1; i < ranges.length; i++) {
    const last = merged[merged.length - 1];
    if (ranges[i].start <= last.end) {
      if (ranges[i].end > last.end) last.end = ranges[i].end;
    } else {
      merged.push(ranges[i]);
    }
  }
  return merged.reduce((total, r) => total + Math.max(0, monthsBetween(r.start, r.end)), 0);
}

/** True when a license/certification expiry date is in the past (expired). */
export function isExpired(expiresAt: string | null | undefined, now: Date = new Date()): boolean {
  const d = parseDate(expiresAt);
  if (!d) return false;
  const day = new Date(d.getTime());
  day.setHours(0, 0, 0, 0);
  const today = new Date(now.getTime());
  today.setHours(0, 0, 0, 0);
  return day.getTime() < today.getTime();
}

// =============================================================================
// Profile construction and validation
// =============================================================================

const LANGUAGE_RE = /^[A-Za-z][A-Za-z0-9\- ]*$/;

/** Validate and normalize a language entry; returns null when malformed. */
export function normalizeLanguage(input: unknown): ProfileLanguage | null {
  if (typeof input !== 'object' || input === null) return null;
  const raw = input as Record<string, unknown>;
  const language = String(raw.language ?? '').trim();
  const level = normalizeCefrLevel(String(raw.level ?? ''));
  if (!language || !LANGUAGE_RE.test(language) || !level) return null;
  return {
    language,
    level,
    verified: raw.verified === true,
  };
}

/** Validate and normalize a license entry; returns null when malformed. */
export function normalizeLicense(input: unknown): ProfileLicense | null {
  if (typeof input !== 'object' || input === null) return null;
  const raw = input as Record<string, unknown>;
  const name = String(raw.name ?? '').trim();
  if (!name) return null;
  const expires = raw.expires_at == null || raw.expires_at === '' ? null : String(raw.expires_at);
  if (expires !== null && parseDate(expires) === null) return null;
  return {
    name,
    expires_at: expires,
    verified: raw.verified === true,
  };
}

/** Validate and normalize an employment/education entry. */
export function normalizeEntry(input: unknown): ProfileEntry | null {
  if (typeof input !== 'object' || input === null) return null;
  const raw = input as Record<string, unknown>;
  const kind = String(raw.kind ?? 'experience');
  const validKinds = new Set([
    'experience', 'education', 'certification', 'license', 'volunteering', 'project',
    'award', 'publication', 'presentation', 'membership',
  ]);
  if (!validKinds.has(kind)) return null;
  const title = String(raw.title ?? '').trim();
  if (!title) return null;
  const start = raw.start_date == null || raw.start_date === '' ? null : String(raw.start_date);
  const end = raw.end_date == null || raw.end_date === '' ? null : String(raw.end_date);
  if (start !== null && parseDate(start) === null) return null;
  if (end !== null && parseDate(end) === null) return null;
  return {
    kind: kind as ProfileEntry['kind'],
    title,
    organization: String(raw.organization ?? '').trim(),
    start_date: start,
    end_date: end,
    start_date_precision: ['unknown', 'day', 'month', 'year'].includes(String(raw.start_date_precision))
      ? String(raw.start_date_precision) as ProfileEntry['start_date_precision']
      : (start ? 'unknown' : undefined),
    end_date_precision: ['unknown', 'day', 'month', 'year', 'present_at_document_date'].includes(String(raw.end_date_precision))
      ? String(raw.end_date_precision) as ProfileEntry['end_date_precision']
      : (end ? 'unknown' : undefined),
    description: raw.description == null ? undefined : String(raw.description),
    verified: raw.verified === true,
  };
}

/** Normalize a list of entries, dropping invalid items. */
export function normalizeEntries(input: unknown): ProfileEntry[] {
  if (!Array.isArray(input)) return [];
  return input.map(normalizeEntry).filter((e): e is ProfileEntry => e !== null);
}

/** Normalize the languages list, dropping invalid items. */
export function normalizeLanguages(input: unknown): ProfileLanguage[] {
  if (!Array.isArray(input)) return [];
  return input.map(normalizeLanguage).filter((l): l is ProfileLanguage => l !== null);
}

/** Normalize the licenses/certifications list, dropping invalid items. */
export function normalizeLicenses(input: unknown): ProfileLicense[] {
  if (!Array.isArray(input)) return [];
  return input.map(normalizeLicense).filter((l): l is ProfileLicense => l !== null);
}

/** Parse a comma/semicolon-separated country list into trimmed, non-empty items. */
export function parseCountryList(value: string): string[] {
  return value
    .split(/[,;|]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Default empty profile used when a user has not filled anything in. */
export function emptyProfile(): CandidateProfile {
  return {
    full_name: '',
    headline: '',
    location: '',
    summary: '',
    skills: '',
    desired_roles: '',
    work_preferences: '',
    education: [],
    experience: [],
    certifications: [],
    licenses: [],
    languages: [],
    work_authorization: null,
    employment_preferences: {
      workplace_type: '',
      employment_type: '',
      preferred_countries: [],
      relocation: false,
    },
    salary_expectations: '',
    career_goals: '',
    additional_qualifications: '',
  };
}

/**
 * Build a validated CandidateProfile from an untrusted raw record (e.g. a
 * Supabase row or form payload). Unknown fields are ignored; structured lists
 * are normalized with invalid items dropped. Text fields are coerced to
 * strings. Never throws — malformed input degrades to an empty/partial profile
 * rather than inventing data.
 */
export function profileFromRaw(raw: Record<string, unknown> | null | undefined): CandidateProfile {
  const base = emptyProfile();
  if (!raw || typeof raw !== 'object') return base;
  const text = (key: string): string => {
    const v = raw[key];
    return typeof v === 'string' ? v : '';
  };
  const workAuthRaw = raw.work_authorization;
  const workAuth: WorkAuthorization | null =
    typeof workAuthRaw === 'object' && workAuthRaw !== null
      ? {
          text: String((workAuthRaw as Record<string, unknown>).text ?? '').trim(),
          countries: parseCountryList(
            String((workAuthRaw as Record<string, unknown>).countries ?? ''),
          ),
          verified: (workAuthRaw as Record<string, unknown>).verified === true,
        }
      : null;
  const empRaw = raw.employment_preferences;
  const emp: EmploymentPreferences =
    typeof empRaw === 'object' && empRaw !== null
      ? {
          workplace_type: String((empRaw as Record<string, unknown>).workplace_type ?? '').trim(),
          employment_type: String((empRaw as Record<string, unknown>).employment_type ?? '').trim(),
          preferred_countries: parseCountryList(
            String((empRaw as Record<string, unknown>).preferred_countries ?? ''),
          ),
          relocation: (empRaw as Record<string, unknown>).relocation === true,
        }
      : base.employment_preferences;
  return {
    ...base,
    full_name: text('full_name'),
    headline: text('headline'),
    location: text('location'),
    summary: text('summary'),
    skills: text('skills'),
    desired_roles: text('desired_roles'),
    work_preferences: text('work_preferences'),
    education: normalizeEntries(raw.education),
    experience: normalizeEntries(raw.experience),
    certifications: normalizeLicenses(raw.certifications),
    licenses: normalizeLicenses(raw.licenses),
    languages: normalizeLanguages(raw.languages),
    work_authorization: workAuth,
    employment_preferences: emp,
    salary_expectations: text('salary_expectations'),
    career_goals: text('career_goals'),
    additional_qualifications: text('additional_qualifications'),
    sources:
      typeof raw.sources === 'object' && raw.sources !== null
        ? (raw.sources as Record<string, string>)
        : undefined,
  };
}
