import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ArrowUpRight, MapPin } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { Shell } from '@/components/Shell';
import { saveJob } from '@/app/actions';
import { analyzeMatch } from '../match-actions';
import {
  matchResultSchema,
  requirementStatus,
  requirementNote,
  STATUS_LABELS,
} from '@/lib/jobs/match-result';

export default async function JobDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; analyzed?: string }>;
}) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const { db, user } = await requireUser();
  const [job, match, profile] = await Promise.all([
    db.from('jobs').select('*').eq('id', id).eq('active', true).maybeSingle(),
    db.from('job_matches')
      .select('*')
      .eq('user_id', user.id)
      .eq('job_id', id)
      .maybeSingle(),
    db.from('profiles').select('updated_at').eq('user_id', user.id).maybeSingle(),
  ]);
  if (!job.data) notFound();
  const p = await searchParams;
  const parsed = match.data ? matchResultSchema.safeParse(match.data.analysis) : null;
  const stale =
    !!match.data &&
    (match.data.profile_updated_at !== profile.data?.updated_at ||
      match.data.job_verified_at !== job.data.last_verified_at);

  return (
    <Shell active="/jobs" email={user.email || ''}>
      <div className="topline">
        YOUR WORKSPACE <span className="slash">/</span> OPPORTUNITY
      </div>
      <div className="page-heading">
        <div className="eyebrow">
          <span className="eyebrow-dot" /> {job.data.source.toUpperCase()}
        </div>
        <h1>
          {job.data.title}
          <span>.</span>
        </h1>
        <p>
          {job.data.company} · <MapPin size={13} /> {job.data.location || 'Location not specified'}
        </p>
      </div>
      <Link href="/jobs" className="back-link">
        ← Back to opportunities
      </Link>
      {p.error && <div className="alert error">{p.error}</div>}
      {p.analyzed && <div className="alert">Analysis saved.</div>}
      {(match.error || profile.error) && (
        <div className="alert error">Could not load analysis or profile data.</div>
      )}
      <div className="job-detail-grid">
        <section className="panel form-section">
          <div className="overline">ORIGINAL OPPORTUNITY</div>
          <h3>About this role</h3>
          <p className="disclaimer">
            {job.data.last_verified_at
              ? `Last observed in source on ${new Date(job.data.last_verified_at).toLocaleDateString()}.`
              : 'Source verification date unavailable.'}
            {' '}This listing may have expired; confirm on the original site.
          </p>
          <p className="job-full-description">
            {job.data.description.replace(/<[^>]*>/g, ' ') || 'No description was provided by the source.'}
          </p>
          <a className="download-link" href={job.data.listing_url} target="_blank" rel="noopener noreferrer">
            Open original listing <ArrowUpRight size={14} />
          </a>
          <form action={saveJob}>
            <input type="hidden" name="job_id" value={id} />
            <button className="button button-dark">Save opportunity</button>
          </form>
        </section>
        <section className="panel form-section">
          <div className="overline">PERSONALIZED ANALYSIS</div>
          <h3>Understand the fit.</h3>
          <p>
            Compare this role against your saved profile. Qualification status is assessed
            deterministically and is authoritative; a coverage audit flags any likely requirement the
            parser did not assess. An AI explanation is added when available and is non-authoritative.
          </p>
          <form action={analyzeMatch}>
            <input type="hidden" name="job_id" value={id} />
            <button className="button button-dark">{parsed?.success ? 'Re-analyze' : 'Analyze match'} ✳</button>
          </form>
          {parsed?.success && (
            <div className="match-analysis">
              <div className="match-score">
                {parsed.data.score}
                <span>/ 100</span>
              </div>
              <p className="match-disclaimer">
                A fit estimate, not the probability of an interview or offer. AI can be wrong;
                verify requirements with the employer.
              </p>
              {stale && (
                <div className="alert">
                  Your profile or listing changed since this analysis. Re-analyze for a current assessment.
                </div>
              )}
              {(parsed.data.deterministicSummary ?? parsed.data.explanation) && (
                <div className="deterministic-summary">
                  <h4>Deterministic assessment (authoritative)</h4>
                  <p>{parsed.data.deterministicSummary ?? parsed.data.explanation}</p>
                  {parsed.data.coverage && !parsed.data.coverage.complete && (
                    <div className="alert error">
                      Coverage is incomplete: {parsed.data.coverage.unassessedCount} likely requirement
                      statement(s) were not assessed by the qualification engine. The score shown is
                      based only on requirements assessed by the qualification engine. It does not
                      account for the unassessed statements listed below.
                    </div>
                  )}
                </div>
              )}
              {(
                [
                  ['Evidence-backed strengths', parsed.data.strengths],
                  ['Evidence-backed gaps or missing evidence', parsed.data.gaps],
                  ['Evidence-backed eligibility concerns', parsed.data.eligibility_concerns],
                  ['Evidence-backed development opportunities', parsed.data.opportunities],
                ] as const
              ).map(([title, items]) => (
                <div key={title}>
                  <h4>{title}</h4>
                  {items.length ? (
                    <ul>
                      {items.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  ) : (
                    <p>None identified; verify independently.</p>
                  )}
                </div>
              ))}
              {parsed.data.coverage && parsed.data.coverage.unassessed.length > 0 && (
                <div className="coverage-audit">
                  <h4>Coverage audit</h4>
                  <p className="disclaimer">
                    The following likely requirement statements were not extracted by the qualification
                    parser and have not been assessed. No qualification status is assigned to them.
                  </p>
                  <ul>
                    {parsed.data.coverage.unassessed.map((u, i) => (
                      <li key={i} className="coverage-item">
                        <div className="qualification-row">
                          <span className="status-badge status-not-assessed">Not assessed</span>
                          <span className="qualification-text">{u.statement}</span>
                        </div>
                        <small className="qualification-note">{u.reason}</small>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {parsed.data.qualifications && parsed.data.qualifications.length > 0 && (
                <div className="qualification-assessment">
                  <h4>Qualification assessment</h4>
                  <p className="disclaimer">
                    Deterministic status for each requirement extracted from the job description.
                  </p>
                  <ul>
                    {parsed.data.qualifications.map((req, i) => {
                      const status =
                        req.status ??
                        requirementStatus(req.text, parsed.data.evidence, parsed.data.qualifications);
                      return (
                        <li key={`${req.text}-${i}`} className="qualification-item">
                          <div className="qualification-row">
                            <span className={`status-badge status-${status}`}>
                              {STATUS_LABELS[status] ?? status}
                            </span>
                            <span className="qualification-text">{req.text}</span>
                          </div>
                          {req.kind === 'preferred' && (
                            <small className="qualification-kind">Preferred requirement</small>
                          )}
                          {req.ambiguous && (
                            <small className="qualification-kind">Ambiguous wording</small>
                          )}
                          <small className="qualification-note">
                            {requirementNote(req.text, parsed.data.evidence, parsed.data.qualifications)}
                          </small>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
              {parsed.data.aiCommentary && (
                <div className="ai-commentary">
                  <h4>AI commentary (non-authoritative)</h4>
                  <p className="disclaimer">
                    This commentary was generated by AI and is not authoritative. Qualification status,
                    the score cap and the deterministic summary above are determined by the deterministic
                    engine and take precedence.
                  </p>
                  <p>{parsed.data.aiCommentary.explanation}</p>
                  {(
                    [
                      ['AI strengths', parsed.data.aiCommentary.strengths],
                      ['AI gaps', parsed.data.aiCommentary.gaps],
                      ['AI eligibility concerns', parsed.data.aiCommentary.eligibility_concerns],
                      ['AI opportunities', parsed.data.aiCommentary.opportunities],
                    ] as const
                  ).map(([title, items]) => (
                    <div key={title}>
                      <h4>{title}</h4>
                      {items.length ? (
                        <ul>
                          {items.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      ) : (
                        <p>None.</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <small>
                Generated {new Date(match.data.created_at).toLocaleDateString()} · {match.data.provider} /{' '}
                {match.data.model}
              </small>
            </div>
          )}
          {parsed && !parsed.success && (
            <div className="alert error">Saved analysis could not be validated.</div>
          )}
        </section>
      </div>
    </Shell>
  );
}
