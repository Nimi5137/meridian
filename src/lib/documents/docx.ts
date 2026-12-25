import { AlignmentType, BorderStyle, Document, ImageRun, Packer, Paragraph, TextRun } from 'docx';
import { applicationDocumentToBlocks, parseApplicationDocumentContent, type DocumentBlock } from './application-document';
import type { ProfilePhotoAsset } from './profile-photo';

function paragraphFor(block: DocumentBlock): Paragraph {
  const commonFont = 'Arial';
  const base = { font: commonFont, size: 21, color: '243B43' };
  switch (block.type) {
    case 'title':
      return new Paragraph({
        children: [new TextRun({ text: block.text, font: commonFont, size: 40, bold: true, color: '173A45' })],
        spacing: { before: 0, after: 70 },
        keepNext: true,
      });
    case 'subtitle':
      return new Paragraph({
        children: [new TextRun({ text: block.text, font: commonFont, size: 23, bold: true, color: '477F72' })],
        spacing: { before: 0, after: 100 },
        keepNext: true,
      });
    case 'contact':
      return new Paragraph({
        children: [new TextRun({ text: block.text, font: commonFont, size: 17, color: '61716D' })],
        spacing: { after: 150 },
        keepNext: true,
      });
    case 'heading':
      return new Paragraph({
        children: [new TextRun({ text: block.text.toLocaleUpperCase(), font: commonFont, size: 21, bold: true, color: '244F4B' })],
        spacing: { before: 220, after: 85 },
        border: { bottom: { color: 'DCE8E2', space: 4, style: BorderStyle.SINGLE, size: 5 } },
        keepNext: true,
      });
    case 'meta':
      return new Paragraph({
        children: [new TextRun({ text: block.text, font: commonFont, size: 17, color: '788782', italics: true })],
        spacing: { after: 65 },
        keepNext: true,
      });
    case 'bullet':
      return new Paragraph({
        children: [
          new TextRun({ text: '•  ', font: commonFont, size: 21, color: '477F72', bold: true }),
          new TextRun({ text: block.text, ...base }),
        ],
        indent: { left: 260, hanging: 180 },
        spacing: { after: 65, line: 280 },
      });
    case 'salutation':
      return new Paragraph({
        children: [new TextRun({ text: block.text, font: commonFont, size: 22, color: '243B43' })],
        spacing: { before: 230, after: 170 },
        keepNext: true,
      });
    case 'signoff':
      return new Paragraph({
        children: [new TextRun({ text: block.text, font: commonFont, size: 22, color: '243B43' })],
        spacing: { before: 170, after: 80 },
        keepNext: true,
      });
    case 'spacer':
      return new Paragraph({ children: [new TextRun({ text: '', font: commonFont })], spacing: { after: 130 } });
    case 'paragraph':
    default:
      return new Paragraph({
        children: [new TextRun({ text: block.text, ...base })],
        spacing: { after: 115, line: 285 },
      });
  }
}

/** Build the downloadable DOCX using the same structured content as the on-screen preview. */
export async function makeDocx(content: string, photo?: ProfilePhotoAsset): Promise<Buffer> {
  if (content.length > 30000 || !content.isWellFormed() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(content)) {
    throw new Error('Document contains unsupported characters');
  }
  const structured = parseApplicationDocumentContent(content);
  const includePhoto = structured?.kind === 'cv' && structured.candidate.include_photo && !!photo;
  const paragraphs = applicationDocumentToBlocks(content).map(paragraphFor);
  if (includePhoto && photo) {
    const scale = Math.min(72 / photo.width, 90 / photo.height);
    paragraphs.unshift(new Paragraph({
      alignment: AlignmentType.RIGHT,
      children: [new ImageRun({
        type: photo.extension === 'jpg' ? 'jpg' : 'png',
        data: Buffer.from(photo.bytes),
        transformation: { width: photo.width * scale, height: photo.height * scale },
      })],
      spacing: { after: 90 },
    }));
  }
  const document = new Document({
    creator: 'Meridian',
    sections: [{
      properties: {
        page: {
          margin: { top: 720, right: 900, bottom: 720, left: 900 },
        },
      },
      children: paragraphs,
    }],
  });
  return Packer.toBuffer(document);
}
