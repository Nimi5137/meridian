import { billingConfigured } from '@/lib/billing/config';
import { verifySupabaseAuthHookSignature } from '@/lib/auth/supabase-hook';
import { getLaunchBlockers, resolveLaunchControls } from '@/lib/launch/controls';

export const runtime = 'nodejs';

const MAX_HOOK_BODY_BYTES = 20 * 1024;

async function readBoundedBody(request: Request): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return null;

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_HOOK_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(Buffer.from(value));
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, totalBytes));
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function hookError(status: number, message: string): Response {
  return Response.json(
    { error: { http_code: status, message } },
    { status, headers: { 'Cache-Control': 'no-store' } },
  );
}

/**
 * Supabase Auth -> Hooks -> Before User Created.
 *
 * This endpoint is the server-side signup boundary. It applies to direct
 * Supabase Auth requests and OAuth-created accounts, not just Meridian's form.
 */
export async function POST(request: Request): Promise<Response> {
  const secret = process.env.SUPABASE_BEFORE_USER_CREATED_HOOK_SECRET;
  if (!secret) {
    return hookError(403, 'Account creation is not available.');
  }

  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_HOOK_BODY_BYTES) {
    return hookError(413, 'Invalid authentication hook request.');
  }

  const body = await readBoundedBody(request);
  if (body === null) return hookError(413, 'Invalid authentication hook request.');

  if (!verifySupabaseAuthHookSignature(body, request.headers, secret)) {
    return hookError(401, 'Invalid authentication hook signature.');
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return hookError(400, 'Invalid authentication hook payload.');
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)
    || !('metadata' in payload) || !payload.metadata
    || typeof payload.metadata !== 'object' || Array.isArray(payload.metadata)
    || !('user' in payload) || !payload.user
    || typeof payload.user !== 'object' || Array.isArray(payload.user)) {
    return hookError(400, 'Invalid authentication hook payload.');
  }

  const controls = resolveLaunchControls(process.env);
  if (!controls.publicSignupsEnabled) {
    return hookError(403, 'New account creation is currently disabled.');
  }

  const blockers = getLaunchBlockers(controls, billingConfigured(), process.env);
  if (blockers.length > 0) {
    return hookError(403, 'New account creation is currently disabled.');
  }

  return Response.json({}, { headers: { 'Cache-Control': 'no-store' } });
}
