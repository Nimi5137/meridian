import { describe, expect, it } from 'vitest';
import {
  applicationDocumentToBlocks,
  applicationDocumentToPlainText,
  applicationDocumentWordCount,
  evidenceQuoteExists,
  parseApplicationDocumentContent,
} from '../src/lib/documents/application-document';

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
