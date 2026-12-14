import Link from 'next/link';
import { ArrowUpRight, BookmarkPlus, MapPin, Search } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { Shell } from '@/components/Shell';
import { saveJob } from '@/app/actions';
import { matchSchema } from '@/lib/jobs/match';
import {
  jobSearchHref,
  parseJobSearch,
  sourceLabels,
  sources,
  type SearchParam,
} from '@/lib/jobs/search';

export default async function Jobs({
  searchParams,
}: {
  searchParams: Promise<{
    q?: SearchParam;
    source?: SearchParam;
    sort?: SearchParam;
    page?: SearchParam;
    error?: SearchParam;
  }>;
}) {
  const { db, user } = await requireUser();
  const params = await searchParams;
  const search = parseJobSearch(params);
  const { q, source, sort, page } = search;
  const pageSize = 30;

  let jobsQuery = db
    .from('jobs')
    .select(
      'id,title,company,location,source,description,listing_url,published_at,last_verified_at',
      { count: 'exact' },
    )
    .eq('active', true)
    .order(sort === 'observed' ? 'last_verified_at' : 'published_at', {
      ascending: false,
      nullsFirst: false,
    })
    .order('id', { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);

  if (q) {
    jobsQuery = jobsQuery.textSearch('title_company_location', q, {
      type: 'websearch',
      config: 'simple',
    });
  }
  if (source) {
    jobsQuery = jobsQuery.eq('source', source);
  }

  const [{ data, error, count }, recent] = await Promise.all([
    jobsQuery,
    db
      .from('job_matches')
      .select('job_id,analysis,created_at,jobs(id,title,company)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(20),
  ]);

  const queryError = Boolean(error || params.error);
  const errorMessage =
    typeof params.error === 'string'
      ? params.error
      : error
        ? 'Could not load jobs. Please try again.'
        : '';

  const recentMatches = !q && !source && page === 1
    ? (recent.data ?? []).flatMap((item) => {
        const job = Array.isArray(item.jobs) ? item.jobs[0] : item.jobs;
        const analysis = matchSchema.safeParse(item.analysis);
        return job && analysis.success
          ? [{
              id: item.job_id,
              title: job.title,
              company: job.company,
              score: analysis.data.score,
            }]
          : [];
      })
    : [];

  return (
    <Shell active="/jobs" email={user.email || ''}>
      <div className="topline">
        YOUR WORKSPACE <span className="slash">/</span> DISCOVER JOBS
      </div>

      <div className="page-heading">
        <div className="eyebrow">
          <span className="eyebrow-dot" /> THE POSSIBILITIES AHEAD
        </div>
        <h1>
          Discover what’s next<span>.</span>
        </h1>
        <p>Explore opportunities and save the ones that feel like a good next step.</p>
      </div>

      <form action="/jobs" method="get" className="job-filters">
        <label>
          <span>Search titles, companies or locations</span>
          <div className="filter-search">
            <Search size={16} aria-hidden="true" />
            <input
              name="q"
              maxLength={100}
              defaultValue={q}
              placeholder="Role, company or location"
            />
          </div>
        </label>
        <label>
          <span>Source</span>
          <select name="source" defaultValue={source}>
            <option value="">All sources</option>
            {sources.map((item) => (
              <option key={item} value={item}>{sourceLabels[item]}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Sort</span>
          <select name="sort" defaultValue={sort}>
            <option value="date">Source date</option>
            <option value="observed">Last observed</option>
          </select>
        </label>
        <button className="button button-dark" type="submit">Search</button>
      </form>

      {errorMessage && <div role="alert" className="alert error">{errorMessage}</div>}

      {recentMatches.length > 0 && (
        <section className="recent-matches">
          <div className="results-heading">
            <div>
              <div className="overline">YOUR ANALYZED OPPORTUNITIES</div>
              <h3>On your radar</h3>
            </div>
            <span>Most recently analyzed</span>
          </div>
          <div className="recent-match-list">
            {recentMatches.map((item) => (
              <Link className="recent-match" key={item.id} href={`/jobs/${item.id}`}>
                <div>
                  <strong>{item.title}</strong>
                  <small>{item.company} · Review match details</small>
                </div>
                <span>{item.score}<small> / 100</small></span>
              </Link>
            ))}
          </div>
          <p className="disclaimer">
            Fit estimates are not a probability of an interview or offer; analyses may need refreshing after profile changes.
          </p>
        </section>
      )}

      {recent.error && !q && !source && page === 1 && (
        <div className="alert error">Could not load recent match analyses.</div>
      )}

      <div className="results-heading">
        <div>
          <div className="overline">EXPLORE OPPORTUNITIES</div>
          <h3>{q || source ? 'Search results' : 'Stored opportunities'}</h3>
        </div>
        <span>{error ? 'Unavailable' : `${count ?? 0} ${count === 1 ? 'listing' : 'listings'}`}</span>
      </div>

      {data?.length ? (
        <div className="jobs-list">
          {data.map((job) => (
            <article className="job-card" key={job.id}>
              <div className="company-icon">{job.company.slice(0, 1).toUpperCase()}</div>
              <div className="job-content">
                <div className="job-meta">{job.company} <span>·</span> {sourceLabels[job.source as keyof typeof sourceLabels] ?? job.source}</div>
                <h3>
                  <Link href={`/jobs/${job.id}`}>{job.title} ↗</Link>
                </h3>
                <div className="job-location">
                  <MapPin size={14} /> {job.location || 'Location not specified'}
                </div>
                <div className="job-description">
                  {job.description.replace(/<[^>]*>/g, ' ').slice(0, 230)}
                  {job.description.length > 230 ? '…' : ''}
                </div>
                <Link href={`/jobs/${job.id}`} className="detail-link">
                  View details & match →
                </Link>
                {' '}
                <a href={job.listing_url} target="_blank" rel="noopener noreferrer">
                  View original listing <ArrowUpRight size={15} />
                </a>
              </div>
              <form action={saveJob}>
                <input type="hidden" name="job_id" value={job.id} />
                <button className="save-job" aria-label={`Save ${job.title}`}>
                  <BookmarkPlus size={18} /> <span>Save</span>
                </button>
              </form>
            </article>
          ))}
        </div>
      ) : !queryError ? (
        <div className="panel empty-state big-empty">
          <div className="empty-orbit">✳</div>
          <h3>
            {page > 1
              ? 'No listings on this page.'
              : q || source
                ? 'No matching opportunities yet.'
                : 'No opportunities have been imported yet.'}
          </h3>
          <p>
            {page > 1
              ? 'Go back to the previous page or adjust your filters.'
              : q || source
                ? 'There are currently no stored listings matching these filters. Try another term or choose All sources.'
                : 'This account has no active listings yet. Once an approved source import runs, new opportunities will appear here.'}
          </p>
          {(q || source) && <Link href="/jobs">Clear filters</Link>}
        </div>
      ) : null}

      {!error && (page > 1 || (count ?? 0) > page * pageSize) && (
        <nav className="pagination" aria-label="Job result pages">
          {page > 1 && <Link href={jobSearchHref(search, page - 1)}>← Previous</Link>}
          <span>Page {page}</span>
          {(count ?? 0) > page * pageSize && page < 10000 && (
            <Link href={jobSearchHref(search, page + 1)}>Next →</Link>
          )}
        </nav>
      )}

      <p className="disclaimer">
        Source dates may mean publication or update dates depending on the provider. Listings are imported
        from their original sources and may be outdated; always confirm availability and details on the employer’s site.
      </p>
    </Shell>
  );
}
