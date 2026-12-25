import { z } from 'zod';
import { CV_SECTION_IDS, normalizeCvSectionOrder } from './document-quality';

export const evidenceLinkSchema = z.object({
  source_ref: z.string().min(1).max(160),
  quote: z.string().trim().min(1).max(1200),
});
export type EvidenceLink = z.infer<typeof evidenceLinkSchema>;

export const requirementAssessmentSchema = z.object({
  requirement: z.string().trim().min(1).max(240),
  status: z.enum(['demonstrated', 'listed', 'transferable', 'not_evidenced']),
  evidence: z.array(evidenceLinkSchema).max(3),
});
export type RequirementAssessment = z.infer<typeof requirementAssessmentSchema>;

const tailoringSchema = z.object({
  represented_requirements: z.array(z.string().max(240)).max(30),
  requirements_to_review: z.array(z.string().max(240)).max(30),
  assessment_status: z.enum(['complete', 'unavailable']).default('unavailable'),
  requirement_assessments: z.array(requirementAssessmentSchema).max(30).default([]),
  candidate_brief: z.string().max(1500).default(''),
});

export const generatedApplicationDocumentDraftSchema = z.object({
  summary: z.object({
    text: z.string().trim().min(30).max(900),
    evidence: z.array(evidenceLinkSchema).min(1).max(5),
  }).nullable(),
  selectedSkills: z.array(z.object({
    name: z.string().trim().min(1).max(100),
    evidence: z.array(evidenceLinkSchema).min(1).max(2),
  })).max(30),
  selectedCareerEntries: z.array(z.object({
    source_ref: z.string().min(1).max(160),
    bullets: z.array(z.object({
      text: z.string().trim().min(20).max(500),
      evidence: z.array(evidenceLinkSchema).min(1).max(3),
    })).max(5),
  })).max(50),
  coverLetterParagraphs: z.array(z.object({
    text: z.string().trim().min(30).max(1200),
    evidence: z.array(evidenceLinkSchema).min(1).max(5),
  })).max(4),
  sectionOrder: z.array(z.enum(CV_SECTION_IDS)).max(4).optional(),
  requirementAssessments: z.array(requirementAssessmentSchema).max(30).optional(),
});
export type GeneratedApplicationDocumentDraft = z.infer<typeof generatedApplicationDocumentDraftSchema>;

// Cover letters use a deliberately smaller response contract than CVs. This
// avoids forcing the model to emit unused CV sections and reduces structured
// output failures on smaller/strict-JSON models.
export const generatedCoverLetterDraftSchema = z.object({
  coverLetterParagraphs: z.array(z.object({
    text: z.string().trim().min(30).max(1200),
    evidence: z.array(evidenceLinkSchema).min(1).max(5),
  })).min(2).max(3),
  requirementAssessments: z.array(requirementAssessmentSchema).max(30),
});
export type GeneratedCoverLetterDraft = z.infer<typeof generatedCoverLetterDraftSchema>;

const candidateSchema = z.object({
  name: z.string().max(160).default(''),
  email: z.string().max(320).default(''),
  phone: z.string().max(80).default(''),
  location: z.string().max(180).default(''),
  headline: z.string().max(180).default(''),
  website: z.string().max(300).default(''),
  linkedin: z.string().max(300).default(''),
  photo_path: z.string().max(512).nullable().default(null),
  include_photo: z.boolean().default(false),
});

const careerItemSchema = z.object({
  source_ref: z.string().min(1).max(160),
  title: z.string().min(1).max(200),
  organization: z.string().max(200).default(''),
  start_date: z.string().max(40).default(''),
  end_date: z.string().max(40).default(''),
  bullets: z.array(z.object({
    text: z.string().min(1).max(500),
    evidence: z.array(evidenceLinkSchema).max(3),
  })).max(5),
});

const evidencedTextSchema = z.object({
  text: z.string().trim().min(1).max(1000),
  evidence: z.array(evidenceLinkSchema).max(5),
});

const cvDocumentSchema = z.object({
  format: z.literal('meridian-application-document-v1'),
  kind: z.literal('cv'),
  candidate: candidateSchema,
  target_role: z.string().max(200).default(''),
  company: z.string().max(200).default(''),
  section_order: z.array(z.enum(CV_SECTION_IDS)).length(4).default(['experience', 'education', 'projects', 'additional']),
  summary: evidencedTextSchema.nullable(),
  skills: z.array(evidencedTextSchema).max(30),
  experience: z.array(careerItemSchema).max(50),
  education: z.array(careerItemSchema).max(30),
  projects: z.array(careerItemSchema).max(30),
  additional: z.array(careerItemSchema).max(30),
  languages: z.array(z.object({ name: z.string().min(1).max(100), level: z.string().max(40) })).max(20),
  licenses: z.array(evidencedTextSchema).max(50).default([]),
  certifications: z.array(evidencedTextSchema).max(50).default([]),
  tailoring: tailoringSchema,
});
const coverLetterDocumentSchema = z.object({
  format: z.literal('meridian-application-document-v1'),
  kind: z.literal('cover_letter'),
  candidate: candidateSchema,
  target_role: z.string().min(1).max(200),
  company: z.string().min(1).max(200),
  date: z.string().max(80),
  recipient: z.string().max(160).default('Hiring Team'),
  paragraphs: z.array(evidencedTextSchema).min(3).max(4),
  sign_off: z.string().max(80).default('Kind regards,'),
  tailoring: tailoringSchema,
});

export const applicationDocumentSchema = z.discriminatedUnion('kind', [
  cvDocumentSchema,
  coverLetterDocumentSchema,
]);
export type ApplicationDocument = z.infer<typeof applicationDocumentSchema>;
export type CvApplicationDocument = z.infer<typeof cvDocumentSchema>;
export type CoverLetterApplicationDocument = z.infer<typeof coverLetterDocumentSchema>;

export type DocumentBlock = {
  type: 'title' | 'subtitle' | 'contact' | 'heading' | 'meta' | 'paragraph' | 'bullet' | 'spacer' | 'salutation' | 'signoff';
  text: string;
};

export function parseApplicationDocumentContent(content: string): ApplicationDocument | null {
  if (!content || content.length > 30000) return null;
  try {
    const value: unknown = JSON.parse(content);
    const parsed = applicationDocumentSchema.safeParse(value);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Return a photo path only for an explicitly photo-enabled CV owned by this user. */
export function getApplicationDocumentPhotoPath(content: string, ownerId: string): string | null {
  const document = parseApplicationDocumentContent(content);
  if (!document || document.kind !== 'cv' || !document.candidate.include_photo) return null;
  const path = document.candidate.photo_path;
  const prefix = ownerId + '/profile-photos/';
  if (!path || !path.startsWith(prefix)) return null;
  const filename = path.slice(prefix.length);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|png)$/i.test(filename)
    ? path
    : null;
}

function addContactBlocks(candidate: z.infer<typeof candidateSchema>, blocks: DocumentBlock[]) {
  const values = [candidate.email, candidate.phone, candidate.location, candidate.linkedin, candidate.website].filter(Boolean);
  if (values.length) blocks.push({ type: 'contact', text: values.join('  |  ') });
}

function addCareerBlocks(title: string, entries: z.infer<typeof careerItemSchema>[], blocks: DocumentBlock[]) {
  if (!entries.length) return;
  blocks.push({ type: 'heading', text: title });
  for (const entry of entries) {
    blocks.push({ type: 'subtitle', text: entry.title });
    const details = [entry.organization, entry.start_date && entry.end_date ? entry.start_date + ' – ' + entry.end_date : (entry.start_date || entry.end_date)].filter(Boolean);
    if (details.length) blocks.push({ type: 'meta', text: details.join('  |  ') });
    for (const bullet of entry.bullets) blocks.push({ type: 'bullet', text: bullet.text });
  }
}

export function applicationDocumentToBlocks(content: string): DocumentBlock[] {
  const document = parseApplicationDocumentContent(content);
  if (!document) {
    return content.replace(/\r\n?/g, '\n').split('\n').map((line, index) => {
      const trimmed = line.trim();
      if (!trimmed) return { type: 'spacer', text: '' };
      if (index === 0) return { type: 'title', text: trimmed };
      if (/^(professional summary|professional experience|work experience|employment history|profile|summary|experience|employment|education|skills|certifications|projects|languages|volunteering|publications|awards|additional information|references)$/i.test(trimmed)) {
        return { type: 'heading', text: trimmed };
      }
      return { type: 'paragraph', text: trimmed };
    });
  }

  const blocks: DocumentBlock[] = [];
  if (document.kind === 'cv') {
    blocks.push({ type: 'title', text: document.candidate.name || 'Candidate name' });
    blocks.push({ type: 'subtitle', text: document.candidate.headline || document.target_role || 'Professional profile' });
    addContactBlocks(document.candidate, blocks);
    if (document.summary) {
      blocks.push({ type: 'heading', text: 'Professional Summary' });
      blocks.push({ type: 'paragraph', text: document.summary.text });
    }
    if (document.skills.length) {
      blocks.push({ type: 'heading', text: 'Core Skills' });
      blocks.push({ type: 'paragraph', text: document.skills.map((skill) => skill.text).join('  ·  ') });
    }
    const careerSections = {
      experience: ['Professional Experience', document.experience] as const,
      education: ['Education', document.education] as const,
      projects: ['Projects', document.projects] as const,
      additional: ['Additional Experience', document.additional] as const,
    };
    for (const section of normalizeCvSectionOrder(document.section_order)) {
      const [heading, entries] = careerSections[section];
      addCareerBlocks(heading, entries, blocks);
    }
    if (document.languages.length) {
      blocks.push({ type: 'heading', text: 'Languages' });
      blocks.push({ type: 'paragraph', text: document.languages.map((item) => item.level ? item.name + ' — ' + item.level : item.name).join('  ·  ') });
    }
    if (document.licenses.length) {
      blocks.push({ type: 'heading', text: 'Licenses' });
      for (const item of document.licenses) blocks.push({ type: 'bullet', text: item.text });
    }
    if (document.certifications.length) {
      blocks.push({ type: 'heading', text: 'Certifications' });
      for (const item of document.certifications) blocks.push({ type: 'bullet', text: item.text });
    }
    return blocks;
  }

  blocks.push({ type: 'title', text: document.candidate.name || 'Candidate name' });
  addContactBlocks(document.candidate, blocks);
  blocks.push({ type: 'spacer', text: '' });
  blocks.push({ type: 'meta', text: document.date });
  blocks.push({ type: 'paragraph', text: document.company });
  blocks.push({ type: 'meta', text: 'Re: ' + document.target_role });
  blocks.push({ type: 'salutation', text: 'Dear ' + document.recipient + ',' });
  for (const paragraph of document.paragraphs) blocks.push({ type: 'paragraph', text: paragraph.text });
  blocks.push({ type: 'signoff', text: document.sign_off });
  blocks.push({ type: 'paragraph', text: document.candidate.name || 'Candidate name' });
  return blocks;
}

export function applicationDocumentToPlainText(content: string): string {
  return applicationDocumentToBlocks(content).map((block) => {
    if (block.type === 'spacer') return '';
    return block.type === 'bullet' ? '• ' + block.text : block.text;
  }).join('\n');
}

export function applicationDocumentWordCount(content: string): number {
  const text = applicationDocumentToPlainText(content).trim();
  return text ? text.split(/\s+/).length : 0;
}

export function normalizeEvidenceText(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
}

export function evidenceQuoteExists(quote: string, source: string): boolean {
  const normalizedQuote = normalizeEvidenceText(quote);
  return normalizedQuote.length >= 8 && normalizeEvidenceText(source).includes(normalizedQuote);
}

export function getApplicationDocumentEvidence(document: ApplicationDocument): EvidenceLink[] {
  const evidence: EvidenceLink[] = [];
  const add = (item: { evidence: EvidenceLink[] } | null | undefined) => {
    if (item) evidence.push(...item.evidence);
  };
  if (document.kind === 'cv') {
    add(document.summary);
    document.skills.forEach(add);
    document.licenses.forEach(add);
    document.certifications.forEach(add);
    [...document.experience, ...document.education, ...document.projects, ...document.additional]
      .forEach((entry) => entry.bullets.forEach(add));
  } else {
    document.paragraphs.forEach(add);
  }
  return evidence;
}
