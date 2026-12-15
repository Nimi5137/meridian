import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getLaunchBlockers, resolveLaunchControls } from '../src/lib/launch/controls';

describe('public launch controls', () => {
  it('defaults the public launch and signups to closed', () => {
    const controls = resolveLaunchControls({});
    expect(controls.publicLaunchEnabled).toBe(false);
    expect(controls.publicSignupsEnabled).toBe(false);
    expect(controls.aiAutopilotEnabled).toBe(false);
    expect(controls.externalApplicationSubmissionEnabled).toBe(false);
    expect(getLaunchBlockers(controls, false)).toEqual([]);
  });

  it('requires both master launch and explicit signup enablement', () => {
    expect(resolveLaunchControls({ PUBLIC_SIGNUPS_ENABLED: '1' }).publicSignupsEnabled).toBe(false);
    expect(resolveLaunchControls({ PUBLIC_LAUNCH_ENABLED: '1' }).publicSignupsEnabled).toBe(false);
    expect(resolveLaunchControls({ PUBLIC_LAUNCH_ENABLED: '1', PUBLIC_SIGNUPS_ENABLED: '1' }).publicSignupsEnabled).toBe(true);
  });

  it('blocks public launch when billing or human-approval boundaries are unsafe', () => {
    const controls = resolveLaunchControls({
      PUBLIC_LAUNCH_ENABLED: '1',
      PUBLIC_SIGNUPS_ENABLED: '1',
      BILLING_ENFORCE_AI: 'true',
      AI_AUTOPILOT_ENABLED: '1',
      EXTERNAL_APPLICATION_SUBMISSION_ENABLED: '1',
    });
    const blockers = getLaunchBlockers(controls, false);
    expect(blockers).toContain('Stripe checkout and webhook configuration is incomplete.');
    expect(blockers).toContain('AI autopilot must remain disabled for the human-approved public v1.');
    expect(blockers).toContain('External application submission must remain user-approved for public v1.');
  });

  it('allows the launch configuration gate only when billing and approval boundaries pass', () => {
    const controls = resolveLaunchControls({
      PUBLIC_LAUNCH_ENABLED: '1',
      PUBLIC_SIGNUPS_ENABLED: '1',
      BILLING_ENFORCE_AI: 'true',
    });
    expect(getLaunchBlockers(controls, true)).toEqual([]);
  });

  it('enforces the signup gate in the server action', () => {
    const source = readFileSync('src/app/actions.ts', 'utf8');
    expect(source).toMatch(/mode==='signup'&&!resolveLaunchControls\(process\.env\)\.publicSignupsEnabled/);
  });
  it('blocks live proactive matching until plan-level entitlements exist', () => {
    const controls = resolveLaunchControls({ PUBLIC_LAUNCH_ENABLED: '1', PUBLIC_SIGNUPS_ENABLED: '1', BILLING_ENFORCE_AI: 'true', PROACTIVE_MATCHING_ENABLED: '1', PROACTIVE_MATCHING_DRY_RUN: '0' });
    expect(getLaunchBlockers(controls, true)).toContain('Live proactive matching is blocked until plan-level feature entitlements are enforced.');
  });

});
