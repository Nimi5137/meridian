import { createHmac, timingSafeEqual } from 'node:crypto';

const SECRET_PREFIX = 'v1,whsec_';
const MAX_CLOCK_SKEW_SECONDS = 5 * 60;

/**
 * Verify a Supabase Before User Created HTTP hook request using the
 * Standard Webhooks signature format.
 *
 * The secret is generated in Supabase Auth Hooks and must be kept server-side.
 */
export function verifySupabaseAuthHookSignature(
  body: string,
  headers: Pick<Headers, 'get'>,
  secret: string | undefined,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  if (!secret?.startsWith(SECRET_PREFIX)) return false;

  const encodedKey = secret.slice(SECRET_PREFIX.length);
  if (!encodedKey || !/^[A-Za-z0-9+/]+={0,2}$/.test(encodedKey)) return false;

  const key = Buffer.from(encodedKey, 'base64');
  if (key.length === 0 || key.toString('base64').replace(/=+$/, '') !== encodedKey.replace(/=+$/, '')) {
    return false;
  }

  const webhookId = headers.get('webhook-id');
  const timestamp = headers.get('webhook-timestamp');
  const signatureHeader = headers.get('webhook-signature');
  if (!webhookId || !timestamp || !signatureHeader) return false;

  const timestampSeconds = Number(timestamp);
  if (!Number.isSafeInteger(timestampSeconds)
    || Math.abs(nowSeconds - timestampSeconds) > MAX_CLOCK_SKEW_SECONDS) {
    return false;
  }

  const expected = createHmac('sha256', key)
    .update(`${webhookId}.${timestamp}.${body}`)
    .digest();

  // Standard Webhooks permits multiple space-separated signatures during
  // secret rotation. Accept only v1 signatures and compare in constant time.
  return signatureHeader.split(/\s+/).some((entry) => {
    const [version, encodedSignature, ...extra] = entry.split(',');
    if (version !== 'v1' || !encodedSignature || extra.length > 0) return false;
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encodedSignature)) return false;

    const actual = Buffer.from(encodedSignature, 'base64');
    return actual.length === expected.length
      && actual.toString('base64').replace(/=+$/, '') === encodedSignature.replace(/=+$/, '')
      && timingSafeEqual(actual, expected);
  });
}
