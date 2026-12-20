import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const mocks = vi.hoisted(() => ({
  scan: vi.fn(),
  extract: vi.fn(),
  download: vi.fn(),
  from: vi.fn(),
  adminFrom: vi.fn(),
  runStructured: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error('REDIRECT:' + url);
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/auth', () => ({
  requireUser: async () => ({
    user: { id: 'owner' },
    db: { from: mocks.from, storage: { from: () => ({ download: mocks.download }) } },
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({
  adminClient: () => ({ from: mocks.adminFrom }),
}));
vi.mock('@/lib/ai/task-runner', () => ({
  runAiStructuredTask: mocks.runStructured,
  AiSpendCapError: class AiSpendCapError extends Error {},
}));
vi.mock('@/lib/cv/malware-scan', () => ({ scanCv: mocks.scan }));
vi.mock('@/lib/cv/isolated-parser', () => ({ extractIsolated: mocks.extract }));

import { extractProfile } from '../src/app/profile/import-actions';

const id = '5bca9447-210f-4c10-90a5-e77b862651a0';
const importId = 'c0c4bdcb-8a4c-4c67-b3bd-6a9c1b59ad85';
const sourceText = 'Jane Doe\\nSoftware Engineer at Example Ltd\\nBuilt internal tools.';

const supportedEntry = {
  kind: 'experience',
  title: 'Software Engineer',
  organization: 'Example Ltd',
  start_date: '2021-01-01',
  start_date_precision: 'day',
  end_date: '',
  end_date_precision: 'unknown',
  description: 'Built internal tools.',
  evidence_excerpt: 'Software Engineer at Example Ltd',
};

function extractionForm() {
  const form = new FormData();
  form.set('cv_id', id);
  return form;
}

let importInsert: ReturnType<typeof vi.fn>;
let importSelect: ReturnType<typeof vi.fn>;
let importSingle: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();

  const cvQuery = {
    select: () => cvQuery,
    eq: () => cvQuery,
    maybeSingle: async () => ({
      data: {
        id,
        storage_path: 'owner/resume.pdf',
        filename: 'resume.pdf',
        size_bytes: 256,
      },
      error: null,
    }),
  };
  mocks.from.mockReturnValue(cvQuery);
  mocks.download.mockResolvedValue({
    data: new Blob(['%PDF-synthetic']),
    error: null,
  });

  importInsert = vi.fn();
  importSelect = vi.fn();
  importSingle = vi.fn().mockResolvedValue({
    data: { id: importId },
    error: null,
  });
  const insertQuery = {
    insert: importInsert,
    select: importSelect,
    single: importSingle,
  };
  importInsert.mockReturnValue(insertQuery);
  importSelect.mockReturnValue(insertQuery);
  mocks.adminFrom.mockReturnValue(insertQuery);
});

describe('CV extraction safety gate', () => {
  it.each(['infected', 'unavailable'])(
    'blocks %s documents before parsing or AI calls',
    async (verdict) => {
      mocks.scan.mockResolvedValue(verdict);
      await expect(extractProfile(extractionForm())).rejects.toThrow('REDIRECT:');
      expect(mocks.extract).not.toHaveBeenCalled();
      expect(mocks.runStructured).not.toHaveBeenCalled();
      expect(mocks.adminFrom).not.toHaveBeenCalled();
    },
  );

  it('does not call AI if the isolated parser is unavailable', async () => {
    mocks.scan.mockResolvedValue('clean');
    mocks.extract.mockRejectedValue(new Error('unavailable'));

    await expect(extractProfile(extractionForm())).rejects.toThrow('REDIRECT:');
    expect(mocks.extract).toHaveBeenCalled();
    expect(mocks.runStructured).not.toHaveBeenCalled();
    expect(mocks.adminFrom).not.toHaveBeenCalled();
  });

  it('stores only evidence-backed entries through the server-only client', async () => {
    mocks.scan.mockResolvedValue('clean');
    mocks.extract.mockResolvedValue(sourceText);
    mocks.runStructured.mockResolvedValue({
      value: {
        full_name: 'Jane Doe',
        headline: 'Software Engineer',
        location: '',
        summary: '',
        skills: 'TypeScript',
        career_entries: [
          supportedEntry,
          {
            ...supportedEntry,
            title: 'Chief Technology Officer',
            organization: 'Fictional Corp',
            evidence_excerpt: 'Chief Technology Officer at Fictional Corp',
          },
        ],
      },
      provider: 'groq',
      model: 'test-model',
    });

    await expect(extractProfile(extractionForm())).rejects.toThrow(
      'REDIRECT:/profile/import/' + importId,
    );

    expect(mocks.from).toHaveBeenCalledTimes(1);
    expect(mocks.from).toHaveBeenCalledWith('original_cvs');
    expect(mocks.adminFrom).toHaveBeenCalledTimes(1);
    expect(mocks.adminFrom).toHaveBeenCalledWith('profile_imports');
    expect(importInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: 'owner',
        original_cv_id: id,
        provider: 'groq',
        model: 'test-model',
        proposed: expect.objectContaining({
          career_entries: [expect.objectContaining({
            kind: 'experience',
            title: 'Software Engineer',
            organization: 'Example Ltd',
            start_date: '',
            start_date_precision: 'unknown',
            end_date: '',
            end_date_precision: 'unknown',
          })],
          evidence_rejected_count: 1,
          normalization_rejected_count: 0,
        }),
      }),
    );
  });
});
