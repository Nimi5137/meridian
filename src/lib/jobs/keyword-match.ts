export interface CandidateKeywordProfile {
  skills: string;
  desiredRoles?: string;
  headline?: string;
  careerTitles?: readonly string[];
  /** AI-suggested phrases that the candidate explicitly accepted. */
  acceptedKeywords?: readonly string[];
  acceptedRoleKeywords?: readonly string[];
}

export interface JobKeywordSignals {
  skills: readonly string[];
  jobFamily?: string;
}

export interface KeywordRelevance {
  score: number;
  matchedSkills: string[];
  totalJobSkills: number;
  roleMatched: boolean | null;
  method: 'deterministic_keyword_v1';
}

const STOP_WORDS = new Set([
  'a','an','and','are','as','at','be','by','for','from','in','into','is','it',
  'of','on','or','our','the','to','with','you','your','ability','able','basic',
  'desired','experience','experienced','good','great','knowledge','level',
  'necessary','preferred','proficient','proven','required','requirements',
  'skill','skills','strong','working',
]);

function normalize(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase()
    .replace(/[^a-z0-9+#.]+/g, ' ').trim().replace(/\s+/g, ' ');
}

function tokens(value: string): string[] {
  return [...new Set(normalize(value).split(' ').filter((token) =>
    token && !STOP_WORDS.has(token) && token.length > 0,
  ))];
}

function splitPhrases(value: string | undefined): string[] {
  if (!value) return [];
  return value.split(/[,;\n|•]+/).map((item) => item.trim()).filter(Boolean).slice(0, 60);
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
 * Cheap, explainable page-level relevance. It compares the centrally extracted
 * job skill keywords with candidate-confirmed Skills, and uses desired roles,
 * headline and confirmed career titles as a small role-family signal.
 *
 * It is not an eligibility score and makes no claim that a keyword proves a
 * qualification. Empty/unavailable skill sets return null instead of 0/100.
 */
export function scoreOpportunityKeywords(
  profile: CandidateKeywordProfile,
  job: JobKeywordSignals,
): KeywordRelevance | null {
  const candidateSkills = unique([
    ...splitPhrases(profile.skills),
    ...(profile.acceptedKeywords ?? []),
  ]).slice(0, 60);
  const jobSkills = unique(job.skills).slice(0, 20);
  if (!candidateSkills.length || !jobSkills.length) return null;

  const candidateSkillTokens = new Set(candidateSkills.flatMap(tokens));
  if (!candidateSkillTokens.size) return null;

  const matchedSkills = jobSkills.filter((skill) =>
    phraseCoverage(skill, candidateSkillTokens) >= 0.6,
  );
  const skillCoverage = matchedSkills.length / jobSkills.length;

  const jobRoleTokens = tokens(job.jobFamily ?? '');
  const candidateRoleTokens = new Set([
    ...splitPhrases(profile.desiredRoles),
    ...(profile.headline ? [profile.headline] : []),
    ...(profile.careerTitles ?? []),
    ...(profile.acceptedRoleKeywords ?? []),
  ].flatMap(tokens));

  const hasRoleSignal = jobRoleTokens.length > 0 && candidateRoleTokens.size > 0;
  const roleCoverage = hasRoleSignal
    ? jobRoleTokens.filter((token) => candidateRoleTokens.has(token)).length / jobRoleTokens.length
    : null;

  const weightedScore = hasRoleSignal
    ? skillCoverage * 0.85 + (roleCoverage ?? 0) * 0.15
    : skillCoverage;

  return {
    score: Math.max(0, Math.min(100, Math.round(weightedScore * 100))),
    matchedSkills,
    totalJobSkills: jobSkills.length,
    roleMatched: roleCoverage === null ? null : roleCoverage >= 0.5,
    method: 'deterministic_keyword_v1',
  };
}
