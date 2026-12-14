import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { Shell } from '@/components/Shell';
import { uploadOriginal } from '@/app/actions';
import { ProfileForm } from './ProfileForm';
import { ProfileSectionsForm } from '@/components/ProfileSectionsForm';
import { profileFields } from '@/lib/cv/profile-form';
import type { ProfileValues } from '@/lib/cv/profile-form';
import { extractProfile } from './import-actions';
import { profileFromRaw } from '@/lib/jobs/profile-model';

export default async function Profile({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; saved?: string; uploaded?: string }>;
}) {
  const { db, user } = await requireUser();
  const [
    { data, error },
    sources,
    originals,
    entries,
    imports,
    tailoredCvs,
  ] = await Promise.all([
    db.from('profiles').select('*').eq('user_id', user.id).maybeSingle(),
    db.from('profile_field_sources').select('field,source,import_id,recorded_at,review_state,verification_level').eq('user_id', user.id),
    db.from('original_cvs').select('id,filename,created_at').order('created_at', { ascending: false }),
    db.from('career_entries').select('id,kind,title,organization,start_date,end_date,provenance_source,review_state,verification_level').order('start_date', { ascending: false, nullsFirst: false }),
    db.from('profile_imports').select('id,status,created_at').order('created_at', { ascending: false }).limit(10),
    db.from('application_documents')
      .select('id,application_id,created_at,provider,model')
      .eq('user_id', user.id)
      .eq('kind', 'cv')
      .order('created_at', { ascending: false })
      .limit(20),
  ]);

  const applicationIds = [...new Set((tailoredCvs.data ?? []).map((document) => document.application_id))];
  const tailoredApplications = applicationIds.length
    ? await db.from('applications').select('id,jobs(title,company)').eq('user_id', user.id).in('id', applicationIds)
    : { data: [], error: null };

  const p = await searchParams;
  const structuredProfile = profileFromRaw((data ?? null) as Record<string, unknown> | null);
  const languageProvenance = sources.data?.find((source) => source.field === 'languages');
  const languageConfirmationLabel = languageProvenance?.review_state === 'accepted'
    ? languageProvenance.verification_level === 'independently_verified'
      ? 'Independently verified'
      : 'Confirmed by you — not independently verified'
    : languageProvenance?.review_state === 'pending'
      ? 'Needs review; not used as confirmed matching evidence'
      : 'Confirmation status unknown; not used as confirmed matching evidence';

  return (
    <Shell active="/profile" email={user.email || ''}>
      <div className="topline">YOUR WORKSPACE <span className="slash">/</span> CAREER PROFILE</div>
      <div className="page-heading">
        <div className="eyebrow"><span className="eyebrow-dot" /> YOUR STORY, YOUR WAY</div>
        <h1>Your career profile<span>.</span></h1>
        <p>A home for your experience, skills, and the direction you want to take. Start wherever you are.</p>
      </div>

      {(p.error || error) && <div className="alert error">{p.error || 'Could not load your profile.'}</div>}
      {p.saved && <div className="alert">Your profile has been saved.</div>}
      {p.uploaded && <div className="alert">Your original CV has been uploaded privately.</div>}
      {sources.error && <div className="alert error">Could not load profile source labels.</div>}

      <ProfileForm
        initial={Object.fromEntries(profileFields.map((field) => [field, data?.[field] || ''])) as ProfileValues}
        version={data?.updated_at || null}
        sources={sources.data || []}
        disabled={!!error}
      />

      <section className="panel form-section">
        <div className="overline">YOUR LANGUAGES</div>
        <h3>Languages and proficiency.</h3>
        <p>These are the language levels Meridian uses when assessing opportunities. New levels suggested by Meridian are only saved after you confirm them.</p>
        <p className="label-hint">{languageConfirmationLabel}</p>
        {structuredProfile.languages.length ? (
          <div className="profile-language-list">
            {structuredProfile.languages.map((language) => (
              <div className="original-row" key={language.language.toLowerCase()}>
                <span><strong>{language.language}</strong></span>
                <span className="profile-language-level">{language.level}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">No languages recorded yet. Tell Meridian about a language level and it can prepare an update for your confirmation.</p>
        )}
      </section>

      <section className="panel form-section cv-upload">
        <div className="overline">YOUR CAREER STORY</div>
        <h3>Experience and beyond.</h3>
        <p>Add roles, education, projects, certifications and other milestones. Employment history is never required.</p>
        <Link href="/profile/entries/new" className="button button-outline">Add an entry ↗</Link>
        {entries.error ? (
          <div className="alert error">Could not load career entries.</div>
        ) : entries.data?.map((entry) => (
          <div className="original-row" key={entry.id}>
            <span><strong>{entry.title}</strong><small> · {entry.kind}{entry.organization ? ` · ${entry.organization}` : ''} · {entry.review_state === 'accepted' ? (entry.verification_level === 'independently_verified' ? 'Independently verified' : 'Confirmed by you') : entry.review_state === 'pending' ? 'Needs review' : 'Not used for matching'}</small></span>
            <Link href={`/profile/entries/${entry.id}`}>Edit ↗</Link>
          </div>
        ))}
      </section>

      <section className="panel form-section cv-upload">
        <div className="overline">YOUR AI-GENERATED MATERIALS</div>
        <h3>AI-tailored CVs.</h3>
        <p>These CV drafts are tailored to specific opportunities. Open an application studio to review and edit a version, or preview and download it below.</p>
        {tailoredCvs.error || tailoredApplications.error ? (
          <div className="alert error">Could not load your tailored CVs.</div>
        ) : tailoredCvs.data?.length ? tailoredCvs.data.map((document) => {
          const application = tailoredApplications.data?.find((item) => item.id === document.application_id);
          const job = application ? (Array.isArray(application.jobs) ? application.jobs[0] : application.jobs) : null;
          return (
            <div className="original-row tailored-cv-row" key={document.id}>
              <span>
                <strong>{job?.title || 'Tailored CV'}</strong>
                <small> · {job?.company || 'Opportunity'} · {new Date(document.created_at).toLocaleDateString()}</small>
              </span>
              <div className="original-actions">
                <Link href={`/documents/${document.id}/print`}>Preview ↗</Link>
                <a href={`/documents/${document.id}/docx`}>DOCX ↓</a>
                <a href={`/documents/${document.id}/pdf`}>PDF ↓</a>
                <Link href={`/applications/${document.application_id}`}>Edit ↗</Link>
              </div>
            </div>
          );
        }) : (
          <div className="profile-cv-empty">
            <p>You do not have an AI-tailored CV yet. Generate one from the CV section in an application studio.</p>
            <Link href="/applications" className="button button-outline">Open applications ↗</Link>
          </div>
        )}
      </section>

      <section id="original-documents" className="panel form-section cv-upload">
        <div className="overline">YOUR ORIGINAL DOCUMENTS</div>
        <h3>Your original CV.</h3>
        <p>Upload a PDF or DOCX up to 4 MiB. Originals are stored privately and never changed. Uploads require a configured malware scanner; extraction also requires a separately deployed parser service. These protections are not a guarantee that a document is safe. Text-based PDFs and DOCX are supported; scanned PDFs require OCR.</p>
        <form action={uploadOriginal} className="upload-form">
          <label>Choose your CV<input type="file" name="cv" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required /></label>
          <button className="button button-dark">Upload original</button>
        </form>
        {originals.error ? (
          <div className="alert error">Could not load original documents.</div>
        ) : originals.data?.map((doc) => (
          <div className="original-row" key={doc.id}>
            <span>{doc.filename} <small>· {new Date(doc.created_at).toLocaleDateString()}</small></span>
            <div className="original-actions">
              <a href={`/cv/${doc.id}`}>Download ↓</a>
              <form action={extractProfile}>
                <input type="hidden" name="cv_id" value={doc.id} />
                <button className="plain-button">Extract for review ✳</button>
              </form>
            </div>
          </div>
        ))}
        <p className="disclaimer">When you request extraction, document text is sent to the configured AI provider.</p>
        {imports.data?.length ? (
          <div className="import-history">
            <strong>Recent imports</strong>
            {imports.data.map((item) => (
              <Link key={item.id} href={`/profile/import/${item.id}`}>
                {new Date(item.created_at).toLocaleDateString()} · {item.status} ↗
              </Link>
            ))}
          </div>
        ) : null}
        {imports.error && <div className="alert error">Could not load import history.</div>}
      </section>
    </Shell>
  );
}
