import { describe, expect, it } from 'vitest';
import {
  applicationDocumentToBlocks,
  applicationDocumentToPlainText,
  applicationDocumentWordCount,
  evidenceQuoteExists,
  generatedCoverLetterDraftSchema,
  parseApplicationDocumentContent,
} from '../src/lib/documents/application-document';
import { normalizeCvSectionOrder, resolveRequirementCoverage } from '../src/lib/documents/document-quality';

const cv = {
  format: 'meridian-application-document-v1',
  kind: 'cv',
  candidate: { name: 'Jordan Example', email: 'jordan@example.com', phone: '', location: 'Berlin', headline: 'Operations Analyst', website: '', linkedin: '' },
  target_role: 'Operations Analyst',
  company: 'Example GmbH',
  summary: { text: 'Operations professional experienced in reporting and process improvement.', evidence: [{ source_ref: 'profile:summary', quote: 'Reporting and process improvement experience.' }] },
  skills: [{ text: 'Reporting', evidence: [{ source_ref: 'profile:skills', quote: 'Reporting' }] }],
  experience: [{ source_ref: 'career:1', title: 'Operations Assistant', organization: 'Example GmbH', start_date: '2022', end_date: '2024', bullets: [{ text: 'Prepared weekly operational reports for the team.', evidence: [{ source_ref: 'career:1', quote: 'Prepared weekly operational reports.' }] }] }],
  education: [],
  projects: [],
  additional: [],
  languages: [{ name: 'English', level: 'C1' }],
  certifications: [],
  tailoring: { represented_requirements: ['Reporting'], requirements_to_review: ['SQL'] },
};

describe('evidence quote validation', () => {
  it('requires substantive source excerpts instead of arbitrary one-character matches', () => {
    expect(evidenceQuoteExists('worked in reporting', 'Previously worked in reporting and operations.')).toBe(true);
    expect(evidenceQuoteExists('r', 'Previously worked in reporting and operations.')).toBe(false);
  });
});

describe('compact cover-letter generation schema', () => {
  it('accepts a letter response without unused CV-only fields', () => {
    const result = generatedCoverLetterDraftSchema.safeParse({
      coverLetterParagraphs: [
        { text: 'I am applying for this role because the company focuses on practical engineering challenges.', evidence: [{ source_ref: 'candidate:brief', quote: 'I enjoy practical engineering challenges.' }] },
        { text: 'My confirmed project work gives me a relevant foundation for the responsibilities described in the posting.', evidence: [{ source_ref: 'career:project', quote: 'Built a working prototype for a university project.' }] },
        { text: 'I would welcome the opportunity to discuss how my experience could contribute to the team.', evidence: [{ source_ref: 'profile:summary', quote: 'Experience with project work and technical problem solving.' }] },
      ],
      requirementAssessments: [],
    });
    expect(result.success).toBe(true);
    expect(Object.keys(generatedCoverLetterDraftSchema.shape).sort()).toEqual([
      'coverLetterParagraphs', 'requirementAssessments',
    ]);
  });
});

describe('structured application document content', () => {
  it('parses a structured CV and renders real section blocks', () => {
    const content = JSON.stringify(cv);
    const parsed = parseApplicationDocumentContent(content);
    expect(parsed?.kind).toBe('cv');
    expect(applicationDocumentToBlocks(content).map((block) => block.type)).toContain('heading');
    expect(applicationDocumentToPlainText(content)).toContain('Professional Experience');
    expect(applicationDocumentToPlainText(content)).toContain('Prepared weekly operational reports');
  });

  it('renders a structured cover letter as a complete letter', () => {
    const letter = {
      format: 'meridian-application-document-v1',
      kind: 'cover_letter',
      candidate: { name: 'Jordan Example', email: 'jordan@example.com', phone: '', location: 'Berlin', headline: '', website: '', linkedin: '' },
      target_role: 'Operations Analyst',
      company: 'Example GmbH',
      date: '24 December 2026',
      recipient: 'Hiring Team',
      paragraphs: [
        { text: 'I am applying for the Operations Analyst role at Example GmbH because the role emphasizes operational reporting.', evidence: [{ source_ref: 'job:description', quote: 'operational reporting' }] },
        { text: 'My background includes preparing weekly operational reports and organizing workflow information.', evidence: [{ source_ref: 'career:1', quote: 'Prepared weekly operational reports.' }] },
        { text: 'I would welcome the opportunity to discuss how this experience can support your team.', evidence: [{ source_ref: 'profile:summary', quote: 'Reporting and process improvement experience.' }] },
      ],
      sign_off: 'Kind regards,',
      tailoring: { represented_requirements: ['Reporting'], requirements_to_review: [], },
    };
    const content = JSON.stringify(letter);
    expect(parseApplicationDocumentContent(content)?.kind).toBe('cover_letter');
    expect(applicationDocumentToPlainText(content)).toContain('Dear Hiring Team,');
    expect(applicationDocumentWordCount(content)).toBeGreaterThan(30);
  });

  it('parses manually edited structured documents with cleared AI evidence', () => {
    const manualCv = {
      ...cv,
      summary: cv.summary ? { ...cv.summary, evidence: [] } : null,
      skills: cv.skills.map((item) => ({ ...item, evidence: [] })),
      experience: cv.experience.map((entry) => ({
        ...entry,
        bullets: entry.bullets.map((bullet) => ({ ...bullet, evidence: [] })),
      })),
      tailoring: { represented_requirements: [], requirements_to_review: [] },
    };
    expect(parseApplicationDocumentContent(JSON.stringify(manualCv))?.kind).toBe('cv');

    const manualLetter = {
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
    expect(parseApplicationDocumentContent(JSON.stringify(manualLetter))?.kind).toBe('cover_letter');
  });

  it('falls back safely to older plain-text documents', () => {
    const blocks = applicationDocumentToBlocks('Jordan Example\nPROFESSIONAL EXPERIENCE\nOperations Analyst');
    expect(blocks[0].type).toBe('title');
    expect(blocks[1].type).toBe('heading');
    expect(parseApplicationDocumentContent('not-json')).toBeNull();
  });
});


describe('role-aware CV layout', () => {
  it('normalizes a model-selected section order and appends every omitted section once', () => {
    expect(normalizeCvSectionOrder(['projects', 'education', 'projects'])).toEqual([
      'projects', 'education', 'experience', 'additional',
    ]);
    expect(normalizeCvSectionOrder(null)).toEqual([
      'experience', 'education', 'projects', 'additional',
    ]);
  });

  it('renders the candidate-selected career section order in the actual preview text', () => {
    const reordered = {
      ...cv,
      section_order: ['education', 'projects', 'experience', 'additional'],
      education: [{
        source_ref: 'career:edu',
        title: 'BSc Operations',
        organization: 'Example University',
        start_date: '2019',
        end_date: '2022',
        bullets: [],
      }],
      projects: [{
        source_ref: 'career:project',
        title: 'Reporting project',
        organization: 'Example University',
        start_date: '2021',
        end_date: '2022',
        bullets: [],
      }],
    };
    const headings = applicationDocumentToBlocks(JSON.stringify(reordered))
      .filter((block) => block.type === 'heading')
      .map((block) => block.text);
    expect(headings.indexOf('Education')).toBeLessThan(headings.indexOf('Projects'));
    expect(headings.indexOf('Projects')).toBeLessThan(headings.indexOf('Professional Experience'));
  });
});

describe('evidence-backed requirement coverage', () => {
  const requirements = ['Three years of customer support', 'German language proficiency'];
  const assessments = [
    {
      requirement: 'Three years of customer support',
      status: 'demonstrated' as const,
      evidence: [{ source_ref: 'career:1', quote: 'Handled customer support requests across multiple channels.' }],
    },
    {
      requirement: 'German language proficiency',
      status: 'listed' as const,
      evidence: [{ source_ref: 'profile:skills', quote: 'German B2' }],
    },
  ];

  it('maps every requirement one-to-one and derives the represented/review groups', () => {
    expect(resolveRequirementCoverage(requirements, assessments)).toEqual({
      assessment_status: 'complete',
      requirement_assessments: assessments,
      represented_requirements: requirements,
      requirements_to_review: [],
    });
  });

  it('fails closed when the model omits a requirement or duplicates one', () => {
    const partial = resolveRequirementCoverage(requirements, assessments.slice(0, 1));
    expect(partial.assessment_status).toBe('unavailable');
    expect(partial.represented_requirements).toEqual([]);
    expect(partial.requirements_to_review).toEqual(requirements);

    const duplicate = resolveRequirementCoverage(requirements, [assessments[0], {
      ...assessments[1],
      requirement: 'THREE YEARS OF CUSTOMER SUPPORT',
    }]);
    expect(duplicate.assessment_status).toBe('unavailable');
    expect(duplicate.represented_requirements).toEqual([]);
  });

  it('does not allow a not-evidenced item to carry evidence', () => {
    const invalid = resolveRequirementCoverage(['SQL'], [{
      requirement: 'SQL',
      status: 'not_evidenced',
      evidence: [{ source_ref: 'career:1', quote: 'Used SQL to prepare reports.' }],
    }]);
    expect(invalid.assessment_status).toBe('unavailable');
    expect(invalid.represented_requirements).toEqual([]);
  });

  it('keeps transferable evidence separate from directly demonstrated requirements', () => {
    const coverage = resolveRequirementCoverage(['Stakeholder management'], [{
      requirement: 'Stakeholder management',
      status: 'transferable',
      evidence: [{ source_ref: 'career:1', quote: 'Coordinated reporting updates with multiple departments.' }],
    }]);
    expect(coverage.represented_requirements).toEqual([]);
    expect(coverage.requirements_to_review).toEqual(['Stakeholder management']);
    expect(coverage.requirement_assessments[0].status).toBe('transferable');
  });
});
