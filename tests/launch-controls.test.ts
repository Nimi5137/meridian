import { describe, expect, it } from 'vitest';
import { getLaunchBlockers, resolveLaunchControls } from '../src/lib/launch/controls';

function completeLaunchEnv(): Record<string, string> {
  return {
    PUBLIC_LAUNCH_ENABLED: '1',
    PUBLIC_SIGNUPS_ENABLED: '1',
    BILLING_ENFORCE_AI: 'true',
    SUPABASE_AUTH_SIGNUP_HOOK_VERIFIED: 'true',
    SUPABASE_BEFORE_USER_CREATED_HOOK_SECRET: 'v1,whsec_dGVzdC1ob29rLXNlY3JldA==',
    PUBLIC_LAUNCH_OPERATIONAL_CHECKS_VERIFIED: 'true',
    NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-test',
    CV_SCANNER_URL: 'https://scanner.example.run.app',
    CV_SCANNER_TOKEN: 's'.repeat(64),
    CV_PARSER_HOST: 'cv-parser.railway.internal',
    CV_PARSER_PORT: '8081',
    CV_PARSER_TOKEN: 'p'.repeat(64),
    GROQ_API_KEY: 'gsk_test',
    GROQ_MODEL: 'test-model',
    STRIPE_SECRET_KEY: 'sk_test_placeholder',
    STRIPE_WEBHOOK_SECRET: 'whsec_test_placeholder',
    STRIPE_PRO_MONTHLY_PRICE_ID: 'price_test_placeholder',
    NEXT_PUBLIC_APP_URL: 'https://app.example.org',
    SMTP_HOST: 'smtp.example.org',
    SMTP_FROM: 'noreply@example.org',
  };
}

describe('public launch controls', () => {
  it('defaults the public launch and signups to closed', () => {
    const controls = resolveLaunchControls({});
    expect(controls.publicLaunchEnabled).toBe(false);
    expect(controls.publicSignupsEnabled).toBe(false);
    expect(controls.aiAutopilotEnabled).toBe(false);
    expect(controls.externalApplicationSubmissionEnabled).toBe(false);
    expect(controls.supabaseSignupHookVerified).toBe(false);
    expect(controls.operationalChecksVerified).toBe(false);
    expect(getLaunchBlockers(controls, false, {})).toEqual([]);
  });

  it('requires both master launch and explicit signup enablement', () => {
    expect(resolveLaunchControls({ PUBLIC_SIGNUPS_ENABLED: '1' }).publicSignupsEnabled).toBe(false);
    expect(resolveLaunchControls({ PUBLIC_LAUNCH_ENABLED: '1' }).publicSignupsEnabled).toBe(false);
    expect(resolveLaunchControls({
      PUBLIC_LAUNCH_ENABLED: '1',
      PUBLIC_SIGNUPS_ENABLED: '1',
    }).publicSignupsEnabled).toBe(true);
  });

  it('blocks public launch when required configuration is missing', () => {
    const env = completeLaunchEnv();
    delete env.CV_PARSER_HOST;
    const controls = resolveLaunchControls(env);
    expect(getLaunchBlockers(controls, true, env))
      .toContain('CV parser service is not fully configured.');
  });

  it('blocks public launch unless SMTP email delivery is configured', () => {
    const env = completeLaunchEnv();
    delete env.SMTP_HOST;
    const controls = resolveLaunchControls(env);

    expect(getLaunchBlockers(controls, true, env))
      .toContain('SMTP email delivery is not fully configured.');
  });

  it('requires at least one configured AI provider and valid model', () => {
    const env = completeLaunchEnv();
    delete env.GROQ_API_KEY;
    delete env.GROQ_MODEL;
    const controls = resolveLaunchControls(env);
    expect(getLaunchBlockers(controls, true, env))
      .toContain('At least one AI provider and valid model must be configured.');
  });

  it('requires a configured and explicitly verified Supabase signup hook', () => {
    const env = completeLaunchEnv();
    delete env.SUPABASE_AUTH_SIGNUP_HOOK_VERIFIED;
    const controls = resolveLaunchControls(env);
    expect(getLaunchBlockers(controls, true, env))
      .toContain('The Supabase Before User Created Auth Hook must be configured and verified.');
  });

  it('requires staging operational checks to be explicitly attested', () => {
    const env = completeLaunchEnv();
    delete env.PUBLIC_LAUNCH_OPERATIONAL_CHECKS_VERIFIED;
    const controls = resolveLaunchControls(env);
    expect(getLaunchBlockers(controls, true, env))
      .toContain('Required staging integration and end-to-end checks have not been verified.');
  });

  it('blocks public launch when billing or human-approval boundaries are unsafe', () => {
    const env = completeLaunchEnv();
    env.STRIPE_SECRET_KEY = '';
    env.AI_AUTOPILOT_ENABLED = '1';
    env.EXTERNAL_APPLICATION_SUBMISSION_ENABLED = '1';
    env.PROACTIVE_MATCHING_ENABLED = '1';
    env.PROACTIVE_MATCHING_DRY_RUN = '0';
    const controls = resolveLaunchControls(env);
    const blockers = getLaunchBlockers(controls, false, env);
    expect(blockers).toContain('Stripe checkout and webhook configuration is incomplete.');
    expect(blockers).toContain('AI autopilot must remain disabled for the human-approved public v1.');
    expect(blockers).toContain('External application submission must remain user-approved for public v1.');
    expect(blockers).toContain('Live proactive matching is blocked until plan-level feature entitlements are enforced.');
  });

  it('allows launch configuration only when dependencies and operator verification pass', () => {
    const env = completeLaunchEnv();
    const controls = resolveLaunchControls(env);
    expect(getLaunchBlockers(controls, true, env)).toEqual([]);
  });
});
