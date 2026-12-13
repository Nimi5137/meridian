/**
 * Priority 4 — Feed / eligibility consistency tests.
 *
 * Verifies the invariant that the personalized feed never presents a
 * NOT_QUALIFIED job as a strong or best match, and that saved is distinct
 * from applied.
 */

import { describe, it, expect } from 'vitest';

import {
  primaryCategory,
  eligibilityCategory,
  applicationFeedRole,
  FEED_CATEGORY_META,
  APPLIED_STATUSES,
  SAVED_STATUSES,
} from '../src/lib/jobs/feed-consistency';

describe('eligibilityCategory', () => {
  it('maps QUALIFIED to best', () => {
    expect(eligibilityCategory('QUALIFIED')).toBe('best');
  });

  it('maps NEEDS_REVIEW to needs_review', () => {
    expect(eligibilityCategory('NEEDS_REVIEW')).toBe('needs_review');
  });

  it('maps NOT_QUALIFIED to not_qualified (NOT strong)', () => {
    // CRITICAL: a rejected job must never be categorized as a strong match.
    expect(eligibilityCategory('NOT_QUALIFIED')).toBe('not_qualified');
  });

  it('maps null/undefined to recent (unassessed)', () => {
    expect(eligibilityCategory(null)).toBe('recent');
    expect(eligibilityCategory(undefined)).toBe('recent');
  });

  it('keeps jobs without centrally assessable requirements out of Needs review', () => {
    expect(eligibilityCategory('NEEDS_REVIEW', false)).toBe('recent');
    expect(primaryCategory('NEEDS_REVIEW', false, false, false)).toBe('recent');
  });

  it('keeps the all-opportunities category available before every other view', () => {
    expect(FEED_CATEGORY_META.all.label).toBe('All opportunities');
    expect(primaryCategory('QUALIFIED', false, false)).toBe('best');
  });
});

describe('primaryCategory — eligibility precedence', () => {
  it('QUALIFIED without saved/applied → best', () => {
    expect(primaryCategory('QUALIFIED', false, false)).toBe('best');
  });

  it('NOT_QUALIFIED without saved/applied → not_qualified', () => {
    expect(primaryCategory('NOT_QUALIFIED', false, false)).toBe('not_qualified');
  });

  it('NEEDS_REVIEW without saved/applied → needs_review', () => {
    expect(primaryCategory('NEEDS_REVIEW', false, false)).toBe('needs_review');
  });

  it('null eligibility without saved/applied → recent', () => {
    expect(primaryCategory(null, false, false)).toBe('recent');
  });
});

describe('primaryCategory — saved vs applied', () => {
  it('a saved (not applied) job → saved, even if QUALIFIED', () => {
    // A QUALIFIED job the user saved but hasn't applied is 'saved', not 'best'.
    expect(primaryCategory('QUALIFIED', true, false)).toBe('saved');
  });

  it('an applied job → applied, even if NOT_QUALIFIED', () => {
    // Once applied, the eligibility verdict is secondary — show 'applied'.
    expect(primaryCategory('NOT_QUALIFIED', false, true)).toBe('applied');
  });

  it('an applied job → applied, even if saved too', () => {
    expect(primaryCategory('QUALIFIED', true, true)).toBe('applied');
  });

  it('applied takes precedence over saved', () => {
    expect(primaryCategory(null, true, true)).toBe('applied');
  });

  it('saved takes precedence over eligibility but not over applied', () => {
    expect(primaryCategory('NOT_QUALIFIED', true, false)).toBe('saved');
    expect(primaryCategory('NOT_QUALIFIED', true, true)).toBe('applied');
  });
});

describe('applicationFeedRole', () => {
  it('classifies submission statuses as applied', () => {
    for (const status of APPLIED_STATUSES) {
      expect(applicationFeedRole(status)).toBe('applied');
    }
  });

  it('classifies bookmark statuses as saved', () => {
    for (const status of SAVED_STATUSES) {
      expect(applicationFeedRole(status)).toBe('saved');
    }
  });

  it('classifies terminal/unknown statuses as none', () => {
    expect(applicationFeedRole('rejected')).toBe('none');
    expect(applicationFeedRole('withdrawn')).toBe('none');
    expect(applicationFeedRole('archived')).toBe('none');
    expect(applicationFeedRole('expired')).toBe('none');
    expect(applicationFeedRole('failed')).toBe('none');
    expect(applicationFeedRole(null)).toBe('none');
    expect(applicationFeedRole(undefined)).toBe('none');
  });

  it('never classifies a saved status as applied', () => {
    // The core "saved ≠ applied" invariant.
    for (const status of SAVED_STATUSES) {
      expect(applicationFeedRole(status)).not.toBe('applied');
    }
  });
});
