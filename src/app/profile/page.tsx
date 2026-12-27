import Image from 'next/image';
import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { Shell } from '@/components/Shell';
import { uploadOriginal, createMasterCvDraft, saveMasterCvDraft, approveMasterCvVersion } from '@/app/actions';
import { removeProfilePhoto, uploadProfilePhoto } from './photo-actions';
import { ProfileForm } from './ProfileForm';
import { ProfileVersionProvider } from '@/components/ProfileVersionContext';
import { ProfileSectionsForm } from '@/components/ProfileSectionsForm';
import { profileFields } from '@/lib/cv/profile-form';
import type { ProfileValues } from '@/lib/cv/profile-form';
import { extractProfile } from './import-actions';
import { profileFromRaw } from '@/lib/jobs/profile-model';
import { formatCareerDate } from '@/lib/cv/date-precision';
import { ProfileMatchKeywords, type ProfileMatchKeywordRow } from './ProfileMatchKeywords';

export default async function Profile({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; saved?: string; uploaded?: string; photo?: string; master_cv?: string; keyword_status?: string }>;
}) {
  const { db, user } = await requireUser();
  const [
    { data, error },
    sources,
    originals,
    entries,
    imports,
    tailoredCvs,
    masters,
  ] = await Promise.all([
    db.from('profiles').select('*').eq('user_id', user.id).maybeSingle(),
    db.from('profile_field_sources').select('field,source,import_id,recorded_at,review_state,verification_level').eq('user_id', user.id),
    db.from('original_cvs').select('id,filename,created_at').order('created_at', { ascending: false }),
    db.from('career_entries').select('id,kind,title,organization,start_date,start_date_precision,end_date,end_date_precision,updated_at,provenance_source,review_state,verification_level').order('start_date', { ascending: false, nullsFirst: false }),
    db.from('profile_imports').select('id,status,created_at').order('created_at', { ascending: false }).limit(10),
    db.from('application_documents')
      .select('id,application_id,created_at,provider,model')
      .eq('user_id', user.id)
      .eq('kind', 'cv')
      .order('created_at', { ascending: false })
      .limit(20),
    db.from('master_cv_versions').select('id,version_number,content,content_sha256,created_at,approved_at,source_profile_updated_at,source_entry_count').order('version_number', { ascending: false }).limit(10),
  ]);

  const applicationIds = [...new Set((tailoredCvs.data ?? []).map((document) => document.application_id))];
  const tailoredApplications = applicationIds.length
    ? await db.from('applications').select('id,jobs(title,company)').eq('user_id', user.id).in('id', applicationIds)
    : { data: [], error: null };

  const p = await searchParams;
  const careerEntriesUpdatedAt = (entries.data ?? [])
    .map((entry) => entry.updated_at)
    .filter((value): value is string => typeof value === 'string')
    .sort()
    .at(-1) ?? new Date(0).toISOString();
  const provenanceRecordedAt = (sources.data ?? [])
    .map((source) => source.recorded_at)
    .filter((value): value is string => typeof value === 'string')
    .sort()
    .at(-1) ?? new Date(0).toISOString();
  const matchKeywordsResult = data?.updated_at && !sources.error && !entries.error
    ? await db.from('profile_match_keywords')
        .select('id,keyword,category,evidence_quote,source_ref,confidence,review_state')
        .eq('user_id', user.id)
        .eq('profile_updated_at', data.updated_at)
        .eq('career_entries_updated_at', careerEntriesUpdatedAt)
        .eq('provenance_recorded_at', provenanceRecordedAt)
        .order('created_at', { ascending: true })
        .limit(40)
    : { data: [], error: null };
  const keywordEligibleFields = new Set([
    'headline', 'summary', 'skills', 'desired_roles',
    'additional_qualifications', 'career_goals',
  ]);
  const confirmedFields = (sources.data ?? []).some((source) =>
    keywordEligibleFields.has(source.field)
    && source.review_state === 'accepted'
    && (source.verification_level === 'user_confirmed' || source.verification_level === 'independently_verified'),
  );
  const confirmedEntries = (entries.data ?? []).some((entry) =>
    entry.review_state === 'accepted'
    && (entry.verification_level === 'user_confirmed' || entry.verification_level === 'independently_verified'),
  );
  const latestMaster = masters.data?.[0];
  const sourceTimestamps = [data?.updated_at, ...(entries.data || []).map((entry) => entry.updated_at)].filter((value): value is string => typeof value === 'string').sort();
  const currentSourceUpdatedAt = sourceTimestamps[sourceTimestamps.length - 1] || null;
  const masterStale = !!latestMaster && ((!!currentSourceUpdatedAt && !!latestMaster.source_profile_updated_at && currentSourceUpdatedAt > latestMaster.source_profile_updated_at) || latestMaster.source_entry_count !== (entries.data?.length || 0));
  const profilePhotoPath = typeof data?.profile_photo_path === 'string' &&
    data.profile_photo_path.startsWith(user.id + '/profile-photos/')
      ? data.profile_photo_path
      : null;
  const profilePhotoResult = profilePhotoPath
    ? await db.storage.from('career-documents').createSignedUrl(profilePhotoPath, 3600)
    : null;
  const profilePhotoUrl = profilePhotoResult?.data?.signedUrl ?? null;
  const structuredProfile = profileFromRaw((data ?? null) as Record<string, unknown> | null);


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
      {p.photo === 'uploaded' && <div className="alert">Your profile photo has been uploaded privately.</div>}
      {p.photo === 'removed' && <div className="alert">Your profile photo will no longer be included in new CV drafts.</div>}
      {sources.error && <div className="alert error">Could not load profile source labels.</div>}
      {matchKeywordsResult.error && <div className="alert error">Could not load your saved matching keywords.</div>}

      <section className="panel form-section cv-upload profile-photo-section">
        <div className="overline">YOUR CV PRESENTATION</div>
        <h3>Profile photo (optional).</h3>
        <p>Photo conventions vary by country, employer and industry. Add a professional headshot only when it suits the role and market. Meridian never uses your photo for job matching or qualification assessment.</p>
        <div className="profile-photo-controls">
          {profilePhotoUrl
            ? <Image src={profilePhotoUrl} alt="Your saved profile photo" width={96} height={120} className="profile-photo-preview" unoptimized />
            : <div className="profile-photo-placeholder">No photo uploaded</div>}
          <div className="profile-photo-actions">
            <form action={uploadProfilePhoto} className="upload-form">
              <label>
                {profilePhotoPath ? 'Replace photo' : 'Choose a photo'}
                <input type="file" name="photo" accept="image/jpeg,image/png,image/heic,image/heif,image/webp,image/avif,image/gif,image/tiff,.jpg,.jpeg,.png,.heic,.heif,.webp,.avif,.gif,.tif,.tiff" required />
              </label>
              <small>JPEG, PNG, HEIC/HEIF, WebP, AVIF, GIF or TIFF · up to 4 MiB. Meridian converts it automatically.</small>
              <button className="button button-dark">Upload photo</button>
            </form>
            {profilePhotoPath && (
              <form action={removeProfilePhoto}>
                <button className="button button-outline">Remove from profile</button>
              </form>
            )}
          </div>
        </div>
        <p className="disclaimer">When a photo is available, newly generated CVs can include it by default. You can switch it off for any individual CV, and older document versions keep their original choice.</p>
      </section>

      <ProfileVersionProvider initialVersion={data?.updated_at || null}>
        <ProfileForm
          initial={Object.fromEntries(profileFields.map((field) => [field, data?.[field] || ''])) as ProfileValues}
          version={data?.updated_at || null}
          sources={sources.data || []}
          disabled={!!error}
        />

        <ProfileSectionsForm initial={structuredProfile} version={data?.updated_at || null} disabled={!!error} sources={sources.data || []} />
      </ProfileVersionProvider>

      <ProfileMatchKeywords
        keywords={(matchKeywordsResult.data ?? []) as ProfileMatchKeywordRow[]}
        status={p.keyword_status}
        hasConfirmedFacts={confirmedFields || confirmedEntries}
      />

      <section className="panel form-section cv-upload">
        <div className="overline">YOUR CAREER STORY</div>
        <h3>Experience and beyond.</h3>
        <p>Add roles, education, projects, certifications and other milestones. Employment history is never required.</p>
        <Link href="/profile/entries/new" className="button button-outline">Add an entry ↗</Link>
        {entries.error ? (
          <div className="alert error">Could not load career entries.</div>
        ) : entries.data?.map((entry) => (
          <div className="original-row" key={entry.id}>
            <span>
              <strong>{entry.title}</strong>
              <small> · {entry.kind}{entry.organization ? ` · ${entry.organization}` : ''}</small>
              <small>
                {[
                  formatCareerDate(entry.start_date, entry.start_date_precision),
                  formatCareerDate(entry.end_date, entry.end_date_precision),
                ].filter(Boolean).join(' — ')}
                {[
                  entry.review_state === 'accepted'
                    ? (entry.verification_level === 'independently_verified' ? 'Independently verified' : 'Confirmed by you')
                    : entry.review_state === 'pending' ? 'Needs review' : 'Not used for matching',
                ].map((status) => ` · ${status}`)}
              </small>
            </span>
            <Link href={`/profile/entries/${entry.id}`}>Edit ↗</Link>
          </div>
        ))}
      </section>

      <section className="panel form-section cv-upload"><div className="overline">REUSABLE CAREER DOCUMENT</div><h3>Your master CV.</h3><p>Build one reusable CV from your saved profile and career entries. This uses deterministic formatting, not an AI generation request. Review it, make edits, and approve an exact version before reusing it for applications.</p><form action={createMasterCvDraft}><button className="button button-outline">Build / rebuild from profile · No AI credits</button></form>{masters.error?<div className="alert error">Could not load master CV versions.</div>:latestMaster?<><div className="original-row"><span><strong>Version {latestMaster.version_number}</strong><small> · {latestMaster.approved_at?'Approved '+new Date(latestMaster.approved_at).toLocaleString():'Draft'} · Created {new Date(latestMaster.created_at).toLocaleString()}</small></span></div>{masterStale&&<div className="alert">Your profile or number of career entries has changed since this CV was built. Rebuild it or review the saved version before using it.</div>}<form action={saveMasterCvDraft} className="document-editor"><label>Review and edit your master CV<textarea name="content" rows={20} maxLength={30000} defaultValue={latestMaster.content} required/></label><button className="button button-outline">Save as a new version</button></form>{!latestMaster.approved_at&&<form action={approveMasterCvVersion} className="approval-form"><input type="hidden" name="id" value={latestMaster.id}/><input type="hidden" name="version" value={latestMaster.version_number}/><input type="hidden" name="sha256" value={latestMaster.content_sha256}/><label className="check-label"><input type="checkbox" name="reviewed" value="yes" required/> I reviewed this exact master CV and confirm its statements are accurate to the best of my knowledge.</label><button className="button button-dark">Approve master CV version</button></form>}<details><summary>Master CV version history ({masters.data?.length||0})</summary>{masters.data?.map(v=><details key={v.id}><summary>Version {v.version_number} · {v.approved_at?'Approved':'Draft'} · {new Date(v.created_at).toLocaleString()}</summary><pre className="document-content">{v.content}</pre></details>)}</details></>:<div className="empty-state">No master CV yet. Build one from your saved profile to get started.</div>}</section>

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
