/**
 * Meridian job-requirements extraction and persistence.
 *
 * Server-only. Requirements are extracted ONCE per job (deterministically via
 * the existing `extractRequirements`, optionally refined by AI) and persisted
 * to the shared `job_requirements` table so the eligibility engine can read a
 * job's structured requirements instead of re-extracting (and re-paying for)
 * them on every candidate match. The persisted shape is validated with Zod
 * before it reaches the database.
 */
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { extractRequirements, type ExtractedRequirement } from './match';

export const requirementCategorySchema = z.enum([
  'skill',
  'license',
  'language',
  'education',
  'location',
  'experience',
  'constraint',
  'responsibility',
  'other',
]);

/** The persisted (JSONB) shape of a single requirement. */
export const persistedRequirementSchema = z.object({
  category: requirementCategorySchema.default('skill'),
  text: z.string().min(1).max(2000),
  mandatory: z.boolean().default(false),
  min_years: z.number().int().min(0).max(80).nullish(),
  proficiency_level: z.string().min(1).max(60).nullish(),
  confidence: z.number().min(0).max(1).nullish(),
  source_snippet: z.string().max(2000).nullish(),
});

export type PersistedRequirement = z.infer<typeof persistedRequirementSchema>;

/** Map the engine's ExtractedRequirement to the persisted shape. */
export function toPersistedRequirement(req: ExtractedRequirement): PersistedRequirement {
  // The engine's QualificationCategory is certification|experience|education|
  // skill|responsibility|constraint. Map certification -> license (the
  // persisted table uses license); language/location are not engine
  // categories and default to the closest persisted bucket.
  const category: PersistedRequirement['category'] =
    req.category === 'certification'
      ? 'license'
      : req.category === 'education'
        ? 'education'
        : req.category === 'experience'
          ? 'experience'
          : req.category === 'responsibility'
            ? 'responsibility'
            : req.category === 'constraint'
              ? 'constraint'
              : req.kind === 'constraint'
                ? 'constraint'
                : 'skill';
  const minYears = /(\d+)\s*(?:\+)?\s*(?:years?|yrs?)\b/i.exec(req.context ?? '');
  return {
    category,
    text: req.text.slice(0, 2000),
    mandatory: req.kind === 'mandatory',
    min_years: minYears ? Number(minYears[1]) : null,
    proficiency_level: req.context ?? null,
    confidence: 1.0,
    source_snippet: req.quote.slice(0, 2000) || null,
  };
}

/** Validate and normalize an arbitrary requirement array (e.g. from AI). */
export function parseRequirements(input: unknown): PersistedRequirement[] {
  if (!Array.isArray(input)) return [];
  const parsed = z.array(persistedRequirementSchema).safeParse(input);
  if (!parsed.success) return [];
  return parsed.data;
}

/** Build the persisted array from a job description (deterministic extraction). */
export function requirementsFromDescription(description: string): PersistedRequirement[] {
  const extracted = extractRequirements(description ?? '');
  return extracted.map(toPersistedRequirement);
}

/**
 * Persist (replace) a job's requirements. Returns true when the RPC accepted
 * the array. Validates the input with Zod first so only well-formed rows reach
 * the database.
 */
export async function persistJobRequirements(
  db: SupabaseClient,
  jobId: string,
  requirements: PersistedRequirement[],
): Promise<boolean> {
  const valid = parseRequirements(requirements);
  if (valid.length === 0) return false;
  const { error } = await db.rpc('replace_job_requirements', {
    p_job_id: jobId,
    p_requirements: valid,
  });
  return !error;
}

/** Load persisted requirements for a job and map them back to engine shape. */
export async function loadJobRequirements(db: SupabaseClient, jobId: string): Promise<ExtractedRequirement[]> {
  const { data, error } = await db
    .from('job_requirements')
    .select('category,text,mandatory,min_years,proficiency_level,extraction_confidence,source_snippet')
    .eq('job_id', jobId)
    .order('mandatory', { ascending: false })
    .order('extracted_at', { ascending: true });
  if (error || !Array.isArray(data)) return [];
  return data.map((r) => ({
    kind: (r.mandatory ? 'mandatory' : 'preferred') as ExtractedRequirement['kind'],
    category: (r.category as ExtractedRequirement['category']) ?? undefined,
    text: r.text,
    quote: r.source_snippet ?? r.text,
    context: r.proficiency_level ?? (r.min_years != null ? `${r.min_years} years` : undefined),
    ambiguous: false,
  }));
}

/**
 * Ensure a job has persisted requirements. If the job already has rows, they
 * are returned untouched (extraction is idempotent and paid-for once). If not,
 * extract from the description and persist. Returns the effective requirements.
 */
export async function ensureJobRequirements(
  db: SupabaseClient,
  jobId: string,
  description: string,
): Promise<ExtractedRequirement[]> {
  const existing = await loadJobRequirements(db, jobId);
  if (existing.length > 0) return existing;
  const fresh = requirementsFromDescription(description);
  if (fresh.length > 0) await persistJobRequirements(db, jobId, fresh);
  // Re-load so the returned shape is the engine's ExtractedRequirement.
  return loadJobRequirements(db, jobId);
}
