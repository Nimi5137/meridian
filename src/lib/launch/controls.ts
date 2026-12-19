import { readiness } from '../readiness';

export interface LaunchControls {
  publicLaunchEnabled: boolean;
  publicSignupsEnabled: boolean;
  billingEnforcementEnabled: boolean;
  aiAutopilotEnabled: boolean;
  externalApplicationSubmissionEnabled: boolean;
  proactiveMatchingEnabled: boolean;
  proactiveMatchingDryRun: boolean;
  supabaseSignupHookVerified: boolean;
  operationalChecksVerified: boolean;
}

/**
 * Public launch is opt-in. Signups require both launch switches, a verified
 * Supabase Auth hook, configured critical dependencies and a completed
 * staging-operations attestation. Autonomous actions remain off for v1.
 */
export function resolveLaunchControls(env: Record<string, string | undefined> = process.env): LaunchControls {
  const publicLaunchEnabled = env.PUBLIC_LAUNCH_ENABLED === '1';
  return {
    publicLaunchEnabled,
    publicSignupsEnabled: publicLaunchEnabled && env.PUBLIC_SIGNUPS_ENABLED === '1',
    billingEnforcementEnabled: env.BILLING_ENFORCE_AI === 'true',
    aiAutopilotEnabled: env.AI_AUTOPILOT_ENABLED === '1',
    externalApplicationSubmissionEnabled: env.EXTERNAL_APPLICATION_SUBMISSION_ENABLED === '1',
    proactiveMatchingEnabled: env.PROACTIVE_MATCHING_ENABLED === '1',
    proactiveMatchingDryRun: env.PROACTIVE_MATCHING_DRY_RUN !== '0',
    supabaseSignupHookVerified: env.SUPABASE_AUTH_SIGNUP_HOOK_VERIFIED === 'true',
    operationalChecksVerified: env.PUBLIC_LAUNCH_OPERATIONAL_CHECKS_VERIFIED === 'true',
  };
}

export function getLaunchBlockers(
  controls: LaunchControls,
  stripeConfigured: boolean,
  env: Record<string, string | undefined> = process.env,
): string[] {
  if (!controls.publicLaunchEnabled) return [];

  const blockers: string[] = [];
  if (!controls.publicSignupsEnabled) {
    blockers.push('Public launch is enabled, but public signups are not explicitly enabled.');
  }
  if (!controls.billingEnforcementEnabled) blockers.push('AI billing enforcement is disabled.');
  if (!stripeConfigured) blockers.push('Stripe checkout and webhook configuration is incomplete.');

  const requiredIntegrations = readiness(env).filter((integration) => integration.required);
  for (const integration of requiredIntegrations) {
    if (integration.state !== 'configured; unverified') {
      blockers.push(`${integration.name} is not fully configured.`);
    }
  }

  const aiProviderNames = new Set(['Groq', 'OpenAI', 'Anthropic', 'Google AI']);
  const hasConfiguredAiProvider = readiness(env).some(
    (integration) => aiProviderNames.has(integration.name)
      && integration.state === 'configured; unverified',
  );
  if (!hasConfiguredAiProvider) blockers.push('At least one AI provider and valid model must be configured.');

  if (!controls.supabaseSignupHookVerified || !env.SUPABASE_BEFORE_USER_CREATED_HOOK_SECRET?.trim()) {
    blockers.push('The Supabase Before User Created Auth Hook must be configured and verified.');
  }
  if (!controls.operationalChecksVerified) {
    blockers.push('Required staging integration and end-to-end checks have not been verified.');
  }

  if (controls.aiAutopilotEnabled) blockers.push('AI autopilot must remain disabled for the human-approved public v1.');
  if (controls.externalApplicationSubmissionEnabled) blockers.push('External application submission must remain user-approved for public v1.');
  if (controls.proactiveMatchingEnabled && !controls.proactiveMatchingDryRun) {
    blockers.push('Live proactive matching is blocked until plan-level feature entitlements are enforced.');
  }
  return blockers;
}
