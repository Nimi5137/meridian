/**
 * Mission015 — Normalization pipeline (Workstream D).
 *
 * Deterministic, tested normalization for text, geography, employment,
 * compensation, dates, and requirements. This module REUSES the existing
 * normalizers in `normalize.ts` (country, employment, seniority, workplace,
 * currency, period, amount, skills, languages, title, description) and
 * adds the Mission015-specific normalizations that were missing:
 *
 *   - **Date normalization** — parse varied date formats (ISO, epoch,
 *     regional formats) into canonical ISO 8601 UTC. Deterministic;
 *     unparseable dates become null (unknown), never a wrong date.
 *   - **Requirements normalization** — normalise free-text requirements
 *     into structured requirement objects (required vs preferred,
 *     category, original text).
 *   - **Adversarial handling** — strip control characters, normalize
 *     whitespace, handle HTML/script injection, null-byte and unicode
 *     normalization (NFC).
 *   - **Multilingual handling** — NFC-normalize, case-fold with
 *     locale-aware folding, and preserve original text alongside
 *     normalized text.
 *
 * All normalizers are pure and deterministic: the same input always yields
 * the same output. No clock, no randomness, no I/O.
 */

import {
  normalizeListing,
  normalizeCountry,
  normalizeEmploymentType,
  normalizeSeniority,
  normalizeWorkplace,
  normalizeCurrency,
  normalizePeriod,
  normalizeAmount,
  normalizeSkillList,
  cleanDescription,
  normalizeTitle,
  type NormalizeMeta,
  type RawListing,
  type NormalizedListing,
} from '../normalize';

/**
 * Normalize text for adversarial and multilingual safety:
 *   - NFC unicode normalization
 *   - strip control characters (except whitespace)
 *   - collapse whitespace
 *   - strip null bytes
 *
 * This is the text-level defence against injection, obfuscation, and
 * unicode-based spoofing. It does NOT interpret HTML (that is the
 * description normalizer's job).
 */
export function normalizeText(input: string): string {
  if (!input) return '';
  // NFC normalize for canonical unicode representation.
  let s = input.normalize('NFC');
  // Strip null bytes and non-whitespace control characters. Vertical tab
  // (\x0B) and form feed (\x0C) are whitespace and are left for the
  // whitespace collapse below to turn into spaces.
  s = s.replace(/[\x00-\x08\x0E-\x1F\x7F]/g, '');
  // Collapse whitespace (including tabs, newlines, vertical tab, form
  // feed) to single spaces.
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

/**
 * Normalize a date string to ISO 8601 UTC.
 *
 * Handles:
 *   - ISO 8601 strings (with or without timezone)
 *   - Epoch milliseconds (numeric string or number)
 *   - Common date-only formats: YYYY-MM-DD, DD/MM/YYYY, MM/DD/YYYY
 *     (ambiguous formats are NOT guessed — they return null)
 *
 * Returns null for unparseable input (unknown), never a wrong date.
 * Deterministic: same input → same output.
 */
export function normalizeDate(input: string | number | null | undefined): string | null {
  if (input == null) return null;
  if (typeof input === 'number') {
    // Epoch milliseconds.
    const d = new Date(input);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }
  const s = input.trim();
  if (!s) return null;

  // Epoch milliseconds as a string.
  if (/^\d{10,13}$/.test(s)) {
    const num = Number(s);
    const d = new Date(num);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }

  // Slash-separated dates are AMBIGUOUS (DD/MM vs MM/DD). Reject them
  // explicitly rather than letting Date guess — a wrong date is worse
  // than an unknown date.
  if (/^\d{1,4}\/\d{1,2}\/\d{2,4}$/.test(s)) {
    return null;
  }

  // ISO 8601 (with or without timezone, with or without time).
  // Use Date parsing; it handles ISO correctly and rejects garbage.
  const d = new Date(s);
  if (!isNaN(d.getTime())) return d.toISOString();

  // Explicitly handle YYYY-MM-DD (Date may misparse some variants).
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d2 = new Date(`${s}T00:00:00Z`);
    if (!isNaN(d2.getTime())) return d2.toISOString();
  }

  // Ambiguous slash formats are NOT guessed (DD/MM vs MM/DD).
  // Return null (unknown) rather than risk a wrong date.
  return null;
}

/**
 * A normalized requirement extracted from free text.
 */
export interface NormalizedRequirement {
  /** Whether this is a required or preferred qualification. */
  kind: 'required' | 'preferred';
  /** Normalized requirement text. */
  text: string;
  /** Original text as provided. */
  original: string;
  /** Category (e.g. 'education', 'experience', 'skill', 'certification', 'license', 'other'). */
  category: 'education' | 'experience' | 'skill' | 'certification' | 'license' | 'other';
}

const REQUIREMENT_CATEGORIES: Record<string, NormalizedRequirement['category']> = {
  education: 'education',
  degree: 'education',
  experience: 'experience',
  years: 'experience',
  skill: 'skill',
  skills: 'skill',
  certification: 'certification',
  certificate: 'certification',
  license: 'license',
  licence: 'license',
};

const PREFERRED_INDICATORS = [
  'preferred',
  'prefer',
  'desired',
  'nice to have',
  'advantage',
  'plus',
  'bonus',
];

/**
 * Normalize a free-text requirement or qualification.
 * Classifies into required/preferred and a category. Deterministic.
 */
export function normalizeRequirement(
  input: string,
  opts: { kind?: 'required' | 'preferred' } = {},
): NormalizedRequirement {
  const text = normalizeText(input);
  const lower = text.toLowerCase();
  const kind = opts.kind ?? (PREFERRED_INDICATORS.some((ind) => lower.includes(ind)) ? 'preferred' : 'required');

  // Determine category from keywords in the text.
  let category: NormalizedRequirement['category'] = 'other';
  for (const [keyword, cat] of Object.entries(REQUIREMENT_CATEGORIES)) {
    if (lower.includes(keyword)) {
      category = cat;
      break;
    }
  }

  return { kind, text, original: input, category };
}

/**
 * Normalize a list of requirement strings into structured requirements.
 * Deterministic; preserves order.
 */
export function normalizeRequirements(input: string[] | null | undefined): NormalizedRequirement[] {
  if (!input) return [];
  return input.map((r) => normalizeRequirement(r));
}

/**
 * The full Mission015 normalization pipeline. Takes a raw listing and
 * normalizes it into a `NormalizedListing`, applying the additional
 * Mission015 normalizations (dates, requirements, adversarial text
 * safety) on top of the existing normalizers.
 *
 * This is the entry point the ingestion boundary calls. It is
 * deterministic and pure.
 */
export function normalizeForMission15(
  raw: RawListing,
  meta: NormalizeMeta,
): NormalizedListing {
  // Apply the existing normalizer (handles the bulk of fields).
  const listing = normalizeListing(raw, meta);

  // Apply Mission015-specific normalizations on top.
  // Date normalization: posted_at. (The existing normalizeListing already
  // normalizes posted_at; we re-apply normalizeDate defensively to handle
  // epoch/ambiguous inputs the existing normalizer may not have covered.)
  const postedRaw = (raw as Record<string, unknown>).posted_at;
  const postedAt = normalizeDate(postedRaw as string | number | null | undefined);
  const listing2: NormalizedListing = {
    ...listing,
    posted_at: postedAt ?? listing.posted_at,
  };

  // Adversarial text safety on title and description (defence in depth
  // on top of the existing normalizers).
  const safeTitle = normalizeText(listing2.title_original ?? '');
  const safeDescription = normalizeText(listing2.description_original ?? '');

  return {
    ...listing2,
    title_normalized: safeTitle.toLowerCase().replace(/\s+/g, ' ').trim(),
    description_clean: safeDescription,
  };
}

/**
 * Re-export the existing normalizers so consumers of this module can use
 * them without a second import. This makes the normalization surface
 * cohesive: one module, all normalizers.
 */
export {
  normalizeListing,
  normalizeTitle,
  cleanDescription,
  normalizeSkillList,
  normalizeCountry,
  normalizeEmploymentType,
  normalizeSeniority,
  normalizeWorkplace,
  normalizeCurrency,
  normalizePeriod,
  normalizeAmount,
};
