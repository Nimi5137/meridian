/**
 * Mission012 — global job normalization and the normalized data model.
 *
 * Pure, dependency-free transformations. Original source facts are always
 * preserved in the `original` sub-object; normalized fields are derived and
 * never replace source facts. Missing values stay missing (null) rather than
 * being invented.
 *
 * Scope note: normalization standardizes FORMAT, not a fixed catalogue. Country,
 * region, industry and occupation handling deliberately does NOT hardcode a
 * small "global" list — codes and names pass through in a consistent shape so
 * that worldwide coverage is not capped by this module.
 */

/** Employment categories. A controlled vocabulary, not a coverage limit. */
export type EmploymentType =
  | 'full_time'
  | 'part_time'
  | 'contract'
  | 'temporary'
  | 'internship'
  | 'apprenticeship'
  | 'casual'
  | 'unknown';

export type Seniority =
  | 'entry_level'
  | 'graduate'
  | 'experienced'
  | 'senior'
  | 'executive'
  | 'unknown';

export type WorkplaceArrangement = 'remote' | 'hybrid' | 'on_site' | 'unknown';

export type LanguageProficiency =
  | 'required'
  | 'preferred'
  | 'basic'
  | 'conversational'
  | 'fluent'
  | 'native'
  | 'unknown';

export type CompensationPeriod =
  | 'year'
  | 'month'
  | 'week'
  | 'hour'
  | 'day'
  | 'unknown';

export interface LanguageRequirement {
  name: string;
  proficiency: LanguageProficiency;
  original: string;
}

export interface Compensation {
  min: number | null;
  max: number | null;
  currency: string | null;
  period: CompensationPeriod;
  frequency: string | null;
}

export interface NormalizedLocation {
  country: string | null;
  region: string | null;
  city: string | null;
  postal_code: string | null;
  remote_eligible: boolean;
  remote_geography: string | null;
  workplace: WorkplaceArrangement;
  /** Verbatim source location text, preserved. */
  original: string;
}

export interface NormalizedListing {
  /** Internal identity (assigned by the pipeline; null before assignment). */
  internal_id: string | null;
  /** Provenance. */
  source_id: string;
  source_job_id: string;
  canonical_url: string;
  original_url: string;
  employer_name: string;
  employer_id: string | null;
  first_discovered_at: string;

  /** Role. */
  title_original: string;
  title_normalized: string;
  occupation: string | null;
  seniority: Seniority;
  department: string | null;

  /** Location. */
  location: NormalizedLocation;

  /** Employment. */
  employment_type: EmploymentType;
  contract_duration: string | null;
  working_hours: string | null;
  compensation: Compensation;
  benefits: string | null;

  /** Requirements. */
  skills: string[];
  required_experience: string | null;
  education: string | null;
  certifications: string[];
  licenses: string[];
  languages: LanguageRequirement[];
  other_requirements: string | null;
  preferred_qualifications: string | null;

  /** Description. */
  description_original: string;
  description_clean: string;

  /** Freshness and lifecycle. */
  posted_at: string | null;
  discovered_at: string;
  last_fetched_at: string | null;
  last_verified_at: string | null;
  last_changed_at: string | null;
  next_verification_at: string | null;
  source_confidence: number;
  source_updated_at: string | null;

  /**
   * Original source language, when the provider declares it. Missing stays
   * null — never fabricated. Always populated by `normalizeListing`; optional
   * in the type so existing call sites that build listing literals remain
   * valid.
   */
  source_language?: string | null;
  /**
   * Provider-specific identifiers and metadata preserved verbatim from the
   * raw payload (organisation numbers, taxonomy codes, deadlines, etc.).
   * Normalized fields are derived from this where applicable; nothing here is
   * invented. Always populated by `normalizeListing`; optional in the type so
   * existing call sites remain valid.
   */
  source_meta?: Record<string, unknown>;
}

export type RawListing = Record<string, unknown>;

export interface NormalizeMeta {
  source: string;
  board: string;
  company: string;
  now: string;
  /** Optional trusted employer identity from an approved directory. */
  employer_id?: string | null;
}

const EMPLOYMENT_ALIASES: Record<string, EmploymentType> = {
  fulltime: 'full_time',
  'full-time': 'full_time',
  full_time: 'full_time',
  fulltime_permanent: 'full_time',
  parttime: 'part_time',
  'part-time': 'part_time',
  part_time: 'part_time',
  contract: 'contract',
  contracting: 'contract',
  freelance: 'contract',
  temporary: 'temporary',
  temp: 'temporary',
  internship: 'internship',
  intern: 'internship',
  apprenticeship: 'apprenticeship',
  apprentice: 'apprenticeship',
  casual: 'casual',
};

const SENIORITY_ALIASES: Record<string, Seniority> = {
  entry: 'entry_level',
  'entry-level': 'entry_level',
  entrylevel: 'entry_level',
  graduate: 'graduate',
  intern: 'graduate',
  junior: 'entry_level',
  experienced: 'experienced',
  mid: 'experienced',
  'mid-level': 'experienced',
  senior: 'senior',
  'senior-level': 'senior',
  lead: 'senior',
  principal: 'senior',
  executive: 'executive',
  manager: 'executive',
  cxo: 'executive',
  director: 'executive',
};

const WORKPLACE_ALIASES: Record<string, WorkplaceArrangement> = {
  remote: 'remote',
  'work-from-home': 'remote',
  workfromhome: 'remote',
  wfh: 'remote',
  hybrid: 'hybrid',
  'hybrid-remote': 'hybrid',
  onsite: 'on_site',
  'on-site': 'on_site',
  on_site: 'on_site',
  inoffice: 'on_site',
  'in-office': 'on_site',
};

const PROFICIENCY_ALIASES: Record<string, LanguageProficiency> = {
  required: 'required',
  required_level: 'required',
  preferred: 'preferred',
  basic: 'basic',
  conversational: 'conversational',
  fluent: 'fluent',
  native: 'native',
  'native-level': 'native',
};

/** Collapse whitespace and trim; preserve case. */
function clean(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const collapsed = value.replace(/\s+/g, ' ').trim();
  return collapsed.length > max ? collapsed.slice(0, max) : collapsed;
}

function lowerKey(value: unknown): string {
  return clean(value, 200).toLowerCase();
}

function isoDate(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const d = new Date(value);
    return Number.isNaN(d.valueOf()) ? null : d.toISOString();
  }
  if (typeof value === 'string') {
    const d = new Date(value);
    return Number.isNaN(d.valueOf()) ? null : d.toISOString();
  }
  return null;
}

function safeUrl(value: unknown, max = 4096): string | null {
  const raw = clean(value, max);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Standardize a country identifier WITHOUT enumerating countries. Accepts an
 * ISO-3166 alpha-2 or alpha-3 code (or a free-text name) and returns a
 * consistent, uppercased, trimmed token. This is format normalization, not a
 * coverage list — any country code or name passes through.
 */
export function normalizeCountry(value: unknown): string | null {
  const raw = clean(value, 64);
  if (!raw) return null;
  const upper = raw.toUpperCase();
  if (/^[A-Z]{2}$/.test(upper) || /^[A-Z]{3}$/.test(upper)) return upper;
  return raw;
}

export function normalizeEmploymentType(value: unknown): EmploymentType {
  return EMPLOYMENT_ALIASES[lowerKey(value)] ?? 'unknown';
}

export function normalizeSeniority(value: unknown): Seniority {
  return SENIORITY_ALIASES[lowerKey(value)] ?? 'unknown';
}

export function normalizeWorkplace(value: unknown, remoteHint?: boolean): WorkplaceArrangement {
  if (remoteHint) return 'remote';
  return WORKPLACE_ALIASES[lowerKey(value)] ?? 'unknown';
}

export function normalizeCurrency(value: unknown): string | null {
  const raw = clean(value, 16);
  if (!raw) return null;
  const upper = raw.toUpperCase();
  return /^[A-Z]{3}$/.test(upper) ? upper : null;
}

export function normalizePeriod(value: unknown): CompensationPeriod {
  const key = lowerKey(value);
  if (/year|annual|yr/.test(key)) return 'year';
  if (/month|mo|per month/.test(key)) return 'month';
  if (/week|wk/.test(key)) return 'week';
  if (/hour|hr|per hour/.test(key)) return 'hour';
  if (/day|daily/.test(key)) return 'day';
  return 'unknown';
}

/**
 * Normalize a salary bound to a number. Handles common formats ("50,000",
 * "50000", "50k"). Returns null when the value cannot be interpreted — missing
 * stays missing rather than being fabricated.
 */
export function normalizeAmount(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.floor(value);
  }
  if (typeof value !== 'string') return null;
  const raw = clean(value, 40);
  const match = raw.replace(/[^0-9.]/g, '');
  if (!match) return null;
  const num = Number(match);
  if (!Number.isFinite(num) || num < 0) return null;
  const k = /\d\s*k\b/i.test(raw);
  return Math.floor(k ? num * 1000 : num);
}

/** Normalize a skills list: trim, drop empties, dedupe case-insensitively. */
export function normalizeSkillList(value: unknown, max = 200): string[] {
  let items: unknown[];
  if (Array.isArray(value)) items = value;
  else if (typeof value === 'string') items = value.split(/[,;\n]/);
  else return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const s = clean(item, max);
    if (!s) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= 100) break;
  }
  return out;
}

function toArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value == null || value === '') return [];
  return [value];
}

function normalizeLanguages(value: unknown): LanguageRequirement[] {
  const out: LanguageRequirement[] = [];
  const seen = new Set<string>();
  for (const item of toArray(value)) {
    if (!item || typeof item !== 'object') {
      const s = clean(item, 100);
      if (!s) continue;
      const key = s.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ name: s, proficiency: 'unknown', original: s });
      continue;
    }
    const obj = item as Record<string, unknown>;
    const name = clean(obj.name ?? obj.language ?? obj.value, 100);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const proficiency = PROFICIENCY_ALIASES[lowerKey(obj.proficiency ?? obj.level)] ?? 'unknown';
    out.push({ name, proficiency, original: clean(obj.original, 100) || name });
  }
  return out;
}

/** Strip HTML tags and collapse whitespace for a cleaned description. */
export function cleanDescription(value: unknown, max = 1_000_000): string {
  const raw = typeof value === 'string' ? value : '';
  const noTags = raw.replace(/<[^>]*>/g, ' ');
  const collapsed = noTags.replace(/\s+/g, ' ').trim();
  return collapsed.length > max ? collapsed.slice(0, max) : collapsed;
}

/** Normalize a job title for comparison only; original is always kept. */
export function normalizeTitle(value: unknown): string {
  const raw = clean(value, 500);
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function firstPresent(obj: RawListing, keys: string[]): unknown {
  for (const key of keys) {
    if (obj[key] != null && obj[key] !== '') return obj[key];
  }
  return null;
}

/**
 * Build a full normalized listing from a raw provider payload. Extraction is
 * defensive: unknown or malformed fields become null/unknown, never invented.
 */
export function normalizeListing(raw: RawListing, meta: NormalizeMeta): NormalizedListing {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid raw listing');
  }
  const sourceId = clean(meta.source, 64);
  const board = clean(meta.board, 100);
  const jobId = clean(firstPresent(raw, ['id', 'jobId', 'job_id', 'postingId', 'source_id']), 4096);
  if (!jobId) throw new Error('Listing is missing a source job identifier');
  const sourceJobId = `${board}:${jobId}`;

  const urlRaw = firstPresent(raw, ['url', 'absolute_url', 'jobUrl', 'hostedUrl', 'listing_url', 'link']);
  const canonical = safeUrl(urlRaw);
  // A provided URL that fails HTTPS/credential validation is a hard error, not
  // a silently-dropped field.
  if (urlRaw != null && urlRaw !== '' && !canonical) {
    throw new Error('Invalid listing URL');
  }
  const originalUrl = clean(urlRaw, 4096);

  const titleOriginal = clean(firstPresent(raw, ['title', 'name', 'text', 'positionTitle']), 500);
  if (!titleOriginal) throw new Error('Listing is missing a title');

  const locationRaw = firstPresent(raw, ['location', 'locationName', 'officeLocation']);
  const locText = locationRaw && typeof locationRaw === 'object' ? '' : clean(locationRaw, 1000);
  const locObj = (locationRaw && typeof locationRaw === 'object' ? locationRaw : {}) as Record<string, unknown>;

  const remoteHint =
    lowerKey(firstPresent(raw, ['remote', 'isRemote', 'workplaceType'])).includes('remote') ||
    lowerKey(firstPresent(raw, ['workplaceType', 'work_type', 'employmentType'])).includes('remote');
  const workplaceRaw = firstPresent(raw, ['workplaceType', 'work_type', 'workplace', 'onSite']);

  const compensationRaw = (raw.compensation ?? raw.salary ?? raw.pay ?? raw.compensationRange) as
    | Record<string, unknown>
    | undefined;
  const comp = compensationRaw && typeof compensationRaw === 'object' ? compensationRaw : raw;

  const descriptionOriginal = clean(firstPresent(raw, ['description', 'content', 'descriptionPlain', 'descriptionHtml', 'text']), 1_000_000);

  const skills = normalizeSkillList(
    firstPresent(raw, ['skills', 'requirements', 'qualifications', 'technicalSkills']),
  );

  return {
    internal_id: null,
    source_id: sourceId,
    source_job_id: sourceJobId,
    canonical_url: canonical ?? '',
    original_url: originalUrl,
    // Aggregator adapters provide the actual employer on each listing;
    // meta.company is only a provider/board fallback for sources that omit it.
    employer_name: clean(firstPresent(raw, ['company', 'company_name', 'employer_name', 'employerName', 'organizationName']) ?? meta.company, 200),
    employer_id: meta.employer_id ? clean(meta.employer_id, 200) : null,
    first_discovered_at: meta.now,

    title_original: titleOriginal,
    title_normalized: normalizeTitle(titleOriginal),
    occupation: clean(firstPresent(raw, ['occupation', 'category', 'jobCategory', 'type']), 200) || null,
    seniority: normalizeSeniority(firstPresent(raw, ['seniority', 'level', 'experienceLevel', 'careerLevel'])),
    department: clean(firstPresent(raw, ['department', 'function', 'team']), 200) || null,

    location: {
      country: normalizeCountry(firstPresent(locObj, ['country', 'countryCode', 'country_code'])),
      region: clean(firstPresent(locObj, ['region', 'state', 'province', 'admin1']), 200) || null,
      city: clean(firstPresent(locObj, ['city', 'locality', 'town']), 200) || null,
      postal_code: clean(firstPresent(locObj, ['postalCode', 'zip', 'postal_code']), 20),
      remote_eligible: remoteHint,
      remote_geography: clean(firstPresent(locObj, ['remoteGeography', 'remote_geography', 'eligibleRegions']), 500) || null,
      workplace: normalizeWorkplace(workplaceRaw, remoteHint),
      original: locText,
    },

    employment_type: normalizeEmploymentType(
      firstPresent(raw, ['employmentType', 'employment_type', 'jobType', 'type', 'contractType']),
    ),
    contract_duration: clean(firstPresent(raw, ['contractDuration', 'duration', 'term']), 100) || null,
    working_hours: clean(firstPresent(raw, ['workingHours', 'hours', 'workHours']), 100) || null,
    compensation: {
      min: normalizeAmount(firstPresent(comp, ['min', 'minimum', 'minSalary', 'from'])),
      max: normalizeAmount(firstPresent(comp, ['max', 'maximum', 'maxSalary', 'to'])),
      currency: normalizeCurrency(firstPresent(comp, ['currency', 'currencyCode'])),
      period: normalizePeriod(firstPresent(comp, ['period', 'periodType', 'frequency'])),
      frequency: clean(firstPresent(comp, ['frequency', 'payFrequency']), 40) || null,
    },
    benefits: clean(firstPresent(raw, ['benefits', 'perks']), 2000) || null,

    skills,
    required_experience: clean(firstPresent(raw, ['requiredExperience', 'experience', 'minExperience']), 500) || null,
    education: clean(firstPresent(raw, ['education', 'educationRequirements']), 500) || null,
    certifications: normalizeSkillList(firstPresent(raw, ['certifications', 'certificates'])),
    licenses: normalizeSkillList(firstPresent(raw, ['licenses', 'licences'])),
    languages: normalizeLanguages(firstPresent(raw, ['languages', 'languageRequirements'])),
    other_requirements: clean(firstPresent(raw, ['otherRequirements', 'requirementsText']), 2000) || null,
    preferred_qualifications: clean(firstPresent(raw, ['preferredQualifications', 'preferred']), 2000) || null,

    description_original: descriptionOriginal,
    description_clean: cleanDescription(descriptionOriginal),

    posted_at:
      isoDate(firstPresent(raw, ['postedAt', 'publishedAt', 'published_at', 'createdAt', 'releasedDate', 'updated_at'])) ??
      null,
    discovered_at: meta.now,
    last_fetched_at: meta.now,
    // Verification evidence, when the source provides it. A listing may only
    // become ACTIVE_VERIFIED when this is present and fresh.
    last_verified_at:
      isoDate(firstPresent(raw, ['last_verified_at', 'lastVerifiedAt', 'verified_at', 'verifiedAt'])) ??
      null,
    last_changed_at: null,
    next_verification_at: null,
    source_confidence: 1,
    source_updated_at: isoDate(firstPresent(raw, ['updatedAt', 'updated_at', 'lastUpdated'])),

    source_language: clean(firstPresent(raw, ['language', 'languageCode', 'language_code']), 64) || null,
    source_meta:
      raw.source_meta && typeof raw.source_meta === 'object' && !Array.isArray(raw.source_meta)
        ? { ...(raw.source_meta as Record<string, unknown>) }
        : {},
  };
}

/**
 * Validate normalized fields against the durable ingestion RPC contract.
 * Missing provider facts remain missing and are quarantined, never fabricated.
 */
export function validateNormalizedListingForIngestion(
  listing: NormalizedListing,
  meta: NormalizeMeta,
): string | null {
  const expectedSource = clean(meta.source, 64);
  const expectedBoard = clean(meta.board, 100);
  if (!expectedSource || listing.source_id !== expectedSource) return 'Listing source does not match the ingestion task';
  if (
    !expectedBoard ||
    !listing.source_job_id.startsWith(expectedBoard + ':') ||
    listing.source_job_id.length > 4096 ||
    listing.source_job_id.length <= expectedBoard.length + 1
  ) return 'Invalid source job identifier';
  if (listing.title_original.length < 1 || listing.title_original.length > 500) return 'Listing title is outside the database limit';
  if (listing.employer_name.length < 1 || listing.employer_name.length > 200) return 'Listing company is outside the database limit';
  if (listing.location.original.length > 1000) return 'Listing location is outside the database limit';
  if (listing.description_clean.length > 1_000_000) return 'Listing description is outside the database limit';

  const listingUrl = listing.canonical_url || listing.original_url;
  try {
    const parsedUrl = new URL(listingUrl);
    if (parsedUrl.protocol !== 'https:' || !parsedUrl.hostname || parsedUrl.username || parsedUrl.password) {
      return 'Listing is missing a valid HTTPS URL';
    }
  } catch {
    return 'Listing is missing a valid HTTPS URL';
  }

  if (listing.source_meta !== undefined &&
    (listing.source_meta === null || typeof listing.source_meta !== 'object' || Array.isArray(listing.source_meta))) {
    return 'Listing source metadata must be an object';
  }
  return null;
}

/**
 * Adapt the existing simple NormalizedJob shape (from `connectors.ts`) into
 * the rich model, preserving the fields it carries and leaving the rest
 * unknown. This keeps the existing ingestion path reusable.
 */
export function fromFlatJob(
  job: {
    source: string;
    source_id: string;
    title: string;
    company: string;
    location: string;
    description: string;
    listing_url: string;
    published_at: string | null;
    last_verified_at: string;
    active: boolean;
  },
  meta: NormalizeMeta,
): NormalizedListing {
  return normalizeListing(
    {
    id: job.source_id.split(':').slice(1).join(':'),
    url: job.listing_url,
    title: job.title,
    location: job.location,
    description: job.description,
    postedAt: job.published_at,
    last_verified_at: job.last_verified_at,
    },
    { ...meta, source: job.source },
  );
}
