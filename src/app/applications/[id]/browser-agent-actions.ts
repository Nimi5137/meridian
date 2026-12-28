'use server';

import { createHash, randomBytes } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { adminClient } from '@/lib/supabase/admin';

export type BrowserPairingState = {
  kind: 'idle' | 'error' | 'success';
  message: string;
  token?: string;
  expiresAt?: string;
};

const initialError = (message: string): BrowserPairingState => ({ kind: 'error', message });

function safeHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 4096) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Create a short-lived pairing for one user's selected application only. */
export async function createBrowserApplicationPairing(
  _previous: BrowserPairingState,
  form: FormData,
): Promise<BrowserPairingState> {
  const { db, user } = await requireUser();
  const applicationId = z.string().uuid().safeParse(String(form.get('application_id') ?? ''));
  if (!applicationId.success) return initialError('The application could not be verified.');

  const application = await db.from('applications')
    .select('id,job_id,jobs(id,source_meta,application_url,listing_url)')
    .eq('id', applicationId.data)
    .eq('user_id', user.id)
    .maybeSingle();
  if (application.error || !application.data) return initialError('Application not found.');

  const job = Array.isArray(application.data.jobs) ? application.data.jobs[0] : application.data.jobs;
  const sourceMeta = job?.source_meta && typeof job.source_meta === 'object'
    ? job.source_meta as Record<string, unknown>
    : {};
  const targetUrl = safeHttpsUrl(job?.application_url) ?? safeHttpsUrl(sourceMeta.application_url);
  if (!targetUrl) {
    return initialError('This job does not have a verified HTTPS application URL. Open the employer posting and apply manually.');
  }

  const token = randomBytes(32).toString('base64url');
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 15 * 60 * 1000).toISOString();
  const admin = adminClient();

  const revoked = await admin.from('application_agent_pairings')
    .update({ revoked_at: now.toISOString() })
    .eq('application_id', applicationId.data)
    .eq('user_id', user.id)
    .is('revoked_at', null);
  if (revoked.error) {
    return initialError('Browser assistance is not enabled in the Staging database yet. Apply the application-agent migration first.');
  }

  const inserted = await admin.from('application_agent_pairings').insert({
    application_id: applicationId.data,
    user_id: user.id,
    token_hash: tokenHash,
    target_url: targetUrl,
    expires_at: expiresAt,
  });
  if (inserted.error) {
    return initialError('Meridian could not create a browser pairing. Retry after the application-agent database migration is installed.');
  }

  revalidatePath('/applications/' + applicationId.data);
  return {
    kind: 'success',
    message: 'Pairing code created. It works for this application only and expires in 15 minutes.',
    token,
    expiresAt,
  };
}
