import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ requireUser: mocks.requireUser }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { saveProfileSections } from '../src/app/profile/profile-section-actions';

function emptyForm(version = 'version-1') {
  const form = new FormData();
  form.set('version', version);
  form.set('salary_expectations', '€60,000–€75,000');
  form.set('career_goals', 'Move into a product leadership role.');
  form.set('additional_qualifications', '');
  return form;
}

describe('saveProfileSections', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('saves structured sections using the supplied profile version', async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: { outcome: 'saved', version: 'version-2' },
      error: null,
    });
    mocks.requireUser.mockResolvedValue({ db: { rpc } });

    const result = await saveProfileSections(
      { kind: 'idle', message: '', version: 'version-1' },
      emptyForm(),
    );

    expect(result).toMatchObject({
      kind: 'saved',
      version: 'version-2',
      message: 'Your profile sections have been saved.',
    });
    expect(rpc).toHaveBeenCalledWith('save_profile_sections', {
      p_expected: 'version-1',
      p_languages: [],
      p_licenses: [],
      p_certifications: [],
      p_work_authorization: null,
      p_employment_preferences: {
        workplace_type: '',
        employment_type: '',
        preferred_countries: [],
        relocation: false,
      },
      p_salary_expectations: '€60,000–€75,000',
      p_career_goals: 'Move into a product leadership role.',
      p_additional_qualifications: '',
    });
  });

  it('returns a conflict without overwriting newer profile data', async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: { outcome: 'changed', profile: { updated_at: 'version-3' } },
      error: null,
    });
    mocks.requireUser.mockResolvedValue({ db: { rpc } });

    const result = await saveProfileSections(
      { kind: 'idle', message: '', version: 'version-1' },
      emptyForm(),
    );

    expect(result).toMatchObject({
      kind: 'conflict',
      version: 'version-3',
      message: 'Your profile changed while you were editing. Nothing was saved.',
    });
  });

  it('rejects malformed structured entries without making a database call', async () => {
    const rpc = vi.fn();
    mocks.requireUser.mockResolvedValue({ db: { rpc } });
    const form = emptyForm();
    form.append('languages', '{not-json');

    const result = await saveProfileSections(
      { kind: 'idle', message: '', version: 'version-1' },
      form,
    );

    expect(result.kind).toBe('error');
    expect(result.message).toMatch(/invalid/i);
    expect(rpc).not.toHaveBeenCalled();
  });
});
