import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import {
  MAX_PROFILE_PHOTO_BYTES,
  MAX_PROFILE_PHOTO_UPLOAD_BYTES,
  sanitizeProfilePhoto,
} from '../src/lib/documents/profile-photo';
import { getApplicationDocumentPhotoPath, parseApplicationDocumentContent } from '../src/lib/documents/application-document';

async function createTransparentPng(): Promise<Uint8Array> {
  const png = await sharp({
    create: {
      width: 1,
      height: 1,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 0 },
    },
  }).png().toBuffer();
  return new Uint8Array(png);
}
const transparentGif = Uint8Array.from(Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64',
));
const owner = '123e4567-e89b-12d3-a456-426614174000';
const photoPath = owner + '/profile-photos/123e4567-e89b-12d3-a456-426614174001.jpg';

const cv = {
  format: 'meridian-application-document-v1',
  kind: 'cv',
  candidate: {
    name: 'Jordan Example',
    email: 'jordan@example.com',
    phone: '',
    location: '',
    headline: 'Analyst',
    website: '',
    linkedin: '',
    photo_path: photoPath,
    include_photo: true,
  },
  target_role: 'Analyst',
  company: '',
  summary: null,
  skills: [],
  experience: [],
  education: [],
  projects: [],
  additional: [],
  languages: [],
  licenses: [],
  certifications: [],
  tailoring: {
    represented_requirements: [],
    requirements_to_review: [],
    assessment_status: 'unavailable',
    requirement_assessments: [],
    candidate_brief: '',
  },
};

describe('profile photo upload validation and normalization', () => {
  it('loads the pinned HEIC decoder bundle and exposes its decoder API', async () => {
    // The package provides a CommonJS bundle without TypeScript declarations.
    // @ts-expect-error libheif-js intentionally has no TypeScript declaration file.
    const loaded = await import('libheif-js/wasm-bundle');
    const api = (loaded as { default?: unknown }).default ?? loaded;
    expect(typeof (api as { HeifDecoder?: unknown }).HeifDecoder).toBe('function');
  });

  it('normalizes PNG input to a metadata-free JPEG with bounded dimensions', async () => {
    const transparentPng = await createTransparentPng();
    const photo = await sanitizeProfilePhoto(transparentPng);
    expect(photo).not.toBeNull();
    expect(photo?.mimeType).toBe('image/jpeg');
    expect(photo?.extension).toBe('jpg');
    expect(photo?.width).toBe(1);
    expect(photo?.height).toBe(1);
    expect(photo?.bytes[0]).toBe(0xff);
    expect(photo?.bytes[1]).toBe(0xd8);
  });

  it('normalizes the common browser and camera raster formats', async () => {
    const transparentPng = await createTransparentPng();
    const formats = [
      ['JPEG', await sharp(transparentPng).jpeg().toBuffer()],
      ['WebP', await sharp(transparentPng).webp().toBuffer()],
      ['AVIF', await sharp(transparentPng).avif({ quality: 45 }).toBuffer()],
      ['TIFF', await sharp(transparentPng).tiff().toBuffer()],
      ['GIF', Buffer.from(transparentGif)],
    ] as const;

    for (const [format, bytes] of formats) {
      const photo = await sanitizeProfilePhoto(new Uint8Array(bytes));
      expect(photo, format).not.toBeNull();
      expect(photo?.mimeType, format).toBe('image/jpeg');
      expect(photo?.extension, format).toBe('jpg');
    }
  });

  it('rejects unsupported, corrupt, truncated and oversized uploads', async () => {
    const transparentPng = await createTransparentPng();
    expect(await sanitizeProfilePhoto(new Uint8Array([0x3c, 0x73, 0x76, 0x67]))).toBeNull();
    expect(await sanitizeProfilePhoto(transparentPng.slice(0, 24))).toBeNull();
    expect(MAX_PROFILE_PHOTO_BYTES).toBe(4 * 1024 * 1024);
    expect(MAX_PROFILE_PHOTO_UPLOAD_BYTES).toBe(4 * 1024 * 1024);
    expect(await sanitizeProfilePhoto(new Uint8Array(MAX_PROFILE_PHOTO_UPLOAD_BYTES + 1))).toBeNull();
  });
});

describe('CV photo inclusion policy', () => {
  it('keeps CV photos optional and bound to the owning user', () => {
    const content = JSON.stringify(cv);
    expect(getApplicationDocumentPhotoPath(content, owner)).toBe(photoPath);
    expect(getApplicationDocumentPhotoPath(content, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')).toBeNull();
    expect(getApplicationDocumentPhotoPath(JSON.stringify({
      ...cv,
      candidate: { ...cv.candidate, include_photo: false },
    }), owner)).toBeNull();
  });

  it('keeps older CVs valid and does not add a photo by default', () => {
    const legacy = { ...cv, candidate: { ...cv.candidate, photo_path: undefined, include_photo: undefined } };
    const parsed = parseApplicationDocumentContent(JSON.stringify(legacy));
    expect(parsed?.kind).toBe('cv');
    if (parsed?.kind === 'cv') {
      expect(parsed.candidate.photo_path).toBeNull();
      expect(parsed.candidate.include_photo).toBe(false);
    }
  });
});

describe('profile photo upload security boundary', () => {
  it('normalizes and scans uploaded photos before writing through the server-only Storage client', () => {
    const action = readFileSync(join(process.cwd(), 'src/app/profile/photo-actions.ts'), 'utf8');
    expect(action).toContain("import { adminClient } from '@/lib/supabase/admin'");
    expect(action).toContain("import { scanCv } from '@/lib/cv/malware-scan'");
    expect(action).toContain('const photo = await sanitizeProfilePhoto(');
    expect(action).toContain('const inputBytes = new Uint8Array(await file.arrayBuffer())');
    expect(action).toContain('const scan = await scanCv(inputBytes)');
    expect(action).toContain('const photo = await sanitizeProfilePhoto(inputBytes)');
    expect(action.indexOf('const scan = await scanCv(inputBytes)')).toBeLessThan(action.indexOf('const photo = await sanitizeProfilePhoto(inputBytes)'));
    expect(action).toContain("if (scan !== 'clean')");
    expect(action).toContain("adminClient().storage.from('career-documents')");
  });
});
