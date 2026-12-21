/**
 * Meridian deterministic eligibility engine.
 *
 * This module is the authoritative, conventional-code evaluator that decides
 * whether a candidate is QUALIFIED / NOT_QUALIFIED / NEEDS_REVIEW for a job,
 * and produces a transparent fit score with explainable components, an
 * evidence report and a recommendation.
 *
 * Design rules (enforced in code, never delegated to AI):
 *  - Every mandatory requirement is independently assessed.
 *  - A missing mandatory qualification is never treated as satisfied.
 *  - An explicitly contradicted mandatory qualification disqualifies.
 *  - Unknown mandatory requirements prevent a definitive qualified status.
 *  - Incomplete requirement extraction prevents a definitive qualified status.
 *  - Preferred qualifications affect fit scoring, not hard eligibility.
 *  - Experience duration is calculated from actual dates, with overlapping
 *    employment merged so it is never double-counted.
 *  - License expiry is checked against the actual expiry date.
 *  - Language proficiency is compared using the CEFR framework.
 *  - Location and work-authorization constraints are considered.
 *
 * AI may interpret evidence and help extract requirements, but must never
 * override these deterministic decisions.
 */
import {
  assessRequirement,
  extractRequirements,
  type CandidateEvidence,
  type ExtractedRequirement,
} from './match';
import { detectCoverage, type CoverageReport } from './match-result';
import {
  bestLanguageLevel,
  cefrRank,
  isExpired,
  normalizeCefrLevel,
  parseCountryList,
  uniqueExperienceMonths,
  type CandidateProfile,
  type ProfileEntry,
  type ProfileLicense,
} from './profile-model';

// =============================================================================
// Public types
// =============================================================================

/** The five assessment states a requirement can be in. */
export type RequirementState =
  | 'SATISFIED'
  | 'NOT_SATISFIED'
  | 'UNKNOWN'
  | 'CONFLICTED'
  | 'UNASSESSED';

/** The three eligibility outcomes. */
export type Eligibility = 'QUALIFIED' | 'NOT_QUALIFIED' | 'NEEDS_REVIEW';

/** A single explainable fit-score component. */
export interface FitComponent {
  name: string;
  /** Component value on its own 0–100 scale. */
  value: number;
  max: number;
  /** Contribution weight (0–1); weights sum to 1. */
  weight: number;
  note: string;
}

/** Evidence for a single requirement. */
export interface RequirementEvidence {
  text: string;
  quote: string;
  kind: ExtractedRequirement['kind'];
  category?: ExtractedRequirement['category'];
  context?: string;
  importance?: number;
  state: RequirementState;
  /** Profile facts that support the conclusion. */
  profileFacts: string[];
  /** Qualifications that are missing for this requirement. */
  missing: string[];
  /** Facts that are uncertain for this requirement. */
  uncertain: string[];
  /** Facts that contradict this requirement. */
  contradictions: string[];
  rationale: string;
}

/** The aggregate evidence report. */
export interface EligibilityEvidence {
  /** Requirement texts (and profile facts) that support the conclusion. */
  supported: string[];
  /** Mandatory qualifications that are missing. */
  missing: string[];
  /** Facts that remain uncertain. */
  uncertain: string[];
  /** Facts that contradict the candidate's profile. */
  contradicted: string[];
}

/** The deterministic recommendation. */
export interface Recommendation {
  /** Why the opportunity is attractive. */
  attractive: string[];
  /** Potential disadvantages. */
  disadvantages: string[];
  /** Important uncertainties. */
  uncertainties: string[];
  /** What the candidate could improve. */
  improvements: string[];
}

/** The complete eligibility result. */
export interface EligibilityResult {
  eligibility: Eligibility;
  fitScore: number;
  /** Confidence in the score based on assessable requirements and extraction coverage. */
  confidenceScore: number;
  components: FitComponent[];
  requirements: RequirementEvidence[];
  evidence: EligibilityEvidence;
  recommendation: Recommendation;
  /** True when requirement extraction was complete (no unassessed statements). */
  extractionComplete: boolean;
  /** Months of candidate-confirmed experience calculated from actual dates. */
  experienceMonths: number;
}

export interface EligibilityInput {
  description: string;
  candidateEvidence: CandidateEvidence;
  profile: CandidateProfile;
  /** Optional job context for location / workplace / authorization checks. */
  job?: {
    location?: string | null;
    workplace_type?: string | null;
    employment_type?: string | null;
  };
  /** Centrally extracted AI requirements; never candidate-specific. */
  requirements?: ExtractedRequirement[];
  /** Confidence in the shared job-level extraction (0–1). */
  centralExtractionConfidence?: number;
  /** Reference date for expiry/experience calculations (defaults to now). */
  now?: Date;
}

// =============================================================================
// State mapping from the qualification engine
// =============================================================================

/** Map the qualification engine's status to the eligibility state. */
function engineStatusToState(
  status: 'supported' | 'equivalent' | 'contradicted' | 'unverified',
): RequirementState {
  if (status === 'supported' || status === 'equivalent') return 'SATISFIED';
  if (status === 'contradicted') return 'CONFLICTED';
  return 'UNKNOWN';
}

/**
 * Leading subject pronouns the requirement extractor leaves attached to the
 * isolated qualification text (e.g. "You must have Python experience"
 * extracts "You Python experience"). The engine's grounding contract expects
 * the clean qualification ("Python experience"); stripping a leading subject
 * pronoun is a display-neutral normalization that does not change what the
 * requirement demands.
 */
const LEADING_SUBJECT_RE =
  /^(?:you|we|they|the candidate|candidate|applicant|the applicant|successful candidate|the successful candidate|ideal candidate|the right candidate|selected candidate|the selected candidate)\s+/i;

/** Remove a leading subject pronoun from extracted requirement text. */
export function stripLeadingSubject(text: string): string {
  return text.replace(LEADING_SUBJECT_RE, '').trim();
}

// =============================================================================
// Deterministic profile checks
// =============================================================================

/** Extract a required years value from a requirement context (e.g. "5 years"). */
function requiredYears(context: string | undefined): number | null {
  if (!context) return null;
  const match = context.match(/(\d+)\s*(?:years?|yrs?)/i);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

const EXPERIENCE_DURATION_FILLER = new Set([
  'experience', 'experiences', 'experienced',
  'year', 'years', 'yr', 'yrs',
  'work', 'works', 'worked', 'working',
  'professional', 'relevant', 'minimum', 'min', 'at', 'least',
  'of', 'in', 'with', 'the', 'a', 'an', 'as', 'for', 'to', 'on', 'and',
]);

const TITLE_SENIORITY_MODIFIERS = new Set([
  'senior', 'junior', 'lead', 'principal', 'staff', 'associate', 'chief',
]);

/** Normalize meaningful words without depending on the requirement language. */
function normalizedWords(value: string): Set<string> {
  const normalized = value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\\p{M}/gu, '');
  return new Set(normalized.match(/[\\p{L}\\p{N}]+/gu) ?? []);
}

/**
 * Work-duration requirements with a named subject must be supported by
 * dated entries that mention that subject. A generic "years of experience"
 * requirement intentionally continues to use all confirmed employment.
 */
function experienceSubjectTokens(requirementText: string): string[] {
  return [...normalizedWords(requirementText)].filter(
    (token) => !EXPERIENCE_DURATION_FILLER.has(token),
  );
}

function entrySupportsExperienceSubject(
  entry: ProfileEntry,
  subjectTokens: readonly string[],
): boolean {
  if (entry.kind !== 'experience') return false;
  if (subjectTokens.length === 0) return true;

  const descriptionWords = normalizedWords(entry.description ?? '');
  if (subjectTokens.every((token) => descriptionWords.has(token))) return true;

  const titleWords = normalizedWords(entry.title);
  if (titleWords.size === 0 || !subjectTokens.every((token) => titleWords.has(token))) {
    return false;
  }

  // A title supports a role-specific duration only when the requirement names
  // the complete title. Thus "Python Developer" supports that role claim, but
  // not a generic "Python experience" claim solely because Python is in the title.
  return [...titleWords].every(
    (token) => subjectTokens.includes(token) || TITLE_SENIORITY_MODIFIERS.has(token),
  );
}

/** Extract a required language + CEFR level from a requirement text. */
function requiredLanguage(text: string): { language: string; level: string } | null {
  const cleaned = text
    .replace(/\b(proficiency|fluency|language|speaking|spoken|level)\b/gi, ' ')
    .trim();
  // Patterns: "English at C1", "C1 English", "English (C1)", "Fluent English (C2)".
  const patterns = [
    // Language ... at/in/of LEVEL
    /([A-Za-z][A-Za-z\- ]{0,30}?)\s+(?:at|in|of)\s+(A[12]|B[12]|C[12])\b/i,
    // LEVEL ... language
    /(A[12]|B[12]|C[12])\s+(?:level\s*)?(?:of|in)?\s*([A-Za-z][A-Za-z\- ]{0,30}?)(?:\s|$|,|\.)/i,
    // Language (LEVEL)
    /([A-Za-z][A-Za-z\- ]{0,30}?)\s*\((A[12]|B[12]|C[12])\)/i,
  ];
  for (const re of patterns) {
    const m = cleaned.match(re);
    if (m) {
      const language = (m[1] || m[2]).trim();
      const level = normalizeCefrLevel(m[2] || m[1]) ?? '';
      if (language && level) {
        // The language token must not be the level itself or a level word.
        const langToken = language.replace(/\b(at|in|of|the|and|or)\b/gi, '').trim();
        if (
          langToken &&
          langToken.length > 1 &&
          !/^[A12B12C12]+$/.test(langToken) &&
          !/^(level|proficiency|fluency)$/i.test(langToken)
        ) {
          return { language: langToken, level };
        }
      }
    }
  }
  return null;
}

/** Find a profile license/certification whose name shares a significant token
 *  with the requirement text. Matches short acronyms (e.g. "PMP") as well as
 *  multi-word names. */
function matchingLicense(
  text: string,
  licenses: ProfileLicense[],
): ProfileLicense | null {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  if (words.length === 0) return null;
  let best: { license: ProfileLicense; score: number } | null = null;
  for (const license of licenses) {
    const name = license.name.toLowerCase();
    // Direct substring match (e.g. "AWS Certified Solutions Architect" in the
    // requirement text) is the strongest signal.
    if (words.join(' ').includes(name)) {
      return license;
    }
    const nameWords = name
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2);
    const score = nameWords.filter((w) => words.includes(w)).length;
    if (score > 0 && (!best || score > best.score)) best = { license, score };
  }
  return best ? best.license : null;
}

/** Deterministic experience-duration check for a requirement with a years
 *  context. Uses actual dates; overlapping entries are merged upstream. */
function checkExperienceYears(
  years: number,
  entries: ProfileEntry[],
  now: Date,
  requirementText: string,
): { state: RequirementState; months: number; fact: string } {
  const subjectTokens = experienceSubjectTokens(requirementText);
  const relevantEntries = entries.filter((entry) =>
    entrySupportsExperienceSubject(entry, subjectTokens),
  );
  if (relevantEntries.length === 0) {
    return {
      state: 'UNKNOWN',
      months: 0,
      fact: 'No dated, candidate-confirmed work entry explicitly supports the experience subject named in this requirement.',
    };
  }

  const months = uniqueExperienceMonths(relevantEntries, now);
  if (months === 0) {
    return {
      state: 'UNKNOWN',
      months,
      fact: 'Relevant candidate-confirmed work history is recorded, but its dates are not precise enough to assess the required duration.',
    };
  }
  const requiredMonths = years * 12;
  if (months >= requiredMonths) {
    return {
      state: 'SATISFIED',
      months,
      fact: subjectTokens.length > 0
        ? `Candidate-confirmed experience relevant to "${requirementText}" totals ${months} months, meeting the ${years}-year duration stated in the requirement.`
        : `Candidate-confirmed work history totals ${months} months, meeting the ${years}-year duration stated in the requirement.`,
    };
  }
  return {
    state: 'NOT_SATISFIED',
    months,
    fact: subjectTokens.length > 0
      ? `Candidate-confirmed experience relevant to "${requirementText}" totals ${months} months, below the ${years}-year duration stated in the requirement.`
      : `Candidate-confirmed work history totals ${months} months, below the ${years}-year duration stated in the requirement.`,
  };
}

/** Deterministic language check for a requirement that names a language + level. */
function checkLanguage(
  language: string,
  level: string,
  profile: CandidateProfile,
): { state: RequirementState; fact: string } {
  const best = bestLanguageLevel(profile.languages, language, level);
  if (best) {
    return {
      state: 'SATISFIED',
      fact: `${language} at ${best} meets the required ${level} level.`,
    };
  }
  const held = profile.languages.find(
    (l) => l.language.trim().toLowerCase() === language.trim().toLowerCase(),
  );
  if (held) {
    return {
      state: 'NOT_SATISFIED',
      fact: `${language} at ${held.level} does not meet the required ${level} level.`,
    };
  }
  return {
    state: 'UNKNOWN',
    fact: `No ${language} proficiency recorded in the profile.`,
  };
}

/** Deterministic license-expiry check for a requirement matching a license. */
function checkLicense(
  license: ProfileLicense,
  now: Date,
): { state: RequirementState; fact: string } {
  if (isExpired(license.expires_at, now)) {
    return {
      state: 'NOT_SATISFIED',
      fact: `${license.name} expired on ${license.expires_at}.`,
    };
  }
  if (license.expires_at) {
    return {
      state: 'SATISFIED',
      fact: `${license.name} is current (expires ${license.expires_at}).`,
    };
  }
  return {
    state: 'UNKNOWN',
    fact: `${license.name} is recorded without an expiry date.`,
  };
}

/** Work-authorization check for a job located in a specific country. */
function checkWorkAuthorization(
  jobLocation: string | null | undefined,
  profile: CandidateProfile,
): { state: RequirementState; fact: string } | null {
  if (!jobLocation) return null;
  const countries = parseCountryList(jobLocation);
  if (countries.length === 0) return null;
  const auth = profile.work_authorization;
  if (!auth || !auth.text.trim()) {
    return {
      state: 'UNKNOWN',
      fact: `Work authorization for ${countries.join(', ')} could not be verified; no authorization information is recorded.`,
    };
  }
  if (auth.countries.length > 0) {
    const allowed = auth.countries.map((c) => c.toLowerCase().trim());
    const blocked = countries.filter((c) => !countryMatchesAny(c, allowed));
    if (blocked.length > 0 && !profile.employment_preferences.relocation) {
      return {
        state: 'NOT_SATISFIED',
        fact: `Work authorization does not cover ${blocked.join(', ')} and relocation is not indicated.`,
      };
    }
    return {
      state: 'SATISFIED',
      fact: `Work authorization covers the job location (${countries.join(', ')}).`,
    };
  }
  return {
    state: 'UNKNOWN',
    fact: `Work authorization text is recorded but no specific countries are listed for ${countries.join(', ')}.`,
  };
}

/**
 * Common country name → ISO-2 code aliases so a profile authorization for
 * "DE" matches a job location "Germany" and vice versa. Exact token match
 * is always tried first; aliases only add equivalence.
 */
const COUNTRY_ALIASES: Record<string, string[]> = {
  de: ['germany'],
  nl: ['netherlands', 'holland'],
  at: ['austria'],
  ch: ['switzerland'],
  fr: ['france'],
  es: ['spain'],
  it: ['italy'],
  pt: ['portugal'],
  pl: ['poland'],
  se: ['sweden'],
  no: ['norway'],
  dk: ['denmark'],
  fi: ['finland'],
  cz: ['czechia', 'czech republic'],
  hu: ['hungary'],
  ro: ['romania'],
  gr: ['greece'],
  uk: ['united kingdom', 'great britain', 'england'],
  gb: ['united kingdom', 'great britain', 'england'],
  ie: ['ireland'],
  us: ['united states', 'usa'],
  ca: ['canada'],
  au: ['australia'],
  nz: ['new zealand'],
  sg: ['singapore'],
  jp: ['japan'],
  kr: ['south korea'],
  in: ['india'],
  br: ['brazil'],
  mx: ['mexico'],
};

/** True when a job-location country matches any authorized country code/name. */
function countryMatchesAny(location: string, authorized: string[]): boolean {
  const loc = location.toLowerCase().trim();
  return authorized.some((a) => {
    if (a === loc) return true;
    const aliases = COUNTRY_ALIASES[a] ?? [];
    if (aliases.includes(loc)) return true;
    const locAliases = COUNTRY_ALIASES[loc] ?? [];
    if (locAliases.includes(a)) return true;
    return false;
  });
}

// =============================================================================
// Core evaluation
// =============================================================================

/**
 * Assess eligibility for a job against a candidate profile. Pure and
 * deterministic: the same input always produces the same result.
 */
export function assessEligibility(input: EligibilityInput): EligibilityResult {
  const now = input.now ?? new Date();
  const { description, candidateEvidence, profile } = input;

  const requirements = input.requirements ?? extractRequirements(description);
  const centralExtractionConfidence = input.requirements === undefined
    ? null
    : Math.max(0, Math.min(1, input.centralExtractionConfidence ?? 0));
  const coverage: CoverageReport = input.requirements
    ? {
        complete: (centralExtractionConfidence ?? 0) >= 0.85,
        extractedCount: requirements.length,
        unassessedCount: (centralExtractionConfidence ?? 0) >= 0.85 ? 0 : 1,
        unassessed: (centralExtractionConfidence ?? 0) >= 0.85
          ? []
          : [{
              statement: 'Central AI extraction confidence is limited; some job requirements may be missing.',
              context: 'Central AI job evaluation',
              reason: 'The shared extraction confidence is below the threshold for a complete assessment.',
            }],
      }
    : detectCoverage(description, requirements);

  const requirementsOut: RequirementEvidence[] = [];
  const supported: string[] = [];
  const missing: string[] = [];
  const uncertain: string[] = [];
  const contradicted: string[] = [];

  for (const req of requirements) {
    // Assess the clean qualification text (leading subject pronouns stripped).
    const claimText = stripLeadingSubject(req.text);
    let state = engineStatusToState(assessRequirement({ ...req, text: claimText }, candidateEvidence).assessment);
    const profileFacts: string[] = [];
    let rationale = '';

    // --- Deterministic profile checks that can refine the state ---
    const years = requiredYears(req.context);
    if (years !== null && (req.category === 'experience' || /experience|years?/i.test(req.text))) {
      const check = checkExperienceYears(years, profile.experience, now, claimText);
      if (check.state !== 'UNKNOWN') {
        state = check.state;
        profileFacts.push(check.fact);
        rationale = check.fact;
      } else if (state === 'SATISFIED') {
        // The engine grounded the qualification, but the duration is unverifiable.
        state = 'UNKNOWN';
        profileFacts.push(check.fact);
        rationale = check.fact;
      }
    }

    const lang = requiredLanguage(claimText);
    if (lang && !profileFacts.length) {
      const check = checkLanguage(lang.language, lang.level, profile);
      state = check.state;
      profileFacts.push(check.fact);
      rationale = check.fact;
    }

    if (state !== 'CONFLICTED') {
      const license = matchingLicense(claimText, [
        ...profile.licenses,
        ...profile.certifications,
      ]);
      if (license) {
        const check = checkLicense(license, now);
        if (check.state !== 'UNKNOWN') {
          state = check.state;
          profileFacts.push(check.fact);
          rationale = check.fact;
        } else if (state === 'SATISFIED') {
          state = 'UNKNOWN';
          profileFacts.push(check.fact);
          rationale = check.fact;
        }
      }
    }

    if (!rationale) {
      rationale =
        state === 'SATISFIED'
          ? 'Confirmed against the candidate profile.'
          : state === 'CONFLICTED'
            ? 'Contradicted by the candidate profile.'
            : 'Not confirmed against the candidate profile; information is missing.';
    }

    if (state === 'SATISFIED') supported.push(req.text);
    else if (state === 'CONFLICTED') contradicted.push(req.text);
    else if (state === 'NOT_SATISFIED') missing.push(req.text);
    else uncertain.push(req.text);

    requirementsOut.push({
      text: req.text,
      quote: req.quote,
      kind: req.kind,
      category: req.category,
      context: req.context,
      importance: req.importance ?? 3,
      state,
      profileFacts,
      missing: state === 'NOT_SATISFIED' || state === 'UNKNOWN' ? [req.text] : [],
      uncertain: state === 'UNKNOWN' ? [req.text] : [],
      contradictions: state === 'CONFLICTED' ? [req.text] : [],
      rationale,
    });
  }

  // --- Unassessed statements (extraction gaps) ---
  const unassessedMandatory: string[] = coverage.unassessed
    .filter((u) => /(must|required|mandatory|essential|minimum)/i.test(u.statement))
    .map((u) => u.statement);
  for (const statement of coverage.unassessed.map((u) => u.statement)) {
    requirementsOut.push({
      text: statement,
      quote: statement,
      kind: 'mandatory',
      state: 'UNASSESSED',
      profileFacts: [],
      missing: [statement],
      uncertain: [statement],
      contradictions: [],
      rationale:
        'The qualification parser did not extract this statement as a requirement, so it has not been assessed.',
    });
  }

  // --- Work authorization constraint (job context) ---
  const authCheck = checkWorkAuthorization(input.job?.location ?? null, profile);
  if (authCheck) {
    requirementsOut.push({
      text: 'Work authorization for the job location',
      quote: `Job location: ${input.job?.location ?? 'unspecified'}`,
      kind: 'mandatory',
      category: 'constraint',
      state: authCheck.state,
      profileFacts: [authCheck.fact],
      missing: authCheck.state === 'NOT_SATISFIED' ? ['Work authorization for the job location'] : [],
      uncertain: authCheck.state === 'UNKNOWN' ? ['Work authorization for the job location'] : [],
      contradictions: [],
      rationale: authCheck.fact,
    });
    if (authCheck.state === 'NOT_SATISFIED') missing.push('Work authorization for the job location');
    else if (authCheck.state === 'UNKNOWN') uncertain.push('Work authorization for the job location');
    else supported.push('Work authorization for the job location');
  }

  // --- Eligibility aggregation ---
  const mandatory = requirementsOut.filter((r) => r.kind !== 'preferred');
  const mandatoryConflicted = mandatory.filter((r) => r.state === 'CONFLICTED');
  const mandatoryNotSatisfied = mandatory.filter((r) => r.state === 'NOT_SATISFIED');
  const mandatoryUnknown = mandatory.filter((r) => r.state === 'UNKNOWN');
  const mandatoryUnassessed = mandatory.filter((r) => r.state === 'UNASSESSED');

  let eligibility: Eligibility;
  if (mandatoryConflicted.length > 0 || mandatoryNotSatisfied.length > 0) {
    eligibility = 'NOT_QUALIFIED';
  } else if (
    requirements.length === 0 ||
    mandatory.length === 0 ||
    mandatoryUnknown.length > 0 ||
    mandatoryUnassessed.length > 0 ||
    unassessedMandatory.length > 0 ||
    (centralExtractionConfidence !== null && centralExtractionConfidence < 0.75)
  ) {
    // No mandatory requirements, or mandatory requirements without evidence,
    // cannot establish a definitive eligibility verdict.
    eligibility = 'NEEDS_REVIEW';
  } else {
    eligibility = 'QUALIFIED';
  }

  // --- Fit score (evidence-backed, explainable components) ---
  const preferred = requirementsOut.filter((r) => r.kind === 'preferred');
  const assessedMandatory = mandatory.filter((r) => r.state !== 'UNKNOWN' && r.state !== 'UNASSESSED');
  const assessedPreferred = preferred.filter((r) => r.state !== 'UNKNOWN' && r.state !== 'UNASSESSED');
  const satisfiedMandatory = assessedMandatory.filter((r) => r.state === 'SATISFIED').length;
  const satisfiedPreferred = assessedPreferred.filter((r) => r.state === 'SATISFIED').length;
  // Importance is extracted once by the central AI job evaluation. Apply it
  // only to the per-requirement fit contribution: a single mandatory gap must
  // not collapse the score for every other requirement. Hard eligibility is
  // still governed separately by explicit mandatory shortfalls.
  const importanceWeight = (requirement: RequirementEvidence) =>
    Math.max(1, Math.min(5, requirement.importance ?? 3));
  const weightedDimensionScore = (items: RequirementEvidence[]) => {
    const totalWeight = items.reduce((sum, item) => sum + importanceWeight(item), 0);
    if (!totalWeight) return 0;
    const satisfiedWeight = items
      .filter((item) => item.state === 'SATISFIED')
      .reduce((sum, item) => sum + importanceWeight(item), 0);
    return Math.round((satisfiedWeight / totalWeight) * 100);
  };

  // Unknown is neither a pass nor a fail: it is excluded from fit and lowers
  // confidence. A description with no extracted requirements remains unscorable.
  const hasRequirements = requirements.length + coverage.unassessedCount > 0;
  const mandatoryScore = assessedMandatory.length === 0 ? 0 : weightedDimensionScore(assessedMandatory);
  const preferredScore = assessedPreferred.length === 0 ? 0 : weightedDimensionScore(assessedPreferred);

  const rawComponents = [
    {
      name: 'Mandatory requirements',
      value: mandatoryScore,
      baseWeight: assessedMandatory.length > 0 ? 0.6 : 0,
      note: assessedMandatory.length > 0
        ? `${satisfiedMandatory} of ${assessedMandatory.length} assessed mandatory requirement(s) satisfied; fit is importance-weighted and unknown requirements are excluded.`
        : 'No mandatory requirements have enough evidence to score this dimension.',
    },
    {
      name: 'Preferred requirements',
      value: preferredScore,
      baseWeight: assessedPreferred.length > 0 ? 0.4 : 0,
      note: assessedPreferred.length > 0
        ? `${satisfiedPreferred} of ${assessedPreferred.length} assessed preferred requirement(s) satisfied; unknown requirements are excluded from fit.`
        : 'No preferred requirements have enough evidence to score this dimension.',
    },
  ];
  const activeWeight = rawComponents.reduce((sum, component) => sum + component.baseWeight, 0);
  const components: FitComponent[] = rawComponents.map(({ baseWeight, ...component }) => ({
    ...component,
    max: 100,
    weight: activeWeight > 0 ? baseWeight / activeWeight : 0,
  }));

  const fitScore = hasRequirements && activeWeight > 0
    ? Math.max(0, Math.min(100, Math.round(
        components.reduce((sum, component) => sum + component.value * component.weight, 0),
      )))
    : 0;

  const extractionConfidence = centralExtractionConfidence !== null
    ? centralExtractionConfidence
    : hasRequirements
      ? requirements.length / (requirements.length + coverage.unassessedCount)
      : 0;
  const evidencedRequirements = requirementsOut.filter(
    (r) => r.state !== 'UNKNOWN' && r.state !== 'UNASSESSED',
  ).length;
  const evidenceConfidence = requirementsOut.length > 0
    ? evidencedRequirements / requirementsOut.length
    : 0;
  const confidenceScore = Math.round(extractionConfidence * evidenceConfidence * 100);

  // --- Recommendation (deterministic, derived from the evidence) ---
  const attractive: string[] = [];
  const disadvantages: string[] = [];
  const uncertainties: string[] = [];
  const improvements: string[] = [];

  if (satisfiedMandatory > 0) {
    attractive.push(
      `${satisfiedMandatory} mandatory requirement(s) are satisfied by your profile.`,
    );
  }
  if (satisfiedPreferred > 0) {
    attractive.push(`${satisfiedPreferred} preferred requirement(s) match your profile.`);
  }
  const experienceMonths = uniqueExperienceMonths(profile.experience, now);
  if (experienceMonths > 0) {
    attractive.push(`${experienceMonths} months of candidate-confirmed experience from dated employment history.`);
  }
  for (const r of mandatoryConflicted) {
    disadvantages.push(`"${r.text}" is contradicted by your profile.`);
  }
  for (const r of mandatoryNotSatisfied) {
    disadvantages.push(`"${r.text}" is not satisfied by your profile.`);
  }
  for (const r of mandatoryUnknown) {
    uncertainties.push(`"${r.text}" could not be confirmed against your profile.`);
  }
  for (const statement of unassessedMandatory) {
    uncertainties.push(`"${statement}" was not assessed because it was not extracted as a requirement.`);
  }
  if (authCheck?.state === 'UNKNOWN') {
    uncertainties.push('Work authorization for the job location could not be verified.');
  }
  for (const r of mandatoryNotSatisfied.concat(mandatoryUnknown)) {
    improvements.push(`Review and address "${r.text}" to strengthen this opportunity.`);
  }
  for (const license of [...profile.licenses, ...profile.certifications]) {
    if (isExpired(license.expires_at, now)) {
      improvements.push(`Renew ${license.name} (expired ${license.expires_at}).`);
    }
  }

  return {
    eligibility,
    fitScore,
    confidenceScore,
    components,
    requirements: requirementsOut,
    evidence: { supported, missing, uncertain, contradicted },
    recommendation: { attractive, disadvantages, uncertainties, improvements },
    extractionComplete: hasRequirements && coverage.unassessedCount === 0 &&
      (centralExtractionConfidence === null || centralExtractionConfidence >= 0.85),
    experienceMonths,
  };
}

// =============================================================================
// Display helpers
// =============================================================================

/** Human-readable labels for the eligibility states. */
export const STATE_LABELS: Record<RequirementState, string> = {
  SATISFIED: 'Satisfied',
  NOT_SATISFIED: 'Not satisfied',
  UNKNOWN: 'Unknown',
  CONFLICTED: 'Conflicted',
  UNASSESSED: 'Unassessed',
};

/** Human-readable labels for the eligibility outcomes. */
export const ELIGIBILITY_LABELS: Record<Eligibility, string> = {
  QUALIFIED: 'Qualified',
  NOT_QUALIFIED: 'Not qualified',
  NEEDS_REVIEW: 'Needs review',
};

/** True when a state is a hard disqualifier for a mandatory requirement. */
export function isDisqualifying(state: RequirementState): boolean {
  return state === 'CONFLICTED' || state === 'NOT_SATISFIED';
}

/** Re-export CEFR helpers for UI and tests. */
export { cefrRank, normalizeCefrLevel };
