import Link from 'next/link';
import { ShieldCheck, AlertTriangle } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { Shell } from '@/components/Shell';
import { AgentConversation } from '@/components/AgentConversation';
import type { AgentState, AgentTurn } from './agent-actions';
import { profileFromRaw } from '@/lib/jobs/profile-model';
import { applyProfileFieldProvenance, confirmedProfileFacts } from '@/lib/profile/provenance';
import { isMatchSnapshotFresh } from '@/lib/jobs/match-freshness';

export const dynamic = 'force-dynamic';

/** Deterministic profile-strength assessment: always available, no AI. */
function ProfileAssessment({
  profile,
  datedExperienceCount,
}: {
  profile: ReturnType<typeof profileFromRaw>;
  datedExperienceCount: number;
}) {
  const strengths: string[] = [];
  const gaps: string[] = [];

  if (profile.headline.trim()) strengths.push('A professional headline is set.');
  if (profile.summary.trim()) strengths.push('A summary describes your background.');
  if (profile.skills.trim()) strengths.push('Skills are listed.');
  if (profile.desired_roles.trim()) strengths.push('Target roles are defined.');
  if (profile.languages.length > 0)
    strengths.push(`${profile.languages.length} language(s) with CEFR levels recorded.`);
  if (profile.licenses.length + profile.certifications.length > 0)
    strengths.push(`${profile.licenses.length + profile.certifications.length} license(s)/certification(s) recorded.`);
  if (datedExperienceCount > 0)
    strengths.push(`${datedExperienceCount} dated work experience entries.`);

  if (!profile.headline.trim()) gaps.push('Add a professional headline.');
  if (!profile.summary.trim()) gaps.push('Write a summary of your background.');
  if (!profile.skills.trim()) gaps.push('List your skills.');
  if (!profile.desired_roles.trim()) gaps.push('Define the roles you are targeting.');
  if (profile.languages.length === 0) gaps.push('Record languages with CEFR levels.');
  if (profile.licenses.length === 0 && profile.certifications.length === 0)
    gaps.push('Record licenses and certifications (with expiry dates).');
  if (datedExperienceCount === 0) gaps.push('Add dated work experience entries.');
  if (!profile.work_authorization) gaps.push('Record your work authorization.');
  if (!profile.employment_preferences.workplace_type)
    gaps.push('Record your workplace preferences.');
  if (!profile.employment_preferences.employment_type)
    gaps.push('Record your employment type preference.');
  if (!profile.salary_expectations.trim()) gaps.push('Record salary expectations.');
  if (!profile.career_goals.trim()) gaps.push('Record your career goals.');

  return (
    <section className="panel agent-assessment">
      <div className="section-title">
        <div>
          <div className="overline">DETERMINISTIC PROFILE ASSESSMENT</div>
          <h3>Where your profile stands</h3>
        </div>
        <ShieldCheck size={20} />
      </div>
      <p className="panel-sub">
        Generated from your profile data only — no AI involved. Strengths and gaps are determined by
        the presence or absence of real profile sections.
      </p>
      {strengths.length > 0 && (
        <div className="assessment-group">
          <span className="qual-label satisfied">Strengths</span>
          <ul>
            {strengths.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      )}
      {gaps.length > 0 && (
        <div className="assessment-group">
          <span className="qual-label missing">Gaps to complete</span>
          <ul>
            {gaps.map((g) => (
              <li key={g}>
                {g}{' '}
                <Link href="/profile" className="inline-link">
                  Complete in profile →
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {strengths.length === 0 && gaps.length === 0 && (
        <p className="muted">Your profile is comprehensively filled in.</p>
      )}
    </section>
  );
}

export default async function AgentPage() {
  const { db, user } = await requireUser();
  const [profileRow, matches, careerEntries, conversation, fieldSources] = await Promise.all([
    db
      .from('profiles')
      .select(
        'full_name,headline,location,summary,skills,desired_roles,work_preferences,languages,licenses,certifications,work_authorization,employment_preferences,salary_expectations,career_goals,additional_qualifications,updated_at',
      )
      .eq('user_id', user.id)
      .maybeSingle(),
    db
      .from('job_matches')
      .select('job_id,eligibility,eligibility_origin,profile_updated_at,job_verified_at,job_snapshot_hash,jobs(id,title,company,status,description,last_verified_at,listing_snapshot_hash)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(20),
    db
      .from('career_entries')
      .select('kind,start_date,end_date,review_state,verification_level')
      .eq('user_id', user.id)
      .limit(51),
    db
      .from('agent_messages')
      .select('role,text,grounding,provider,model,created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(10),
    db
      .from('profile_field_sources')
      .select('field,review_state,verification_level')
      .eq('user_id', user.id),
  ]);

  const currentProfileVersion = typeof profileRow.data?.updated_at === 'string'
    ? profileRow.data.updated_at
    : null;
  const freshMatches = (matches.data ?? []).filter((match) =>
    isMatchSnapshotFresh(match, currentProfileVersion),
  );
  const staleMatchCount = Math.max(0, (matches.data?.length ?? 0) - freshMatches.length);

  const confirmedProfileData = applyProfileFieldProvenance(
    (profileRow.data ?? {}) as Record<string, unknown>,
    fieldSources.data ?? [],
  );
  const profile = profileFromRaw(confirmedProfileData);
  const datedExperienceCount = confirmedProfileFacts(careerEntries.data ?? []).filter(
    (entry) =>
      entry.kind === 'experience' &&
      Boolean(entry.start_date || entry.end_date),
  ).length;
  const assessedCount = freshMatches.filter(
    (m) => typeof m.eligibility === 'object' && m.eligibility !== null,
  ).length;

  // Deterministic opportunity summary for the workspace header.
  const summary = freshMatches;
  const qualified = summary.filter(
    (m) => (m.eligibility as { eligibility?: string } | null)?.eligibility === 'QUALIFIED',
  ).length;
  const needsReview = summary.filter(
    (m) => (m.eligibility as { eligibility?: string } | null)?.eligibility === 'NEEDS_REVIEW',
  ).length;
  const notQualified = summary.filter(
    (m) => (m.eligibility as { eligibility?: string } | null)?.eligibility === 'NOT_QUALIFIED',
  ).length;

  // Build the initial conversation state from persisted history when present,
  // so a page reload resumes the conversation. Falls back to a fresh greeting
  // when no history exists (best-effort: a DB failure falls back to greeting).
  const greetingTurn: AgentTurn = {
    role: 'agent',
    text:
      'I am your Career Agent. I can explain your eligibility results, point out profile gaps, suggest what to strengthen, and help you prioritize opportunities. Ask me anything — for example: "Which opportunities should I focus on first?" or "What should I add to my profile?"',
    grounding: [
      assessedCount > 0
        ? `${assessedCount} analyzed opportunity(s) with deterministic eligibility results.`
        : 'No analyzed opportunities yet — run a match assessment on a job to enable opportunity-specific advice.',
    ],
  };

  let initialTurns: AgentTurn[] = [greetingTurn];
  if (
    conversation.data &&
    Array.isArray(conversation.data) &&
    conversation.data.length > 0
  ) {
    initialTurns = ([...conversation.data].reverse() as Array<Record<string, unknown>>)
      .filter((row) => row.role === 'user' || row.role === 'agent')
      .map((row) => ({
        role: row.role as AgentTurn['role'],
        text: typeof row.text === 'string' ? row.text : '',
        grounding: Array.isArray(row.grounding)
          ? (row.grounding as string[]).filter((g): g is string => typeof g === 'string')
          : undefined,
        provider: row.provider as string | undefined,
        model: row.model as string | undefined,
      }))
      .filter((turn) => turn.text.length > 0);
  }

  const initialState: AgentState = {
    turns: initialTurns,
    message: '',
    aiConfigured: true,
  };

  return (
    <Shell active="/agent" email={user.email || ''}>
      <div className="topline">
        YOUR WORKSPACE <span className="slash">/</span> CAREER AGENT
      </div>
      <div className="page-heading">
        <div className="eyebrow">
          <span className="eyebrow-dot" /> THE CAREER AGENT
        </div>
        <h1>
          Your career, <span>guided.</span>
        </h1>
        <p>
          Ask questions about your profile, your eligibility results, and your next steps. Every answer is
          grounded in your real data — the agent never invents facts or promises outcomes.
        </p>
      </div>

      {staleMatchCount > 0 && (
        <div className="alert">
          {staleMatchCount} saved opportunity assessment(s) are out of date because your profile or the job listing changed. Re-run the assessment before relying on those results. <Link href="/opportunities" className="inline-link">Review opportunities →</Link>
        </div>
      )}

      <div className="agent-stat-strip">
        <div className="agent-stat">
          <span className="agent-stat-value">{assessedCount}</span>
          <span className="agent-stat-label">Analyzed opportunities</span>
        </div>
        <div className="agent-stat">
          <span className="agent-stat-value">{qualified}</span>
          <span className="agent-stat-label">Qualified</span>
        </div>
        <div className="agent-stat">
          <span className="agent-stat-value">{needsReview}</span>
          <span className="agent-stat-label">Needs review</span>
        </div>
        <div className="agent-stat">
          <span className="agent-stat-value">{notQualified}</span>
          <span className="agent-stat-label">Not qualified</span>
        </div>
      </div>

      <div className="agent-layout">
        <AgentConversation initial={initialState} />
        <aside className="agent-side">
          <ProfileAssessment
            profile={profile}
            datedExperienceCount={datedExperienceCount}
          />
          <div className="panel agent-grounding-note">
            <AlertTriangle size={16} />
            <p>
              The Career Agent provides advisory interpretation grounded in your profile and deterministic
              eligibility results. It never changes your profile without your approval, and user-confirmed facts are not represented as independently verified. It never guarantees hiring
              outcomes. Confirm all application submissions yourself.
            </p>
          </div>
        </aside>
      </div>
    </Shell>
  );
}
