export interface CandidateKeywordProfile {
  skills: string;
  verifiedSkills?: readonly string[];
  languages?: readonly string[];
  licenses?: readonly string[];
  certifications?: readonly string[];
  desiredRoles?: string;
  headline?: string;
  careerTitles?: readonly string[];
}

export interface JobKeywordSignals {
  skills: readonly string[];
  jobFamily?: string;
  title?: string;
}

export type KeywordScoringBasis = 'skills_and_roles' | 'skills_only' | 'roles_only';

export interface KeywordRelevance {
  score: number;
  matchedSkills: string[];
  totalJobSkills: number;
  matchedRoleTerms: string[];
  totalJobRoleTerms: number;
  roleMatched: boolean | null;
  basis: KeywordScoringBasis;
  method: 'deterministic_keyword_v2';
}

const STOP_WORDS = new Set([
  'a','an','and','are','as','at','be','by','for','from','in','into','is','it',
  'of','on','or','our','the','to','with','you','your','ability','able','basic',
  'desired','experience','experienced','good','great','knowledge','level',
  'necessary','preferred','proficient','proven','required','requirements',
  'skill','skills','strong','working',
]);

function normalize(value: string): string {
  return value.normalize('NFKD').replace(/\\p{M}/gu, '').toLocaleLowerCase()
    .replace(/[^a-z0-9+#.]+/g, ' ').trim().replace(/\\s+/g, ' ');
}

function tokens(value: string): string[] {
  return normalize(value).split(' ').filter((token) =>
    token && !STOP_WORDS.has(token) && token.length > 0,
  );
}

function splitPhrases(value: string | undefined): string[] {
  if (!value) return [];
  return value.split(/[,;\\n|•]+/).map((item) => item.trim()).filter(Boolean).slice(0, 60);
}

function unique(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const key = normalize(value);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(value.trim());
  }
  return result;
}

function phraseCoverage(target: string, candidateTokens: ReadonlySet<string>): number {
  const targetTokens = unique(tokens(target));
  if (!targetTokens.length) return 0;
  const found = targetTokens.filter((token) => candidateTokens.has(token)).length;
  return found / targetTokens.length;
}

/**
 * Cheap, explainable discovery ranking. Job skills are extracted once and
 * compared with candidate-confirmed skills, languages, licences and
 * certifications. Confirmed desired roles, headline and experience titles
 * provide a role signal that is compared with both the job family and title.
 *
 * Sparse profiles use a balanced 50/50 skill/role weighting; profiles with at
 * least three distinct skill tokens use 85/15. If only one signal is available,
 * that signal is used alone. This is not an eligibility or qualification score.
 */
export function scoreOpportunityKeywords(
  profile: CandidateKeywordProfile,
  job: JobKeywordSignals,
): KeywordRelevance | null {
  const candidateSkillPhrases = unique([
    ...splitPhrases(profile.skills),
    ...(profile.verifiedSkills ?? []),
    ...(profile.languages ?? []),
    ...(profile.licenses ?? []),
    ...(profile.certifications ?? []),
  ]).slice(0, 100);
  const candidateSkillTokens = new Set(candidateSkillPhrases.flatMap(tokens));
  const jobSkills = unique(job.skills).slice(0, 20);

  const matchedSkills = candidateSkillTokens.size > 0
    ? jobSkills.filter((skill) => phraseCoverage(skill, candidateSkillTokens) >= 0.6)
    : [];
  const hasSkillSignal = candidateSkillTokens.size > 0 && jobSkills.length > 0;
  const skillCoverage = hasSkillSignal ? matchedSkills.length / jobSkills.length : null;

  const jobRoleTokens = unique(tokens([job.jobFamily, job.title].filter(Boolean).join(' ')));
  const candidateRoleTokens = new Set([
    ...splitPhrases(profile.desiredRoles),
    ...(profile.headline ? [profile.headline] : []),
    ...(profile.careerTitles ?? []),
  ].flatMap(tokens));
  const hasRoleSignal = jobRoleTokens.length > 0 && candidateRoleTokens.size > 0;
  const matchedRoleTerms = hasRoleSignal
    ? jobRoleTokens.filter((token) => candidateRoleTokens.has(token))
    : [];
  const roleCoverage = hasRoleSignal
    ? matchedRoleTerms.length / jobRoleTokens.length
    : null;

  if (skillCoverage === null && roleCoverage === null) return null;

  let score: number;
  let basis: KeywordScoringBasis;
  if (skillCoverage !== null && roleCoverage !== null) {
    const roleWeight = candidateSkillTokens.size < 3 ? 0.5 : 0.15;
    score = skillCoverage * (1 - roleWeight) + roleCoverage * roleWeight;
    basis = 'skills_and_roles';
  } else if (skillCoverage !== null) {
    score = skillCoverage;
    basis = 'skills_only';
  } else {
    score = roleCoverage ?? 0;
    basis = 'roles_only';
  }

  return {
    score: Math.max(0, Math.min(100, Math.round(score * 100))),
    matchedSkills,
    totalJobSkills: jobSkills.length,
    matchedRoleTerms,
    totalJobRoleTerms: jobRoleTokens.length,
    roleMatched: roleCoverage === null ? null : roleCoverage >= 0.5,
    basis,
    method: 'deterministic_keyword_v2',
  };
}
