/**
 * Mission007 integration layer for the Mission006 qualification engine.
 *
 * This module is a thin, typed wrapper around the accepted engine
 * (`./match`). It does NOT reimplement or alter any qualification logic. It
 * combines the AI-generated analysis with the deterministic evidence-sufficiency
 * guard so that:
 *   - the deterministic engine is the authority for qualification status;
 *   - AI only supplies commentary that is stored separately and clearly marked
 *     as non-authoritative;
 *   - an authoritative deterministic summary is generated from the actual
 *     qualification results;
 *   - a transparent coverage audit surfaces likely requirement statements that
 *     the engine did not extract, so they are never silently omitted.
 *
 * The engine file `src/lib/jobs/match.ts` is intentionally left unmodified.
 */
import { z } from 'zod';
import {
  assessRequirement,
  extractRequirements,
  applyEvidenceSufficiencyGuard,
  matchEvidenceSchema,
  matchSchema,
  type AssessmentStatus,
  type CandidateEvidence,
  type ExtractedRequirement,
  type MatchAnalysis,
} from './match';

// =============================================================================
// Schemas
// =============================================================================

const qualificationSchema = z.object({
  text: z.string(),
  quote: z.string(),
  kind: z.enum(['mandatory', 'preferred', 'qualification', 'responsibility', 'constraint']),
  category: z
    .enum(['certification', 'experience', 'education', 'skill', 'responsibility', 'constraint'])
    .optional(),
  context: z.string().optional(),
  ambiguous: z.boolean().optional(),
  status: z.enum(['supported', 'equivalent', 'contradicted', 'unverified']),
  rationale: z.string(),
});

/**
 * Coverage audit: likely requirement statements found in recognizable
 * requirement sections / bullet lists that the engine did NOT extract, and
 * therefore did NOT assess. No deterministic status is invented for these.
 */
export const coverageSchema = z.object({
  complete: z.boolean(),
  extractedCount: z.number().int().min(0),
  unassessedCount: z.number().int().min(0),
  unassessed: z.array(
    z.object({
      statement: z.string(),
      context: z.string(),
      reason: z.string(),
    }),
  ),
});

/**
 * AI commentary, stored separately from deterministic conclusions and always
 * marked non-authoritative. It can never replace, conceal or contradict the
 * deterministic summary.
 */
export const aiCommentarySchema = z.object({
  score: z.number(),
  explanation: z.string(),
  strengths: z.array(z.string()),
  gaps: z.array(z.string()),
  eligibility_concerns: z.array(z.string()),
  opportunities: z.array(z.string()),
  nonAuthoritative: z.literal(true),
});

/**
 * The stored match analysis. It is the original six-field `matchSchema` plus:
 *   - `evidence`: the deterministic evidence-sufficiency guard output
 *     (optional, so pre-Mission007 plain `matchSchema` rows still parse);
 *   - `qualifications`: the per-requirement deterministic assessment;
 *   - `coverage`: the coverage audit (optional);
 *   - `deterministicSummary`: the authoritative deterministic summary;
 *   - `aiCommentary`: AI commentary, separate and non-authoritative.
 *
 * New fields are optional so analyses saved before this correction still parse
 * and render. The top-level six fields are the deterministic/evidence-backed
 * values (the score is the deterministically capped score; the lists are
 * evidence-backed findings).
 */
export const matchResultSchema = matchSchema.extend({
  evidence: matchEvidenceSchema.optional(),
  qualifications: z.array(qualificationSchema).optional(),
  coverage: coverageSchema.optional(),
  deterministicSummary: z.string().optional(),
  aiCommentary: aiCommentarySchema.nullable().optional(),
});

export type MatchResult = z.infer<typeof matchResultSchema>;
export type CoverageReport = z.infer<typeof coverageSchema>;
export type AiCommentary = z.infer<typeof aiCommentarySchema>;

/** A single deterministic qualification assessment for display. */
export interface QualificationAssessment {
  text: string;
  quote: string;
  kind: ExtractedRequirement['kind'];
  category?: ExtractedRequirement['category'];
  context?: string;
  ambiguous?: boolean;
  status: AssessmentStatus;
  rationale: string;
}

/** A likely requirement statement the engine did not assess. */
export interface UnassessedStatement {
  statement: string;
  context: string;
  reason: string;
}

export interface BuildMatchResultInput {
  description: string;
  analysis: MatchAnalysis;
  candidateEvidence: CandidateEvidence;
  /** True only when a real AI analysis was produced and should be stored as commentary. */
  aiUsed?: boolean;
}

// =============================================================================
// Coverage audit (transparent; never invents a status)
// =============================================================================

const REQUIREMENT_HEADING_KEYWORDS = [
  'requirement',
  'requirements',
  'qualification',
  'qualifications',
  'required',
  'essential',
  'mandatory',
  'must-have',
  'must have',
  'minimum requirement',
  'minimum requirements',
  'preferred',
  'preferred skills',
  'nice to have',
  'nice-to-have',
];

const BULLET_RE = /^\s*(?:[*\-•+]|\d+[.)])\s+(.+)$/;

/** Tokens that indicate a statement is a qualification/skill/experience item. */
const QUAL_TOKEN_RE =
  /(experience|skill|skills|certification|certified|cert|license|licensed|credential|degree|proficiency|years?|knowledge|technolog|tool|programming|language|framework|platform|leadership|management|communication|analysis|aws|python|java|javascript|typescript|kubernetes|docker|sql|cloud)/i;

/** Explicit requirement signals. */
const SIGNAL_RE =
  /(must|require|required|need|needed|minimum|essential|preferred|should|shall|looking for|we seek)/i;

const STOPWORDS = new Set([
  'and', 'or', 'the', 'a', 'an', 'of', 'to', 'in', 'for', 'with', 'is', 'are', 'be',
  'has', 'have', 'at', 'on', 'by', 'that', 'this', 'as', 'it', 'your', 'you', 'we',
  'our', 'their', 'they', 'will', 'can', 'not', 'no', 'from', 'than', 'then', 'so',
  'such', 'if', 'but', 'also', 'plus',
]);

function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function significantTokens(s: string): string[] {
  return normalize(s).split(' ').filter((t) => t.length >= 3 && !STOPWORDS.has(t));
}

function isRequirementHeading(line: string): boolean {
  const t = line
    .trim()
    .toLowerCase()
    .replace(/[:\s*•\-]+$/, '')
    .trim();
  if (!t || t.length > 60) return false;
  if (/[.!?]$/.test(t)) return false;
  return REQUIREMENT_HEADING_KEYWORDS.some((k) => t === k || t.startsWith(k + ' '));
}

/** A statement is a likely requirement if it carries a requirement signal or a
 * qualification/skill token. Statements with neither (benefits, about-us
 * prose, perks) are not treated as requirements. */
function isLikelyRequirementStatement(s: string): boolean {
  return SIGNAL_RE.test(s) || QUAL_TOKEN_RE.test(s);
}

/**
 * A candidate statement is "represented" (assessed) if it is covered by an
 * extracted requirement: the requirement's exact quote appears in the
 * statement, the requirement's qualification tokens are all present in the
 * statement, or a bare single-token statement is covered by the requirement.
 */
function isRepresented(statement: string, requirements: ExtractedRequirement[]): boolean {
  const st = normalize(statement);
  const stTokens = new Set(significantTokens(statement));
  for (const r of requirements) {
    const quote = normalize(r.quote || '');
    if (quote && (st.includes(quote) || quote.includes(st))) return true;
    const rTokens = significantTokens(r.text);
    if (rTokens.length && rTokens.every((t) => stTokens.has(t))) return true;
    const stSig = significantTokens(statement);
    if (stSig.length === 1 && stSig.every((t) => significantTokens(r.text).includes(t))) return true;
  }
  return false;
}

/**
 * Detect likely requirement statements in recognizable requirement sections and
 * bullet lists that the engine did NOT extract. These are returned as
 * unassessed — no deterministic status is invented for them.
 */
export function detectCoverage(
  description: string,
  requirements: ExtractedRequirement[],
): CoverageReport {
  const lines = description.split(/\r?\n/);
  const candidates: { statement: string; context: string }[] = [];
  let inRequirementSection = false;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (isRequirementHeading(line)) {
      inRequirementSection = true;
      continue;
    }
    const bullet = line.match(BULLET_RE);
    if (bullet) {
      candidates.push({
        statement: bullet[1].trim(),
        context: inRequirementSection ? 'Requirements section' : 'Bullet list',
      });
      continue;
    }
    if (inRequirementSection) {
      // A prose sentence ends the requirement section.
      if (line.length > 80 || /[.!?]$/.test(line)) {
        inRequirementSection = false;
        continue;
      }
      candidates.push({ statement: line, context: 'Requirements section' });
    }
  }

  const unassessed: UnassessedStatement[] = [];
  for (const c of candidates) {
    if (!isLikelyRequirementStatement(c.statement)) continue;
    if (isRepresented(c.statement, requirements)) continue;
    unassessed.push({
      statement: c.statement,
      context: c.context,
      reason:
        'The qualification parser did not extract this statement as a requirement, so it has not been assessed.',
    });
  }

  return {
    complete: unassessed.length === 0,
    extractedCount: requirements.length,
    unassessedCount: unassessed.length,
    unassessed,
  };
}

// =============================================================================
// Authoritative deterministic summary + evidence-backed lists
// =============================================================================

/**
 * Generate the authoritative, user-facing deterministic summary from the actual
 * qualification results and coverage. This is the authoritative narrative; AI
 * commentary is stored separately and never replaces it.
 */
export function buildDeterministicSummary(
  qualifications: QualificationAssessment[],
  coverage: CoverageReport,
): string {
  const parts: string[] = [];
  const contradicted = qualifications.filter((q) => q.status === 'contradicted');
  const unverifiedMandatory = qualifications.filter(
    (q) => q.kind !== 'preferred' && q.status === 'unverified',
  );
  const unverifiedPreferred = qualifications.filter(
    (q) => q.kind === 'preferred' && q.status === 'unverified',
  );
  const supported = qualifications.filter(
    (q) => q.status === 'supported' || q.status === 'equivalent',
  );

  if (contradicted.length) {
    parts.push(
      `Deterministic assessment: ${contradicted.length} requirement(s) are contradicted by your profile: ${contradicted
        .map((q) => q.text)
        .join('; ')}.`,
    );
  }
  if (unverifiedMandatory.length) {
    parts.push(
      `${unverifiedMandatory.length} mandatory requirement(s) could not be confirmed against your profile: ${unverifiedMandatory
        .map((q) => q.text)
        .join('; ')}.`,
    );
  }
  if (unverifiedPreferred.length) {
    parts.push(
      `${unverifiedPreferred.length} preferred requirement(s) could not be confirmed: ${unverifiedPreferred
        .map((q) => q.text)
        .join('; ')}.`,
    );
  }
  if (!contradicted.length && !unverifiedMandatory.length && !unverifiedPreferred.length) {
    parts.push(
      `Deterministic assessment: all ${supported.length} extracted requirement(s) were assessed and none are contradicted.`,
    );
  }
  if (!coverage.complete) {
    parts.push(
      `Coverage is incomplete: ${coverage.unassessedCount} likely requirement statement(s) were not assessed by the qualification engine (see the coverage section below).`,
    );
  }
  return parts.join(' ');
}

interface DeterministicLists {
  strengths: string[];
  gaps: string[];
  eligibility_concerns: string[];
  opportunities: string[];
}

/** Derive evidence-backed lists purely from the deterministic qualification
 * results. AI suggestions are NOT mixed into these. */
function buildDeterministicLists(
  qualifications: QualificationAssessment[],
): DeterministicLists {
  const supported = qualifications.filter(
    (q) => q.status === 'supported' || q.status === 'equivalent',
  );
  const contradictedMandatory = qualifications.filter(
    (q) => q.kind !== 'preferred' && q.status === 'contradicted',
  );
  const contradictedPreferred = qualifications.filter(
    (q) => q.kind === 'preferred' && q.status === 'contradicted',
  );
  const unverifiedMandatory = qualifications.filter(
    (q) => q.kind !== 'preferred' && q.status === 'unverified',
  );
  const unverifiedPreferred = qualifications.filter(
    (q) => q.kind === 'preferred' && q.status === 'unverified',
  );

  return {
    strengths: supported.map((q) => q.text),
    gaps: [...contradictedMandatory, ...contradictedPreferred, ...unverifiedMandatory].map(
      (q) => q.text,
    ),
    eligibility_concerns: contradictedMandatory.map((q) => q.text),
    opportunities: [...unverifiedMandatory, ...unverifiedPreferred].map((q) => q.text),
  };
}

// =============================================================================
// Public API
// =============================================================================

/**
 * Run the deterministic evidence-sufficiency guard over a raw analysis and
 * return a typed, stored-ready `MatchResult`.
 *
 * - `score` is the deterministically capped score (engine authority).
 * - `qualifications` are the per-requirement deterministic assessments.
 * - `coverage` is the transparent coverage audit.
 * - `deterministicSummary` is the authoritative narrative.
 * - `explanation` and the four lists are deterministic / evidence-backed.
 * - `aiCommentary` holds the raw AI output separately, marked
 *   non-authoritative (null when AI was not used).
 */
export function buildMatchResult(input: BuildMatchResultInput): MatchResult {
  const { description, analysis, candidateEvidence } = input;
  const aiUsed = input.aiUsed ?? false;

  const guarded = applyEvidenceSufficiencyGuard({ description, analysis, candidateEvidence });

  const requirements = extractRequirements(description);
  const qualifications: QualificationAssessment[] = requirements.map((req) => {
    const assessment = assessRequirement(req, candidateEvidence);
    return {
      text: req.text,
      quote: req.quote,
      kind: req.kind,
      category: req.category,
      context: req.context,
      ambiguous: req.ambiguous,
      status: assessment.assessment,
      rationale: assessment.rationale,
    };
  });

  const coverage = detectCoverage(description, requirements);
  const deterministicSummary = buildDeterministicSummary(qualifications, coverage);
  const lists = buildDeterministicLists(qualifications);

  const aiCommentary: AiCommentary | null = aiUsed
    ? {
        score: analysis.score,
        explanation: analysis.explanation,
        strengths: analysis.strengths,
        gaps: analysis.gaps,
        eligibility_concerns: analysis.eligibility_concerns,
        opportunities: analysis.opportunities,
        nonAuthoritative: true,
      }
    : null;

  return {
    score: guarded.score,
    explanation: deterministicSummary,
    strengths: lists.strengths,
    gaps: lists.gaps,
    eligibility_concerns: lists.eligibility_concerns,
    opportunities: lists.opportunities,
    evidence: guarded.evidence,
    qualifications,
    coverage,
    deterministicSummary,
    aiCommentary,
  };
}

/**
 * A deterministic fallback analysis used when the AI provider is unavailable or
 * returns invalid data. It carries no positive claims; the guard still assesses
 * every requirement deterministically, so the qualification result remains
 * available even without AI.
 */
export const DETERMINISTIC_ONLY_ANALYSIS: MatchAnalysis = {
  score: 0,
  explanation:
    'AI explanation is unavailable. The deterministic qualification assessment below is still available and authoritative.',
  strengths: [],
  gaps: [],
  eligibility_concerns: [],
  opportunities: [],
};

/** Human-readable labels for the four deterministic statuses. */
export const STATUS_LABELS: Record<AssessmentStatus, string> = {
  supported: 'Supported',
  equivalent: 'Equivalent',
  contradicted: 'Contradicted',
  unverified: 'Unverified',
};

const QUALIFIED_STATUSES: AssessmentStatus[] = ['supported', 'equivalent', 'contradicted', 'unverified'];

/**
 * Derive the deterministic status for a single requirement, preferring the
 * precise per-requirement `qualifications` assessment and falling back to the
 * evidence buckets for analyses saved before the `qualifications` field existed.
 * Pure and deterministic — used by the UI.
 */
export function requirementStatus(
  text: string,
  evidence: MatchResult['evidence'],
  qualifications: MatchResult['qualifications'],
): AssessmentStatus | '' {
  const precise = qualifications?.find((q) => q.text === text)?.status;
  if (precise && QUALIFIED_STATUSES.includes(precise)) return precise;
  if (!evidence) return '';
  if (
    evidence.contradictedMandatory.includes(text) ||
    evidence.contradictedClaims.includes(text)
  ) {
    return 'contradicted';
  }
  if (
    evidence.unverifiedMandatory.includes(text) ||
    evidence.unverifiedPreferred?.includes(text) ||
    evidence.unsupportedClaims?.includes(text)
  ) {
    return 'unverified';
  }
  return 'supported';
}

/**
 * Derive a short, user-facing note for a single requirement from the
 * deterministic assessment. Pure and deterministic — used by the UI.
 */
export function requirementNote(
  text: string,
  evidence: MatchResult['evidence'],
  qualifications: MatchResult['qualifications'],
): string {
  const status = requirementStatus(text, evidence, qualifications);
  switch (status) {
    case 'contradicted':
      return 'Contradicted by your profile.';
    case 'unverified':
      return 'Not confirmed against your profile; information is missing.';
    case 'equivalent':
      return 'An equivalent qualification is supported by your profile.';
    case 'supported':
      return 'Confirmed against your profile.';
    default:
      return '';
  }
}
