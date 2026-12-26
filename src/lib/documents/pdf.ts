import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, type PDFFont, type PDFPage, rgb } from 'pdf-lib';
import { applicationDocumentToBlocks, parseApplicationDocumentContent, type DocumentBlock } from './application-document';
import type { ProfilePhotoAsset } from './profile-photo';

// Noto Sans covers Latin, Greek and Cyrillic. Complex scripts that require
// shaping are rejected rather than silently exported incorrectly.
export class UnsupportedPdfText extends Error {}
const FONT_PATH = join(process.cwd(), 'src/assets/fonts/NotoSans-Regular.ttf');
const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN_X = 48;
const MARGIN_TOP = 46;
const MARGIN_BOTTOM = 48;
const MAX_PAGES = 30;
const HEADER_PHOTO_WIDTH = 76;
const HEADER_PHOTO_HEIGHT = 94;
const supportedLetter = /[\\p{Script=Latin}\\p{Script=Greek}\\p{Script=Cyrillic}]/u;
const isLetter = /\\p{Letter}/u;
const unsafeControl = /[\\p{Cc}\\p{Cf}\\p{Cs}\\p{Zl}\\p{Zp}]/u;

function validateBlocks(blocks: DocumentBlock[], font: PDFFont) {
  const available = new Set(font.getCharacterSet());
  for (const block of blocks) {
    for (const char of block.text) {
      if (char === '\\n' || char === '\\r') continue;
      if (
        unsafeControl.test(char) ||
        (isLetter.test(char) && !supportedLetter.test(char)) ||
        !available.has(char.codePointAt(0)!)
      ) {
        throw new UnsupportedPdfText('Document contains characters unsupported by PDF export');
      }
    }
  }
}

function splitLongWord(word: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const graphemes = Array.from(
    new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(word),
    (item) => item.segment,
  );
  const parts: string[] = [];
  let offset = 0;
  while (offset < graphemes.length) {
    let low = 1;
    let high = graphemes.length - offset;
    let best = 0;
    while (low <= high) {
      const middle = Math.floor((low + high) / 2);
      const candidate = graphemes.slice(offset, offset + middle).join('');
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        best = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    if (!best) throw new UnsupportedPdfText('Text cannot fit on a page');
    parts.push(graphemes.slice(offset, offset + best).join(''));
    offset += best;
  }
  return parts;
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.trim().split(/\\s+/).filter(Boolean);
  if (!words.length) return [''];
  const lines: string[] = [];
  let line = '';
  for (const originalWord of words) {
    const pieces = font.widthOfTextAtSize(originalWord, size) <= maxWidth
      ? [originalWord]
      : splitLongWord(originalWord, font, size, maxWidth);
    for (const piece of pieces) {
      const candidate = line ? line + ' ' + piece : piece;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        line = candidate;
      } else {
        if (line) lines.push(line);
        line = piece;
      }
    }
  }
  if (line) lines.push(line);
  return lines;
}

type Ink = ReturnType<typeof rgb>;
type TextOptions = {
  size: number;
  color: Ink;
  bold?: boolean;
  indent?: number;
  after?: number;
  maxWidth?: number;
  lineHeight?: number;
};

export async function makePdf(content: string, photo?: ProfilePhotoAsset): Promise<Uint8Array> {
  if (content.length > 30000 || !content.isWellFormed()) {
    throw new UnsupportedPdfText('Document is too long or contains invalid Unicode');
  }

  const blocks = applicationDocumentToBlocks(content);
  const structured = parseApplicationDocumentContent(content);
  const includePhoto = structured?.kind === 'cv' && structured.candidate.include_photo && !!photo;
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(await readFile(FONT_PATH), { subset: true });
  validateBlocks(blocks, font);

  const pages: PDFPage[] = [];
  let page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  pages.push(page);
  const contentWidth = PAGE_WIDTH - MARGIN_X * 2;
  let y = PAGE_HEIGHT - MARGIN_TOP;
  let embeddedPhoto: Awaited<ReturnType<typeof pdf.embedJpg>> | null = null;

  if (includePhoto && photo) {
    embeddedPhoto = photo.mimeType === 'image/jpeg'
      ? await pdf.embedJpg(photo.bytes)
      : await pdf.embedPng(photo.bytes);
    const dimensions = embeddedPhoto.scaleToFit(HEADER_PHOTO_WIDTH, HEADER_PHOTO_HEIGHT);
    page.drawImage(embeddedPhoto, {
      x: PAGE_WIDTH - MARGIN_X - dimensions.width,
      y: PAGE_HEIGHT - MARGIN_TOP - dimensions.height,
      width: dimensions.width,
      height: dimensions.height,
    });
    page.drawRectangle({
      x: PAGE_WIDTH - MARGIN_X - dimensions.width,
      y: PAGE_HEIGHT - MARGIN_TOP - dimensions.height,
      width: dimensions.width,
      height: dimensions.height,
      borderColor: rgb(0.86, 0.91, 0.88),
      borderWidth: 0.7,
    });
  }

  const ink = rgb(0.13, 0.23, 0.26);
  const muted = rgb(0.39, 0.46, 0.44);
  const green = rgb(0.28, 0.50, 0.45);
  const rule = rgb(0.86, 0.91, 0.88);
  const ensureSpace = (height: number) => {
    if (y - height < MARGIN_BOTTOM) {
      if (pages.length >= MAX_PAGES) throw new UnsupportedPdfText('Document has too many pages');
      page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      pages.push(page);
      y = PAGE_HEIGHT - MARGIN_TOP;
    }
  };

  const drawLine = (text: string, options: TextOptions, x = MARGIN_X) => {
    const lineHeight = options.lineHeight ?? options.size * 1.42;
    ensureSpace(lineHeight + 1);
    const drawOptions = {
      x,
      y: y - options.size,
      size: options.size,
      font,
      color: options.color,
    };
    page.drawText(text, drawOptions);
    // A second fractional-offset pass gives the regular embedded font a
    // restrained semibold appearance without changing the supported glyph set.
    if (options.bold) page.drawText(text, { ...drawOptions, x: x + 0.22 });
    y -= lineHeight;
  };

  const drawParagraph = (text: string, options: TextOptions) => {
    const indent = options.indent ?? 0;
    const maxWidth = options.maxWidth ?? (contentWidth - indent);
    const lines = wrapText(text, font, options.size, maxWidth);
    for (const line of lines) drawLine(line, options, MARGIN_X + indent);
    y -= options.after ?? 5;
  };

  const drawBullet = (text: string) => {
    const size = 9.2;
    const lineHeight = 13.2;
    const textX = MARGIN_X + 13;
    const lines = wrapText(text, font, size, contentWidth - 13);
    for (let index = 0; index < lines.length; index++) {
      ensureSpace(lineHeight + 1);
      const baseline = y - size;
      if (index === 0) page.drawText('•', { x: MARGIN_X + 1, y: baseline, size, font, color: green });
      drawLine(lines[index], { size, color: ink, lineHeight }, textX);
    }
    y -= 3;
  };

  // A true two-column header keeps the candidate identity and optional photo
  // together. The rule starts below whichever side occupies more vertical space.
  const title = blocks[0];
  const subtitle = blocks[1]?.type === 'subtitle' ? blocks[1] : null;
  const contact = blocks.find((block) => block.type === 'contact') ?? null;
  const hasPhoto = Boolean(embeddedPhoto);
  const headerWidth = contentWidth - (hasPhoto ? HEADER_PHOTO_WIDTH + 18 : 0);
  if (title?.type === 'title') drawParagraph(title.text, {
    size: 22,
    color: ink,
    bold: true,
    maxWidth: headerWidth,
    lineHeight: 27,
    after: 3,
  });
  if (subtitle) drawParagraph(subtitle.text, {
    size: 10.6,
    color: green,
    bold: true,
    maxWidth: headerWidth,
    lineHeight: 14.5,
    after: 4,
  });
  if (contact) drawParagraph(contact.text, {
    size: 8.1,
    color: muted,
    maxWidth: headerWidth,
    lineHeight: 11,
    after: 0,
  });

  if (embeddedPhoto) {
    const photoBottom = PAGE_HEIGHT - MARGIN_TOP - embeddedPhoto.scaleToFit(HEADER_PHOTO_WIDTH, HEADER_PHOTO_HEIGHT).height;
    y = Math.min(y, photoBottom - 12);
  }
  ensureSpace(14);
  page.drawLine({
    start: { x: MARGIN_X, y: y - 1 },
    end: { x: PAGE_WIDTH - MARGIN_X, y: y - 1 },
    thickness: 1,
    color: rule,
  });
  y -= 13;

  const startIndex = title?.type === 'title' ? (contact ? (subtitle ? 3 : 2) : subtitle ? 2 : 1) : 0;
  for (let index = startIndex; index < blocks.length; index++) {
    const block = blocks[index];
    switch (block.type) {
      case 'title':
      case 'contact':
        // Already rendered in the document header.
        break;
      case 'heading':
        ensureSpace(34);
        y -= 6;
        drawLine(block.text.toLocaleUpperCase(), {
          size: 9,
          color: green,
          bold: true,
          lineHeight: 12,
          after: 0,
        });
        y -= 1;
        page.drawLine({
          start: { x: MARGIN_X, y: y + 1 },
          end: { x: PAGE_WIDTH - MARGIN_X, y: y + 1 },
          thickness: 0.65,
          color: rule,
        });
        y -= 5;
        break;
      case 'subtitle':
        drawParagraph(block.text, { size: 10.3, color: ink, bold: true, lineHeight: 14, after: 1 });
        break;
      case 'meta':
        drawParagraph(block.text, { size: 8.1, color: muted, lineHeight: 11, after: 3 });
        break;
      case 'bullet':
        drawBullet(block.text);
        break;
      case 'salutation':
        y -= 8;
        drawParagraph(block.text, { size: 10, color: ink, lineHeight: 14, after: 7 });
        break;
      case 'signoff':
        y -= 5;
        drawParagraph(block.text, { size: 10, color: ink, lineHeight: 14, after: 5 });
        break;
      case 'spacer':
        ensureSpace(14);
        y -= 11;
        break;
      case 'paragraph':
      default:
        drawParagraph(block.text, { size: 9.3, color: ink, lineHeight: 13.5, after: 7 });
        break;
    }
  }

  // Consistent footers make multi-page documents feel intentional and aid review.
  for (let index = 0; index < pages.length; index++) {
    const footer = `Page ${index + 1} of ${pages.length}`;
    const footerWidth = font.widthOfTextAtSize(footer, 7.5);
    pages[index].drawText(footer, {
      x: PAGE_WIDTH - MARGIN_X - footerWidth,
      y: 22,
      size: 7.5,
      font,
      color: muted,
    });
  }

  return pdf.save();
}
