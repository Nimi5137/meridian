import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('server-only', () => ({}));

import {
  EMPTY_CLAIMS,
  documentClaimsSchema,
  parseDocumentClaims,
  validateUserAttestedClaims,
  approveDocumentVersion,
} from '../src/lib/applications/documents';

describe('document claim ledger parsing', () => {
  it('parses the canonical empty profile-derived ledger', () => {
    expect(parseDocumentClaims(EMPTY_CLAIMS)).toMatchObject({
      skills: [],
      experience: [],
      education: [],
      languages: [],
      licenses: [],
      authorizations: [],
      user_attested_claims: [],
    });
  });

  it('fails closed instead of turning invalid claim metadata into an empty ledger', () => {
    expect(() => parseDocumentClaims({ skills: 'not-an-array' })).toThrow(/claim metadata is invalid/i);
    expect(documentClaimsSchema.safeParse({ skills: 'not-an-array' }).success).toBe(false);
  });

  it('requires an itemized claim ledger for manual attestations', () => {
    const claims = documentClaimsSchema.parse({ ...EMPTY_CLAIMS, attestation: 'user_confirmed' });
    expect(validateUserAttestedClaims('I worked on the project.', claims)).toContain(
      'Manual document has no itemized factual-claim attestations.',
    );
  });

  it('requires each attested claim to be present in the saved document text', () => {
    const claims = documentClaimsSchema.parse({
      ...EMPTY_CLAIMS,
      attestation: 'user_confirmed',
      user_attested_claims: [
        'Managed a team of four engineers.',
        'Built a reporting system used by 20 clients.',
      ],
    });
    expect(validateUserAttestedClaims(
      'Managed a team of four engineers. Built a reporting system used by 20 clients.',
      claims,
    )).toEqual([]);
    expect(validateUserAttestedClaims(
      'Managed a team of four engineers.',
      claims,
    )).toContain('An attested claim is missing from the saved document text.');
  });
});

describe('manual document approval', () => {
  let db: SupabaseClient;
  let rpc: ReturnType<typeof vi.fn>;
  let response: { data: Record<string, unknown> | null; error: null };

  beforeEach(() => {
    rpc = vi.fn().mockResolvedValue({ data: 'approved', error: null });
    response = {
      data: {
        claims_json: {
          ...EMPTY_CLAIMS,
          attestation: 'user_confirmed',
          user_attested_claims: ['Managed a team of four engineers.'],
        },
        content: 'Managed a team of four engineers.',
        version_number: 2,
        provider: 'manual',
        model: 'manual',
      },
      error: null,
    };
    const builder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockImplementation(async () => response),
    };
    db = {
      from: vi.fn(() => builder),
      rpc,
    } as unknown as SupabaseClient;
  });

  it('rejects a manual document with an empty attestation ledger', async () => {
    response.data!.claims_json = { ...EMPTY_CLAIMS, attestation: 'user_confirmed' };
    const result = await approveDocumentVersion(
      db,
      '00000000-0000-4000-8000-000000000099',
      '11111111-1111-4111-8111-111111111111',
      2,
      { skills: [], licenses: [], languages: [], workAuthorizations: [], experience: [], education: [] },
    );
    expect(result).toBe('claims_mismatch');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('rejects a manual document whose attested claim is not in the document text', async () => {
    response.data!.content = 'A different factual statement.';
    const result = await approveDocumentVersion(
      db,
      '00000000-0000-4000-8000-000000000099',
      '11111111-1111-4111-8111-111111111111',
      2,
      { skills: [], licenses: [], languages: [], workAuthorizations: [], experience: [], education: [] },
    );
    expect(result).toBe('claims_mismatch');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('approves a manual document only after its attested claims are recorded and match its text', async () => {
    const result = await approveDocumentVersion(
      db,
      '00000000-0000-4000-8000-000000000099',
      '11111111-1111-4111-8111-111111111111',
      2,
      { skills: [], licenses: [], languages: [], workAuthorizations: [], experience: [], education: [] },
    );
    expect(result).toBe('approved');
    expect(rpc).toHaveBeenCalledWith('approve_document_version', {
      p_id: '11111111-1111-4111-8111-111111111111',
      p_expected_version: 2,
    });
  });
});
