import { describe, expect, it } from 'vitest';
import { detectLanguageProfileProposal } from '../src/lib/agent/profile-proposals';

describe('detectLanguageProfileProposal', () => {
  it('proposes an explicit English C1 certificate as a language-level update', () => {
    expect(detectLanguageProfileProposal(
      'I have just received my C1 language certificate in English',
      [],
    )).toMatchObject({ kind: 'language', language: 'English', level: 'C1' });
  });

  it('does not infer a language from a CEFR level alone', () => {
    expect(detectLanguageProfileProposal('I achieved C1', [])).toBeNull();
  });

  it('does not propose a duplicate or downgrade', () => {
    expect(detectLanguageProfileProposal('I received my B2 English language certificate', [
      { language: 'English', level: 'C1', verified: true },
    ])).toBeNull();
  });

  it('proposes an upgrade and preserves the previous level for review', () => {
    expect(detectLanguageProfileProposal('My English language level is now C1', [
      { language: 'English', level: 'B2' },
    ])).toMatchObject({ language: 'English', level: 'C1', previousLevel: 'B2' });
  });
});
