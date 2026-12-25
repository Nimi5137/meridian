import { describe, expect, it } from 'vitest';
import { selectConfirmedSkills } from '../src/lib/documents/skill-selection';

describe('CV skill selection', () => {
  it('keeps only exact confirmed Skills entries and leaves languages to their own section', () => {
    const result = selectConfirmedSkills([
      { name: 'Good communicator', evidence: [{ source_ref: 'profile:skills', quote: 'Good communicator' }] },
      { name: 'English C1', evidence: [{ source_ref: 'profile:languages', quote: 'English C1' }] },
      { name: 'Python', evidence: [{ source_ref: 'profile:summary', quote: 'Python experience' }] },
    ], ['Good communicator']);

    expect(result).toEqual([
      { name: 'Good communicator', evidence: [{ source_ref: 'profile:skills', quote: 'Good communicator' }] },
    ]);
  });

  it('uses the canonical confirmed label and de-duplicates equivalent model labels', () => {
    const result = selectConfirmedSkills([
      { name: 'GOOD   COMMUNICATOR', evidence: [{ source_ref: 'profile:skills', quote: 'Good communicator' }] },
      { name: 'Good communicator', evidence: [{ source_ref: 'profile:skills', quote: 'Good communicator' }] },
    ], ['Good communicator']);

    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('Good communicator');
  });

  it('never promotes an unconfirmed skill or a skill with a non-exact source anchor', () => {
    expect(selectConfirmedSkills([
      { name: 'Python', evidence: [{ source_ref: 'profile:skills', quote: 'Advanced Python' }] },
      { name: 'SQL', evidence: [{ source_ref: 'profile:skills', quote: 'SQL' }] },
    ], ['Python'])).toEqual([]);
  });
});
