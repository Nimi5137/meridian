import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

describe('full Meridian workspace regression guard', () => {
  it('keeps the Career Agent route, sidebar entry and floating conversation widget connected', () => {
    const shell = read('src/components/Shell.tsx');
    const agent = read('src/app/agent/page.tsx');
    const widget = read('src/components/FloatingCareerAgent.tsx');
    expect(shell).toContain('FloatingCareerAgent');
    expect(shell).toContain('/agent');
    expect(agent.length).toBeGreaterThan(1000);
    expect(widget).toContain('FloatingCareerAgent');
  });

  it('keeps profile photo upload/removal and structured profile editing alongside master CV', () => {
    const profile = read('src/app/profile/page.tsx');
    const photoActions = read('src/app/profile/photo-actions.ts');
    expect(profile).toContain('uploadProfilePhoto');
    expect(profile).toContain('removeProfilePhoto');
    expect(profile).toContain('ProfileSectionsForm');
    expect(profile).toContain('REUSABLE CAREER DOCUMENT');
    expect(photoActions).toContain('export async function uploadProfilePhoto');
    expect(photoActions).toContain('export async function removeProfilePhoto');
    expect(existsSync('src/lib/documents/profile-photo.ts')).toBe(true);
    expect(existsSync('supabase/migrations/20261226110859_profile_photo_support.sql')).toBe(true);
  });

  it('keeps employer messaging, interview management and interview coach in the application studio', () => {
    const application = read('src/app/applications/[id]/page.tsx');
    expect(application).toContain('ApplicationEmailPanel');
    expect(application).toContain('Interviews');
    expect(application).toContain('interviewCoachEnabledFor');
    expect(application).toContain('reuseMasterCvForApplication');
  });

  it('keeps master CV versioning and messaging schema migrations in the recovery branch', () => {
    expect(existsSync('src/lib/cv/master-cv.ts')).toBe(true);
    expect(existsSync('supabase/migrations/20261226174028_master_cv_versions.sql')).toBe(true);
    expect(existsSync('supabase/migrations/20261226174259_master_cv_gdpr_export.sql')).toBe(true);
    expect(existsSync('supabase/migrations/20261226174336_master_cv_gdpr_delete_count.sql')).toBe(true);
    expect(existsSync('supabase/migrations/20261222230000_application_messaging_and_email_outbox.sql')).toBe(true);
  });

  it('runs a rendered-page PDF OCR regression check rather than checking PDF bytes only', () => {
    const smoke = read('scripts/pdf-render-smoke.ts');
    expect(smoke).toContain('pdftoppm');
    expect(smoke).toContain('tesseract');
    expect(smoke).toContain('makePdf');
    expect(smoke).toContain('PDF render/OCR smoke test passed');
  });
});
