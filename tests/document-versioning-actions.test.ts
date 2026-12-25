/**
 * Document generation must return evidence-backed structured documents.
 * Manual text edits remain a separate, explicitly attested path.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));

const m = vi.hoisted(() => ({
  requireUser: vi.fn(),
  runAiStructuredTask: vi.fn(),
  hasAiAccess: vi.fn(),
  AiSpendCapError: class extends Error {},
  createDocumentVersion: vi.fn(),
  parseDocumentClaims: vi.fn(),
  validateUserAttestedClaims: vi.fn(),
  loadJobRequirements: vi.fn(),
  loadProfileEvidence: vi.fn(),
  sourceDocumentKind: 'cv' as 'cv' | 'cover_letter',
}));
vi.mock('@/lib/auth', () => ({ requireUser: m.requireUser }));
vi.mock('@/lib/ai/task-runner', () => ({
  runAiStructuredTask: m.runAiStructuredTask,
  AiSpendCapError: m.AiSpendCapError,
}));
vi.mock('@/lib/billing/access', () => ({ hasAiAccess: m.hasAiAccess }));
vi.mock('@/lib/jobs/requirements', () => ({ loadJobRequirements: m.loadJobRequirements }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => { throw new Error('REDIRECT ' + url); },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/applications/documents', () => ({
  createDocumentVersion: m.createDocumentVersion,
  parseDocumentClaims: m.parseDocumentClaims,
  validateUserAttestedClaims: m.validateUserAttestedClaims,
  loadProfileEvidence: m.loadProfileEvidence,
  EMPTY_CLAIMS: { skills: [], experience: [], education: [], languages: [], licenses: [], certifications: [], authorizations: [], user_attested_claims: [] },
}));

import { generateDocument, saveDocumentVersion, saveStructuredDocumentVersion } from '../src/app/actions';
import { parseApplicationDocumentContent } from '../src/lib/documents/application-document';

const USER_ID = '00000000-0000-4000-8000-000000000099';
const APP_ID = '11111111-1111-4111-8111-111111111111';
const CAREER_ID = '22222222-2222-4222-8222-222222222222';

const summary = 'Candidate profile: operations analyst with experience in operational reporting and process improvement.';
const careerDescription = 'Prepared weekly operational reports and processed invoice data.';

const cvDraft = {
  summary: {
    text: 'Operations analyst experienced in operational reporting and process improvement, with practical Python skills and experience preparing reliable team reports.',
    evidence: [{ source_ref: 'profile:summary', quote: 'operational reporting and process improvement' }],
  },
  selectedSkills: [
    { name: 'Python', evidence: [{ source_ref: 'profile:skills', quote: 'Python' }] },
    { name: 'Reporting', evidence: [{ source_ref: 'profile:skills', quote: 'Reporting' }] },
    { name: 'English C1', evidence: [{ source_ref: 'profile:languages', quote: 'English C1' }] },
  ],
  selectedCareerEntries: [{
    source_ref: 'career:' + CAREER_ID,
    bullets: [{
      text: 'Prepared weekly operational reports and processed invoice data.',
      evidence: [{ source_ref: 'career:' + CAREER_ID, quote: careerDescription }],
    }],
  }],
  coverLetterParagraphs: [],
};

const structuredCv = {
  format: 'meridian-application-document-v1',
  kind: 'cv',
  candidate: { name: 'Jordan Example', email: 'jordan@example.com', phone: '', location: 'Berlin', headline: 'Operations Analyst', website: '', linkedin: '' },
  target_role: 'Operations Analyst',
  company: 'Example GmbH',
  summary: { text: summary, evidence: [] },
  skills: [{ text: 'Python', evidence: [] }, { text: 'Reporting', evidence: [] }],
  experience: [{
    source_ref: 'career:' + CAREER_ID,
    title: 'Operations Assistant',
    organization: 'Example GmbH',
    start_date: 'Jan 2021',
    end_date: 'Jan 2023',
    bullets: [{ text: careerDescription, evidence: [] }],
  }],
  education: [],
  projects: [],
  additional: [],
  languages: [],
  licenses: [],
  certifications: [],
  tailoring: { represented_requirements: [], requirements_to_review: [] },
};

const coverLetterDraft = {
  coverLetterParagraphs: [
    {
      text: 'I am applying for the Operations Analyst role at Example GmbH because the posting emphasizes operational reporting and reliable data handling. The role’s combination of reporting, accurate data handling and stakeholder communication is a clear reason I want to explore the opportunity.',
      evidence: [
        { source_ref: 'job:title', quote: 'Operations Analyst' },
        { source_ref: 'job:company', quote: 'Example GmbH' },
        { source_ref: 'job:description', quote: 'operational reporting' },
      ],
    },
    {
      text: 'In my Operations Assistant role, I prepared weekly operational reports and processed invoice data. That work gave me practical experience organizing information into regular reports, a foundation relevant to the operational reporting and accurate data handling described in the posting. The position also calls for accurate data handling, so the reporting and invoice work I have already completed is relevant to the practical duties described.',
      evidence: [
        { source_ref: 'career:' + CAREER_ID, quote: careerDescription },
        { source_ref: 'job:description', quote: 'accurate data handling' },
      ],
    },
    {
      text: 'My confirmed profile also records Python alongside experience in reporting and process improvement. I would bring that combination to support careful information handling, clear updates for colleagues and continuous improvement in everyday reporting processes. These are areas I can discuss with specific examples, and I would be glad to explain how the combination fits the needs of the position.',
      evidence: [
        { source_ref: 'profile:summary', quote: 'operational reporting and process improvement' },
        { source_ref: 'profile:skills', quote: 'Python' },
      ],
    },
  ],
  requirementAssessments: [
    {
      requirement: 'operational reporting',
      status: 'transferable',
      evidence: [{ source_ref: 'career:' + CAREER_ID, quote: careerDescription }],
    },
    { requirement: 'SQL', status: 'not_evidenced', evidence: [] },
  ],
};

function queryBuilder(table: string, inserted: Record<string, unknown>[]) {
  const data = () => {
    if (table === 'application_documents') {
      return { id: 'doc-1', application_id: APP_ID, kind: m.sourceDocumentKind };
    }
    if (table === 'applications') {
      return {
        id: APP_ID,
        job_id: 'job-1',
        jobs: { title: 'Operations Analyst', company: 'Example GmbH', description: 'The role requires operational reporting, accurate data handling and stakeholder communication.' },
      };
    }
    if (table === 'profiles') {
      return {
        full_name: 'Jordan Example',
        headline: 'Operations Analyst',
        location: 'Berlin',
        summary,
        skills: 'Python, Reporting',
        languages: [{ language: 'English', level: 'C1' }],
        certifications: [],
      };
    }
    if (table === 'career_entries') {
      return [{
        id: CAREER_ID,
        kind: 'experience',
        title: 'Operations Assistant',
        organization: 'Example GmbH',
        start_date: '2021-01-01',
        end_date: '2023-01-01',
        description: careerDescription,
        review_state: 'accepted',
        verification_level: 'user_confirmed',
      }];
    }
    if (table === 'profile_field_sources') {
      return [
        { field: 'full_name', review_state: 'accepted', verification_level: 'user_confirmed' },
        { field: 'headline', review_state: 'accepted', verification_level: 'user_confirmed' },
        { field: 'location', review_state: 'accepted', verification_level: 'user_confirmed' },
        { field: 'summary', review_state: 'accepted', verification_level: 'user_confirmed' },
        { field: 'skills', review_state: 'accepted', verification_level: 'user_confirmed' },
        { field: 'languages', review_state: 'accepted', verification_level: 'user_confirmed' },
      ];
    }
    return [];
  };
  const builder: Record<string, unknown> = {
    select: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    order: vi.fn(() => builder),
    limit: vi.fn(() => builder),
    maybeSingle: vi.fn(async () => ({ data: data(), error: null })),
    insert: vi.fn((payload: Record<string, unknown>) => {
      inserted.push(payload);
      return builder;
    }),
    single: vi.fn(async () => ({ data: { id: 'doc-1', version_number: 1 }, error: null })),
    then: (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) =>
      Promise.resolve({ data: data(), error: null }).then(resolve, reject),
  };
  return builder;
}

function mockDb() {
  const inserted: Record<string, unknown>[] = [];
  const from = vi.fn((table: string) => queryBuilder(table, inserted));
  const rpc = vi.fn().mockResolvedValue({ data: null, error: null });
  return { db: { from, rpc } as never, inserted };
}
function formWith(kind: 'cv' | 'cover_letter') {
  const form = new FormData();
  form.set('application_id', APP_ID);
  form.set('kind', kind);
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  const { db } = mockDb();
  m.requireUser.mockResolvedValue({ db, user: { id: USER_ID, email: 'jordan@example.com' } });
  m.hasAiAccess.mockResolvedValue(true);
  m.loadProfileEvidence.mockResolvedValue({skills:['Python','Reporting'],licenses:['CPA'],certifications:['Lean Six Sigma Yellow Belt'],languages:[],workAuthorizations:[],experience:[],education:[]});
  m.loadJobRequirements.mockResolvedValue([
    { text: 'operational reporting' },
    { text: 'SQL' },
  ]);
  m.parseDocumentClaims.mockImplementation((input: unknown) => input);
  m.validateUserAttestedClaims.mockImplementation((content: string, claims: { user_attested_claims: string[] }) => {
    if (claims.user_attested_claims.length === 0) return ['missing claim ledger'];
    return claims.user_attested_claims.every((claim) => content.includes(claim)) ? [] : ['missing claim ledger'];
  });
  m.createDocumentVersion.mockResolvedValue({ documentId: 'doc-1', version: 3 });
  m.sourceDocumentKind = 'cv';
  m.runAiStructuredTask.mockImplementation(async (_db: unknown, _user: string, task: string) => ({
    value: task === 'cover_letter' ? coverLetterDraft : cvDraft,
    provider: 'groq',
    model: 'test-model',
    inputTokens: 300,
    outputTokens: 400,
  }));
});

describe('structured CV generation', () => {
  it('saves a formatted, role-specific document with source-linked facts', async () => {
    await expect(generateDocument(formWith('cv'))).rejects.toThrow(/REDIRECT.*saved=1.*v=3.*doc=doc-1/);
    expect(m.runAiStructuredTask).toHaveBeenCalledWith(
      expect.anything(),
      USER_ID,
      'cv',
      expect.objectContaining({ system: expect.stringContaining('Use confirmed candidate evidence for every claim') }),
      expect.anything(),
      { skipAccessCheck: true },
    );
    expect(m.createDocumentVersion).toHaveBeenCalledTimes(1);
    const saved = m.createDocumentVersion.mock.calls[0][1];
    const document = parseApplicationDocumentContent(saved.content);
    expect(document?.kind).toBe('cv');
    if (!document || document.kind !== 'cv') throw new Error('Expected structured CV');
    expect(document.candidate.name).toBe('Jordan Example');
    expect(document.skills.map((skill) => skill.text)).toEqual(['Python', 'Reporting']);
    expect(document.languages).toEqual([{ name: 'English', level: 'C1' }]);
    expect(document.licenses.map((item) => item.text)).toEqual(['CPA']);
    expect(document.certifications.map((item) => item.text)).toEqual(['Lean Six Sigma Yellow Belt']);
    expect(document.experience[0].bullets[0].text).toContain('operational reports');
    expect(saved.claims.skills).toEqual(['Python', 'Reporting']);
    expect(saved.claims.licenses).toEqual(['CPA']);
    expect(saved.claims.certifications).toEqual(['Lean Six Sigma Yellow Belt']);
    expect(saved.provider).toBe('groq');
  });
});

describe('structured cover letter generation', () => {
  it('saves a real letter with a role-specific opening and candidate evidence', async () => {
    await expect(generateDocument(formWith('cover_letter'))).rejects.toThrow(/REDIRECT.*saved=1/);
    const generationCall = m.runAiStructuredTask.mock.calls[0];
    expect(generationCall[3].prompt).toContain('exactly these two keys: "coverLetterParagraphs" and "requirementAssessments"');
    expect(Object.keys(generationCall[4].shape).sort()).toEqual(['coverLetterParagraphs', 'requirementAssessments']);
    const saved = m.createDocumentVersion.mock.calls[0][1];
    const document = parseApplicationDocumentContent(saved.content);
    expect(document?.kind).toBe('cover_letter');
    if (!document || document.kind !== 'cover_letter') throw new Error('Expected structured cover letter');
    expect(document.paragraphs).toHaveLength(4);
    expect(document.paragraphs[3].evidence).toEqual([]);
    expect(document.paragraphs[3].text).toContain('Thank you for considering my application');
    expect(document.paragraphs[0].text).toContain('Operations Analyst');
    expect(document.paragraphs[0].text).toContain('Example GmbH');
    expect(document.paragraphs.slice(1).some((paragraph) => paragraph.evidence.some((item) => item.source_ref.startsWith('profile:') || item.source_ref.startsWith('career:')))).toBe(true);
    expect(document.paragraphs.map((paragraph) => paragraph.text).join(' ')).not.toMatch(/i.?m sorry|couldn.t find/i);
  });

  it('uses the motivation note as writing context without adding it to the evidence sources', async () => {
    const motivation = 'I am genuinely interested in the company because its work makes complex services easier for people to use.';
    const form = formWith('cover_letter');
    form.set('candidate_brief', motivation);
    const value = {
      ...coverLetterDraft,
      coverLetterParagraphs: coverLetterDraft.coverLetterParagraphs.map((paragraph, index) =>
        index === 2
          ? {
              ...paragraph,
              text: paragraph.text + ' I am particularly interested in this company because it makes complex services easier for people to use.',
            }
          : paragraph,
      ),
    };
    m.runAiStructuredTask.mockResolvedValue({ value, provider: 'groq', model: 'test-model' });

    await expect(generateDocument(form)).rejects.toThrow(/REDIRECT.*saved=1/);
    const generationPrompt = m.runAiStructuredTask.mock.calls[0][3].prompt as string;
    expect(generationPrompt).toContain(motivation);
    expect(generationPrompt).not.toContain('candidate:brief');
    const generationSystem = m.runAiStructuredTask.mock.calls[0][3].system as string;
    expect(generationSystem).toContain('subjective first-person motivation or genuine interest');
    expect(generationSystem).toContain('must not be presented as an independently verified fact');
    const saved = m.createDocumentVersion.mock.calls[0][1];
    const document = parseApplicationDocumentContent(saved.content);
    expect(document?.kind).toBe('cover_letter');
    if (!document || document.kind !== 'cover_letter') throw new Error('Expected structured cover letter');
    expect(document.paragraphs[2].text).toContain('makes complex services easier for people to use');
    expect(document.paragraphs.flatMap((paragraph) => paragraph.evidence).some((item) => item.source_ref === 'candidate:brief')).toBe(false);
  });

  it('rejects a motivation note when the model cites it as an evidence source', async () => {
    const motivation = 'I am genuinely interested in the company because its work makes complex services easier for people to use.';
    const form = formWith('cover_letter');
    form.set('candidate_brief', motivation);
    m.runAiStructuredTask.mockResolvedValue({
      value: {
        ...coverLetterDraft,
        coverLetterParagraphs: coverLetterDraft.coverLetterParagraphs.map((paragraph, index) =>
          index === 2
            ? { ...paragraph, evidence: [...paragraph.evidence, { source_ref: 'candidate:brief', quote: motivation }] }
            : paragraph,
        ),
      },
      provider: 'groq',
      model: 'test-model',
    });

    await expect(generateDocument(form)).rejects.toThrow(/motivation%20note.*cannot%20be%20cited%20as%20candidate%20evidence/);
    expect(m.createDocumentVersion).not.toHaveBeenCalled();
  });

  it('rejects a motivation note used to support a job-requirement assessment', async () => {
    const motivation = 'I am genuinely interested in the company because its work makes complex services easier for people to use.';
    const form = formWith('cover_letter');
    form.set('candidate_brief', motivation);
    m.runAiStructuredTask.mockResolvedValue({
      value: {
        ...coverLetterDraft,
        requirementAssessments: [
          { requirement: 'operational reporting', status: 'transferable', evidence: [{ source_ref: 'candidate:brief', quote: motivation }] },
          coverLetterDraft.requirementAssessments[1],
        ],
      },
      provider: 'groq',
      model: 'test-model',
    });

    await expect(generateDocument(form)).rejects.toThrow(/motivation%20note.*cannot%20be%20cited%20as%20candidate%20evidence/);
    expect(m.createDocumentVersion).not.toHaveBeenCalled();
  });

  it('refuses to save a short refusal or generic non-letter response', async () => {
    m.runAiStructuredTask.mockResolvedValue({
      value: {
        ...coverLetterDraft,
        coverLetterParagraphs: [
          { text: 'I am sorry, but no relevant experience was found for this job.', evidence: [{ source_ref: 'job:description', quote: 'operational reporting' }] },
        ],
      },
      provider: 'groq',
      model: 'test-model',
    });
    await expect(generateDocument(formWith('cover_letter'))).rejects.toThrow(/quality%20checks/);
    expect(m.createDocumentVersion).not.toHaveBeenCalled();
  });
});

describe('evidence anchor handling', () => {
  it('accepts a short credential quote only when it exactly matches confirmed profile evidence', async () => {
    m.runAiStructuredTask.mockResolvedValue({
      value: {
        ...cvDraft,
        summary: {
          text: 'Operations analyst with a CPA credential and experience in reporting and process improvement.',
          evidence: [
            ...cvDraft.summary.evidence,
            { source_ref: 'profile:licenses', quote: 'CPA' },
          ],
        },
      },
      provider: 'groq',
      model: 'test-model',
    });
    await expect(generateDocument(formWith('cv'))).rejects.toThrow(/REDIRECT.*saved=1/);
    expect(m.createDocumentVersion).toHaveBeenCalledTimes(1);
  });

  it('still rejects a short quote that is not an exact confirmed profile item', async () => {
    m.runAiStructuredTask.mockResolvedValue({
      value: {
        ...cvDraft,
        summary: {
          text: 'Operations analyst with a CPA license and experience in reporting and process improvement.',
          evidence: [
            ...cvDraft.summary.evidence,
            { source_ref: 'profile:licenses', quote: 'CPX' },
          ],
        },
      },
      provider: 'groq',
      model: 'test-model',
    });
    await expect(generateDocument(formWith('cv'))).rejects.toThrow(/verifiable%20profile%20evidence/);
    expect(m.createDocumentVersion).not.toHaveBeenCalled();
  });
});

describe('manual document editing', () => {
  it('persists user-attested factual claims through the versioned document store', async () => {
    const form = formWith('cv');
    form.set('content', 'Manually edited CV. Managed a team of four engineers.');
    form.set('attested_claims', 'Managed a team of four engineers.');
    form.set('facts_confirmed', 'yes');
    await expect(saveDocumentVersion(form)).rejects.toThrow(/REDIRECT.*saved=1.*v=3.*doc=doc-1/);
    const saved = m.createDocumentVersion.mock.calls[0][1];
    expect(saved.content).toBe('Manually edited CV. Managed a team of four engineers.');
    expect(saved.provider).toBe('manual');
    expect(saved.claims.attestation).toBe('user_confirmed');
  });

  it('saves customized CV fields as a structured, user-attested version', async () => {
    m.sourceDocumentKind = 'cv';
    const form = formWith('cv');
    form.set('source_document_id', '33333333-3333-4333-8333-333333333333');
    form.set('structured_content', JSON.stringify(structuredCv));
    form.set('facts_confirmed', 'yes');
    await expect(saveStructuredDocumentVersion(form)).rejects.toThrow(/REDIRECT.*saved=1.*v=3.*doc=doc-1/);
    const saved = m.createDocumentVersion.mock.calls[0][1];
    const edited = parseApplicationDocumentContent(saved.content);
    expect(edited?.kind).toBe('cv');
    if (!edited || edited.kind !== 'cv') throw new Error('Expected structured CV');
    expect(edited.skills[0].evidence).toEqual([]);
    expect(edited.experience[0].bullets[0].evidence).toEqual([]);
    expect(saved.provider).toBe('manual');
    expect(saved.claims.attestation).toBe('user_confirmed');
    expect(saved.claims.user_attested_claims.length).toBeGreaterThan(0);
  });

  it('saves customized cover-letter paragraphs as a structured, user-attested version', async () => {
    m.sourceDocumentKind = 'cover_letter';
    const letter = {
      format: 'meridian-application-document-v1',
      kind: 'cover_letter',
      candidate: { name: 'Jordan Example', email: 'jordan@example.com', phone: '', location: 'Berlin', headline: '', website: '', linkedin: '' },
      target_role: 'Operations Analyst',
      company: 'Example GmbH',
      date: '24 December 2026',
      recipient: 'Hiring Team',
      paragraphs: [
        { text: 'I am applying for the Operations Analyst role at Example GmbH because the posting emphasizes operational reporting.', evidence: [] },
        { text: 'In my Operations Assistant role, I prepared weekly operational reports and processed invoice data.', evidence: [] },
        { text: 'I would welcome the opportunity to discuss how my reporting experience can support your team.', evidence: [] },
      ],
      sign_off: 'Kind regards,',
      tailoring: { represented_requirements: [], requirements_to_review: [] },
    };
    const form = formWith('cover_letter');
    form.set('source_document_id', '33333333-3333-4333-8333-333333333333');
    form.set('structured_content', JSON.stringify(letter));
    form.set('facts_confirmed', 'yes');
    await expect(saveStructuredDocumentVersion(form)).rejects.toThrow(/REDIRECT.*saved=1.*v=3.*doc=doc-1/);
    const saved = m.createDocumentVersion.mock.calls[0][1];
    const edited = parseApplicationDocumentContent(saved.content);
    expect(edited?.kind).toBe('cover_letter');
    if (!edited || edited.kind !== 'cover_letter') throw new Error('Expected structured cover letter');
    expect(edited.paragraphs[0].text).toContain('Example GmbH');
    expect(edited.paragraphs.every((paragraph) => paragraph.evidence.length === 0)).toBe(true);
    expect(saved.claims.attestation).toBe('user_confirmed');
  });

  it('refuses a manual version without itemized factual claims', async () => {
    const form = formWith('cv');
    form.set('content', 'Managed a team of four engineers.');
    form.set('facts_confirmed', 'yes');
    await expect(saveDocumentVersion(form)).rejects.toThrow(/List%20each%20factual%20claim/);
    expect(m.createDocumentVersion).not.toHaveBeenCalled();
  });
});
