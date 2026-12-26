/**
 * Meridian application document claims and submission state machine.
 *
 * Server-only. Each generated document carries a structured `claims_json` of
 * the qualifications it asserts. Before final approval, its claims are
 * checked against the user's confirmed profile evidence and any gaps are
 * surfaced for review. The candidate retains the final decision for the exact
 * saved version; Meridian never silently rewrites it. The submission workflow
 * follows the deterministic status transition table in the database
 * (`transition_application_status`).
 */
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { confirmedProfileFacts, isCandidateConfirmedStatus } from '@/lib/profile/provenance';

// =============================================================================
// Claims schema
// =============================================================================

export const documentClaimsSchema = z.object({
  skills: z.array(z.string().min(1).max(120)).max(100).default([]),
  experience: z.array(z.object({
    title: z.string().min(1).max(120),
    company: z.string().min(1).max(120).optional(),
    years: z.number().min(0).max(60).optional(),
  })).max(30).default([]),
  education: z.array(z.object({
    degree: z.string().min(1).max(120),
    institution: z.string().min(1).max(120).optional(),
  })).max(20).default([]),
  languages: z.array(z.object({
    code: z.string().min(2).max(10),
    level: z.string().min(1).max(20),
  })).max(20).default([]),
  licenses: z.array(z.string().min(1).max(120)).max(50).default([]),
  certifications: z.array(z.string().min(1).max(160)).max(50).default([]),
  authorizations: z.array(z.string().min(2).max(60)).max(50).default([]),
  /** Explicit statements the candidate personally attested in a manual edit. */
  user_attested_claims: z.array(z.string().trim().min(12).max(800)).max(100).default([]),
  /** How factual assertions in this version were checked. */
  attestation: z.enum(['profile_derived','user_confirmed']).optional(),
});

export type DocumentClaims = z.infer<typeof documentClaimsSchema>;

export const EMPTY_CLAIMS: DocumentClaims = {
  skills: [],
  experience: [],
  education: [],
  languages: [],
  licenses: [],
  certifications: [],
  authorizations: [],
  user_attested_claims: [],
};

/**
 * Validate an untrusted claim payload. Missing claims are allowed only as the
 * explicit empty set; malformed claims throw so callers cannot silently save
 * a document with its evidence record discarded.
 */
export function parseDocumentClaims(input: unknown): DocumentClaims {
  const parsed = documentClaimsSchema.safeParse(input === undefined ? EMPTY_CLAIMS : input);
  if (!parsed.success) throw new Error('Document claim metadata is invalid.');
  return parsed.data;
}

function normalizeClaimText(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
}

/** Require every manually attested claim to appear in the exact saved document text. */
export function validateUserAttestedClaims(content: string, claims: DocumentClaims): string[] {
  const violations: string[] = [];
  const documentText = normalizeClaimText(content);
  const normalized = claims.user_attested_claims.map(normalizeClaimText);
  if (normalized.length === 0) violations.push('Manual document has no itemized factual-claim attestations.');
  if (new Set(normalized).size !== normalized.length) violations.push('Manual document contains duplicate claim attestations.');
  for (const claim of normalized) {
    if (claim.length < 12 || !documentText.includes(claim)) {
      violations.push('An attested claim is missing from the saved document text.');
    }
  }
  return violations;
}

// =============================================================================
// Claim-evidence validation
// =============================================================================

export interface ProfileEvidence {
  skills: string[];
  licenses: string[];
  certifications?: string[];
  languages: Array<{ code: string; level: string }>;
  workAuthorizations: string[];
  experience?: Array<{ title: string; company?: string; years?: number }>;
  education?: Array<{ degree: string; institution?: string }>;
}

/**
 * Validate a document's claims against profile evidence. Returns the list of
 * claim violations. An empty array means the document is consistent with the
 * profile and may be approved.
 *
 * A violation is a claim the document makes that is absent from, or cannot
 * be matched to, the currently confirmed profile evidence. This is a review
 * signal, not proof that the claim is false and not a substitute for the
 * candidate's explicit approval of the unchanged document.
 */
export function validateClaimsAgainstEvidence(claims: DocumentClaims, evidence: ProfileEvidence): string[] {
  const violations: string[] = [];
  // Normalize Unicode and whitespace without stripping meaningful
  // punctuation: "C++" and "C#" must never collapse to the same skill.
  const norm = (value: unknown) => (typeof value === 'string' ? value : '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');

  const skillSet = new Set((evidence.skills ?? []).map(norm));
  for (const skill of claims.skills) {
    if (!skillSet.has(norm(skill))) violations.push(`Skill not in profile evidence: ${skill}`);
  }

  const licenseSet = new Set((evidence.licenses ?? []).map(norm));
  for (const license of claims.licenses) {
    if (!licenseSet.has(norm(license))) violations.push(`License not in profile evidence: ${license}`);
  }
  const certificationSet = new Set((evidence.certifications ?? []).map(norm));
  for (const certification of claims.certifications ?? []) {
    if (!certificationSet.has(norm(certification))) violations.push(`Certification not in profile evidence: ${certification}`);
  }

  const languageLevels = new Map((evidence.languages ?? [])
    .filter((language) => language && typeof language.code === 'string' && language.code.trim().length > 0)
    .map((language) => [norm(language.code), typeof language.level === 'string' ? language.level.toUpperCase() : 'UNKNOWN']));
  const cefrRank: Record<string, number> = { A1: 1, A2: 2, B1: 3, B2: 4, C1: 5, C2: 6 };
  for (const lang of claims.languages) {
    const candidateLevel = languageLevels.get(norm(lang.code));
    const claimedLevel = lang.level.toUpperCase();
    if (!candidateLevel) {
      violations.push(`Language not in profile evidence: ${lang.code}`);
      continue;
    }
    if (claimedLevel !== 'UNKNOWN' &&
      (cefrRank[claimedLevel] === undefined || cefrRank[candidateLevel] === undefined || cefrRank[claimedLevel] > cefrRank[candidateLevel])) {
      violations.push(`Language level exceeds profile evidence: ${lang.code} (${lang.level})`);
    }
  }

  const authSet = new Set((evidence.workAuthorizations ?? []).map(norm));
  for (const auth of claims.authorizations) {
    if (!authSet.has(norm(auth))) violations.push(`Work authorization not in profile evidence: ${auth}`);
  }

  const experience = evidence.experience ?? [];
  for (const claim of claims.experience) {
    const found = experience.some((entry) => {
      const identityMatches = norm(entry.title) === norm(claim.title)
        && (!claim.company || norm(entry.company ?? '') === norm(claim.company));
      if (!identityMatches) return false;
      // A duration claim is verifiable only when confirmed start/end dates
      // produced a duration. Allow a small three-month rounding tolerance.
      if (claim.years !== undefined) {
        return entry.years !== undefined && claim.years <= entry.years + 0.25;
      }
      return true;
    });
    if (!found) {
      const duration = claim.years === undefined ? '' : ` (${claim.years} years claimed)`;
      violations.push(`Experience not in profile evidence: ${claim.title}${claim.company ? ` at ${claim.company}` : ''}${duration}`);
    }
  }

  const education = evidence.education ?? [];
  for (const claim of claims.education) {
    const found = education.some((entry) =>
      norm(entry.degree) === norm(claim.degree) &&
      (!claim.institution || norm(entry.institution ?? '') === norm(claim.institution)),
    );
    if (!found) violations.push(`Education not in profile evidence: ${claim.degree}${claim.institution ? ` at ${claim.institution}` : ''}`);
  }
  return violations;
}

/**
 * Calculate the elapsed duration of a confirmed career entry. Open-ended
 * current roles use the supplied clock; invalid or reversed dates are not
 * accepted as duration evidence.
 */
export function careerEntryDurationYears(
  startDate: string | null | undefined,
  endDate: string | null | undefined,
  now: Date = new Date(),
): number | undefined {
  const parseDateOnly = (value: string): number | undefined => {
    // Supabase date columns are returned as YYYY-MM-DD. Reject timestamps,
    // locale-dependent formats and calendar dates that JavaScript would
    // otherwise normalize (for example 2024-02-31 into a date in March).
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
    const timestamp = Date.parse(`${value}T00:00:00.000Z`);
    if (!Number.isFinite(timestamp)) return undefined;
    return new Date(timestamp).toISOString().slice(0, 10) === value ? timestamp : undefined;
  };

  if (!startDate) return undefined;
  const start = parseDateOnly(startDate);
  const end = endDate ? parseDateOnly(endDate) : now.getTime();
  if (start === undefined || end === undefined || !Number.isFinite(end) || end < start) return undefined;
  return Math.max(0, (end - start) / (365.2425 * 24 * 60 * 60 * 1000));
}

/**
 * Load a user's profile evidence from the normalized tables + sections JSONB.
 * Best-effort: returns whatever structured evidence exists.
 */
export async function loadProfileEvidence(db: SupabaseClient, userId: string): Promise<ProfileEvidence> {
  const evidence: ProfileEvidence = {
    skills: [], licenses: [], certifications: [], languages: [], workAuthorizations: [], experience: [], education: [],
  };
  const [skills, licenses, certifications, languages, auths, entries, fieldSources] = await Promise.all([
    db.from('profile_skills').select('skill').eq('user_id', userId),
    db.from('profile_licenses').select('name').eq('user_id', userId),
    db.from('profile_certifications').select('name').eq('user_id', userId),
    db.from('profile_languages').select('language,cefr_level').eq('user_id', userId),
    db.from('profile_work_authorizations').select('country_code').eq('user_id', userId),
    db.from('career_entries').select('kind,title,organization,start_date,end_date,review_state,verification_level').eq('user_id', userId).limit(200),
    db.from('profile_field_sources').select('field,review_state,verification_level').eq('user_id', userId),
  ]);
  const status = (field: string) => (fieldSources.data ?? []).find((row) => row.field === field);
  const confirmed = (field: string) => {
    const row = status(field);
    return Boolean(row && isCandidateConfirmedStatus(row.review_state, row.verification_level));
  };
  // Approval must fail closed: if provenance cannot be loaded, no structured
  // profile evidence is accepted for generated-document claims.
  if (!fieldSources.error && confirmed('skills') && !skills.error && Array.isArray(skills.data)) {
    evidence.skills = skills.data.map((r: { skill?: string }) => r.skill ?? '');
  }
  if (!fieldSources.error && confirmed('licenses') && !licenses.error && Array.isArray(licenses.data)) {
    evidence.licenses = licenses.data.map((r: { name?: string }) => r.name ?? '');
  }
  if (!fieldSources.error && confirmed('certifications') && !certifications.error && Array.isArray(certifications.data)) {
    evidence.certifications = certifications.data.map((r: { name?: string }) => r.name ?? '');
  }
  if (!fieldSources.error && confirmed('languages') && !languages.error && Array.isArray(languages.data)) {
    evidence.languages = languages.data.map((r: { language?: string; cefr_level?: string }) => ({
      code: r.language ?? '',
      level: r.cefr_level ?? 'unknown',
    }));
  }
  if (!fieldSources.error && confirmed('work_authorization') && !auths.error && Array.isArray(auths.data)) {
    evidence.workAuthorizations = auths.data.map((r: { country_code?: string }) => r.country_code ?? '');
  }
  if (!entries.error && Array.isArray(entries.data)) {
    const confirmedEntries = confirmedProfileFacts(entries.data);
    evidence.experience = confirmedEntries
      .filter((r: { kind?: string }) => r.kind === 'experience')
      .map((r: { title?: string; organization?: string; start_date?: string | null; end_date?: string | null }) => {
        const years = careerEntryDurationYears(r.start_date, r.end_date);
        return {
          title: r.title ?? '',
          company: r.organization ?? '',
          ...(years !== undefined ? { years } : {}),
        };
      });
    evidence.education = confirmedEntries
      .filter((r: { kind?: string }) => r.kind === 'education')
      .map((r: { title?: string; organization?: string }) => ({ degree: r.title ?? '', institution: r.organization ?? '' }));
  }
  return evidence;
}

// =============================================================================
// Document versioning
// =============================================================================

/**
 * Create a new version of a document with the given claims. Returns the new
 * document id and version number, or throws if validation fails. The caller
 * supplies content, provider and model (the AI gateway tracks usage separately).
 */
export async function createDocumentVersion(
  db: SupabaseClient,
  input: {
    userId: string;
    applicationId: string;
    kind: 'cv' | 'cover_letter';
    content: string;
    claims: DocumentClaims;
    provider: string;
    model: string;
  },
): Promise<{ documentId: string; version: number }> {
  const claims = parseDocumentClaims(input.claims);
  const content = input.content.slice(0, 200_000);
  // Compute the next version by reading the max existing version for the app+kind.
  const { data: existing } = await db
    .from('application_documents')
    .select('version_number')
    .eq('application_id', input.applicationId)
    .eq('kind', input.kind)
    .eq('user_id', input.userId)
    .order('version_number', { ascending: false })
    .limit(1);
  const nextVersion = existing && existing.length > 0 ? (existing[0].version_number ?? 1) + 1 : 1;
  const { data, error } = await db
    .from('application_documents')
    .insert({
      user_id: input.userId,
      application_id: input.applicationId,
      kind: input.kind,
      content,
      provider: input.provider,
      model: input.model,
      version_number: nextVersion,
      claims_json: claims,
      approved_flag: false,
    })
    .select('id,version_number')
    .single();
  if (error || !data) throw new Error('Could not save the document version.');
  return { documentId: data.id as string, version: data.version_number as number };
}

/**
 * Approve a document version. Checks claims against profile evidence and
 * requires explicit user confirmation before a mismatch may be overridden.
 * The RPC marks only the exact saved version approved; content is not changed.
 */
export async function approveDocumentVersion(
  db: SupabaseClient,
  userId: string,
  documentId: string,
  expectedVersion: number | undefined,
  evidence: ProfileEvidence,
  userConfirmedDocument = false,
): Promise<'approved' | 'claims_mismatch' | 'stale_version' | 'not_found' | 'invalid'> {
  const { data, error } = await db
    .from('application_documents')
    .select('claims_json,content,version_number,provider,model')
    .eq('id', documentId)
    .eq('user_id', userId)
    .single();
  if (error || !data) return 'not_found';
  if (typeof data.content !== 'string' || !data.content.trim()) return 'invalid';

  // Pin approval to the exact version fetched above. User approval can waive
  // a profile-evidence mismatch, never a missing document or stale version.
  const expected = expectedVersion ?? data.version_number;
  const parsedClaims = documentClaimsSchema.safeParse(data.claims_json);
  const claims = parsedClaims.success ? parsedClaims.data : EMPTY_CLAIMS;
  const violations: string[] = [];

  if (!parsedClaims.success) {
    violations.push('Document claim metadata could not be assessed.');
  } else {
    if ((data.provider === 'manual' || data.model === 'manual') &&
        (claims.attestation !== 'user_confirmed' || validateUserAttestedClaims(data.content, claims).length > 0)) {
      violations.push('Manual document attestations could not be validated.');
    }
    violations.push(...validateClaimsAgainstEvidence(claims, evidence));
  }

  // The verifier informs the candidate; it does not overrule an explicit
  // human review of this exact saved version. No document text or claim is
  // rewritten here. The approval record remains tied to this immutable ID.
  if (violations.length > 0 && !userConfirmedDocument) return 'claims_mismatch';

  const { data: result } = await db.rpc('approve_document_version', {
    p_id: documentId,
    p_expected_version: expected,
  });
  return result === 'approved' ? 'approved' : (result as 'stale_version' | 'not_found' | 'invalid');
}

// =============================================================================
// Submission state machine
// =============================================================================

export const APPLICATION_STATUS_LIST = [
  'saved', 'preparing', 'review_required', 'action_required', 'applying', 'applied',
  'screening', 'assessment', 'interview', 'offer', 'rejected', 'withdrawn', 'expired',
  'failed', 'archived', 'DISCOVERED', 'READY_FOR_REVIEW', 'APPROVED',
  'SUBMISSION_ATTEMPTED', 'SUBMISSION_CONFIRMED', 'SUBMISSION_FAILED',
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUS_LIST)[number];

export const applicationStatusSchema = z.enum(APPLICATION_STATUS_LIST);

/**
 * Move an application to a new status through the guarded transition RPC.
 * Returns the new status, or 'invalid_transition' / 'not_found' / 'invalid'.
 */
export async function transitionApplicationStatus(
  db: SupabaseClient,
  applicationId: string,
  to: ApplicationStatus,
): Promise<'ok' | ApplicationStatus | 'invalid_transition' | 'not_found' | 'invalid'> {
  const parsed = applicationStatusSchema.safeParse(to);
  if (!parsed.success) return 'invalid';
  const { data, error } = await db.rpc('transition_application_status', {
    p_id: applicationId,
    p_to: parsed.data,
  });
  if (error) return 'invalid';
  if (data === 'not_found') return 'not_found';
  if (data === 'invalid_transition') return 'invalid_transition';
  if (data === 'invalid') return 'invalid';
  return parsed.data;
}
