import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock('server-only', () => ({}));

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error('REDIRECT:' + url);
  },
}));

vi.mock('next/cache', () => ({
  revalidatePath: mocks.revalidatePath,
}));

vi.mock('@/lib/auth', () => ({
  requireUser: async () => ({
    user: { id: 'candidate-a' },
    db: { rpc: mocks.rpc },
  }),
}));

vi.mock('@/lib/ai/task-runner', () => ({
  runAiStructuredTask: vi.fn(),
  AiSpendCapError: class AiSpendCapError extends Error {},
}));

vi.mock('@/lib/cv/malware-scan', () => ({ scanCv: vi.fn() }));
vi.mock('@/lib/cv/isolated-parser', () => ({ extractIsolated: vi.fn() }));

import { reviewProfileImport } from '../src/app/profile/import-actions';

const importId = '5bca9447-210f-4c10-90a5-e77b862651a0';
const version = '2026-12-18T10:20:30.123456+00:00';

function reviewForm(options?: { fields?: string[]; indices?: string[] }) {
  const form = new FormData();
  form.set('id', importId);
  form.set('version', version);
  for (const field of options?.fields ?? []) form.append('fields', field);
  for (const index of options?.indices ?? []) form.append('career_entry_indices', index);
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.rpc.mockResolvedValue({ data: 'applied', error: null });
});

describe('structured CV import review action', () => {
  it('accepts selected structured entries without requiring a scalar field', async () => {
    await expect(reviewProfileImport(reviewForm({ indices: ['0', '2'] }))).rejects.toThrow(
      'REDIRECT:/profile?saved=1',
    );

    expect(mocks.rpc).toHaveBeenCalledWith('apply_profile_import_with_entries', {
      p_id: importId,
      p_expected: version,
      p_fields: [],
      p_career_entry_indices: [0, 2],
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/opportunities');
  });

  it('applies scalar fields and structured entries atomically through one RPC', async () => {
    await expect(
      reviewProfileImport(reviewForm({ fields: ['headline', 'skills'], indices: ['1'] })),
    ).rejects.toThrow('REDIRECT:/profile?saved=1');

    expect(mocks.rpc).toHaveBeenCalledWith('apply_profile_import_with_entries', {
      p_id: importId,
      p_expected: version,
      p_fields: ['headline', 'skills'],
      p_career_entry_indices: [1],
    });
  });

  it('rejects duplicate or out-of-range entry indices before calling the database', async () => {
    await expect(
      reviewProfileImport(reviewForm({ indices: ['0', '0'] })),
    ).rejects.toThrow('REDIRECT:/profile?error=Select%20at%20least%20one%20valid%20suggestion');

    await expect(
      reviewProfileImport(reviewForm({ indices: ['50'] })),
    ).rejects.toThrow('REDIRECT:/profile?error=Select%20at%20least%20one%20valid%20suggestion');

    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('does not call the RPC when no suggestion is selected', async () => {
    await expect(reviewProfileImport(reviewForm())).rejects.toThrow(
      'REDIRECT:/profile?error=Select%20at%20least%20one%20valid%20suggestion',
    );
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('keeps a failed or stale review out of the success path', async () => {
    mocks.rpc.mockResolvedValue({ data: 'changed', error: null });

    await expect(
      reviewProfileImport(reviewForm({ indices: ['0'] })),
    ).rejects.toThrow('/profile/import/' + importId + '?error=');

    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
