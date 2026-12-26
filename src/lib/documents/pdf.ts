import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, type PDFFont, rgb } from 'pdf-lib';
import { applicationDocumentToBlocks, parseApplicationDocumentContent, type DocumentBlock } from './application-document';
import type { ProfilePhotoAsset } from './profile-photo';

// This embedded Noto Sans font supports Latin, Greek and Cyrillic. Complex/bidirectional
// scripts require a shaping/layout engine and are rejected rather than exported incorrectly.
export class UnsupportedPdfText extends Error {}
const FONT_PATH = join(process.cwd(), 'src/assets/fonts/NotoSans-Regular.ttf');
const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN_X = 54;
const MARGIN_TOP = 56;
const MARGIN_BOTTOM = 52;
const MAX_PAGES = 100;
const supportedLetter = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]/u;
const isLetter = /\p{Letter}/u;
const unsafeControl = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;

function validateBlocks(blocks: DocumentBlock[], font: PDFFont) {
  const available = new Set(font.getCharacterSet());
  for (const block of blocks) {
    for (const char of block.text) {
      if (char === '\n' || char === '\r') continue;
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
  const graphemes = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(word), (item) => item.segment);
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
  const words = text.trim().split(/\s+/).filter(Boolean);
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

/** Produce a typographic A4 PDF from the same semantic blocks as the live preview and DOCX. */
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
  const width = PAGE_WIDTH - MARGIN_X * 2;
  let embeddedPhoto = null;
  if (includePhoto && photo) {
    embeddedPhoto = photo.mimeType === 'image/jpeg'
      ? await pdf.embedJpg(photo.bytes)
      : await pdf.embedPng(photo.bytes);
  }
  let page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  if (embeddedPhoto) {
    const size = embeddedPhoto.scaleToFit(72, 90);
    page.drawImage(embeddedPhoto, {
      x: PAGE_WIDTH - MARGIN_X - size.width,
      y: PAGE_HEIGHT - MARGIN_TOP - size.height,
      width: size.width,
      height: size.height,
    });
  }
  let y = PAGE_HEIGHT - MARGIN_TOP;
  let pages = 1;

  const ensureSpace = (height: number) => {
    if (y - height < MARGIN_BOTTOM) {
      if (++pages > MAX_PAGES) throw new UnsupportedPdfText('Document has too many pages');
      page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      y = PAGE_HEIGHT - MARGIN_TOP;
    }
  };
  const writeLine = (text: string, options: { size: number; color: ReturnType<typeof rgb>; x?: number; bold?: boolean }) => {
    const x = options.x ?? MARGIN_X;
    const lineHeight = options.size * 1.48;
    ensureSpace(lineHeight + 1);
    page.drawText(text, {
      x,
      y: y - options.size,
      size: options.size,
      font,
      color: options.color,
    });
    y -= lineHeight;
  };
  const writeParagraph = (text: string, options: { size: number; color: ReturnType<typeof rgb>; indent?: number; after?: number; maxWidth?: number }) => {
    const lines = wrapText(text, font, options.size, options.maxWidth ?? (width - (options.indent ?? 0)));
    for (const line of lines) writeLine(line, { size: options.size, color: options.color, x: MARGIN_X + (options.indent ?? 0) });
    y -= options.after ?? 6;
  };
  const ink = rgb(0.13, 0.23, 0.26);
  const muted = rgb(0.39, 0.46, 0.44);
  const green = rgb(0.28, 0.50, 0.45);
  const rule = rgb(0.86, 0.91, 0.88);

  for (const block of blocks) {
    switch (block.type) {
      case 'title':
        y -= 3;
        writeParagraph(block.text, { size: 23, color: ink, after: 3, ...(embeddedPhoto ? { maxWidth: width - 90 } : {}) });
        break;
      case 'subtitle':
        writeParagraph(block.text, { size: 11.5, color: green, after: 5, ...(embeddedPhoto ? { maxWidth: width - 90 } : {}) });
        break;
      case 'contact':
        writeParagraph(block.text, { size: 8.5, color: muted, after: 8, ...(embeddedPhoto ? { maxWidth: width - 90 } : {}) });
        break;
      case 'heading':
        y -= 7;
        ensureSpace(22);
        writeParagraph(block.text.toLocaleUpperCase(), { size: 9.5, color: green, after: 2 });
        page.drawLine({
          start: { x: MARGIN_X, y: y + 1 },
          end: { x: PAGE_WIDTH - MARGIN_X, y: y + 1 },
          thickness: 0.7,
          color: rule,
        });
        y -= 5;
        break;
      case 'meta':
        writeParagraph(block.text, { size: 8.2, color: muted, after: 2 });
        break;
      case 'bullet':
        writeParagraph('•  ' + block.text, { size: 9.2, color: ink, indent: 10, after: 3 });
        break;
      case 'salutation':
        y -= 12;
        writeParagraph(block.text, { size: 10.2, color: ink, after: 8 });
        break;
      case 'signoff':
        y -= 8;
        writeParagraph(block.text, { size: 10.2, color: ink, after: 8 });
        break;
      case 'spacer':
        ensureSpace(14);
        y -= 13;
        break;
      case 'paragraph':
      default:
        writeParagraph(block.text, { size: 9.4, color: ink, after: 7 });
        break;
    }
  }
  return pdf.save();
}
