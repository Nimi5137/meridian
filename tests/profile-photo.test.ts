import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAX_PROFILE_PHOTO_BYTES, sanitizeProfilePhoto } from '../src/lib/documents/profile-photo';
import { getApplicationDocumentPhotoPath, parseApplicationDocumentContent } from '../src/lib/documents/application-document';

const transparentPng = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/r1cAAAAASUVORK5CYII=',
  'base64',
));
const owner = '123e4567-e89b-12d3-a456-426614174000';
const photoPath = owner + '/profile-photos/123e4567-e89b-12d3-a456-426614174001.png';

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

describe('profile photo upload validation', () => {
  it('accepts a PNG header with bounded dimensions and returns its image metadata', () => {
    const photo = sanitizeProfilePhoto(transparentPng);
    expect(photo).not.toBeNull();
    expect(photo?.mimeType).toBe('image/png');
    expect(photo?.extension).toBe('png');
    expect(photo?.width).toBe(1);
    expect(photo?.height).toBe(1);
  });

  it('rejects unsupported formats, truncated data and uploads above the 4 MiB scanner-safe limit', () => {
    expect(sanitizeProfilePhoto(new Uint8Array([0x3c, 0x73, 0x76, 0x67]))).toBeNull();
    expect(sanitizeProfilePhoto(transparentPng.slice(0, 24))).toBeNull();
    expect(MAX_PROFILE_PHOTO_BYTES).toBe(4 * 1024 * 1024);
    expect(sanitizeProfilePhoto(new Uint8Array(MAX_PROFILE_PHOTO_BYTES + 1))).toBeNull();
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
  it('scans uploaded photos before writing through the server-only Storage client', () => {
    const action = readFileSync(join(process.cwd(), 'src/app/profile/photo-actions.ts'), 'utf8');
    expect(action).toContain("import { adminClient } from '@/lib/supabase/admin'");
    expect(action).toContain("import { scanCv } from '@/lib/cv/malware-scan'");
    expect(action).toContain('const scan = await scanCv(photo.bytes)');
    expect(action).toContain("if (scan !== 'clean')");
    expect(action).toContain("adminClient().storage.from('career-documents')");
  });
});
