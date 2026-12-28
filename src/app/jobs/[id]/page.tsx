import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ArrowUpRight, MapPin } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { Shell } from '@/components/Shell';
import { saveJob } from '@/app/actions';
import { openApplicationStudioFromOpportunity } from '@/app/opportunities/actions';
import { analyzeMatch } from '../match-actions';
import { matchResultSchema, type MatchResult } from '@/lib/jobs/match-result';
import { isMatchSnapshotFresh } from '@/lib/jobs/match-freshness';
import { headcountDescriptionPresentationSchema } from '@/lib/jobs/headcount-job-description-intelligence-schema';

/** Map an engine assessment status to its display label. */
const STATUS_LABELS: Record<string, string> = {
  supported: 'Supported',
  equivalent: 'Equivalent',
  contradicted: 'Contradicted',
  unverified: 'Unverified',
};

function StatusBadge({ status }: { status: string }) {
  const cls =
    status === 'supported' || status === 'equivalent'
      ? 'status-badge supported'
      : status === 'contradicted'
        ? 'status-badge contradicted'
        : 'status-badge unverified';
  return <span className={cls}>{STATUS_LABELS[status] ?? status}</span>;
}

function QualificationList({ result }: { result: MatchResult }) {
  const qualifications = result.qualifications ?? [];
  if (qualifications.length === 0) return null;
  return (
    <div className="qualification-list">
      {qualifications.map((q, i) => (
        <div key={i} className="qualification-row">
          <div className="qualification-text">
            {q.text}
            {q.kind === 'preferred' && <span className="preferred-marker">Preferred requirement</span>}
          </div>
          <StatusBadge status={q.status} />
          <span className="qualification-rationale">{q.rationale}</span>
        </div>
      ))}
    </div>
  );
}

type EvidenceRequirementView = {
  text: string;
  kind?: string;
  state: string;
  rationale: string;
  matchScore?: number;
};

function EvidenceRequirements({ requirements }: { requirements: EvidenceRequirementView[] }) {
  if (!requirements.length) return null;
  const labels: Record<string, string> = {
    SATISFIED: 'Met',
    NOT_SATISFIED: 'Not met',
    UNKNOWN: 'Partially met / unknown',
    CONFLICTED: 'Conflicting evidence',
    UNASSESSED: 'Not assessed',
  };
  return (
    <div className="qualification-list">
      <h4>AI-assessed job requirements</h4>
      {requirements.map((item, index) => {
        const statusClass = item.state === 'SATISFIED'
          ? 'supported'
          : item.state === 'NOT_SATISFIED' || item.state === 'CONFLICTED'
            ? 'contradicted'
            : 'unverified';
        return (
          <div className="qualification-row" key={index}>
            <div className="qualification-text">
              {item.text}
              {item.kind === 'preferred' && <span className="preferred-marker">Preferred</span>}
            </div>
            <span className={`status-badge ${statusClass}`}>{labels[item.state] ?? item.state}</span>
            <span className="qualification-rationale">
              {item.rationale}
              {typeof item.matchScore === 'number' ? ` · ${item.matchScore}/100` : ''}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function CoverageAudit({ result }: { result: MatchResult }) {
  const coverage = result.coverage;
  if (!coverage || coverage.complete) return null;
  return (
    <div className="coverage-audit">
      <h4>Coverage audit</h4>
      <p className="coverage-warning">Coverage is incomplete</p>
      <p className="coverage-disclaimer">
        The score shown is based only on requirements assessed by the qualification engine.\n        It does not account for the unassessed statements listed below.
      </p>
      <ul>
        {coverage.unassessed.map((item, i) => (
          <li key={i}>
            <strong>{item.statement}</strong>
            <span className="not-assessed-label">Not assessed</span>
            <span className="coverage-reason">{item.reason}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function HeadcountDescriptionSection({ presentation, attribution, attributionText, attributionLink }: {
  presentation: import('@/lib/jobs/headcount-job-description-intelligence-schema').HeadcountDescriptionPresentation | null;
  attribution: string;
  attributionText: string | null;
  attributionLink: string | null;
}) {
  const sectionLabels: Record<string, string> = {
    overview: 'Role overview',
    responsibilities: 'Responsibilities',
    requirements: 'Required qualifications',
    preferred: 'Preferred qualifications',
    conditions: 'Working conditions',
    benefits: 'Benefits and compensation',
  };
  return (
    <div className="headcount-intelligence">
      <div className="headcount-intelligence-label">MERIDIAN-GENERATED JOB SUMMARY</div>
      {presentation ? (
        <>
          <p className="headcount-intelligence-note">
            Independently structured from source facts. This is Meridian&apos;s summary, not employer-authored wording.
          </p>
          {presentation.summary.blocks.map((block, index) => (
            <div className="headcount-summary-block" key={index}>
              <h4>{sectionLabels[block.section] ?? 'Job details'}</h4>
              <p>{block.text}</p>
            </div>
          ))}
          {presentation.facts.unknown_fields.length > 0 && (
            <div className="headcount-unknowns">
              <strong>Not stated or not established in the source</strong>
              <ul>{presentation.facts.unknown_fields.map((field) => <li key={field}>{field}</li>)}</ul>
            </div>
          )}
          <p className="headcount-provenance">
            Generated {new Date(presentation.generated_at).toLocaleDateString()} · {presentation.provider} / {presentation.model}
          </p>
        </>
      ) : (
        <p className="headcount-intelligence-note">
          A verified Meridian summary is not available for this listing yet. The employer&apos;s original posting remains available below.
        </p>
      )}
      <div className="headcount-source-attribution">
        <p>{attribution}</p>
        {attributionText && <p>{attributionText}</p>}
        {attributionLink && <a href={attributionLink} target="_blank" rel="noopener noreferrer">Source attribution details ↗</a>}
      </div>
    </div>
  );
}

function AiCommentarySection({ result }: { result: MatchResult }) {
  const ai = result.aiCommentary;
  if (!ai) return null;
  return (
    <div className="ai-commentary">
      <h4>AI commentary (non-authoritative)</h4>
      <p className="ai-disclaimer">
        AI helps interpret the job requirements and candidate experience. Meridian&apos;s fit score
        is calculated separately from requirement-level assessments and source evidence.
      </p>
      <p>{ai.explanation}</p>
      {([
        ['Strengths', ai.strengths],
        ['Gaps', ai.gaps],
        ['Eligibility concerns', ai.eligibility_concerns],
        ['Opportunities', ai.opportunities],
      ] as const).map(([title, items]) => (
        <div key={title}>
          <h5>{title} (Evidence-backed)</h5>
          {items.length ? (
            <ul>{items.map((item, i) => <li key={i}>{item}</li>)}</ul>
          ) : (
            <p>None identified; verify independently.</p>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * Only expose explicitly supplied HTTPS application URLs. Source metadata is
 * external data; reject javascript:, data:, malformed and non-HTTPS targets.
 */
function safeApplicationUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 4096) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

export default async function JobDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; analyzed?: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const { db, user } = await requireUser();
  const [job, match, profile] = await Promise.all([
    db.from('jobs').select('*').eq('id', id).eq('active', true).maybeSingle(),
    db.from('job_matches').select('*').eq('user_id', user.id).eq('job_id', id).maybeSingle(),
    db.from('profiles').select('updated_at').eq('user_id', user.id).maybeSingle(),
  ]);
  if (!job.data) notFound();
  const p = await searchParams;
  const sourceMeta = job.data.source_meta && typeof job.data.source_meta === 'object'
    ? job.data.source_meta as Record<string, unknown>
    : {};
  const applicationUrl = safeApplicationUrl(job.data.application_url) ?? safeApplicationUrl(sourceMeta.application_url);
  const postingUrl = safeApplicationUrl(job.data.posting_url) ?? safeApplicationUrl(job.data.listing_url);
  const attribution = typeof sourceMeta.required_public_attribution === 'string'
    ? sourceMeta.required_public_attribution.slice(0, 1000)
    : 'Job data supplied by Headcount Labs under ODbL 1.0; employer-authored descriptions are not licensed by Headcount Labs.';
  const attributionText = typeof sourceMeta.attribution_text === 'string' ? sourceMeta.attribution_text.slice(0, 500) : null;
  const attributionLink = safeApplicationUrl(sourceMeta.attribution_link);
  const headcountEnrichment = job.data.source === 'headcountlabs' && typeof job.data.content_hash === 'string'
    ? await db.from('job_enrichments').select('payload').eq('job_id', id).eq('content_hash', job.data.content_hash).maybeSingle()
    : { data: null, error: null };
  const headcountPayload = headcountEnrichment.data?.payload && typeof headcountEnrichment.data.payload === 'object'
    ? headcountEnrichment.data.payload as Record<string, unknown>
    : {};
  const headcountPresentationCandidate = headcountPayload.description_presentation ??
    (headcountPayload.enrichment && typeof headcountPayload.enrichment === 'object'
      ? (headcountPayload.enrichment as Record<string, unknown>).description_presentation
      : undefined);
  const headcountPresentationParsed = job.data.source === 'headcountlabs'
    ? headcountDescriptionPresentationSchema.safeParse(headcountPresentationCandidate)
    : null;
  const headcountPresentation = headcountPresentationParsed?.success ? headcountPresentationParsed.data : null;
  const parsed = match.data ? matchResultSchema.safeParse(match.data.analysis) : null;
  const storedEligibility = match.data?.eligibility && typeof match.data.eligibility === 'object'
    ? match.data.eligibility as Record<string, unknown>
    : null;
  const centralEvaluation = storedEligibility?.centralJobEvaluation &&
    typeof storedEligibility.centralJobEvaluation === 'object'
    ? storedEligibility.centralJobEvaluation as Record<string, unknown>
    : null;
  const aiScored = storedEligibility?.scoringMethod === 'ai_evidence_weighted_v1' ||
    storedEligibility?.scoringMethod === 'central_ai_personal_v1';
  const legacyScoreNeedsRefresh = !!storedEligibility && !aiScored;
  const incompleteCoverage = aiScored && storedEligibility?.extractionComplete === false;
  const hasCentralRequirements = !centralEvaluation || (
    Number(centralEvaluation.requirementCount ?? 0) > 0 &&
    Number(centralEvaluation.confidence ?? 0) >= 0.85
  );
  const stale = !!match.data && !isMatchSnapshotFresh({
    profile_updated_at: match.data.profile_updated_at,
    eligibility_origin: match.data.eligibility_origin,
    eligibility: match.data.eligibility,
    job_verified_at: match.data.job_verified_at,
    job_snapshot_hash: match.data.job_snapshot_hash,
    jobs: job.data,
  }, typeof profile.data?.updated_at === 'string' ? profile.data.updated_at : null);
  const fitScore = stale || legacyScoreNeedsRefresh || (aiScored && !hasCentralRequirements)
    ? null
    : typeof storedEligibility?.fitScore === 'number'
      ? storedEligibility.fitScore
      : parsed?.success ? parsed.data.score : null;
  const confidenceScore = stale || legacyScoreNeedsRefresh || (aiScored && !hasCentralRequirements)
    ? null
    : typeof storedEligibility?.confidenceScore === 'number'
      ? storedEligibility.confidenceScore
      : null;
  const aiRequirements = Array.isArray(storedEligibility?.requirements)
    ? storedEligibility.requirements as EvidenceRequirementView[]
    : [];

  return (
    <Shell active="/jobs" email={user.email || ''}>
      <div className="topline">YOUR WORKSPACE <span className="slash">/</span> OPPORTUNITY</div>
      <div className="page-heading">
        <div className="eyebrow"><span className="eyebrow-dot" /> {job.data.source.toUpperCase()}</div>
        <h1>{job.data.title}<span>.</span></h1>
        <p>{job.data.company} · <MapPin size={13} /> {job.data.location || 'Location not specified'}</p>
      </div>
      <Link href="/jobs" className="back-link">← Back to opportunities</Link>
      {p.error && <div className="alert error">{p.error}</div>}
      {p.analyzed && <div className="alert">Analysis saved.</div>}
      {(match.error || profile.error) && <div className="alert error">Could not load analysis or profile data.</div>}
      <div className="job-detail-grid">
        <section className="panel form-section">
          <div className="overline">ORIGINAL OPPORTUNITY</div>
          <h3>About this role</h3>
          <p className="disclaimer">{job.data.last_verified_at ? `Last observed in source on ${new Date(job.data.last_verified_at).toLocaleDateString()}.` : 'Source verification date unavailable.'} This listing may have expired; confirm on the original site.</p>
          <>
            {job.data.source === 'headcountlabs' ? (
              <HeadcountDescriptionSection
                presentation={headcountPresentation}
                attribution={attribution}
                attributionText={attributionText}
                attributionLink={attributionLink}
              />
            ) : (
              <p className="job-full-description">{job.data.description.replace(/<[^>]*>/g, ' ') || 'No description was provided by the source.'}</p>
            )}
          </>
          {postingUrl && <a className="download-link" href={postingUrl} target="_blank" rel="noopener noreferrer">Open original employer posting <ArrowUpRight size={14} /></a>}
          {applicationUrl && (
            <a className="button button-outline" href={applicationUrl} target="_blank" rel="noopener noreferrer">
              Open employer application form <ArrowUpRight size={14} />
            </a>
          )}
          <form action={openApplicationStudioFromOpportunity}>
            <input type="hidden" name="job_id" value={id} />
            <button className="button button-dark">Prepare application with Meridian ↗</button>
          </form>
          <p className="disclaimer">
            Your fit assessment is guidance, not an application gate. You can prepare and apply even when some requirements are not evidenced in your profile.
          </p>
          <form action={saveJob}>
            <input type="hidden" name="job_id" value={id} />
            <button className="button button-outline">Save opportunity</button>
          </form>
        </section>
        <section className="panel form-section">
          <div className="overline">PERSONALIZED ANALYSIS</div>
          <h3>Understand the fit.</h3>
          <p>The job is evaluated once by AI at job level. Meridian then compares those shared requirements against your saved profile; your personal profile is not sent to the job-extraction AI.</p>
          <form action={analyzeMatch}>
            <input type="hidden" name="job_id" value={id} />
            <button className="button button-dark">{parsed?.success ? 'Re-analyze' : 'Analyze match'} ✳</button>
          </form>

          {parsed?.success && (
            <div className="match-analysis">
              {stale ? (
                <div className="alert">
                  Your profile, listing verification, or analysis version no longer matches this saved assessment. Its score and evidence are hidden until you re-analyze.
                </div>
              ) : (
                <>
                  <div className="qualification-assessment">
                    <h3>Qualification assessment</h3>
                    {fitScore !== null && <div className="match-score">{fitScore}<span>/ 100 fit</span></div>}
                    {confidenceScore !== null && <p className="match-disclaimer">Evidence confidence: {confidenceScore}%. This reflects how much of the job requirements and candidate evidence could be verified.</p>}
                    <p className="match-disclaimer">Deterministic status — fit measures evidence-backed alignment with the role, not the probability of an interview or offer. Verify important requirements with the employer.</p>
                    {incompleteCoverage && (
                      <div className="alert">
                        Coverage is incomplete. The fit score includes only job requirements assessed with candidate evidence; unassessed statements are not treated as satisfied.
                      </div>
                    )}
                    {legacyScoreNeedsRefresh && (
                      <div className="alert">
                        This saved result uses the previous scoring model and is no longer shown as a current fit score.
                        Re-analyze to calculate your personal fit from the shared AI job evaluation.
                      </div>
                    )}
                    {!aiScored && parsed.data.deterministicSummary && (
                      <div className="deterministic-summary">
                        <p className="deterministic-assessment-label">Deterministic assessment (authoritative)</p>
                        <p>{parsed.data.deterministicSummary}</p>
                      </div>
                    )}
                    {aiScored
                      ? hasCentralRequirements && aiRequirements.length > 0
                        ? <EvidenceRequirements requirements={aiRequirements} />
                        : <p>No assessable job requirements were found in the shared AI evaluation. This job remains in All opportunities until its central evaluation contains enough information to calculate a personal fit.</p>
                      : <QualificationList result={parsed.data} />}
                    {!aiScored && <CoverageAudit result={parsed.data} />}
                  </div>
                  <AiCommentarySection result={parsed.data} />
                </>
              )}
              <small>Generated {new Date(match.data.created_at).toLocaleDateString()} · {match.data.provider} / {match.data.model}</small>
            </div>
          )}
          {parsed && !parsed.success && <div className="alert error">Saved analysis could not be validated.</div>}
        </section>
      </div>
    </Shell>
  );
}
