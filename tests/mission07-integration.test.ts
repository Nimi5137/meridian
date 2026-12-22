import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { contentHash } from '../src/lib/jobs/enrichment';

// ---------------------------------------------------------------------------
// Shared mocks for the production action and the UI page.
// ---------------------------------------------------------------------------
const m = vi.hoisted(() => ({
  from: vi.fn(),
  upsert: vi.fn(),
  revalidate: vi.fn(),
  requireUser: vi.fn(),
  generateStructured: vi.fn(),
  aiForTask: vi.fn(),
  trackedAdapter: vi.fn(),
  hasAiAccess: vi.fn(),
  saveJob: vi.fn(),
  ensureCentralJobIntelligence: vi.fn(),
  toEligibilityRequirements: vi.fn(),
  readCentralJobIntelligence: vi.fn(),
  parsePersistedEligibility: vi.fn(),
  logInfo: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: m.revalidate }));
vi.mock('@/lib/auth', () => ({ requireUser: m.requireUser }));
vi.mock('@/lib/ai/service', () => ({
  generateStructured: m.generateStructured,
  aiForTask: m.aiForTask,
}));
vi.mock('@/lib/ai/usage', () => ({
  trackedAdapter: m.trackedAdapter,
}));
vi.mock('@/lib/billing/access', () => ({ hasAiAccess: m.hasAiAccess }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/jobs/requirements', () => ({ ensureJobRequirements: vi.fn().mockResolvedValue([]) }));
vi.mock('@/lib/jobs/central-job-intelligence', () => ({
  ensureCentralJobIntelligence: m.ensureCentralJobIntelligence,
  readCentralJobIntelligence: m.readCentralJobIntelligence,
  toEligibilityRequirements: m.toEligibilityRequirements,
}));
vi.mock('@/lib/supabase/admin', () => ({
  adminClient: () => ({ from: m.from }),
}));
vi.mock('@/lib/notifications/notifier', () => ({
  notifyUser: vi.fn().mockResolvedValue({ inApp: true, email: false }),
  notificationTemplates: { matchAlert: () => ({ type: 'match_alert', title: 'Match', message: 'Match found' }) },
}));
vi.mock('@/lib/logging', () => ({ log: { warn: vi.fn(), info: m.logInfo, error: vi.fn(), debug: vi.fn() } }));
vi.mock('@/lib/jobs/persisted-eligibility', () => ({ parsePersistedEligibility: m.parsePersistedEligibility }));
vi.mock('@/app/actions', () => ({ saveJob: m.saveJob }));
vi.mock('@/components/Shell', () => ({
  Shell: ({
    active,
    email,
    children,
  }: {
    active: string;
    email: string;
    children: ReactNode;
  }) =>
    createElement('div', { 'data-active': active, 'data-email': email }, children),
}));

import { analyzeMatch, recordOpportunityFeedback } from '../src/app/jobs/match-actions';
import {
  buildCandidateEvidence,
  extractRequirements,
  assessRequirement,
  matchSchema,
} from '../src/lib/jobs/match';
import {
  buildMatchResult,
  matchResultSchema,
  requirementStatus,
  requirementNote,
  STATUS_LABELS,
  DETERMINISTIC_ONLY_ANALYSIS,
  type MatchResult,
} from '../src/lib/jobs/match-result';
import JobDetail from '../src/app/jobs/[id]/page';

const JOB_ID = '5bca9447-210f-4c10-90a5-e77b862651a0';
const USER_ID = 'user-a';

function authed() {
  return { db: { from: m.from }, user: { id: USER_ID, email: 'user@example.org' } };
}

// Per-table query results for analyzeMatch.
let tables: Record<string, { data: unknown; error: unknown }> = {};
let eqCalls: Array<{ table: string; column: string; value: unknown }> = [];

function makeChain(table: string) {
  const call = {
    select: vi.fn(),
    eq: vi.fn(),
    order: vi.fn(),
    limit: vi.fn(),
    maybeSingle: vi.fn(),
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(tables[table] ?? { data: [], error: null }).then(resolve),
    upsert: m.upsert,
  };
  call.select.mockReturnValue(call);
  call.eq.mockImplementation((column: string, value: unknown) => {
    eqCalls.push({ table, column, value });
    return call;
  });
  call.order.mockReturnValue(call);
  call.limit.mockResolvedValue(tables[table] ?? { data: [], error: null });
  call.maybeSingle.mockResolvedValue(tables[table] ?? { data: null, error: null });
  return call;
}

function resetDb() {
  tables = {};
  eqCalls = [];
  m.upsert.mockResolvedValue({ data: null, error: null });
  m.from.mockImplementation((table: string) => makeChain(table));
}

function formWith(jobId = JOB_ID) {
  const f = new FormData();
  f.set('job_id', jobId);
  return f;
}

const VALID_AI_ANALYSIS = {
  score: 98,
  explanation: 'Strong fit overall.',
  strengths: ['AWS experience'],
  gaps: [],
  eligibility_concerns: [],
  opportunities: [],
};

const CENTRAL_JOB_INTELLIGENCE = {
  summary: 'Site reliability engineering opportunity.',
  job_family: 'Site Reliability Engineering',
  industry_tags: ['Technology'],
  seniority: 'experienced',
  workplace_arrangement: 'remote',
  employment_type: 'full_time',
  skills: ['AWS'],
  requirements: [{
    text: 'AWS experience',
    category: 'skill',
    mandatory: true,
    importance: 5,
    quote: 'AWS experience is required.',
    context: '',
  }],
  jobCoverageConfidence: 0.95,
};

const CENTRAL_REQUIREMENTS = [{
  kind: 'mandatory',
  category: 'skill',
  text: 'AWS experience',
  quote: 'AWS experience is required.',
  context: undefined,
  importance: 5,
  ambiguous: false,
}];

function profileRow(over: Partial<Record<string, unknown>> = {}) {
  return {
    full_name: 'Ada',
    headline: 'Engineer',
    location: 'Budapest',
    summary: 'I have AWS experience. I do not have AWS certification. I have Python experience.',
    skills: 'AWS, Python',
    desired_roles: 'SRE',
    work_preferences: 'remote',
    updated_at: '2026-11-20T10:00:00Z',
    ...over,
  };
}

// ===========================================================================
// 1. Candidate mapping — real profile + career entries -> engine evidence.
// ===========================================================================
describe('Mission007 candidate mapping', () => {
  it('maps profile summary and skills into engine evidence without fabrication', () => {
    const ev = buildCandidateEvidence({
      profile: { summary: 'I have AWS experience.', skills: 'AWS, Python' },
      careerEntries: [],
    });
    // The engine records explicit positive and negative statements verbatim.
    expect(JSON.stringify(ev)).toContain('AWS');
    expect(JSON.stringify(ev)).toContain('Python');
  });

  it('preserves explicit negative statements as contradicted evidence', () => {
    const ev = buildCandidateEvidence({
      profile: { summary: 'I do not have AWS experience.', skills: '' },
      careerEntries: [],
    });
    const claim = assessRequirement(
      { kind: 'mandatory', category: 'experience', text: 'AWS experience', quote: 'AWS experience' },
      ev,
    );
    expect(claim.assessment).toBe('contradicted');
  });

  it('maps career entries (experience, certification, education) into evidence', () => {
    const ev = buildCandidateEvidence({
      profile: { summary: '', skills: '' },
      careerEntries: [
        { kind: 'experience', title: 'SRE', description: 'Worked with AWS.' },
        { kind: 'certification', title: 'AWS SAA', description: 'I hold AWS certification.' },
        { kind: 'education', title: 'MSc', description: 'I have a degree in Computer Science.' },
      ],
    });
    expect(assessRequirement(
      { kind: 'mandatory', category: 'certification', text: 'AWS certification', quote: 'AWS certification' },
      ev,
    ).assessment).toBe('supported');
    expect(assessRequirement(
      { kind: 'mandatory', category: 'education', text: 'Computer Science degree', quote: 'degree in Computer Science' },
      ev,
    ).assessment).toBe('supported');
  });

  it('keeps missing evidence UNVERIFIED (never treated as negative)', () => {
    const ev = buildCandidateEvidence({
      profile: { summary: 'I am an engineer.', skills: 'SQL' },
      careerEntries: [],
    });
    const claim = assessRequirement(
      { kind: 'mandatory', category: 'certification', text: 'AWS certification', quote: 'AWS certification' },
      ev,
    );
    expect(claim.assessment).toBe('unverified');
  });
});

// ===========================================================================
// 2. Job mapping — description -> requirements preserving kind/category.
// ===========================================================================
describe('Mission007 job mapping', () => {
  it('extracts mandatory and preferred requirements with categories', () => {
    const reqs = extractRequirements(
      'We require AWS experience. AWS certification is required. Python experience is preferred.',
    );
    const mandatory = reqs.find((r) => r.text.includes('AWS certification'));
    const preferred = reqs.find((r) => r.text.includes('Python'));
    expect(mandatory?.kind).toBe('mandatory');
    expect(mandatory?.category).toBe('certification');
    expect(preferred?.kind).toBe('preferred');
    expect(preferred?.category).toBe('experience');
  });

  it('does not fabricate requirements from an empty description', () => {
    expect(extractRequirements('   ')).toHaveLength(0);
  });
});

// ===========================================================================
// 3. All four deterministic statuses via buildMatchResult.
// ===========================================================================
describe('Mission007 deterministic statuses', () => {
  const evidence = buildCandidateEvidence({
    profile: {
      summary: 'I have AWS experience. I do not have AWS certification. I have Python experience.',
      skills: 'AWS, Python',
    },
    careerEntries: [],
  });

  function build(description: string): MatchResult {
    return buildMatchResult({ description, analysis: VALID_AI_ANALYSIS, candidateEvidence: evidence });
  }

  it('marks a contradicted mandatory requirement as Contradicted', () => {
    const result = build('AWS certification is required.');
    const q = result.qualifications!.find((x) => x.text.includes('AWS certification'));
    expect(q?.status).toBe('contradicted');
    expect(requirementStatus(q!.text, result.evidence, result.qualifications)).toBe('contradicted');
  });

  it('marks a supported requirement as Supported', () => {
    const result = build('Python experience is required.');
    const q = result.qualifications!.find((x) => x.text.includes('Python'));
    expect(q?.status).toBe('supported');
  });

  it('marks an unsupported/missing requirement as Unverified', () => {
    const result = build('Kubernetes experience is required.');
    const q = result.qualifications!.find((x) => x.text.includes('Kubernetes'));
    expect(q?.status).toBe('unverified');
  });

  it('exposes the four status labels', () => {
    expect(STATUS_LABELS).toEqual({
      supported: 'Supported',
      equivalent: 'Equivalent',
      contradicted: 'Contradicted',
      unverified: 'Unverified',
    });
  });

  it('derives a user-facing note for each status', () => {
    const contradicted = requirementNote('AWS certification', build('AWS certification is required.').evidence, build('AWS certification is required.').qualifications);
    expect(contradicted).toBe('Contradicted by your profile.');
    const unverified = requirementNote('Kubernetes experience', build('Kubernetes experience is required.').evidence, build('Kubernetes experience is required.').qualifications);
    expect(unverified).toContain('Not confirmed');
  });
});

// ===========================================================================
// 4. Compound requirements — components assessed independently.
// ===========================================================================
describe('Mission007 compound requirements', () => {
  it('treats AWS experience and AWS certification as separate requirements', () => {
    const ev = buildCandidateEvidence({
      profile: { summary: 'I have AWS experience. I do not have AWS certification.', skills: 'AWS' },
      careerEntries: [],
    });
    const result = buildMatchResult({
      description: 'Must have AWS experience. AWS certification is required.',
      analysis: VALID_AI_ANALYSIS,
      candidateEvidence: ev,
    });
    const cert = result.qualifications!.find((x) => x.text.includes('certification'));
    expect(cert?.status).toBe('contradicted');
    // Experience is supported and must not be contradicted by the cert statement.
    const exp = result.qualifications!.find((x) => x.category === 'experience');
    expect(exp?.status).toBe('supported');
  });

  it('does not let an unrelated years duration satisfy a years requirement', () => {
    const ev = buildCandidateEvidence({
      profile: { summary: 'I have Python experience. I have worked for 5 years.', skills: 'Python' },
      careerEntries: [],
    });
    const result = buildMatchResult({
      description: 'Must have 5 years of AWS experience.',
      analysis: VALID_AI_ANALYSIS,
      candidateEvidence: ev,
    });
    // The AWS requirement is actually extracted and assessed — an undefined value
    // must never make this test pass.
    const q = result.qualifications!.find((x) => x.category === 'experience' && x.text.includes('AWS'));
    expect(q).toBeDefined();
    expect(q!.status).toBe('unverified');
  });
});

// ===========================================================================
// 5. AI separation — deterministic engine is the sole status authority.
// ===========================================================================
describe('Mission007 AI separation', () => {
  const evidence = buildCandidateEvidence({
    profile: { summary: 'I do not have AWS experience.', skills: '' },
    careerEntries: [],
  });

  it('keeps deterministic status unchanged even when the AI analysis claims otherwise', () => {
    const optimistic = {
      score: 100,
      explanation: 'Perfect match, fully qualified.',
      strengths: ['AWS experience'],
      gaps: [],
      eligibility_concerns: [],
      opportunities: [],
    };
    const result = buildMatchResult({
      description: 'AWS experience is required.',
      analysis: optimistic,
      candidateEvidence: evidence,
    });
    // AI claims support; deterministic engine still reports contradicted.
    const q = result.qualifications!.find((x) => x.text.includes('AWS experience'));
    expect(q?.status).toBe('contradicted');
    // The score is capped by the contradicted-evidence guard.
    expect(result.score).toBeLessThanOrEqual(15);
    expect(result.score).not.toBe(100);
  });

  it('caps a high AI score that lacks supporting evidence', () => {
    const result = buildMatchResult({
      description: 'We require Kubernetes experience.',
      analysis: { score: 99, explanation: 'Great', strengths: [], gaps: [], eligibility_concerns: [], opportunities: [] },
      candidateEvidence: evidence,
    });
    expect(result.score).toBeLessThan(99);
  });

  it('falls back to a deterministic-only analysis when AI is unavailable', () => {
    const result = buildMatchResult({
      description: 'AWS experience is required.',
      analysis: DETERMINISTIC_ONLY_ANALYSIS,
      candidateEvidence: evidence,
    });
    // No AI commentary is stored when AI was not used.
    expect(result.aiCommentary).toBeNull();
    // The authoritative deterministic summary is present and reports the assessment.
    expect(result.deterministicSummary).toBeTruthy();
    expect(result.deterministicSummary).toContain('contradicted');
    const q = result.qualifications!.find((x) => x.text.includes('AWS experience'));
    expect(q?.status).toBe('contradicted');
  });
});

// ===========================================================================
// 5b. Coverage audit — likely requirements are never silently omitted.
// ===========================================================================
describe('Mission007 coverage audit', () => {
  const plain = buildCandidateEvidence({
    profile: { summary: 'I have Python experience.', skills: 'Python' },
    careerEntries: [],
  });
  function coverageFor(description: string) {
    return buildMatchResult({ description, analysis: VALID_AI_ANALYSIS, candidateEvidence: plain })
      .coverage!;
  }

  it('flags a bullet "5 years of AWS experience" under Requirements as unassessed', () => {
    const coverage = coverageFor('Requirements:\n* 5 years of AWS experience\n* Python\n* Kubernetes');
    expect(coverage.complete).toBe(false);
    // Each bullet must actually appear — an undefined value must never satisfy this.
    expect(coverage.unassessed.some((u) => u.statement.includes('5 years of AWS experience'))).toBe(true);
    expect(coverage.unassessed.some((u) => u.statement.includes('Python'))).toBe(true);
    expect(coverage.unassessed.some((u) => u.statement.includes('Kubernetes'))).toBe(true);
    expect(coverage.unassessed.every((u) => u.reason.length > 0)).toBe(true);
  });

  it('flags bare skill bullets under a recognized requirements heading', () => {
    const coverage = coverageFor('Requirements:\n- Python\n- Kubernetes');
    expect(coverage.complete).toBe(false);
    expect(coverage.unassessed.some((u) => u.statement.includes('Python'))).toBe(true);
    expect(coverage.unassessed.some((u) => u.statement.includes('Kubernetes'))).toBe(true);
  });

  it('does not flag explicitly required/preferred statements the engine already extracts', () => {
    const coverage = coverageFor('AWS experience is required. Python is preferred.');
    // The engine extracts both; nothing should be flagged as unassessed.
    expect(coverage.unassessed).toHaveLength(0);
    expect(coverage.complete).toBe(true);
    expect(coverage.extractedCount).toBeGreaterThanOrEqual(2);
  });

  it('does not misclassify non-requirement statements', () => {
    const coverage = coverageFor(
      'About the team:\nWe are a small team that values collaboration.\n\nBenefits:\n* Free coffee\n* Remote work',
    );
    // No requirement-like statements here; nothing should be flagged.
    expect(coverage.unassessed.some((u) => u.statement.includes('Free coffee'))).toBe(false);
    expect(coverage.unassessed.some((u) => u.statement.includes('collaboration'))).toBe(false);
    expect(coverage.unassessed.some((u) => u.statement.includes('Remote work'))).toBe(false);
  });

  it('marks coverage complete when every likely requirement is accounted for', () => {
    const coverage = coverageFor('AWS experience is required. Python is preferred.');
    expect(coverage.complete).toBe(true);
    expect(coverage.unassessedCount).toBe(0);
  });

  it('marks coverage incomplete when some likely requirements remain unassessed', () => {
    const coverage = coverageFor('Requirements:\n* 5 years of AWS experience\n* Python');
    expect(coverage.complete).toBe(false);
    expect(coverage.unassessedCount).toBeGreaterThan(0);
  });
});

// ===========================================================================
// 5c. Authoritative deterministic summary + separated AI commentary.
// ===========================================================================
describe('Mission007 authoritative summary & AI commentary', () => {
  const contradicting = buildCandidateEvidence({
    profile: { summary: 'I do not have AWS experience.', skills: '' },
    careerEntries: [],
  });

  it('keeps the deterministic result and summary authoritative over contradictory AI commentary', () => {
    const ai = {
      score: 100,
      explanation: 'Perfect match, fully qualified.',
      strengths: ['AWS experience'],
      gaps: [],
      eligibility_concerns: [],
      opportunities: [],
    };
    const result = buildMatchResult({
      description: 'AWS experience is required.',
      analysis: ai,
      candidateEvidence: contradicting,
      aiUsed: true,
    });
    // Deterministic status and score cap are preserved.
    const q = result.qualifications!.find((x) => x.text.includes('AWS experience'));
    expect(q?.status).toBe('contradicted');
    expect(result.score).toBeLessThanOrEqual(15);
    expect(result.score).not.toBe(100);
    // The authoritative summary reports the contradiction.
    expect(result.deterministicSummary).toContain('contradicted');
    // The top-level explanation is the deterministic summary, not the AI text.
    expect(result.explanation).toBe(result.deterministicSummary);
    expect(result.explanation).not.toContain('Perfect match');
    // AI commentary is stored separately and marked non-authoritative.
    expect(result.aiCommentary).not.toBeNull();
    expect(result.aiCommentary!.nonAuthoritative).toBe(true);
    expect(result.aiCommentary!.explanation).toBe('Perfect match, fully qualified.');
  });

  it('keeps invented AI eligibility concerns and gaps out of the evidence-backed lists', () => {
    const ai = {
      score: 90,
      explanation: 'Looks good overall.',
      strengths: ['AWS experience'],
      gaps: ['Nothing missing'],
      eligibility_concerns: ['You are not eligible because of location'],
      opportunities: ['Learn AWS'],
    };
    const result = buildMatchResult({
      description: 'AWS experience is required.',
      analysis: ai,
      candidateEvidence: contradicting,
      aiUsed: true,
    });
    // AI inventions live only in aiCommentary.
    expect(result.aiCommentary!.eligibility_concerns).toContain('You are not eligible because of location');
    expect(result.aiCommentary!.gaps).toContain('Nothing missing');
    // The evidence-backed lists reflect the deterministic result, not AI inventions.
    expect(result.eligibility_concerns).toContain('AWS experience');
    expect(result.eligibility_concerns).not.toContain('You are not eligible because of location');
    expect(result.gaps).not.toContain('Nothing missing');
    expect(result.strengths).not.toContain('AWS experience');
  });

  it('stores no AI commentary when AI was not used', () => {
    const result = buildMatchResult({
      description: 'AWS experience is required.',
      analysis: DETERMINISTIC_ONLY_ANALYSIS,
      candidateEvidence: contradicting,
      aiUsed: false,
    });
    expect(result.aiCommentary).toBeNull();
    expect(result.deterministicSummary).toContain('contradicted');
  });
});

// ===========================================================================
// 6. matchResultSchema — new and legacy rows both parse.
// ===========================================================================
describe('Mission007 matchResultSchema', () => {
  it('accepts a new analysis carrying evidence and qualifications', () => {
    const result = buildMatchResult({
      description: 'AWS experience is required.',
      analysis: VALID_AI_ANALYSIS,
      candidateEvidence: buildCandidateEvidence({ profile: { summary: 'I have AWS experience.', skills: '' }, careerEntries: [] }),
    });
    expect(matchResultSchema.safeParse(result).success).toBe(true);
  });

  it('accepts a pre-Mission007 plain row without evidence or qualifications', () => {
    const legacy = {
      score: 72,
      explanation: 'Relevant',
      strengths: ['Experience'],
      gaps: [],
      eligibility_concerns: [],
      opportunities: [],
    };
    expect(matchResultSchema.safeParse(legacy).success).toBe(true);
    expect(matchSchema.safeParse(legacy).success).toBe(true);
  });

  it('rejects an out-of-range score', () => {
    expect(matchResultSchema.safeParse({ ...VALID_AI_ANALYSIS, score: 101 }).success).toBe(false);
  });
});

// ===========================================================================
// 7. Production caller analyzeMatch — data flow + failure behavior.
// ===========================================================================
describe('Mission007 analyzeMatch action', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDb();
    tables['profile_field_sources'] = {
      data: [
        { field: 'summary', review_state: 'accepted', verification_level: 'user_confirmed' },
        { field: 'skills', review_state: 'accepted', verification_level: 'user_confirmed' },
      ],
      error: null,
    };
    m.requireUser.mockResolvedValue(authed());
    m.revalidate.mockReturnValue(undefined);
    m.hasAiAccess.mockResolvedValue(false);
    m.aiForTask.mockReturnValue({ adapter: {}, provider: 'groq', model: 'm' });
    m.trackedAdapter.mockResolvedValue({});
    m.ensureCentralJobIntelligence.mockResolvedValue({
      status: 'ready',
      value: CENTRAL_JOB_INTELLIGENCE,
      provider: 'groq',
      model: 'central-job-model',
      contentHash: 'central-content-hash',
    });
    m.toEligibilityRequirements.mockReturnValue(CENTRAL_REQUIREMENTS);
    m.logInfo.mockResolvedValue(undefined);
    m.parsePersistedEligibility.mockReturnValue({
      eligibility: 'QUALIFIED',
      fitScore: 91,
      confidenceScore: 94,
      requirements: [{ text: 'AWS experience', state: 'SATISFIED' }],
    });
    m.readCentralJobIntelligence.mockResolvedValue(new Map([[JOB_ID, CENTRAL_JOB_INTELLIGENCE]]));
  });

  it('invokes the deterministic engine and stores a matchResultSchema row', async () => {
    tables['jobs'] = { data: { id: JOB_ID, title: 'SRE', company: 'Acme', location: 'BUD', description: 'AWS experience is required.', last_verified_at: '2026-11-01T00:00:00Z' }, error: null };
    tables['profiles'] = { data: profileRow(), error: null };
    tables['career_entries'] = { data: [], error: null };

    await expect(analyzeMatch(formWith())).rejects.toThrow(`/jobs/${JOB_ID}?analyzed=1`);

    // Deterministic candidate evidence is built from the REAL profile.
    expect(m.from).toHaveBeenCalledWith('profiles');
    expect(m.from).toHaveBeenCalledWith('career_entries');
    expect(m.from).toHaveBeenCalledWith('jobs');
    expect(m.from).toHaveBeenCalledWith('job_matches');
    // The stored analysis is upserted under the authenticated user.
    const upsertCall = m.from.mock.calls.find((c) => c[0] === 'job_matches');
    expect(upsertCall).toBeTruthy();
    expect(m.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: USER_ID, job_id: JOB_ID, provider: 'central-job-intelligence', model: 'deterministic-profile-match-v1' }),
      { onConflict: 'user_id,job_id' },
    );
  });

  it('scopes profile and career-entry queries to the authenticated user (no cross-user access)', async () => {
    tables['jobs'] = { data: { id: JOB_ID, title: 'SRE', company: 'Acme', location: 'BUD', description: 'AWS experience is required.', last_verified_at: null }, error: null };
    tables['profiles'] = { data: profileRow(), error: null };
    tables['career_entries'] = { data: [], error: null };

    await expect(analyzeMatch(formWith())).rejects.toThrow(`/jobs/${JOB_ID}?analyzed=1`);

    // Candidate identity comes from server-side auth (user.id), never the client form.
    expect(eqCalls.filter((c) => c.table === 'profiles' && c.column === 'user_id')).toEqual([
      { table: 'profiles', column: 'user_id', value: USER_ID },
    ]);
    expect(eqCalls.filter((c) => c.table === 'career_entries' && c.column === 'user_id')).toEqual([
      { table: 'career_entries', column: 'user_id', value: USER_ID },
    ]);
    // The job lookup is scoped to the client-supplied job id only.
    expect(eqCalls.filter((c) => c.table === 'jobs' && c.column === 'id')).toEqual([
      { table: 'jobs', column: 'id', value: JOB_ID },
    ]);
  });

  it('redirects to add-profile when the profile is missing and there are no career entries', async () => {
    tables['jobs'] = { data: { id: JOB_ID, title: 'SRE', company: 'Acme', location: 'BUD', description: 'AWS experience is required.', last_verified_at: null }, error: null };
    tables['profiles'] = { data: { summary: '', skills: '', updated_at: '2026-11-20T00:00:00Z' }, error: null };
    tables['career_entries'] = { data: [], error: null };

    await expect(analyzeMatch(formWith())).rejects.toThrow(`/jobs/${JOB_ID}?error=Add%20your%20background`);
    expect(m.from).not.toHaveBeenCalledWith('job_matches');
  });

  it('redirects on a malformed job id without querying the database', async () => {
    await expect(analyzeMatch(formWith('../../settings?x=1'))).rejects.toThrow('/jobs?error=Invalid%20job');
    expect(m.from).not.toHaveBeenCalled();
  });

  it('requires authentication before any database access', async () => {
    m.requireUser.mockRejectedValue(new Error('UNAUTHENTICATED'));
    await expect(analyzeMatch(formWith())).rejects.toThrow('UNAUTHENTICATED');
    expect(m.from).not.toHaveBeenCalled();
  });

  it('redirects when the job is unavailable', async () => {
    tables['jobs'] = { data: null, error: null };
    await expect(analyzeMatch(formWith())).rejects.toThrow('/jobs?error=Job%20not%20available');
    expect(m.from).not.toHaveBeenCalledWith('job_matches');
  });

  it('uses shared job intelligence without sending a candidate profile to job-extraction AI', async () => {
    tables['jobs'] = {
      data: {
        id: JOB_ID,
        title: 'SRE',
        company: 'Acme',
        location: 'BUD',
        source: 'jobtech_stream',
        description: 'AWS experience is required.',
        last_verified_at: null,
      },
      error: null,
    };
    tables['profiles'] = {
      data: profileRow({
        email: 'private@example.org',
        id: 'internal-profile-id',
      }),
      error: null,
    };
    tables['career_entries'] = {
      data: [
        { kind: 'work', title: 'SRE', organization: 'Acme', start_date: '2022-01-01', end_date: null, description: 'Ran AWS infrastructure.' },
      ],
      error: null,
    };

    await expect(analyzeMatch(formWith())).rejects.toThrow(`/jobs/${JOB_ID}?analyzed=1`);

    expect(m.ensureCentralJobIntelligence).toHaveBeenCalledTimes(1);
    const centralJob = m.ensureCentralJobIntelligence.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(centralJob).toMatchObject({
      id: JOB_ID,
      title: 'SRE',
      company: 'Acme',
      location: 'BUD',
      source: 'jobtech_stream',
      description: 'AWS experience is required.',
    });
    expect(JSON.stringify(centralJob)).not.toContain('Ada');
    expect(JSON.stringify(centralJob)).not.toContain('private@example.org');
    expect(JSON.stringify(centralJob)).not.toContain('internal-profile-id');
    expect(JSON.stringify(centralJob)).not.toContain('Ran AWS infrastructure.');
    expect(m.generateStructured).not.toHaveBeenCalled();

    expect(m.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: USER_ID,
        job_id: JOB_ID,
        provider: 'central-job-intelligence',
        model: 'deterministic-profile-match-v1',
        eligibility: expect.objectContaining({ scoringMethod: 'central_ai_personal_v1' }),
      }),
      { onConflict: 'user_id,job_id' },
    );
  });

  it('surfaces a save failure instead of silently succeeding', async () => {
    tables['jobs'] = { data: { id: JOB_ID, title: 'SRE', company: 'Acme', location: 'BUD', description: 'AWS experience is required.', last_verified_at: null }, error: null };
    tables['profiles'] = { data: profileRow(), error: null };
    tables['career_entries'] = { data: [], error: null };
    m.upsert.mockResolvedValue({ data: null, error: { message: 'db down' } });

    await expect(analyzeMatch(formWith())).rejects.toThrow(`/jobs/${JOB_ID}?error=Could%20not%20save%20analysis`);
    expect(m.revalidate).not.toHaveBeenCalled();
  });
});


  it('records feedback only for the authenticated user\'s current assessment and logs no job identifiers', async () => {
    const description = 'AWS experience is required.';
    const currentProfile = profileRow();
    const currentJob = {
      id: JOB_ID,
      description,
      active: true,
      last_verified_at: '2026-12-22T09:00:00Z',
      listing_snapshot_hash: 'job-snapshot-current',
    };
    const savedEligibility = { scoringMethod: 'central_ai_personal_v1', fitScore: 91 };
    tables['job_matches'] = {
      data: {
        eligibility: savedEligibility,
        eligibility_origin: 'server',
        profile_updated_at: currentProfile.updated_at,
        job_verified_at: currentJob.last_verified_at,
        job_snapshot_hash: currentJob.listing_snapshot_hash,
      },
      error: null,
    };
    tables['profiles'] = { data: { updated_at: currentProfile.updated_at }, error: null };
    tables['jobs'] = { data: currentJob, error: null };

    const form = new FormData();
    form.set('job_id', JOB_ID);
    form.set('feedback', 'accurate');
    form.set('return_to', '/opportunities?category=best&q=engineer&page=2');

    await expect(recordOpportunityFeedback(form)).rejects.toThrow(
      '/opportunities?q=engineer&category=best&page=2&feedback=recorded',
    );
    expect(eqCalls).toContainEqual({ table: 'job_matches', column: 'user_id', value: USER_ID });
    expect(eqCalls).toContainEqual({ table: 'job_matches', column: 'job_id', value: JOB_ID });
    expect(m.parsePersistedEligibility).toHaveBeenCalledWith(
      savedEligibility,
      contentHash(description),
    );
    expect(m.readCentralJobIntelligence).toHaveBeenCalledTimes(1);
    expect(m.logInfo).toHaveBeenCalledWith(
      expect.anything(),
      'activation.matching',
      'personal_match_feedback',
      {
        feedback: 'accurate',
        eligibility: 'QUALIFIED',
        fit_score: 91,
        evidence_confidence: 94,
        requirement_count: 1,
      },
    );
    const details = JSON.stringify(m.logInfo.mock.calls[0]?.[3] ?? {});
    expect(details).not.toContain(JOB_ID);
    expect(details).not.toContain('AWS experience');
  });

  it('rejects feedback for an assessment made against an older profile version', async () => {
    tables['job_matches'] = {
      data: {
        eligibility: { scoringMethod: 'central_ai_personal_v1' },
        eligibility_origin: 'server',
        profile_updated_at: '2026-12-20T00:00:00Z',
        job_verified_at: '2026-12-22T09:00:00Z',
        job_snapshot_hash: 'job-snapshot-current',
      },
      error: null,
    };
    tables['profiles'] = { data: { updated_at: '2026-12-22T10:00:00Z' }, error: null };
    tables['jobs'] = {
      data: {
        id: JOB_ID, description: 'AWS experience is required.', active: true,
        last_verified_at: '2026-12-22T09:00:00Z', listing_snapshot_hash: 'job-snapshot-current',
      },
      error: null,
    };
    const form = new FormData();
    form.set('job_id', JOB_ID);
    form.set('feedback', 'inaccurate');

    await expect(recordOpportunityFeedback(form)).rejects.toThrow(
      '/opportunities?error=This%20assessment%20is%20out%20of%20date',
    );
    expect(m.parsePersistedEligibility).not.toHaveBeenCalled();
    expect(m.logInfo).not.toHaveBeenCalled();
  });

  it('does not accept an externally supplied return URL', async () => {
    const profile = profileRow();
    tables['job_matches'] = {
      data: {
        eligibility: { scoringMethod: 'central_ai_personal_v1' },
        eligibility_origin: 'server',
        profile_updated_at: profile.updated_at,
        job_verified_at: '2026-12-22T09:00:00Z',
        job_snapshot_hash: 'job-snapshot-current',
      },
      error: null,
    };
    tables['profiles'] = { data: { updated_at: profile.updated_at }, error: null };
    tables['jobs'] = {
      data: {
        id: JOB_ID, description: 'AWS experience is required.', active: true,
        last_verified_at: '2026-12-22T09:00:00Z', listing_snapshot_hash: 'job-snapshot-current',
      },
      error: null,
    };
    const form = new FormData();
    form.set('job_id', JOB_ID);
    form.set('feedback', 'inaccurate');
    form.set('return_to', 'https://evil.example/collect');

    await expect(recordOpportunityFeedback(form)).rejects.toThrow('/opportunities?feedback=recorded');
  });

  it('rejects malformed or unauthenticated feedback before database access', async () => {
    const invalid = new FormData();
    invalid.set('job_id', 'not-a-uuid');
    invalid.set('feedback', 'accurate');
    await expect(recordOpportunityFeedback(invalid)).rejects.toThrow('/opportunities?error=Invalid%20match%20feedback');
    expect(m.from).not.toHaveBeenCalled();

    vi.clearAllMocks();
    m.requireUser.mockRejectedValue(new Error('UNAUTHENTICATED'));
    const form = new FormData();
    form.set('job_id', JOB_ID);
    form.set('feedback', 'accurate');
    await expect(recordOpportunityFeedback(form)).rejects.toThrow('UNAUTHENTICATED');
    expect(m.from).not.toHaveBeenCalled();
  });

// ===========================================================================
// 8. UI rendering — per-requirement status badges and labels.
// ===========================================================================
describe('Mission007 job detail UI', () => {
  function analysisWithQualifications(): MatchResult {
    return {
      score: 60,
      explanation: 'Mixed fit.',
      strengths: ['Python'],
      gaps: ['AWS certification'],
      eligibility_concerns: [],
      opportunities: [],
      evidence: {
        requirements: [],
        scoreCap: 15,
        reasons: [],
        unverifiedMandatory: ['Kubernetes experience'],
        contradictedMandatory: ['AWS certification'],
        contradictedClaims: [],
        unverifiedClaims: [],
      },
      qualifications: [
        { text: 'Python experience', quote: 'Python experience', kind: 'mandatory', category: 'experience', status: 'supported', rationale: 'supported' },
        { text: 'AWS certification', quote: 'AWS certification', kind: 'mandatory', category: 'certification', status: 'contradicted', rationale: 'contradicted' },
        { text: 'Kubernetes experience', quote: 'Kubernetes experience', kind: 'mandatory', category: 'experience', status: 'unverified', rationale: 'unverified' },
        { text: 'Team leadership', quote: 'Team leadership', kind: 'preferred', category: 'skill', status: 'equivalent', rationale: 'equivalent' },
      ],
      deterministicSummary:
        'Deterministic assessment: 1 requirement(s) are contradicted by your profile: AWS certification. Coverage is incomplete: 1 likely requirement statement(s) were not assessed by the qualification engine.',
      coverage: {
        complete: false,
        extractedCount: 4,
        unassessedCount: 1,
        unassessed: [
          {
            statement: '5 years of AWS experience',
            context: 'Requirements section',
            reason: 'The qualification parser did not extract this statement as a requirement, so it has not been assessed.',
          },
        ],
      },
      aiCommentary: {
        score: 95,
        explanation: 'AI says this is a perfect match.',
        strengths: ['Python'],
        gaps: [],
        eligibility_concerns: [],
        opportunities: [],
        nonAuthoritative: true,
      },
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    resetDb();
    m.requireUser.mockResolvedValue(authed());
    m.aiForTask.mockReturnValue({ adapter: {}, provider: 'groq', model: 'm' });
    m.trackedAdapter.mockResolvedValue({});
  });

  async function renderPage(
    jobLastVerifiedAt: string | null = '2026-11-20T09:00:00Z',
    currentSnapshotHash: string | null = 'snapshot-v1',
    savedJobVerifiedAt: string | null = '2026-11-20T09:00:00Z',
    savedSnapshotHash: string | null = 'snapshot-v1',
  ) {
    const description = 'x';
    const currentDescriptionHash = contentHash(description);
    const eligibility = {
      eligibility: 'QUALIFIED',
      fitScore: 60,
      confidenceScore: 95,
      components: [],
      requirements: [
        {
          text: 'Python experience', quote: 'Python experience', kind: 'mandatory',
          category: 'experience', context: 'Required experience', importance: 5,
          state: 'SATISFIED', profileFacts: ['Candidate-confirmed Python work'],
          missing: [], uncertain: [], contradictions: [], rationale: 'Directly supported by confirmed experience.',
        },
        {
          text: 'AWS certification', quote: 'AWS certification', kind: 'mandatory',
          category: 'certification', context: 'Required certification', importance: 5,
          state: 'CONFLICTED', profileFacts: [], missing: [], uncertain: [],
          contradictions: ['Candidate stated they do not hold this certification.'],
          rationale: 'The current profile contains an explicit contradiction.',
        },
        {
          text: 'Kubernetes experience', quote: 'Kubernetes experience', kind: 'mandatory',
          category: 'experience', context: 'Required experience', importance: 4,
          state: 'UNKNOWN', profileFacts: [], missing: [], uncertain: ['No confirmed evidence was found.'],
          contradictions: [], rationale: 'The profile does not contain enough evidence.',
        },
        {
          text: 'Team leadership', quote: 'Team leadership', kind: 'preferred',
          category: 'skill', context: 'Preferred capability', importance: 2,
          state: 'SATISFIED', profileFacts: ['Candidate-confirmed team coordination'],
          missing: [], uncertain: [], contradictions: [], rationale: 'Evidence supports this preference.',
        },
        {
          text: '5 years of AWS experience', quote: '5 years of AWS experience', kind: 'mandatory',
          category: 'experience', context: 'Requirements section', importance: 4,
          state: 'UNASSESSED', profileFacts: [], missing: [], uncertain: [], contradictions: [],
          rationale: 'The extraction did not assess this statement; no status has been inferred.',
        },
      ],
      evidence: { supported: ['Python'], missing: [], uncertain: [], contradicted: [] },
      recommendation: { attractive: ['Relevant experience'], disadvantages: [], uncertainties: [], improvements: [] },
      extractionComplete: false,
      experienceMonths: 36,
      scoringMethod: 'central_ai_personal_v1',
      centralJobEvaluation: { requirementCount: 4, confidence: 0.95, contentHash: currentDescriptionHash },
    };
    tables['jobs'] = {
      data: {
        id: JOB_ID, source: 'linkedin', title: 'SRE', company: 'Acme', location: 'BUD',
        description, listing_url: 'https://example.org', status: jobLastVerifiedAt ? 'ACTIVE_VERIFIED' : 'ACTIVE_UNVERIFIED',
        last_verified_at: jobLastVerifiedAt, listing_snapshot_hash: currentSnapshotHash,
        published_at: null, discovered_at: null, active: true,
      },
      error: null,
    };
    tables['job_matches'] = { data: {
      id: 'm1', user_id: USER_ID, job_id: JOB_ID, analysis: analysisWithQualifications(),
      eligibility, eligibility_origin: 'server', provider: 'deterministic', model: 'deterministic',
      profile_updated_at: '2026-11-20T10:00:00Z', job_verified_at: savedJobVerifiedAt,
      job_snapshot_hash: savedSnapshotHash, created_at: '2026-11-20T10:00:00Z',
    }, error: null };
    tables['profiles'] = { data: { updated_at: '2026-11-20T10:00:00Z' }, error: null };
    return renderToStaticMarkup(
      await JobDetail({
        params: Promise.resolve({ id: JOB_ID }),
        searchParams: Promise.resolve({ analyzed: '1' }),
      }),
    );
  }

  it('hides fit assessments when the source has no verification timestamp', async () => {
    const html = await renderPage(null, 'snapshot-v1', null, 'snapshot-v1');
    expect(html).toContain('no longer matches this saved assessment');
    expect(html).not.toContain('Qualification assessment');
    expect(html).not.toContain('/ 100');
  });

  it('hides saved assessments when a source without timestamps changes its listing snapshot', async () => {
    const html = await renderPage(null, 'snapshot-v2', null, 'snapshot-v1');
    expect(html).toContain('no longer matches this saved assessment');
    expect(html).not.toContain('Qualification assessment');
    expect(html).not.toContain('/ 100');
  });

  it('hides saved scores, evidence and commentary when the job has changed since analysis', async () => {
    const html = await renderPage('2026-11-21T09:00:00Z', 'snapshot-v1', '2026-11-20T09:00:00Z', 'snapshot-v1');
    expect(html).toContain('no longer matches this saved assessment');
    expect(html).toContain('Re-analyze');
    expect(html).not.toContain('Qualification assessment');
    expect(html).not.toContain('Python experience');
    expect(html).not.toContain('/ 100');
    expect(html).not.toContain('AI commentary (non-authoritative)');
  });

  it('renders each central evidence state label for its requirement', async () => {
    const html = await renderPage();
    expect(html).toContain('Qualification assessment');
    expect(html).toContain('Met');
    expect(html).toContain('Conflicting evidence');
    expect(html).toContain('Partially met / unknown');
    expect(html).toContain('Not assessed');
    expect(html).toContain('Preferred');
  });

  it('renders the requirement text and the preferred-requirement marker', async () => {
    const html = await renderPage();
    expect(html).toContain('Python experience');
    expect(html).toContain('AWS certification');
    expect(html).toContain('Kubernetes experience');
    expect(html).toContain('Team leadership');
    expect(html).toContain('Preferred');
  });

  it('renders the deterministic-only disclaimer and does not fabricate a score over 100', async () => {
    const html = await renderPage();
    expect(html).toContain('/ 100');
    expect(html).toContain('Deterministic status');
  });

  it('renders the fit disclaimer and incomplete-coverage warning for central assessments', async () => {
    const html = await renderPage();
    expect(html).toContain('Deterministic status');
    expect(html).toContain('Coverage is incomplete');
    expect(html).toContain('unassessed statements are not treated as satisfied');
  });

  it('labels incomplete coverage and explains that unassessed claims are not satisfied', async () => {
    const html = await renderPage();
    expect(html).toContain(
      'The fit score includes only job requirements assessed with candidate evidence;',
    );
    expect(html).toContain('unassessed statements are not treated as satisfied');
    expect(html).toContain('/ 100');
  });

  it('renders unassessed requirement statements as not assessed, with no invented status', async () => {
    const html = await renderPage();
    expect(html).toContain('5 years of AWS experience');
    expect(html).toContain('Not assessed');
    expect(html).toContain('The extraction did not assess this statement');
  });

  it('renders AI commentary separately and labels it non-authoritative', async () => {
    const html = await renderPage();
    expect(html).toContain('AI commentary (non-authoritative)');
    expect(html).toContain('AI says this is a perfect match.');
    expect(html).toContain('Evidence-backed');
  });

  it('does not render the assessment when no analysis exists', async () => {
    tables['jobs'] = {
      data: { id: JOB_ID, source: 'linkedin', title: 'SRE', company: 'Acme', location: 'BUD', description: 'x', listing_url: 'https://example.org', last_verified_at: null, published_at: null, discovered_at: null, active: true },
      error: null,
    };
    tables['job_matches'] = { data: null, error: null };
    tables['profiles'] = { data: { updated_at: '2026-11-20T10:00:00Z' }, error: null };
    const html = renderToStaticMarkup(
      await JobDetail({
        params: Promise.resolve({ id: JOB_ID }),
        searchParams: Promise.resolve({}),
      }),
    );
    expect(html).not.toContain('Qualification assessment');
    expect(html).toContain('Analyze match');
  });
});
