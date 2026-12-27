import Link from 'next/link';
import {
  Search,
  ArrowUpRight,
  MapPin,
  BookmarkPlus,
  TrendingUp,
  ShieldCheck,
  ShieldAlert,
  ShieldQuestion,
  Filter,
  CircleDot,
  Layers,
} from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { adminClient } from '@/lib/supabase/admin';
import { Shell } from '@/components/Shell';
import { saveJob } from '@/app/actions';
import { ELIGIBILITY_LABELS, type Eligibility, type EligibilityResult } from '@/lib/jobs/eligibility';
import { readCentralJobIntelligence, type CentralJobIntelligence } from '@/lib/jobs/central-job-intelligence';
import { contentHash } from '@/lib/jobs/enrichment';
import { parsePersistedEligibility } from '@/lib/jobs/persisted-eligibility';
import { opportunityListingStatusLabel } from '@/lib/jobs/opportunity-lifecycle-presentation';
import { FEED_CATEGORY_META, type FeedCategory } from '@/lib/jobs/feed-consistency';
import { applyProfileFieldProvenance, confirmedProfileFacts } from '@/lib/profile/provenance';
import { scoreOpportunityKeywords, type KeywordRelevance } from '@/lib/jobs/keyword-match';
import { openApplicationStudioFromOpportunity } from './actions';

type EligibilityStatus = Eligibility;
type PersonalEligibility = EligibilityResult & {
  scoringMethod: 'central_ai_personal_v1';
  centralJobEvaluation: {
    status: 'ready';
    requirementCount: number;
    confidence: number;
    jobFamily: string;
    industryTags: string[];
    seniority: string;
    workplaceArrangement: string;
    employmentType: string;
    skills: string[];
  };
};

interface FeedCard {
  id: string;
  job_id: string;
  title: string;
  company: string;
  location: string;
  source: string;
  listing_url: string;
  published_at: string | null;
  last_verified_at: string | null;
  status: string;
  description: string;
  match_created_at: string;
  saved: boolean;
  applied: boolean;
  eligibility: PersonalEligibility | null;
  centralIntelligence: CentralJobIntelligence | null;
  keywordRelevance: KeywordRelevance | null;
}

/** Preserve every active filter when changing tabs, pages or sort order. */
function feedHref(opts: {
  q?: string;
  sort?: string;
  category?: string;
  page?: number;
  role?: string;
  seniority?: string;
  workplace?: string;
  employment?: string;
  skill?: string;
  industry?: string;
  location?: string;
  min_fit?: string;
  max_fit?: string;
  requirement_category?: string;
  requirement?: string;
  requirement_kind?: string;
  company?: string;
  source?: string;
}): string {
  const params = new URLSearchParams();
  for (const key of ['q', 'role', 'seniority', 'workplace', 'employment', 'industry', 'skill', 'location', 'min_fit', 'max_fit', 'requirement_category', 'requirement', 'requirement_kind', 'company', 'source'] as const) {
    const value = opts[key]?.trim();
    if (value) params.set(key, value);
  }
  if (opts.sort && opts.sort !== 'match') params.set('sort', opts.sort);
  if (opts.category && opts.category !== 'all') params.set('category', opts.category);
  if (opts.page && opts.page > 1) params.set('page', String(opts.page));
  const query = params.toString();
  return `/opportunities${query ? `?${query}` : ''}`;
}

const CATEGORY_ICONS: Record<FeedCategory, React.ReactNode> = {
  all: <Layers size={18} />,
  best: <TrendingUp size={18} />,
  needs_review: <ShieldQuestion size={18} />,
  not_qualified: <ShieldAlert size={18} />,
  recent: <CircleDot size={18} />,
  saved: <BookmarkPlus size={18} />,
  applied: <ShieldCheck size={18} />,
};

function StatusBadge({ status }: { status: EligibilityStatus | null }) {
  if (!status) {
    return (
      <span className="eligibility-badge unknown">
        <CircleDot size={13} /> Eligibility not assessed
      </span>
    );
  }
  const cls =
    status === 'QUALIFIED' ? 'qualified' : status === 'NOT_QUALIFIED' ? 'not-qualified' : 'needs-review';
  const icon =
    status === 'QUALIFIED' ? <ShieldCheck size={13} /> :
    status === 'NOT_QUALIFIED' ? <ShieldAlert size={13} /> :
    <ShieldQuestion size={13} />;
  return (
    <span className={`eligibility-badge ${cls}`}>
      {icon} {ELIGIBILITY_LABELS[status]}
    </span>
  );
}

function FitBreakdown({ result }: { result: PersonalEligibility }) {
  return (
    <div className="fit-breakdown">
      <div className="fit-score-line">
        <span className="fit-score">{result.fitScore}</span>
        <span className="fit-max">/ 100 personal fit</span>
        <span className="fit-max"> · {result.confidenceScore}% evidence confidence</span>
      </div>
      <div className="fit-components">
        {result.components.map((component) => (
          <div className="fit-component" key={component.name}>
            <div className="fit-component-head">
              <span>{component.name}</span>
              <span>{component.value}/{component.max}</span>
            </div>
            <div className="fit-bar" role="img" aria-label={`${component.name}: ${component.value} of ${component.max}`}>
              <div className="fit-bar-fill" style={{ width: `${component.value}%` }} />
            </div>
            <small>{component.note}</small>
          </div>
        ))}
      </div>
    </div>
  );
}

function PersonalEvidence({ result }: { result: PersonalEligibility }) {
  const satisfied = result.requirements.filter((item) => item.state === 'SATISFIED');
  const uncertain = result.requirements.filter((item) => item.state === 'UNKNOWN' || item.state === 'UNASSESSED');
  const missing = result.requirements.filter((item) => item.state === 'NOT_SATISFIED' || item.state === 'CONFLICTED');
  return (
    <div className="feed-qualifications">
      {satisfied.length > 0 && (
        <div className="qual-group">
          <span className="qual-label satisfied">Matching qualifications</span>
          <ul>{satisfied.slice(0, 3).map((item, index) => <li key={index}>{item.text}</li>)}</ul>
        </div>
      )}
      {missing.length > 0 && (
        <div className="qual-group">
          <span className="qual-label conflict">Gaps to consider</span>
          <ul>{missing.slice(0, 3).map((item, index) => <li key={index}>{item.text}</li>)}</ul>
        </div>
      )}
      {uncertain.length > 0 && (
        <div className="qual-group">
          <span className="qual-label missing">Not confirmed in your profile</span>
          <ul>{uncertain.slice(0, 3).map((item, index) => <li key={index}>{item.text}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

function CentralJobTags({ intelligence }: { intelligence: CentralJobIntelligence }) {
  const tags = [
    intelligence.job_family,
    intelligence.seniority === 'unknown' ? '' : intelligence.seniority.replaceAll('_', ' '),
    intelligence.workplace_arrangement === 'unknown' ? '' : intelligence.workplace_arrangement.replaceAll('_', ' '),
    intelligence.employment_type === 'unknown' ? '' : intelligence.employment_type.replaceAll('_', ' '),
    ...intelligence.industry_tags.slice(0, 2),
  ].filter(Boolean);
  return (
    <div className="feed-ai-tags" aria-label="Shared job attributes">
      {tags.map((tag, index) => <span className="feed-ai-tag" key={`${tag}-${index}`}>{tag}</span>)}
      {intelligence.skills.length > 0 && (
        <span className="feed-ai-skills">Skills: {intelligence.skills.slice(0, 5).join(' · ')}</span>
      )}
    </div>
  );
}

function FeedScoreBadge({ card }: { card: FeedCard }) {
  if (card.eligibility && card.eligibility.centralJobEvaluation.requirementCount > 0) {
    const provisional = card.eligibility.centralJobEvaluation.confidence < 0.85;
    return (
      <span className={`feed-score-chip${provisional ? ' provisional' : ''}`}
        aria-label={`Personal fit score ${card.eligibility.fitScore} out of 100${provisional ? ', provisional central extraction' : ''}`}>
        <strong>{card.eligibility.fitScore}</strong><span>/100 fit</span>
        {provisional && <small>Provisional</small>}
      </span>
    );
  }
  if (card.keywordRelevance) {
    return (
      <span className="feed-score-chip" aria-label={`Keyword relevance score ${card.keywordRelevance.score} out of 100; not an eligibility decision`}>
        <strong>{card.keywordRelevance.score}</strong><span>/100 keyword match</span>
      </span>
    );
  }
  if (!card.centralIntelligence) {
    return <span className="feed-score-chip pending">Job evaluation pending</span>;
  }
  if (card.centralIntelligence.requirements.length === 0) {
    return <span className="feed-score-chip pending">Insufficient job data</span>;
  }
  return <span className="feed-score-chip pending">Complete profile to score</span>;
}

function FeedCardView({ card }: { card: FeedCard }) {
  const hasPersonalScore = !!card.eligibility &&
    card.eligibility.centralJobEvaluation.requirementCount > 0;
  return (
    <article className="feed-card">
      <div className="feed-card-head">
        <div>
          <div className="feed-card-title-row">
            <h3><Link href={`/jobs/${card.job_id}`}>{card.title}</Link></h3>
            <FeedScoreBadge card={card} />
          </div>
          <div className="feed-card-meta">
            {card.company} · {card.source}
            {card.location ? <> · <MapPin size={13} /> {card.location}</> : null}
          </div>
          <div className="feed-discovery" aria-label="Listing availability status">
            {opportunityListingStatusLabel(card.status)}
          </div>
        </div>
        <StatusBadge status={hasPersonalScore ? card.eligibility?.eligibility ?? null : null} />
      </div>

      {card.centralIntelligence && <CentralJobTags intelligence={card.centralIntelligence} />}
      {card.keywordRelevance && (
        <div className="keyword-relevance" aria-label="Keyword relevance, not qualification assessment">
          <div className="keyword-relevance-head">
            <span>Matched skill signals</span>
            <small>{card.keywordRelevance.matchedSkills.length}/{card.keywordRelevance.totalJobSkills} keywords</small>
          </div>
          {card.keywordRelevance.matchedSkills.length > 0 && (
            <div className="keyword-relevance-tags">
              {card.keywordRelevance.matchedSkills.slice(0, 5).map((skill) => (
                <span key={skill}>{skill}</span>
              ))}
            </div>
          )}
          <p>Low-cost keyword overlap with your confirmed profile. This is a relevance signal, not proof that you meet the job requirements.</p>
        </div>
      )}

      {hasPersonalScore && card.eligibility ? (
        <>
          <FitBreakdown result={card.eligibility} />
          <PersonalEvidence result={card.eligibility} />
        </>
      ) : (
        <p className="feed-unassessed">
          {card.centralIntelligence
            ? card.centralIntelligence.requirements.length === 0
              ? 'The central extraction found no assessable requirements, so Meridian will not invent a personal fit score.'
              : 'The central extraction is not yet sufficiently complete to produce a reliable personal fit score. This stays in All opportunities.'
            : 'Central job evaluation is pending. This opportunity remains visible in All opportunities; no unsupported fit score is shown.'}
        </p>
      )}

      <div className="feed-card-foot">
        <span className="feed-discovery">
          Discovered {new Date(card.match_created_at).toLocaleDateString()}
          {card.status === 'ACTIVE_VERIFIED' && card.last_verified_at
            ? ` · open status confirmed ${new Date(card.last_verified_at).toLocaleDateString()}`
            : card.status === 'STALE' && card.last_verified_at
              ? ` · last verified ${new Date(card.last_verified_at).toLocaleDateString()}`
              : ''}
        </span>
        {card.centralIntelligence && (
          <span className="feed-discovery">
            {card.centralIntelligence.extraction_method === 'ai' ? 'AI job analysis' : 'Deterministic preliminary extraction'} · {Math.round(card.centralIntelligence.jobCoverageConfidence * 100)}% extraction confidence
          </span>
        )}
      </div>
      <div className="feed-card-actions">
        <Link href={`/jobs/${card.job_id}`} className="button button-small button-dark">
          View opportunity
        </Link>
        <form action={openApplicationStudioFromOpportunity}>
          <input type="hidden" name="job_id" value={card.job_id} />
          <button className="button button-small button-outline">Open Application Studio ↗</button>
        </form>
        <a href={card.listing_url} target="_blank" rel="noopener noreferrer" className="button button-small button-ghost">
          Original listing <ArrowUpRight size={14} />
        </a>
        {!card.saved && !card.applied && (
          <form action={saveJob}>
            <input type="hidden" name="job_id" value={card.job_id} />
            <button className="button button-small button-ghost" aria-label={`Save ${card.title}`}>
              <BookmarkPlus size={15} /> Save
            </button>
          </form>
        )}
      </div>
    </article>
  );
}

export default async function Opportunities({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    sort?: string;
    category?: string;
    page?: string;
    error?: string;
    role?: string;
    max_fit?: string;
    requirement_category?: string;
    requirement?: string;
    requirement_kind?: string;
    company?: string;
    source?: string;
    seniority?: string;
    workplace?: string;
    employment?: string;
    skill?: string;
    industry?: string;
    location?: string;
    min_fit?: string;
  }>;
}) {
  const { db, user } = await requireUser();
  const [keywordProfileResult, keywordSourcesResult, keywordCareerResult, normalizedSkillsResult] = await Promise.all([
    db.from('profiles').select('updated_at,skills,desired_roles,headline').eq('user_id', user.id).maybeSingle(),
    db.from('profile_field_sources').select('field,review_state,verification_level,recorded_at').eq('user_id', user.id),
    db.from('career_entries').select('title,review_state,verification_level,updated_at')
      .eq('user_id', user.id).order('updated_at', { ascending: false }).limit(50),
    db.from('profile_skills').select('skill').eq('user_id', user.id).eq('verified', true),
  ]);
  const careerEntriesUpdatedAt = (keywordCareerResult.data ?? [])
    .map((entry) => entry.updated_at)
    .filter((value): value is string => typeof value === 'string')
    .sort()
    .at(-1) ?? new Date(0).toISOString();
  const provenanceRecordedAt = (keywordSourcesResult.data ?? [])
    .map((source) => source.recorded_at)
    .filter((value): value is string => typeof value === 'string')
    .sort()
    .at(-1) ?? new Date(0).toISOString();
  const acceptedKeywordResult = keywordProfileResult.data?.updated_at
    && !keywordProfileResult.error && !keywordSourcesResult.error && !keywordCareerResult.error
    ? await db.from('profile_match_keywords')
        .select('keyword,category')
        .eq('user_id', user.id)
        .eq('review_state', 'accepted')
        .eq('profile_updated_at', keywordProfileResult.data.updated_at)
        .eq('career_entries_updated_at', careerEntriesUpdatedAt)
        .eq('provenance_recorded_at', provenanceRecordedAt)
        .limit(40)
    : { data: [], error: null };
  const confirmedKeywordProfile: Record<string, unknown> = keywordProfileResult.data && !keywordProfileResult.error && !keywordSourcesResult.error
    ? applyProfileFieldProvenance(
        keywordProfileResult.data as Record<string, unknown>,
        keywordSourcesResult.data ?? [],
      )
    : {};
  const confirmedCareerTitles = !keywordCareerResult.error
    ? confirmedProfileFacts((keywordCareerResult.data ?? []) as Array<{
        title: string; review_state?: unknown; verification_level?: unknown;
      }>).map((entry) => entry.title).filter(Boolean)
    : [];
  const confirmedStructuredSkills = (normalizedSkillsResult.data ?? []).map((row) => row.skill).filter(Boolean);
  const acceptedKeywordRows = acceptedKeywordResult.data ?? [];
  const acceptedKeywordSkills = acceptedKeywordResult.error ? [] : acceptedKeywordRows
    .filter((row) => row.category !== 'role')
    .map((row) => row.keyword);
  const acceptedRoleKeywords = acceptedKeywordResult.error ? [] : acceptedKeywordRows
    .filter((row) => row.category === 'role')
    .map((row) => row.keyword);
  const keywordScoringReady = !acceptedKeywordResult.error
    && !normalizedSkillsResult.error
    && !keywordSourcesResult.error
    && !keywordProfileResult.error
    && !keywordCareerResult.error;
  const p = await searchParams;
  const q = (p.q ?? '').trim().slice(0, 100);
  const sort = p.sort === 'date' ? 'date' : p.sort === 'fit' ? 'fit' : 'match';
  const validCategories: FeedCategory[] = ['all', 'best', 'needs_review', 'not_qualified', 'recent', 'saved', 'applied'];
  const requestedCategory = (p.category ?? 'all') as FeedCategory;
  const category = validCategories.includes(requestedCategory) ? requestedCategory : 'all';
  const requestedPage = Number.parseInt(p.page ?? '1', 10);
  const page = Number.isFinite(requestedPage) ? Math.min(Math.max(1, requestedPage), 100000) : 1;
  const size = 12;
  const filters = {
    role: (p.role ?? '').slice(0, 120),
    seniority: (p.seniority ?? '').slice(0, 40),
    workplace: (p.workplace ?? '').slice(0, 40),
    employment: (p.employment ?? '').slice(0, 40),
    skill: (p.skill ?? '').slice(0, 100),
    industry: (p.industry ?? '').slice(0, 80),
    location: (p.location ?? '').slice(0, 100),
    min_fit: ['50', '60', '70', '80', '90'].includes(p.min_fit ?? '') ? p.min_fit ?? '' : '',
    max_fit: ['50', '60', '70', '80', '90', '100'].includes(p.max_fit ?? '') ? p.max_fit ?? '' : '',
    requirement_category: ['skill', 'experience', 'responsibility', 'education', 'license', 'language', 'location', 'work_preference', 'employment_type', 'compensation', 'industry', 'seniority', 'constraint', 'other'].includes(p.requirement_category ?? '') ? p.requirement_category ?? '' : '',
    requirement: (p.requirement ?? '').slice(0, 100),
    requirement_kind: ['mandatory', 'preferred'].includes(p.requirement_kind ?? '') ? p.requirement_kind ?? '' : '',
    company: (p.company ?? '').slice(0, 100),
    source: (p.source ?? '').slice(0, 80),
  };

  // Postgres applies search, filters, category precedence, counts and sorting
  // against the complete active inventory. Only this bounded page is returned.
  const feedResult = await db.rpc('get_opportunity_feed_page', {
    p_category: category,
    p_sort: sort,
    p_page: page,
    p_page_size: size,
    p_query: q || null,
    p_location: filters.location || null,
    p_company: filters.company || null,
    p_source: filters.source || null,
    p_role: filters.role || null,
    p_seniority: filters.seniority || null,
    p_workplace: filters.workplace || null,
    p_employment: filters.employment || null,
    p_skill: filters.skill || null,
    p_industry: filters.industry || null,
    p_min_fit: filters.min_fit ? Number(filters.min_fit) : null,
    p_max_fit: filters.max_fit ? Number(filters.max_fit) : null,
    p_requirement_category: filters.requirement_category || null,
    p_requirement: filters.requirement || null,
    p_requirement_kind: filters.requirement_kind || null,
  });

  if (feedResult.error) {
    throw new Error('Could not load the requested opportunity page.');
  }

  type FeedRpcRow = {
    job_id: string | null;
    match_created_at: string | null;
    is_saved: boolean | null;
    is_applied: boolean | null;
    eligibility: unknown;
    total_count: number | string;
    category_counts: unknown;
  };

  const rpcRows = (feedResult.data ?? []) as FeedRpcRow[];
  const feedMeta = rpcRows[0];
  const totalCountValue = Number(feedMeta?.total_count ?? 0);
  const totalCount = Number.isFinite(totalCountValue) ? Math.max(0, totalCountValue) : 0;
  const rawCounts = feedMeta?.category_counts;
  const countRecord = rawCounts && typeof rawCounts === 'object'
    ? rawCounts as Record<string, unknown>
    : {};
  const countFor = (key: FeedCategory) => {
    const value = Number(countRecord[key] ?? 0);
    return Number.isFinite(value) ? Math.max(0, value) : 0;
  };
  const categoryCounts: Array<[FeedCategory, number]> = [
    ['all', countFor('all')],
    ['best', countFor('best')],
    ['needs_review', countFor('needs_review')],
    ['not_qualified', countFor('not_qualified')],
    ['recent', countFor('recent')],
    ['saved', countFor('saved')],
    ['applied', countFor('applied')],
  ];

  const feedRows = rpcRows.filter(
    (item): item is FeedRpcRow & { job_id: string } => typeof item.job_id === 'string',
  );
  const jobIds = feedRows.map((item) => item.job_id);

  let jobs: Array<{
    id: string;
    title: string;
    company: string;
    location: string;
    source: string;
    listing_url: string;
    published_at: string | null;
    discovered_at: string | null;
    last_verified_at: string | null;
    status: string;
    description: string;
    active: boolean;
  }> = [];

  if (jobIds.length > 0) {
    const jobsResult = await db
      .from('jobs')
      .select('id,title,company,location,source,listing_url,published_at,discovered_at,last_verified_at,status,description,active')
      .in('id', jobIds)
      .eq('active', true);
    if (jobsResult.error) throw new Error('Could not load the jobs for this opportunity page.');
    jobs = jobsResult.data ?? [];
  }

  const jobById = new Map(jobs.map((job) => [job.id, job]));
  const descriptions = new Map(jobs.map((job) => [job.id, job.description]));

  // Shared job intelligence is platform-level data. Read it only for the 12
  // jobs on this page, with the admin reader validating each description hash.
  const centralByJob = await readCentralJobIntelligence(
    adminClient(),
    jobIds,
    descriptions,
  );

  const cards: FeedCard[] = feedRows.flatMap((row): FeedCard[] => {
    const job = jobById.get(row.job_id);
    if (!job || !job.active) return [];

    const centralIntelligence = centralByJob.get(job.id) ?? null;
    const expectedHash = contentHash(job.description.replace(/<[^>]*>/g, ' ').trim());
    const parsedEligibility = centralIntelligence
      ? parsePersistedEligibility(row.eligibility, expectedHash)
      : null;

    const eligibility: PersonalEligibility | null = parsedEligibility && centralIntelligence
      ? {
          ...parsedEligibility,
          scoringMethod: 'central_ai_personal_v1',
          centralJobEvaluation: {
            status: 'ready',
            requirementCount: centralIntelligence.requirements.length,
            confidence: centralIntelligence.jobCoverageConfidence,
            jobFamily: centralIntelligence.job_family || job.title,
            industryTags: centralIntelligence.industry_tags,
            seniority: centralIntelligence.seniority,
            workplaceArrangement: centralIntelligence.workplace_arrangement,
            employmentType: centralIntelligence.employment_type,
            skills: centralIntelligence.skills,
          },
        }
      : null;
    const keywordRelevance = centralIntelligence && keywordScoringReady
      ? scoreOpportunityKeywords(
          {
            skills: [
              String(confirmedKeywordProfile.skills ?? ''),
              ...confirmedStructuredSkills,
            ].filter(Boolean).join(', '),
            desiredRoles: String(confirmedKeywordProfile.desired_roles ?? ''),
            headline: String(confirmedKeywordProfile.headline ?? ''),
            careerTitles: confirmedCareerTitles,
            acceptedKeywords: acceptedKeywordSkills,
            acceptedRoleKeywords,
          },
          {
            skills: [
              ...centralIntelligence.skills,
              ...centralIntelligence.requirements
                .filter((requirement) => requirement.category.toLowerCase() === 'skill')
                .map((requirement) => requirement.text),
            ],
            jobFamily: centralIntelligence.job_family,
          },
        )
      : null;

    return [{
      id: job.id,
      job_id: job.id,
      title: job.title,
      company: job.company,
      location: job.location,
      source: job.source,
      listing_url: job.listing_url,
      published_at: job.published_at,
      last_verified_at: job.last_verified_at,
      status: job.status,
      description: job.description,
      match_created_at: row.match_created_at ?? job.published_at ?? job.discovered_at ?? new Date().toISOString(),
      saved: Boolean(row.is_saved) && !Boolean(row.is_applied),
      applied: Boolean(row.is_applied),
      eligibility,
      centralIntelligence,
      keywordRelevance,
    }];
  });

  const pageCards = cards.map((card) => ({ card }));
  const morePages = totalCount > page * size;
  const currentHrefOptions = { q, sort, category, ...filters };



  return (
    <Shell active="/opportunities" email={user.email || ''}>
      <div className="topline">YOUR WORKSPACE <span className="slash">/</span> OPPORTUNITIES</div>
      <div className="page-heading">
        <div className="eyebrow"><span className="eyebrow-dot" /> THE OPPORTUNITIES AHEAD</div>
        <h1>Your personalized <span>feed.</span></h1>
        <p>
          Meridian extracts shared job keywords once, then compares them with skills and role signals
          confirmed in your profile. This makes the whole feed rankable before a full eligibility review.
        </p>
      </div>

      <form className="feed-controls" action="/opportunities" method="get">
        <input type="hidden" name="category" value={category} />
        <div className="feed-filter-heading">Search opportunities</div>
        <div className="feed-search">
          <Search size={16} />
          <input name="q" maxLength={100} defaultValue={q} placeholder="Search role, company, skill or industry" />
        </div>
        <input name="location" maxLength={100} defaultValue={filters.location} placeholder="Location" aria-label="Location" />
        <input name="company" maxLength={100} defaultValue={filters.company} placeholder="Company" aria-label="Company" />
        <input name="source" maxLength={80} defaultValue={filters.source} placeholder="Job source" aria-label="Job source" />
        <input name="role" maxLength={120} defaultValue={filters.role} placeholder="Job family" aria-label="Job family" />
        <input name="seniority" maxLength={40} defaultValue={filters.seniority} placeholder="Seniority" aria-label="Seniority" />
        <input name="workplace" maxLength={40} defaultValue={filters.workplace} placeholder="Work arrangement" aria-label="Work arrangement" />
        <input name="employment" maxLength={40} defaultValue={filters.employment} placeholder="Employment type" aria-label="Employment type" />
        <input name="industry" maxLength={80} defaultValue={filters.industry} placeholder="Industry" aria-label="Industry" />
        <input name="skill" maxLength={100} defaultValue={filters.skill} placeholder="Skill or technology" aria-label="Skill or technology" />
        <select name="requirement_category" defaultValue={filters.requirement_category} aria-label="Requirement category">
          <option value="">Any requirement category</option>
          <option value="skill">Skills</option>
          <option value="experience">Experience</option>
          <option value="responsibility">Responsibilities</option>
          <option value="education">Education</option>
          <option value="license">Licences and certifications</option>
          <option value="language">Languages</option>
          <option value="location">Location requirements</option>
          <option value="work_preference">Work preferences</option>
          <option value="employment_type">Employment type</option>
          <option value="compensation">Compensation</option>
          <option value="industry">Industry</option>
          <option value="seniority">Seniority</option>
          <option value="constraint">Other constraints</option>
          <option value="other">Other</option>
        </select>
        <input name="requirement" maxLength={100} defaultValue={filters.requirement} placeholder="Specific requirement" aria-label="Specific requirement" />
        <select name="requirement_kind" defaultValue={filters.requirement_kind} aria-label="Requirement importance">
          <option value="">Mandatory and preferred</option>
          <option value="mandatory">Mandatory requirements</option>
          <option value="preferred">Preferred requirements</option>
        </select>
        <select name="min_fit" defaultValue={filters.min_fit} aria-label="Minimum personal fit">
          <option value="">Any personal fit</option>
          <option value="50">50+ personal fit</option>
          <option value="60">60+ personal fit</option>
          <option value="70">70+ personal fit</option>
          <option value="80">80+ personal fit</option>
          <option value="90">90+ personal fit</option>
        </select>
        <select name="max_fit" defaultValue={filters.max_fit} aria-label="Maximum personal fit">
          <option value="">No maximum fit</option>
          <option value="50">Up to 50</option>
          <option value="60">Up to 60</option>
          <option value="70">Up to 70</option>
          <option value="80">Up to 80</option>
          <option value="90">Up to 90</option>
          <option value="100">Up to 100</option>
        </select>
        <select name="sort" defaultValue={sort} aria-label="Sort">
          <option value="match">Best keyword match</option>
          <option value="fit">Highest verified personal fit</option>
          <option value="date">Most recently discovered</option>
        </select>
        <button className="button button-dark" type="submit"><Filter size={15} /> Apply filters</button>
        <Link className="button button-outline" href="/opportunities">Clear filters</Link>
      </form>

      {typeof p.error === 'string' && <div className="alert error">{p.error}</div>}

      <nav className="feed-categories" aria-label="Opportunity categories">
        {categoryCounts.map(([key, count]) => (
          <Link
            key={key}
            href={feedHref({ ...currentHrefOptions, category: key })}
            className={`feed-category ${category === key ? 'active' : ''}`}
            aria-current={category === key ? 'page' : undefined}
          >
            {CATEGORY_ICONS[key]}
            {FEED_CATEGORY_META[key].label}
            <span className="feed-category-count">{count}</span>
          </Link>
        ))}
      </nav>

      <div className="results-heading">
        <div>
          <span className="overline">{FEED_CATEGORY_META[category].overline}</span>
          <h2>{totalCount.toLocaleString()} opportunities</h2>
        </div>
        <span className="results-note">Best keyword match ranks the full active inventory using AI-extracted job skills and candidate-confirmed profile keywords. This relevance score is not proof of eligibility; verified personal fit remains a separate assessment.</span>
      </div>

      {pageCards.length ? (
        <div className="feed-grid">{pageCards.map(({ card }) => <FeedCardView key={card.job_id} card={card} />)}</div>
      ) : (
        <div className="empty-state">
          <h3>No opportunities match these filters.</h3>
          <p>Try widening the role, location, seniority or personal-fit filters.</p>
          <Link href="/opportunities" className="button button-dark">Clear filters</Link>
        </div>
      )}

      {(page > 1 || morePages) && (
        <nav className="pagination" aria-label="Opportunity pages">
          {page > 1 && <Link href={feedHref({ ...currentHrefOptions, category, page: page - 1 })}>Previous</Link>}
          <span>Page {page}</span>
          {morePages && <Link href={feedHref({ ...currentHrefOptions, category, page: page + 1 })}>Next</Link>}
        </nav>
      )}
    </Shell>
  );
}
