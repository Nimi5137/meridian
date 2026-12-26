import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { applicationDocumentToBlocks, parseApplicationDocumentContent, type ApplicationDocument, type DocumentBlock } from './application-document';
import { normalizeCvSectionOrder } from './document-quality';
import type { ProfilePhotoAsset } from './profile-photo';

const FONT = 'Arial';
const INK = '243B43';
const DEEP = '173A45';
const GREEN = '477F72';
const MUTED = '687873';
const RULE = 'DCE8E2';
const BODY_SIZE = 21; // docx uses half-points: 21 = 10.5 pt.

function textRun(text: string, options: {
  size?: number;
  color?: string;
  bold?: boolean;
  italics?: boolean;
} = {}): TextRun {
  return new TextRun({
    text,
    font: FONT,
    size: options.size ?? BODY_SIZE,
    color: options.color ?? INK,
    bold: options.bold,
    italics: options.italics,
  });
}

function nameParagraph(name: string): Paragraph {
  return new Paragraph({
    children: [textRun(name || 'Your name', { size: 50, color: DEEP, bold: true })],
    spacing: { before: 0, after: 55 },
    keepNext: true,
  });
}

function subtitleParagraph(value: string): Paragraph {
  return new Paragraph({
    children: [textRun(value, { size: 23, color: GREEN, bold: true })],
    spacing: { before: 0, after: 80 },
    keepNext: true,
  });
}

function contactParagraph(value: string): Paragraph | null {
  if (!value) return null;
  return new Paragraph({
    children: [textRun(value, { size: 18, color: MUTED })],
    spacing: { before: 0, after: 120 },
    keepNext: true,
  });
}

function headerContent(document: ApplicationDocument, photo?: ProfilePhotoAsset): Array<Paragraph | Table> {
  const candidate = document.candidate;
  const contact = [
    candidate.email,
    candidate.phone,
    candidate.location,
    candidate.linkedin,
    candidate.website,
  ].filter(Boolean).join('  |  ');
  const name = nameParagraph(candidate.name);
  const tagline = document.kind === 'cv'
    ? subtitleParagraph(candidate.headline || document.target_role || 'Professional profile')
    : null;
  const contactLine = contactParagraph(contact);

  const leftChildren = [name, ...(tagline ? [tagline] : []), ...(contactLine ? [contactLine] : [])];
  const includePhoto = document.kind === 'cv' && candidate.include_photo && !!photo;
  if (!includePhoto || !photo) return leftChildren;

  // A little more visual weight makes the optional portrait useful without
  // crowding the candidate's name or contact details.
  const scale = Math.min(106 / photo.width, 128 / photo.height);
  const image = new ImageRun({
    type: photo.extension === 'jpg' ? 'jpg' : 'png',
    data: Buffer.from(photo.bytes),
    transformation: {
      width: Math.max(1, photo.width * scale),
      height: Math.max(1, photo.height * scale),
    },
  });
  const imageParagraph = new Paragraph({
    alignment: AlignmentType.RIGHT,
    children: [image],
    spacing: { before: 0, after: 0 },
  });
  const noBorder = { style: BorderStyle.NIL, size: 0, color: 'FFFFFF' };
  const headerTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: [8000, 2106],
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({ children: leftChildren }),
          new TableCell({ children: [imageParagraph] }),
        ],
      }),
    ],
    borders: {
      top: noBorder,
      bottom: noBorder,
      left: noBorder,
      right: noBorder,
      insideHorizontal: noBorder,
      insideVertical: noBorder,
    },
  });
  return [headerTable];
}

function ruleParagraph(): Paragraph {
  return new Paragraph({
    children: [textRun('', { size: 2 })],
    spacing: { before: 0, after: 100 },
    border: { bottom: { color: RULE, space: 1, style: BorderStyle.SINGLE, size: 8 } },
  });
}

function sectionHeading(value: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    children: [textRun(value.toLocaleUpperCase(), { size: 19, color: GREEN, bold: true })],
    spacing: { before: 220, after: 85 },
    border: { bottom: { color: RULE, space: 4, style: BorderStyle.SINGLE, size: 5 } },
    keepNext: true,
  });
}

function bodyParagraph(value: string, after = 105): Paragraph {
  return new Paragraph({
    children: [textRun(value)],
    spacing: { before: 0, after, line: 280 },
    widowControl: true,
  });
}

function metaParagraph(value: string, after = 50): Paragraph {
  return new Paragraph({
    children: [textRun(value, { size: 18, color: MUTED })],
    spacing: { before: 0, after },
    keepNext: true,
  });
}

function bulletParagraph(value: string): Paragraph {
  return new Paragraph({
    children: [textRun(value)],
    bullet: { level: 0 },
    indent: { left: 340, hanging: 180 },
    spacing: { before: 0, after: 55, line: 270 },
    widowControl: true,
  });
}

function normalizeEducationText(value: string): string {
  return value.normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/\\b(an area of|area of)\\b/g, '')
    .replace(/[^\\p{L}\\p{N}]+/gu, ' ')
    .replace(/\\s+/g, ' ')
    .trim();
}

function isRedundantEducationBullet(title: string, bullet: string): boolean {
  const withoutLeadVerb = bullet.replace(/^(?:completed|earned|obtained|received|graduated with)\\s+/i, '');
  return normalizeEducationText(title) === normalizeEducationText(bullet)
    || normalizeEducationText(title) === normalizeEducationText(withoutLeadVerb);
}

function careerEntry(
  entry: { title: string; organization: string; start_date: string; end_date: string; bullets: Array<{ text: string }> },
  options: { suppressRedundantEducationBullets?: boolean } = {},
): Paragraph[] {
  // Put the role/qualification on its own line. Long employers and institutions
  // can then wrap independently instead of colliding with the title.
  const paragraphs = [new Paragraph({
    children: [textRun(entry.title, { size: 22, color: DEEP, bold: true })],
    spacing: { before: 105, after: 20 },
    keepNext: true,
  })];
  const dates = [entry.start_date, entry.end_date].filter(Boolean).join(' – ');
  const details = [entry.organization, dates].filter(Boolean).join('  ·  ');
  const bullets = options.suppressRedundantEducationBullets
    ? entry.bullets.filter((bullet) => !isRedundantEducationBullet(entry.title, bullet.text))
    : entry.bullets;
  if (details) paragraphs.push(metaParagraph(details, bullets.length ? 55 : 85));
  for (const bullet of bullets) paragraphs.push(bulletParagraph(bullet.text));
  return paragraphs;
}

function structuredChildren(document: ApplicationDocument, photo?: ProfilePhotoAsset): Array<Paragraph | Table> {
  const children: Array<Paragraph | Table> = [...headerContent(document, photo), ruleParagraph()];
  if (document.kind === 'cover_letter') {
    children.push(metaParagraph(document.date, 160));
    children.push(bodyParagraph(document.company, 35));
    children.push(metaParagraph('Re: ' + document.target_role, 150));
    children.push(new Paragraph({
      children: [textRun('Dear ' + document.recipient + ',', { size: 22 })],
      spacing: { before: 80, after: 150 },
      keepNext: true,
    }));
    for (const paragraph of document.paragraphs) children.push(bodyParagraph(paragraph.text, 150));
    children.push(new Paragraph({
      children: [textRun(document.sign_off, { size: 22 })],
      spacing: { before: 170, after: 70 },
      keepNext: true,
    }));
    children.push(bodyParagraph(document.candidate.name || 'Your name', 0));
    return children;
  }

  if (document.summary) {
    children.push(sectionHeading('Professional Summary'));
    children.push(bodyParagraph(document.summary.text));
  }
  if (document.skills.length) {
    children.push(sectionHeading('Core Skills'));
    children.push(bodyParagraph(document.skills.map((skill) => skill.text).join('  ·  '), 80));
  }

  const sections = {
    experience: ['Professional Experience', document.experience] as const,
    education: ['Education', document.education] as const,
    projects: ['Projects', document.projects] as const,
    additional: ['Additional Experience', document.additional] as const,
  };
  for (const id of normalizeCvSectionOrder(document.section_order)) {
    const [heading, entries] = sections[id];
    if (!entries.length) continue;
    children.push(sectionHeading(heading));
    for (const entry of entries) {
      children.push(...careerEntry(entry, {
        suppressRedundantEducationBullets: id === 'education',
      }));
    }
  }

  if (document.languages.length) {
    children.push(sectionHeading('Languages'));
    children.push(bodyParagraph(document.languages.map((item) =>
      item.level ? item.name + ' — ' + item.level : item.name,
    ).join('  ·  '), 80));
  }
  if (document.licenses.length) {
    children.push(sectionHeading('Licenses'));
    for (const item of document.licenses) children.push(bulletParagraph(item.text));
  }
  if (document.certifications.length) {
    children.push(sectionHeading('Certifications'));
    for (const item of document.certifications) children.push(bulletParagraph(item.text));
  }
  return children;
}

function legacyParagraph(block: DocumentBlock): Paragraph {
  switch (block.type) {
    case 'title':
      return nameParagraph(block.text);
    case 'subtitle':
      return subtitleParagraph(block.text);
    case 'contact':
      return contactParagraph(block.text) ?? new Paragraph('');
    case 'heading':
      return sectionHeading(block.text);
    case 'meta':
      return metaParagraph(block.text);
    case 'bullet':
      return bulletParagraph(block.text);
    case 'salutation':
      return new Paragraph({
        children: [textRun(block.text, { size: 22 })],
        spacing: { before: 200, after: 150 },
        keepNext: true,
      });
    case 'signoff':
      return new Paragraph({
        children: [textRun(block.text, { size: 22 })],
        spacing: { before: 160, after: 80 },
        keepNext: true,
      });
    case 'spacer':
      return new Paragraph({ children: [], spacing: { after: 120 } });
    case 'paragraph':
    default:
      return bodyParagraph(block.text);
  }
}

/** Build an editable Word document with real heading styles, semantic bullets and a balanced photo header. */
export async function makeDocx(content: string, photo?: ProfilePhotoAsset): Promise<Buffer> {
  if (content.length > 30000 || !content.isWellFormed() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(content)) {
    throw new Error('Document contains unsupported characters');
  }
  const structured = parseApplicationDocumentContent(content);
  const children = structured
    ? structuredChildren(structured, photo)
    : applicationDocumentToBlocks(content).map(legacyParagraph);

  const document = new Document({
    creator: 'Meridian',
    sections: [{
      properties: {
        page: {
          margin: { top: 760, right: 900, bottom: 760, left: 900 },
        },
      },
      children,
    }],
  });
  return Packer.toBuffer(document);
}
