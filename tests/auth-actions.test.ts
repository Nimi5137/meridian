import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ signIn: vi.fn(), signUp: vi.fn(), reset: vi.fn(), update: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); } }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { signInWithPassword: m.signIn, signUp: m.signUp, resetPasswordForEmail: m.reset } }),
}));
vi.mock('@/lib/auth', () => ({
  requireUser: async () => ({ db: { auth: { updateUser: m.update } } }),
}));
vi.mock('@/lib/billing/access', () => ({ hasAiAccess: vi.fn() }));

import { authAction, changePassword } from '../src/app/actions';

function form(mode: string) {
  const value = new FormData();
  value.set('mode', mode);
  value.set('email', ' user@example.org ');
  value.set('password', '  secret pass  ');
  return value;
}

const testEnvKeys = [
  'NEXT_PUBLIC_APP_URL', 'PUBLIC_LAUNCH_ENABLED', 'PUBLIC_SIGNUPS_ENABLED',
  'BILLING_ENFORCE_AI', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET',
  'SUPABASE_SERVICE_ROLE_KEY', 'STRIPE_PRO_MONTHLY_PRICE_ID',
  'SUPABASE_BEFORE_USER_CREATED_HOOK_SECRET', 'SUPABASE_AUTH_SIGNUP_HOOK_VERIFIED',
  'PUBLIC_LAUNCH_OPERATIONAL_CHECKS_VERIFIED', 'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'SMTP_HOST', 'SMTP_FROM', 'CV_SCANNER_URL', 'CV_SCANNER_TOKEN', 'CV_PARSER_HOST', 'CV_PARSER_PORT', 'CV_PARSER_TOKEN',
  'AI_AUTOPILOT_ENABLED', 'EXTERNAL_APPLICATION_SUBMISSION_ENABLED',
  'PROACTIVE_MATCHING_ENABLED', 'PROACTIVE_MATCHING_DRY_RUN',
  'GROQ_API_KEY', 'GROQ_MODEL',
];
let previousEnv: Record<string, string | undefined> = {};

function configureReadyLaunch() {
  Object.assign(process.env, {
    NEXT_PUBLIC_APP_URL: 'https://app.example.org',
    PUBLIC_LAUNCH_ENABLED: '1',
    PUBLIC_SIGNUPS_ENABLED: '1',
    BILLING_ENFORCE_AI: 'true',
    STRIPE_SECRET_KEY: 'sk_test_placeholder',
    STRIPE_WEBHOOK_SECRET: 'whsec_test_placeholder',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-placeholder',
    STRIPE_PRO_MONTHLY_PRICE_ID: 'price_test_placeholder',
    SUPABASE_BEFORE_USER_CREATED_HOOK_SECRET: 'v1,whsec_dGVzdC1ob29rLXNlY3JldA==',
    SUPABASE_AUTH_SIGNUP_HOOK_VERIFIED: 'true',
    PUBLIC_LAUNCH_OPERATIONAL_CHECKS_VERIFIED: 'true',
    NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    SMTP_HOST: 'smtp.example.org',
    SMTP_FROM: 'noreply@example.org',
    CV_SCANNER_URL: 'https://scanner.example.run.app',
    CV_SCANNER_TOKEN: 's'.repeat(64),
    CV_PARSER_HOST: 'cv-parser.railway.internal',
    CV_PARSER_PORT: '8081',
    CV_PARSER_TOKEN: 'p'.repeat(64),
    GROQ_API_KEY: 'gsk_test',
    GROQ_MODEL: 'test-model',
  });
}

beforeEach(() => {
  previousEnv = Object.fromEntries(testEnvKeys.map((key) => [key, process.env[key]]));
  for (const key of testEnvKeys) delete process.env[key];
  vi.clearAllMocks();
  process.env.NEXT_PUBLIC_APP_URL = 'https://app.example.org';
  m.signIn.mockResolvedValue({ error: null });
  m.signUp.mockResolvedValue({ error: null });
  m.reset.mockResolvedValue({ error: null });
  m.update.mockResolvedValue({ error: null });
});

afterEach(() => {
  for (const key of testEnvKeys) {
    const previous = previousEnv[key];
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  }
});

describe('authentication actions', () => {
  it('blocks signup while public launch is closed', async () => {
    await expect(authAction(form('signup')))
      .rejects.toThrow('/signup?error=Public%20signups%20are%20currently%20closed');
    expect(m.signUp).not.toHaveBeenCalled();
  });

  it('blocks signup when only the signup switch is enabled', async () => {
    process.env.PUBLIC_SIGNUPS_ENABLED = '1';
    await expect(authAction(form('signup')))
      .rejects.toThrow('/signup?error=Public%20signups%20are%20currently%20closed');
    expect(m.signUp).not.toHaveBeenCalled();
  });

  it('preserves password whitespace and allows signup only when every gate passes', async () => {
    await expect(authAction(form('login'))).rejects.toThrow('/dashboard');
    expect(m.signIn).toHaveBeenCalledWith({ email: 'user@example.org', password: '  secret pass  ' });

    configureReadyLaunch();
    await expect(authAction(form('signup'))).rejects.toThrow('/login?message=');
    expect(m.signUp).toHaveBeenCalledWith(expect.objectContaining({
      password: '  secret pass  ',
      options: { emailRedirectTo: 'https://app.example.org/auth/callback' },
    }));

    await expect(changePassword(form('login'))).rejects.toThrow('/settings?saved=1');
    expect(m.update).toHaveBeenCalledWith({ password: '  secret pass  ' });
  });

  it('uses the canonical recovery URL and fails closed on invalid configuration', async () => {
    await expect(authAction(form('forgot'))).rejects.toThrow('/forgot?message=');
    expect(m.reset).toHaveBeenCalledWith('user@example.org', {
      redirectTo: 'https://app.example.org/auth/callback?next=/settings',
    });

    delete process.env.NEXT_PUBLIC_APP_URL;
    await expect(authAction(form('forgot'))).rejects.toThrow('not%20configured');
    expect(m.reset).toHaveBeenCalledTimes(1);
  });
});
