import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  revalidate: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: m.revalidate }));
vi.mock('@/lib/auth', () => ({
  requireUser: async () => ({ db: { rpc: m.rpc }, user: { id: 'user-a' } }),
}));

import { saveProfileSections } from '../src/app/profile/profile-section-actions';
import {
  confirmCoreProfileFields,
  confirmStructuredProfileSections,
} from '../src/app/profile/provenance-actions';

const previous = { kind: 'idle' as const, message: '', version: '2026-12-14T10:00:00.000Z' };

function sectionForm() {
  const form = new FormData();
  form.set('version', previous.version);
  form.append('languages', JSON.stringify({ language: 'English', level: 'C1' }));
  form.append('licenses', JSON.stringify({ name: 'Driving licence', expires_at: null }));
  form.set('work_authorization_text', 'EU citizen');
  form.set('work_authorization_countries', 'DE, AT');
  form.set('workplace_type', 'Remote');
  form.set('employment_type', 'Full-time');
  form.set('preferred_countries', 'DE, AT');
  form.set('relocation', 'on');
  form.set('salary_expectations', '€60,000');
  form.set('career_goals', 'Move into product leadership');
  form.set('additional_qualifications', '');
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  m.rpc.mockResolvedValue({
    data: { outcome: 'saved', version: '2026-12-14T10:01:00.000Z' },
    error: null,
  });
});

describe('structured profile persistence and provenance confirmation', () => {
  it('rejects malformed repeated data rather than silently clearing a section', async () => {
    const form = sectionForm();
    form.set('languages', '{not-json');
    await expect(saveProfileSections(previous, form)).resolves.toMatchObject({ kind: 'error' });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it('saves validated structured sections through the versioned RPC', async () => {
    await expect(saveProfileSections(previous, sectionForm())).resolves.toMatchObject({
      kind: 'saved',
      version: '2026-12-14T10:01:00.000Z',
    });
    expect(m.rpc).toHaveBeenCalledWith('save_profile_sections', expect.objectContaining({
      p_expected: previous.version,
      p_languages: [{ language: 'English', level: 'C1', verified: false }],
      p_work_authorization: { text: 'EU citizen', countries: ['DE', 'AT'], verified: false },
    }));
    expect(m.revalidate).toHaveBeenCalledWith('/opportunities');
  });

  it('uses the expected profile version when confirming core fields', async () => {
    m.rpc.mockResolvedValue({ data: 'confirmed', error: null });
    const form = new FormData();
    form.set('version', previous.version);
    await expect(confirmCoreProfileFields({ status: 'idle', message: '' }, form)).resolves.toMatchObject({
      status: 'confirmed',
    });
    expect(m.rpc).toHaveBeenCalledWith('confirm_core_profile_fields', { p_expected: previous.version });
  });

  it('does not claim confirmation after a concurrent profile change', async () => {
    m.rpc.mockResolvedValue({ data: 'changed', error: null });
    const form = new FormData();
    form.set('version', previous.version);
    await expect(confirmStructuredProfileSections({ status: 'idle', message: '' }, form)).resolves.toMatchObject({
      status: 'conflict',
    });
    expect(m.revalidate).not.toHaveBeenCalled();
  });
});
