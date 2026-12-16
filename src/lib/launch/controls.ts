export interface LaunchControls {
  publicLaunchEnabled: boolean;
  publicSignupsEnabled: boolean;
  billingEnforcementEnabled: boolean;
  aiAutopilotEnabled: boolean;
  externalApplicationSubmissionEnabled: boolean;
  proactiveMatchingEnabled: boolean;
  proactiveMatchingDryRun: boolean;
}

/**
 * Public launch is opt-in. Signups require both the master launch switch and
 * the separate signup switch; autonomous actions remain off unless explicitly
 * enabled (and are launch blockers for the human-approved v1).
 * @param {Record<string, string | undefined>} [env]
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
  };
}

export function getLaunchBlockers(controls: LaunchControls, stripeConfigured: boolean): string[] {
  if (!controls.publicLaunchEnabled) return [];
  const blockers: string[] = [];
  if (!controls.publicSignupsEnabled) blockers.push('Public launch is enabled, but public signups are not explicitly enabled.');
  if (!controls.billingEnforcementEnabled) blockers.push('AI billing enforcement is disabled.');
  if (!stripeConfigured) blockers.push('Stripe checkout and webhook configuration is incomplete.');
  if (controls.aiAutopilotEnabled) blockers.push('AI autopilot must remain disabled for the human-approved public v1.');
  if (controls.externalApplicationSubmissionEnabled) blockers.push('External application submission must remain user-approved for public v1.');
  if (controls.proactiveMatchingEnabled && !controls.proactiveMatchingDryRun) blockers.push('Live proactive matching is blocked until plan-level feature entitlements are enforced.');
  return blockers;
}
