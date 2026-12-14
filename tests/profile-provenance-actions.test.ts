import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  maybeSingle: vi.fn(),
  revalidate: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: m.revalidate }));
vi.mock('@/lib/auth', () => ({
  requireUser: async () => ({ db: { rpc: m.rpc, from: m.from }, user: { id: 'user-a' } }),
}));

import { applyLanguageProposal } from '../src/app/agent/profile-proposal-actions';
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

function proposalForm(language = 'English', level = 'C1') {
  const form = new FormData();
  form.set('language', language);
  form.set('level', level);
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  m.rpc.mockResolvedValue({
    data: { outcome: 'saved', version: '2026-12-14T10:01:00.000Z' },
    error: null,
  });
  m.maybeSingle.mockResolvedValue({
    data: { updated_at: previous.version },
    error: null,
  });
  m.from.mockImplementation(() => ({
    select: () => ({ maybeSingle: m.maybeSingle }),
  }));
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

describe('Career Agent profile proposal acceptance', () => {
  it('uses the dedicated acceptance RPC and current profile version', async () => {
    m.rpc.mockResolvedValue({ data: 'saved', error: null });
    await expect(applyLanguageProposal({ status: 'idle', message: '' }, proposalForm())).resolves.toMatchObject({
      status: 'saved',
      message: expect.stringContaining('not independently verified'),
    });
    expect(m.from).toHaveBeenCalledWith('profiles');
    expect(m.rpc).toHaveBeenCalledWith('accept_language_profile_proposal', {
      p_expected: previous.version,
      p_language: 'English',
      p_level: 'C1',
    });
    expect(m.revalidate).toHaveBeenCalledWith('/opportunities');
  });

  it('does not accept a proposal into a non-empty unreviewed language section', async () => {
    m.rpc.mockResolvedValue({ data: 'needs_review', error: null });
    await expect(applyLanguageProposal({ status: 'idle', message: '' }, proposalForm())).resolves.toMatchObject({
      status: 'error',
      message: expect.stringContaining('Review and confirm your existing language section'),
    });
    expect(m.revalidate).not.toHaveBeenCalled();
  });

  it('handles a stale profile version without claiming the proposal was saved', async () => {
    m.rpc.mockResolvedValue({ data: 'changed', error: null });
    await expect(applyLanguageProposal({ status: 'idle', message: '' }, proposalForm())).resolves.toMatchObject({
      status: 'error',
      message: expect.stringContaining('changed in another session'),
    });
  });
});
