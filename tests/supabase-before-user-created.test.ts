import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/billing/config', () => ({ billingConfigured: () => true }));

import { POST } from '../src/app/api/auth/before-user-created/route';

const secret = `v1,whsec_${Buffer.from('test-hook-secret').toString('base64')}`;
const envKeys = [
  'SUPABASE_BEFORE_USER_CREATED_HOOK_SECRET',
  'PUBLIC_LAUNCH_ENABLED',
  'PUBLIC_SIGNUPS_ENABLED',
  'BILLING_ENFORCE_AI',
  'SUPABASE_AUTH_SIGNUP_HOOK_VERIFIED',
  'PUBLIC_LAUNCH_OPERATIONAL_CHECKS_VERIFIED',
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'SMTP_HOST',
  'SMTP_FROM',
  'SUPABASE_SERVICE_ROLE_KEY',
  'CV_SCANNER_URL',
  'CV_SCANNER_TOKEN',
  'CV_PARSER_HOST',
  'CV_PARSER_PORT',
  'CV_PARSER_TOKEN',
  'AI_AUTOPILOT_ENABLED',
  'EXTERNAL_APPLICATION_SUBMISSION_ENABLED',
  'PROACTIVE_MATCHING_ENABLED',
  'PROACTIVE_MATCHING_DRY_RUN',
  'GROQ_API_KEY',
  'GROQ_MODEL',
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'STRIPE_PRO_MONTHLY_PRICE_ID',
  'NEXT_PUBLIC_APP_URL',
];
let priorEnv: Record<string, string | undefined> = {};

function requestFor(body: string, alterSignature = false): Request {
  const id = 'auth-hook-request';
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = Buffer.from(secret.slice('v1,whsec_'.length), 'base64');
  const signature = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64');
  return new Request('https://app.example.org/api/auth/before-user-created', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'webhook-id': id,
      'webhook-timestamp': timestamp,
      'webhook-signature': alterSignature ? 'v1,invalid' : `v1,${signature}`,
    },
    body,
  });
}

function configureReadyLaunch() {
  Object.assign(process.env, {
    SUPABASE_BEFORE_USER_CREATED_HOOK_SECRET: secret,
    PUBLIC_LAUNCH_ENABLED: '1',
    PUBLIC_SIGNUPS_ENABLED: '1',
    BILLING_ENFORCE_AI: 'true',
    SUPABASE_AUTH_SIGNUP_HOOK_VERIFIED: 'true',
    PUBLIC_LAUNCH_OPERATIONAL_CHECKS_VERIFIED: 'true',
    NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    SMTP_HOST: 'smtp.example.org',
    SMTP_FROM: 'noreply@example.org',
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
  });
}

describe('Supabase Before User Created route', () => {
  beforeEach(() => {
    priorEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
    for (const key of envKeys) delete process.env[key];
    process.env.SUPABASE_BEFORE_USER_CREATED_HOOK_SECRET = secret;
  });

  afterEach(() => {
    for (const key of envKeys) {
      const previous = priorEnv[key];
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    }
  });

  it('rejects direct Auth signup while the launch switches are closed', async () => {
    const body = JSON.stringify({
      metadata: {
        uuid: '00000000-0000-4000-8000-000000000002',
        time: new Date().toISOString(),
        name: 'before-user-created',
        ip_address: '127.0.0.1',
      },
      user: { id: '00000000-0000-4000-8000-000000000001' },
    });
    const response = await POST(requestFor(body));
    expect(response.status).toBe(403);
    expect((await response.json()).error.http_code).toBe(403);
  });

  it('rejects requests when the signing secret is missing', async () => {
    delete process.env.SUPABASE_BEFORE_USER_CREATED_HOOK_SECRET;
    const body = JSON.stringify({
      metadata: {
        uuid: '00000000-0000-4000-8000-000000000002',
        time: new Date().toISOString(),
        name: 'before-user-created',
        ip_address: '127.0.0.1',
      },
      user: { id: '00000000-0000-4000-8000-000000000001' },
    });
    const response = await POST(requestFor(body));
    expect(response.status).toBe(403);
  });

  it('bounds the hook request body before signature verification', async () => {
    const body = 'a'.repeat(20 * 1024 + 1);
    const response = await POST(requestFor(body));
    expect(response.status).toBe(413);
  });

  it('rejects payloads missing required Supabase hook metadata', async () => {
    const body = JSON.stringify({ user: { id: '00000000-0000-4000-8000-000000000001' } });
    const response = await POST(requestFor(body));
    expect(response.status).toBe(400);
  });

  it('rejects invalid signatures', async () => {
    configureReadyLaunch();
    const body = JSON.stringify({
      metadata: {
        uuid: '00000000-0000-4000-8000-000000000002',
        time: new Date().toISOString(),
        name: 'before-user-created',
        ip_address: '127.0.0.1',
      },
      user: { id: '00000000-0000-4000-8000-000000000001' },
    });
    const response = await POST(requestFor(body, true));
    expect(response.status).toBe(401);
  });

  it('allows a verified request only when every launch gate passes', async () => {
    configureReadyLaunch();
    const body = JSON.stringify({
      metadata: {
        uuid: '00000000-0000-4000-8000-000000000002',
        time: new Date().toISOString(),
        name: 'before-user-created',
        ip_address: '127.0.0.1',
      },
      user: { id: '00000000-0000-4000-8000-000000000001' },
    });
    const response = await POST(requestFor(body));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({});
  });

  it('rejects requests when the operator verification is missing', async () => {
    configureReadyLaunch();
    delete process.env.PUBLIC_LAUNCH_OPERATIONAL_CHECKS_VERIFIED;
    const body = JSON.stringify({
      metadata: {
        uuid: '00000000-0000-4000-8000-000000000002',
        time: new Date().toISOString(),
        name: 'before-user-created',
        ip_address: '127.0.0.1',
      },
      user: { id: '00000000-0000-4000-8000-000000000001' },
    });
    const response = await POST(requestFor(body));
    expect(response.status).toBe(403);
  });
});
