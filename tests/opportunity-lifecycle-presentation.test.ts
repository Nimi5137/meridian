import { describe, expect, it } from 'vitest';
import { opportunityListingStatusLabel } from '../src/lib/jobs/opportunity-lifecycle-presentation';

describe('opportunity listing lifecycle labels', () => {
  it('distinguishes confirmed, unconfirmed and stale listings', () => {
    expect(opportunityListingStatusLabel('ACTIVE_VERIFIED')).toBe('Open status confirmed by source');
    expect(opportunityListingStatusLabel('ACTIVE_UNVERIFIED')).toBe('Not yet confirmed open');
    expect(opportunityListingStatusLabel('STALE')).toBe('Needs re-verification');
  });

  it('does not present closed, expired or unknown listings as open', () => {
    expect(opportunityListingStatusLabel('CLOSED')).toBe('Closed');
    expect(opportunityListingStatusLabel('EXPIRED')).toBe('Expired');
    expect(opportunityListingStatusLabel('SOURCE_UNAVAILABLE')).toBe('Source unavailable');
    expect(opportunityListingStatusLabel('REJECTED')).toBe('Listing rejected');
    expect(opportunityListingStatusLabel('unknown')).toBe('Availability not confirmed');
  });
});
