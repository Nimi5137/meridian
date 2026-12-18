import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifySupabaseAuthHookSignature } from '../src/lib/auth/supabase-hook';

const secret = `v1,whsec_${Buffer.from('test-hook-secret').toString('base64')}`;

function signedHeaders(body: string, timestamp = String(Math.floor(Date.now() / 1000))) {
  const id = 'hook-request-123';
  const key = Buffer.from(secret.slice('v1,whsec_'.length), 'base64');
  const signature = createHmac('sha256', key)
    .update(`${id}.${timestamp}.${body}`)
    .digest('base64');
  return new Headers({
    'webhook-id': id,
    'webhook-timestamp': timestamp,
    'webhook-signature': `v1,${signature}`,
  });
}

describe('Supabase Before User Created signature verification', () => {
  const body = JSON.stringify({ user: { id: '00000000-0000-4000-8000-000000000001' } });

  it('accepts a valid signed request', () => {
    expect(verifySupabaseAuthHookSignature(body, signedHeaders(body), secret)).toBe(true);
  });

  it('rejects a modified body', () => {
    expect(verifySupabaseAuthHookSignature(`${body} `, signedHeaders(body), secret)).toBe(false);
  });

  it('rejects a timestamp outside the allowed clock skew', () => {
    const oldTimestamp = String(Math.floor(Date.now() / 1000) - 301);
    expect(verifySupabaseAuthHookSignature(body, signedHeaders(body, oldTimestamp), secret)).toBe(false);
  });

  it('rejects missing headers and malformed secrets', () => {
    expect(verifySupabaseAuthHookSignature(body, new Headers(), secret)).toBe(false);
    expect(verifySupabaseAuthHookSignature(body, signedHeaders(body), 'not-a-hook-secret')).toBe(false);
  });

  it('accepts a matching v1 signature during secret rotation', () => {
    const headers = signedHeaders(body);
    const original = headers.get('webhook-signature')!;
    headers.set('webhook-signature', `v1,invalid-signature ${original}`);
    expect(verifySupabaseAuthHookSignature(body, headers, secret)).toBe(true);
  });
});
