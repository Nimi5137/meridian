/**
 * Meridian GDPR data-subject helpers.
 *
 * Server-only. Wraps the SECURITY DEFINER `gdpr_export_user` /
 * `gdpr_delete_user` RPCs. Export returns the per-user data blob (JSON);
 * delete removes the user and all owned data and returns the count of
 * directly-owned rows removed. Both require the service role and must never
 * be exposed to unauthenticated clients.
 */
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface GdprExport {
  exportedAt: string;
  profiles: unknown[];
  profileSections: unknown[];
  profileSkills: unknown[];
  profileLanguages: unknown[];
  profileWorkAuthorizations: unknown[];
  profileCertifications: unknown[];
  profileLicenses: unknown[];
  profilePreferences: unknown[];
  profileFieldSources: unknown[];
  applications: unknown[];
  applicationDocuments: unknown[];
  jobMatches: unknown[];
  notifications: unknown[];
  aiUsage: unknown[];
  aiTasks: unknown[];
  affiliates: unknown[];
  affiliate_attributions: unknown[];
  affiliate_commissions: unknown[];
  affiliate_invoice_events: unknown[];
  affiliate_clicks: unknown[];
  affiliate_terms_versions: unknown[];
  affiliate_payouts: unknown[];
  affiliate_payout_items: unknown[];
  affiliate_commission_adjustments: unknown[];
  master_cv_versions: unknown[];
}

/**
 * Export a user's personal data as a JSON object. Returns null if the user
 * does not exist or the export fails.
 */
export async function exportUserData(db: SupabaseClient, userId: string): Promise<GdprExport | null> {
  const [base, masterCvs] = await Promise.all([
    db.rpc('gdpr_export_user', { p_user_id: userId }),
    db.rpc('gdpr_export_master_cv_versions', { p_user_id: userId }),
  ]);
  if (base.error || !base.data || typeof base.data !== 'object' || masterCvs.error) return null;
  return {
    ...(base.data as Record<string, unknown>),
    master_cv_versions: Array.isArray(masterCvs.data) ? masterCvs.data : [],
  } as unknown as GdprExport;
}

/**
 * Delete a user and all owned personal data. Returns the count of
 * directly-owned rows removed (0 when the user does not exist).
 */
export async function deleteUserData(db: SupabaseClient, userId: string): Promise<number> {
  const { data, error } = await db.rpc('gdpr_delete_user', { p_user_id: userId });
  if (error) return 0;
  return typeof data === 'number' ? data : 0;
}
