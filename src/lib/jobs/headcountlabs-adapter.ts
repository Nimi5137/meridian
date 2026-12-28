/**
 * Headcount Labs Jobs API adapter.
 *
 * Uses the documented changes feed rather than repeatedly paging the entire
 * catalogue. One bounded 40-event page is consumed per worker invocation;
 * the opaque continuation cursor and snapshot watermark are persisted on the
 * source board and advanced only after the worker commits the page. A 40-event
 * page every 30 minutes stays below the documented 100,000-record free monthly cap.
 *
 * Commercial use is available under ODbL 1.0, but public use requires
 * attribution and a database derived from Headcount Labs must be shared under
 * ODbL. Job descriptions, employer names and logos remain owned by their
 * original publishers; descriptions are omitted unless separate rights are
 * explicitly approved. The adapter never invents a source or application URL.
 */

import type { RawListing } from './normalize';
import type { FetchContext, FetchResult, SourceAdapter } from './sources';
import { BlockedSourceError } from './blocked-source';
import { ProviderHttpError, requestJson } from './provider-http';

const PROVIDER = 'headcountlabs';
export const HEADCOUNTLABS_API_BASE = 'https://api.headcountlabs.com';
// The worker runs every 30 minutes (48 runs/day). 40 events/run caps this
// provider at 57,600 records in a 30-day month, leaving headroom below the
// account's 100,000-record free monthly allowance.
const PAGE_SIZE = 40;
const MAX_PAGES_PER_RUN = 1; // One bounded page per worker invocation.
const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;
const DEFAULT_LOOKBACK_MS = 24 * 60 * 60 * 1000;
const ODBL_ATTRIBUTION =
  'Job data: Headcount Labs (https://headcountlabs.com), ODbL 1.0. Job descriptions belong to their employers. Job locations: GeoNames (CC BY 4.0). Company details © OpenStreetMap contributors and Overture Maps.';

type JsonObject = Record<string, unknown>;

function object(value: unknown): JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : null;
}

function clean(value: unknown, max = 12_000): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function fieldValue(value: unknown): unknown {
  const record = object(value);
  return record && Object.prototype.hasOwnProperty.call(record, 'value') ? record.value : undefined;
}

function fieldText(value: unknown, max = 12_000): string {
  return clean(fieldValue(value), max);
}

function safeHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 4096) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function timestamp(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function requireCredentials(ctx: FetchContext): {
  apiKey: string;
  descriptionsApproved: boolean;
  tdmEligibilityApproved: boolean;
  aiProcessingApproved: boolean;
  approvedDescriptionSources: string[];
} {
  const env = ctx.env ?? globalThis.process?.env ?? {};
  const apiKey = env.HEADCOUNTLABS_API_KEY?.trim();
  const odblAccepted = env.HEADCOUNTLABS_ODBL_ACCEPTED?.trim().toLowerCase() === 'true';
  const employerNameRightsApproved = env.HEADCOUNTLABS_EMPLOYER_NAME_RIGHTS_APPROVED?.trim().toLowerCase() === 'true';
  if (!apiKey) throw new BlockedSourceError(PROVIDER, 'Missing HEADCOUNTLABS_API_KEY');
  if (!odblAccepted) {
    throw new BlockedSourceError(
      PROVIDER,
      'Ingestion is disabled until the operator accepts Headcount Labs ODbL 1.0 attribution and share-alike obligations',
    );
  }
  if (!employerNameRightsApproved) {
    throw new BlockedSourceError(
      PROVIDER,
      'Employer-name reuse is disabled until the original source terms have been reviewed and approved for Meridian',
    );
  }
  return {
    apiKey,
    descriptionsApproved: env.HEADCOUNTLABS_DESCRIPTION_RIGHTS_APPROVED?.trim().toLowerCase() === 'true',
    tdmEligibilityApproved: env.HEADCOUNTLABS_DESCRIPTION_TDM_APPROVED?.trim().toLowerCase() === 'true',
    aiProcessingApproved: env.HEADCOUNTLABS_DESCRIPTION_AI_PROCESSING_APPROVED?.trim().toLowerCase() === 'true',
    approvedDescriptionSources: (env.HEADCOUNTLABS_DESCRIPTION_ALLOWED_SOURCES ?? '')
      .split(',').map((source) => source.trim().toLowerCase()).filter(Boolean),
  };
}

function locationFromJob(job: JsonObject, posting: JsonObject): JsonObject {
  const jobLocations = Array.isArray(job.locations) ? job.locations : [];
  const firstJobLocation = jobLocations.map((entry) => object(fieldValue(entry))).find(Boolean) ?? null;
  const postingLocation = object(fieldValue(posting.location));
  const location = firstJobLocation ?? postingLocation ?? {};
  return {
    country: clean(location.country, 100),
    region: clean(location.region, 200),
    city: clean(location.city, 200),
    postal_code: clean(location.postal_code, 30),
    original: [location.city, location.region, location.country].map((part) => clean(part, 100)).filter(Boolean).join(', '),
  };
}

function mapJob(
  jobValue: unknown,
  eventType: string,
  descriptionPolicy: { descriptionsApproved: boolean; tdmEligibilityApproved: boolean; aiProcessingApproved: boolean; approvedDescriptionSources: string[] },
): RawListing | null {
  const job = object(jobValue);
  if (!job) return null;
  const jobId = clean(job.job_id, 100);
  const title = fieldText(job.title, 500);
  const employer = fieldText(job.employer_name, 300);
  if (!jobId || !title || !employer) return null;

  const postings = (Array.isArray(job.postings) ? job.postings : [])
    .map(object)
    .filter((entry): entry is JsonObject => !!entry && entry.posting_status === 'listed');
  const chosen = postings.find((posting) =>
    safeHttpsUrl(fieldValue(posting.posting_url)) || safeHttpsUrl(fieldValue(posting.application_url)),
  );
  if (!chosen) return null;
  const postingUrl = safeHttpsUrl(fieldValue(chosen.posting_url));
  const applicationUrl = safeHttpsUrl(fieldValue(chosen.application_url));
  const listingUrl = postingUrl ?? applicationUrl;
  if (!listingUrl) return null;

  const workArrangement = fieldText(job.work_arrangement, 40);
  const descriptionSourceId = clean(chosen.source, 200).toLowerCase();
  const descriptionSourceApproved = !!descriptionSourceId &&
    descriptionPolicy.approvedDescriptionSources.includes(descriptionSourceId);
  // Never expose employer-owned text unless every policy gate passes, including
  // the exact Headcount origin being present in the operator-reviewed allowlist.
  const descriptionForIntelligence = descriptionPolicy.descriptionsApproved &&
    descriptionPolicy.tdmEligibilityApproved && descriptionPolicy.aiProcessingApproved &&
    descriptionSourceApproved
      ? fieldText(job.description, 1_000_000)
      : '';
  const pay = object(fieldValue(chosen.pay)) ?? {};
  const location = locationFromJob(job, chosen);
  const sourceUpdatedAt = timestamp(job.job_updated_at);
  const verifiedAt = postings
    .map((posting) => timestamp(posting.last_completed_fetch_at))
    .filter((value): value is string => !!value)
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;

  const postingMeta = postings.map((posting) => {
    const attribution = object(posting.attribution);
    return {
      posting_id: clean(posting.posting_id, 200),
      source: clean(posting.source, 200),
      source_posting_id: clean(posting.source_posting_id, 500),
      posting_url: safeHttpsUrl(fieldValue(posting.posting_url)),
      application_url: safeHttpsUrl(fieldValue(posting.application_url)),
      attribution_required: attribution?.required === true,
      attribution_text: clean(attribution?.text, 1000) || null,
      attribution_link: safeHttpsUrl(attribution?.link),
    };
  });

  const selectedAttribution = object(chosen.attribution);
  const raw: RawListing = {
    id: jobId,
    source_id: PROVIDER,
    title,
    company: employer,
    location,
    description: '',
    url: listingUrl,
    postedAt: chosen.source_posted_at ?? null,
    updatedAt: sourceUpdatedAt,
    last_verified_at: verifiedAt,
    workplaceType: workArrangement || undefined,
    remote: workArrangement === 'remote',
    source_meta: {
      provider: 'Headcount Labs Jobs API',
      provider_job_id: jobId,
      provider_event_type: eventType,
      currentness: job.currentness ?? null,
      stale: job.stale === true,
      work_arrangement: workArrangement || null,
      application_url: applicationUrl,
      original_posting_url: postingUrl,
      postings: postingMeta,
      attribution_required: selectedAttribution?.required === true,
      attribution_text: clean(selectedAttribution?.text, 1000) || null,
      attribution_link: safeHttpsUrl(selectedAttribution?.link),
      database_license: 'ODbL-1.0',
      required_public_attribution: ODBL_ATTRIBUTION,
      description_rights_approved: descriptionPolicy.descriptionsApproved,
      description_tdm_eligibility_approved: descriptionPolicy.tdmEligibilityApproved,
      description_ai_processing_approved: descriptionPolicy.aiProcessingApproved,
      description_source_id: descriptionSourceId || null,
      description_source_rights_approved: descriptionSourceApproved,
      description_license_note: 'Employer-owned content; not licensed by Headcount Labs.',
      source_snapshot_watermark: job.job_updated_at ?? null,
    },
  };
  if (descriptionForIntelligence) raw.description_for_intelligence = descriptionForIntelligence;
  if (Object.keys(pay).length > 0) raw.compensation = pay;
  return raw;
}

export function createHeadcountLabsAdapter(): SourceAdapter {
  const fetchDetailed = async (ctx: FetchContext): Promise<FetchResult> => {
    const descriptionPolicy = requireCredentials(ctx);
    const { apiKey } = descriptionPolicy;
    if (ctx.board !== 'global') {
      throw new BlockedSourceError(PROVIDER, 'Only the global board is supported');
    }
    const transport = ctx.transport ?? fetch;
    const initialSince = timestamp(ctx.checkpoint?.since)
      ?? new Date(Date.now() - DEFAULT_LOOKBACK_MS).toISOString();
    let cursor = ctx.checkpoint?.cursor ?? null;
    const since = initialSince;
    let pages = 0;
    let skipped = 0;
    let snapshotWatermark: string | null = null;
    let hasMore = false;
    const listings: RawListing[] = [];
    const removedSourceJobIds: string[] = [];
    const seenRemoved = new Set<string>();

    do {
      const url = new URL('/v1/jobs/changes', HEADCOUNTLABS_API_BASE);
      url.searchParams.set('limit', String(PAGE_SIZE));
      if (cursor) url.searchParams.set('after', cursor);
      else url.searchParams.set('since', since);
      // The change-feed cursor is opaque and must be reused exactly as returned.
      let response: Awaited<ReturnType<typeof requestJson>>;
      try {
        response = await requestJson(PROVIDER, transport, url.toString(), {
          method: 'GET',
          headers: {
            accept: 'application/json',
            authorization: `Bearer ${apiKey}`,
          },
        }, {
          maxAttempts: 1,
          timeoutMs: 30_000,
          maxResponseBytes: MAX_RESPONSE_BYTES,
          secrets: [apiKey],
        });
      } catch (error) {
        // Headcount cursors are tied to a published catalogue. If publication
        // changes between daily runs, replay from the last committed watermark;
        // the database upserts and deduplicator make this safe and idempotent.
        if (cursor && error instanceof ProviderHttpError && error.status === 400) {
          cursor = null;
          const retryUrl = new URL('/v1/jobs/changes', HEADCOUNTLABS_API_BASE);
          retryUrl.searchParams.set('limit', String(PAGE_SIZE));
          retryUrl.searchParams.set('since', since);
          response = await requestJson(PROVIDER, transport, retryUrl.toString(), {
            method: 'GET',
            headers: { accept: 'application/json', authorization: `Bearer ${apiKey}` },
          }, {
            maxAttempts: 1,
            timeoutMs: 30_000,
            maxResponseBytes: MAX_RESPONSE_BYTES,
            secrets: [apiKey],
          });
        } else {
          throw error;
        }
      }

      const root = object(response.data);
      const events = Array.isArray(root?.data) ? root.data : null;
      if (!events) throw new BlockedSourceError(PROVIDER, 'Changes endpoint returned an invalid data array');
      pages += 1;
      snapshotWatermark = timestamp(root?.snapshot_watermark) ?? snapshotWatermark;
      for (const rawEvent of events) {
        const event = object(rawEvent);
        if (!event) { skipped += 1; continue; }
        const jobId = clean(event.job_id, 100);
        if (!jobId) { skipped += 1; continue; }
        const eventType = clean(event.type, 30);
        if (eventType === 'expired') {
          if (!seenRemoved.has(jobId)) {
            seenRemoved.add(jobId);
            removedSourceJobIds.push(jobId);
          }
          continue;
        }
        const job = object(event.job);
        if (!job) { skipped += 1; continue; }
        if (job.currentness === 'not_current') {
          if (!seenRemoved.has(jobId)) {
            seenRemoved.add(jobId);
            removedSourceJobIds.push(jobId);
          }
          continue;
        }
        if (job.currentness !== 'current' || job.stale === true) {
          skipped += 1;
          continue;
        }
        const mapped = mapJob(job, eventType, descriptionPolicy);
        if (!mapped) { skipped += 1; continue; }
        listings.push(mapped);
      }

      hasMore = root?.has_more === true;
      const resumeCursor = clean(root?.resume_cursor, 2048);
      if (hasMore && !resumeCursor) {
        throw new BlockedSourceError(PROVIDER, 'Changes endpoint omitted its continuation cursor');
      }
      if (hasMore && pages >= MAX_PAGES_PER_RUN) {
        // Persist and resume the provider's opaque cursor exactly as returned.
        // If a catalogue publication invalidates it, the next run receives a
        // 400 and safely replays from the last committed since watermark.
        cursor = resumeCursor;
        break;
      }
      cursor = hasMore ? resumeCursor : null;
      if (!hasMore) break;
    } while (pages < MAX_PAGES_PER_RUN);

    const complete = !hasMore;
    if (complete && !snapshotWatermark) {
      throw new BlockedSourceError(PROVIDER, 'Changes endpoint omitted its snapshot watermark');
    }
    return {
      listings,
      removedSourceJobIds,
      partial: !complete,
      reason: complete ? null : 'Headcount Labs change feed reached the 40-event per-run budget; the next run resumes with the provider cursor.',
      pages,
      total: null,
      skipped,
      checkpoint: {
        cursor: complete ? null : cursor,
        since: complete ? snapshotWatermark : since,
      },
    };
  };

  return {
    id: PROVIDER,
    kind: 'aggregator_api',
    accessMethod: 'Headcount Labs Jobs API (ODbL 1.0; 1,000 change events per daily pass; ODbL acceptance required)',
    requiresAuthorization: true,
    fetch: async (ctx) => (await fetchDetailed(ctx)).listings,
    fetchDetailed,
  };
}
