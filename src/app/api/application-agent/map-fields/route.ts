import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { adminClient } from '@/lib/supabase/admin';
import { applyProfileFieldProvenance, confirmedProfileFacts } from '@/lib/profile/provenance';
import { mapBrowserApplicationFields, type BrowserApplicationField } from '@/lib/applications/browser-agent-mapping';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const optionSchema = z.object({
  value: z.string().max(500),
  label: z.string().max(500),
}).strict();

const fieldSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().max(200).default(''),
  label: z.string().max(300).default(''),
  type: z.enum(['text', 'email', 'tel', 'url', 'search', 'textarea', 'select-one']),
  autocomplete: z.string().max(100).default(''),
  required: z.boolean().default(false),
  options: z.array(optionSchema).max(60).default([]),
}).strict();

const requestSchema = z.object({
  pageOrigin: z.string().url().max(500),
  fields: z.array(fieldSchema).max(100),
}).strict();

function jsonError(status: number, message: string) {
  return NextResponse.json({ error: message }, {
    status,
    headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}

function isAllowedApplicationOrigin(targetUrl: string, pageOrigin: string): boolean {
  try {
    const target = new URL(targetUrl);
    const page = new URL(pageOrigin);
    if (page.protocol !== 'https:' || target.protocol !== 'https:') return false;
    return page.hostname === target.hostname || page.hostname.endsWith('.' + target.hostname);
  } catch {
    return false;
  }
}

/**
 * The extension submits field descriptors only: no entered values, page HTML,
 * files, cookies, passwords or screenshots. Pairing tokens are short-lived,
 * application-scoped, hashed at rest and rate-limited by a database RPC.
 */
export async function POST(request: Request) {
  const authorization = request.headers.get('authorization') ?? '';
  const match = authorization.match(/^Bearer ([A-Za-z0-9_-]{43})$/);
  if (!match) return jsonError(401, 'Pair Meridian with this application first.');

  let body: unknown;
  try {
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, 'utf8') > 100_000) {
      return jsonError(413, 'The form metadata exceeds the 100 KB request limit.');
    }
    body = JSON.parse(rawBody);
  } catch {
    return jsonError(400, 'The form description was not valid JSON.');
  }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, 'The form contains unsupported or excessive field metadata.');

  const tokenHash = createHash('sha256').update(match[1]).digest('hex');
  const admin = adminClient();
  // Check the bound target before consuming one of the pairing's limited
  // requests. The subsequent atomic RPC rechecks expiry, revocation and limits.
  const preview = await admin.from('application_agent_pairings')
    .select('target_url')
    .eq('token_hash', tokenHash)
    .is('revoked_at', null)
    .maybeSingle();
  if (preview.error || !preview.data || typeof preview.data.target_url !== 'string') {
    return jsonError(401, 'This pairing code expired or was revoked. Generate a new one in Meridian.');
  }
  if (!isAllowedApplicationOrigin(preview.data.target_url, parsed.data.pageOrigin)) {
    return jsonError(403, 'This page does not match the employer application URL linked to this Meridian application.');
  }

  const claim = await admin.rpc('consume_application_agent_pairing', { p_token_hash: tokenHash });
  const pairing = Array.isArray(claim.data) ? claim.data[0] : null;
  if (claim.error || !pairing || typeof pairing.user_id !== 'string' || typeof pairing.target_url !== 'string') {
    return jsonError(401, 'This pairing code expired or reached its usage limit. Generate a new one in Meridian.');
  }

  const [profileResult, fieldSourceResult, careerResult, accountResult] = await Promise.all([
    admin.from('profiles')
      .select('full_name,headline,location,summary,skills,desired_roles,languages,licenses,certifications,work_authorization,employment_preferences,salary_expectations,career_goals,additional_qualifications')
      .eq('user_id', pairing.user_id).maybeSingle(),
    admin.from('profile_field_sources')
      .select('field,review_state,verification_level')
      .eq('user_id', pairing.user_id),
    admin.from('career_entries')
      .select('id,kind,title,organization,start_date,end_date,description,review_state,verification_level')
      .eq('user_id', pairing.user_id)
      .order('start_date', { ascending: false, nullsFirst: false })
      .limit(60),
    admin.auth.admin.getUserById(pairing.user_id),
  ]);

  if (profileResult.error || fieldSourceResult.error || careerResult.error) {
    return jsonError(503, 'Meridian could not verify the current candidate profile. No fields were filled.');
  }

  const profile = profileResult.data
    ? applyProfileFieldProvenance(profileResult.data as Record<string, unknown>, fieldSourceResult.data ?? [])
    : {};
  const careerEntries = confirmedProfileFacts((careerResult.data ?? []) as Array<{
    id: string;
    kind: string;
    title: string;
    organization: string | null;
    start_date: string | null;
    end_date: string | null;
    description: string;
    review_state?: unknown;
    verification_level?: unknown;
  }>).map((entry) => ({
    kind: entry.kind,
    title: entry.title,
    organization: entry.organization,
    start_date: entry.start_date,
    end_date: entry.end_date,
    description: entry.description,
  }));

  const account = accountResult.data?.user;
  const verifiedEmail = !accountResult.error && account?.email_confirmed_at ? account.email ?? null : null;
  const suggestions = mapBrowserApplicationFields(
    parsed.data.fields as BrowserApplicationField[],
    { profile, email: verifiedEmail, careerEntries },
  );

  return NextResponse.json({
    suggestions,
    skippedCount: Math.max(0, parsed.data.fields.length - suggestions.length),
    requiresUserReview: true,
    submissionPerformed: false,
    message: 'Supported fields were populated from candidate-confirmed profile facts. Review every field on the employer site. Meridian never submits this form.',
  }, {
    headers: {
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
