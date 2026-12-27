import { describe, expect, it } from 'vitest';
import { globalProviderRegistrations } from '../src/lib/jobs/source-registry';

describe('global provider registrations', () => {
  it('registers the global provider catalogue but enables only the keyless CC0 source by default', () => {
    const registrations = globalProviderRegistrations({});
    const enabled = registrations.filter((registration) => registration.schedule.enabled);

    expect(registrations.map((registration) => registration.adapterId)).toEqual(
      expect.arrayContaining(['jobtech', 'usajobs', 'nav', 'adzuna', 'jooble', 'remoteok', 'arbeitnow', 'theirstack', 'coresignal', 'headcountlabs']),
    );
    expect(enabled.map((registration) => registration.adapterId)).toEqual(['jobtech']);
    expect(registrations.find((registration) => registration.adapterId === 'adzuna')?.schedule.enabled).toBe(false);
    expect(registrations.find((registration) => registration.adapterId === 'jooble')?.schedule.enabled).toBe(false);
    expect(registrations.find((registration) => registration.adapterId === 'usajobs')?.schedule.enabled).toBe(false);
    expect(registrations.find((registration) => registration.adapterId === 'theirstack')?.schedule.enabled).toBe(false);
    expect(registrations.find((registration) => registration.adapterId === 'headcountlabs')?.schedule.enabled).toBe(false);
  });

  it('enables commercial providers only when both credentials and approval are present', () => {
    const registrations = globalProviderRegistrations({
      ADZUNA_APP_ID: 'app-id',
      ADZUNA_APP_KEY: 'app-secret',
      ADZUNA_COMMERCIAL_LICENSE_APPROVED: 'true',
      JOOBLE_COMMERCIAL_LICENSE_APPROVED: 'true',
      JOOBLE_API_KEY_HU: 'jooble-hu-key',
      THEIRSTACK_API_KEY: 'their-stack-key',
      USAJOBS_API_KEY: 'usajobs-key',
      USAJOBS_USER_AGENT: 'contact@example.com',
      REMOTEOK_AGGREGATOR_APPROVED: 'true',
      ARBEITNOW_API_REUSE_APPROVED: 'true',
      NAV_FEED_TOKEN: 'nav-private-token',
      NAV_TERMS_ACCEPTED: 'true',
      THEIRSTACK_COMMERCIAL_LICENSE_APPROVED: 'true',
      HEADCOUNTLABS_API_KEY: 'headcount-test-key',
      HEADCOUNTLABS_ODBL_ACCEPTED: 'true',
      HEADCOUNTLABS_EMPLOYER_NAME_RIGHTS_APPROVED: 'true',
    });

    const enabled = (adapterId: string, board?: string) =>
      registrations.some((registration) =>
        registration.adapterId === adapterId &&
        (board === undefined || registration.board === board) &&
        registration.schedule.enabled,
      );

    expect(enabled('adzuna', 'hu__all')).toBe(true);
    expect(enabled('jooble', 'hu__jobs')).toBe(true);
    expect(enabled('jooble', 'de__jobs')).toBe(false);
    expect(enabled('usajobs', 'all')).toBe(true);
    expect(enabled('remoteok', 'global')).toBe(true);
    expect(enabled('arbeitnow', 'global')).toBe(true);
    expect(enabled('nav', 'all')).toBe(true);
    expect(enabled('theirstack', 'hu__all')).toBe(true);
    expect(registrations.find((registration) => registration.adapterId === 'theirstack' && registration.board === 'hu__all')?.schedule.intervalMinutes).toBe(1440);
    expect(enabled('theirstack', 'us__all')).toBe(true);
    expect(enabled('headcountlabs', 'global')).toBe(true);
  });

  it('does not enable commercial providers on credentials alone without commercial clearance', () => {
    const registrations = globalProviderRegistrations({
      ADZUNA_APP_ID: 'app-id',
      ADZUNA_APP_KEY: 'app-secret',
      JOOBLE_API_KEY_HU: 'jooble-hu-key',
    });

    expect(registrations.find((registration) => registration.adapterId === 'adzuna')?.schedule.enabled).toBe(false);
    expect(registrations.find((registration) => registration.adapterId === 'jooble')?.schedule.enabled).toBe(false);
    expect(registrations.find((registration) => registration.adapterId === 'theirstack')?.schedule.enabled).toBe(false);
  });
});


describe('multi-provider activation', () => {
  it('keeps Headcount Labs disabled until key and explicit ODbL acceptance are present', () => {
    const registrations = globalProviderRegistrations({
      HEADCOUNTLABS_API_KEY: 'test-key',
    });
    const headcount = registrations.find((registration) => registration.adapterId === 'headcountlabs');
    expect(headcount?.schedule.enabled).toBe(false);
    expect(headcount?.board).toBe('global');
  });

  it('allows Coresignal, Headcount Labs and other approved sources to run concurrently', () => {
    const registrations = globalProviderRegistrations({
      CORESIGNAL_API_KEY: 'coresignal-key',
      CORESIGNAL_COMMERCIAL_REUSE_APPROVED: 'true',
      CORESIGNAL_TERMS_ACCEPTED: 'true',
      HEADCOUNTLABS_API_KEY: 'headcount-key',
      HEADCOUNTLABS_ODBL_ACCEPTED: 'true',
      HEADCOUNTLABS_EMPLOYER_NAME_RIGHTS_APPROVED: 'true',
      ADZUNA_APP_ID: 'app-id',
      ADZUNA_APP_KEY: 'app-secret',
      ADZUNA_COMMERCIAL_LICENSE_APPROVED: 'true',
    });
    const enabled = registrations.filter((registration) => registration.schedule.enabled);
    expect(enabled.map((registration) => registration.adapterId)).toEqual(
      expect.arrayContaining(['jobtech', 'coresignal', 'headcountlabs', 'adzuna']),
    );
    expect(enabled.find((registration) => registration.adapterId === 'headcountlabs')?.schedule.intervalMinutes).toBe(1440);
  });
});
