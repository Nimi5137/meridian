import { describe, expect, it } from 'vitest';
import {
  acceptProfileFact,
  confirmedProfileFacts,
  isCandidateConfirmedFact,
  isCandidateConfirmedStatus,
  isIndependentlyVerifiedFact,
  proposedProfileFact,
} from '../src/lib/profile/provenance';

describe('profile fact provenance contract', () => {
  it('keeps extracted facts pending and unverified', () => {
    const fact = proposedProfileFact('cv_import', {
      confidence: 1.4,
      evidence: { sourceId: 'cv-1', excerpt: 'Senior analyst, 2021–2024' },
    });
    expect(fact.reviewState).toBe('pending');
    expect(fact.verification).toBe('unverified');
    expect(fact.confidence).toBe(1);
    expect(isCandidateConfirmedFact(fact)).toBe(false);
    expect(isIndependentlyVerifiedFact(fact)).toBe(false);
  });

  it('records user acceptance without claiming independent verification', () => {
    const accepted = acceptProfileFact(proposedProfileFact('conversation_proposal'));
    expect(accepted.reviewState).toBe('accepted');
    expect(accepted.verification).toBe('user_confirmed');
    expect(isCandidateConfirmedFact(accepted)).toBe(true);
    expect(isIndependentlyVerifiedFact(accepted)).toBe(false);
  });

  it('does not downgrade an independently verified fact on acceptance', () => {
    const accepted = acceptProfileFact({
      source: 'external_source',
      reviewState: 'pending',
      verification: 'independently_verified',
    });
    expect(isIndependentlyVerifiedFact(accepted)).toBe(true);
  });

  it('only admits accepted, confirmed persisted facts into matching', () => {
    expect(isCandidateConfirmedStatus('accepted', 'user_confirmed')).toBe(true);
    expect(isCandidateConfirmedStatus('accepted', 'independently_verified')).toBe(true);
    expect(isCandidateConfirmedStatus('pending', 'user_confirmed')).toBe(false);
    expect(isCandidateConfirmedStatus('accepted', 'unverified')).toBe(false);
    expect(isCandidateConfirmedStatus('rejected', 'independently_verified')).toBe(false);
  });

  it('filters persisted career facts to accepted candidate-confirmed records', () => {
    const facts = [
      { title: 'Confirmed', review_state: 'accepted', verification_level: 'user_confirmed' },
      { title: 'Pending', review_state: 'pending', verification_level: 'unverified' },
      { title: 'Rejected', review_state: 'rejected', verification_level: 'user_confirmed' },
      { title: 'Unverified', review_state: 'accepted', verification_level: 'unverified' },
    ];
    expect(confirmedProfileFacts(facts).map((fact) => fact.title)).toEqual(['Confirmed']);
  });

  it('does not treat rejected facts as candidate-confirmed', () => {
    expect(isCandidateConfirmedFact({
      source: 'manual',
      reviewState: 'rejected',
      verification: 'user_confirmed',
    })).toBe(false);
  });
});
