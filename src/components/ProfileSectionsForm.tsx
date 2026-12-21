'use client';
import { useActionState, useEffect, useRef, useState } from 'react';
import { ArrowRight, Plus, Trash2 } from 'lucide-react';
import { saveProfileSections, type ProfileSectionsFormState } from '@/app/profile/profile-section-actions';
import { confirmStructuredProfileSections, type ConfirmProfileFieldsState } from '@/app/profile/provenance-actions';
import { useProfileVersion } from '@/components/ProfileVersionContext';
import type {
  CandidateProfile,
  ProfileLicense,
  ProfileLanguage,
} from '@/lib/jobs/profile-model';

interface Props {
  initial: Pick<
    CandidateProfile,
    | 'languages'
    | 'licenses'
    | 'certifications'
    | 'work_authorization'
    | 'employment_preferences'
    | 'salary_expectations'
    | 'career_goals'
    | 'additional_qualifications'
  >;
  version: string | null;
  disabled?: boolean;
  sources: Array<{ field: string; review_state?: string; verification_level?: string }>;
}

const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

export function ProfileSectionsForm({ initial, version, disabled, sources }: Props) {
  const { version: sharedVersion, setVersion: setSharedVersion } = useProfileVersion();
  const [dirty, setDirty] = useState(false);
  const [revision, setRevision] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const changeRevisionRef = useRef(0);
  const submittedRevisionRef = useRef(0);

  const markDirty = () => {
    changeRevisionRef.current += 1;
    setRevision(changeRevisionRef.current);
    setDirty(true);
  };
  const [values, setValues] = useState({
    languages: initial.languages,
    licenses: initial.licenses,
    certifications: initial.certifications,
    work_authorization: initial.work_authorization,
    employment_preferences: initial.employment_preferences,
    salary_expectations: initial.salary_expectations,
    career_goals: initial.career_goals,
    additional_qualifications: initial.additional_qualifications,
  });
  const [state, form, pending] = useActionState<ProfileSectionsFormState, FormData>(
    saveProfileSections,
    { kind: 'idle', message: '', version },
  );
  const [confirmationState, confirmAction, confirming] = useActionState<ConfirmProfileFieldsState, FormData>(
    confirmStructuredProfileSections,
    { status: 'idle', message: '' },
  );

  useEffect(() => {
    if ((state.kind === 'saved' || state.kind === 'conflict') && state.version) {
      setSharedVersion(state.version);
    }
    if (state.kind === 'saved' && submittedRevisionRef.current === changeRevisionRef.current) {
      setDirty(false);
    }
  }, [state.kind, state.version, setSharedVersion]);

  useEffect(() => {
    if (!dirty || disabled || pending || state.kind === 'conflict') return;
    if (state.kind === 'error' && revision === submittedRevisionRef.current) return;

    const timer = window.setTimeout(() => {
      const currentForm = formRef.current;
      const saveButton = saveButtonRef.current;
      if (currentForm && saveButton && !saveButton.disabled) {
        currentForm.requestSubmit(saveButton);
      }
    }, 850);

    return () => window.clearTimeout(timer);
  }, [dirty, revision, disabled, pending, state.kind]);

  const autosaveMessage = disabled
    ? 'Structured profile editing is unavailable while profile data is loading.'
    : pending
      ? 'Saving your structured changes…'
      : state.kind === 'conflict'
        ? 'Your profile changed elsewhere. Reload and review the latest sections before editing again.'
        : state.kind === 'error'
          ? 'Autosave failed. Your edits are still here; use Save sections to retry.'
          : dirty
            ? 'Unsaved changes — saving automatically…'
            : state.kind === 'saved'
              ? 'All structured changes saved.'
              : 'Changes save automatically as you edit.';

  const sourceStatus = (field: string) => {
    const item = sources.find((source) => source.field === field);
    if (item?.review_state === 'accepted' && item.verification_level === 'independently_verified') return 'Independently verified';
    if (item?.review_state === 'accepted' && item.verification_level === 'user_confirmed') return 'Confirmed by you — not independently verified';
    if (item?.review_state === 'pending') return 'Needs review — not used as confirmed evidence';
    if (item?.review_state === 'rejected') return 'Rejected — not used as confirmed evidence';
    return 'Confirmation status unknown — not used as confirmed evidence';
  };

  const setLanguages = (next: ProfileLanguage[]) => {
    setValues((v) => ({ ...v, languages: next }));
    markDirty();
  };
  const setLicenses = (next: ProfileLicense[]) => {
    setValues((v) => ({ ...v, licenses: next }));
    markDirty();
  };
  const setCertifications = (next: ProfileLicense[]) => {
    setValues((v) => ({ ...v, certifications: next }));
    markDirty();
  };

  return (
    <form
      ref={formRef}
      action={form}
      className="profile-layout sections-layout"
      onChangeCapture={markDirty}
      onSubmit={() => {
        submittedRevisionRef.current = changeRevisionRef.current;
        setDirty(false);
      }}
    >
      <input type="hidden" name="version" value={sharedVersion || ''} />
      <div className="profile-save-status" role="status" aria-live="polite">
        <span className="profile-save-indicator" aria-hidden="true" />
        {autosaveMessage}
      </div>
      {/* Structured sections are serialized to JSON for the server action.
          Empty rows are dropped client-side so they never fail validation. */}
      {values.languages
        .filter((lang) => lang.language.trim())
        .map((lang, i) => (
          <input key={i} type="hidden" name="languages" value={JSON.stringify(lang)} />
        ))}
      {values.licenses
        .filter((license) => license.name.trim())
        .map((license, i) => (
          <input key={i} type="hidden" name="licenses" value={JSON.stringify(license)} />
        ))}
      {values.certifications
        .filter((cert) => cert.name.trim())
        .map((cert, i) => (
          <input key={i} type="hidden" name="certifications" value={JSON.stringify(cert)} />
        ))}
      {state.message && !dirty && (
        <div role="status" className={state.kind === 'saved' ? 'alert' : 'alert error'}>
          {state.message}
        </div>
      )}
      {state.kind === 'conflict' && state.current && (
        <div className="alert error">
          Your profile changed while you were editing. Reload the page, review your sections, and save
          again. Nothing was saved.
        </div>
      )}

      <div className="profile-main">
        <section className="panel form-section">
          <div className="section-title">
            <div>
              <div className="overline">03 / LANGUAGES</div>
              <h3>Languages</h3>
              <p>Record languages with CEFR levels (A1–C2). The eligibility engine compares levels directly.</p>
              <p className="label-hint">{sourceStatus('languages')}</p>
            </div>
            <span>✳</span>
          </div>
          <LanguageEditor languages={values.languages} onChange={setLanguages} />
        </section>

        <section className="panel form-section">
          <div className="section-title">
            <div>
              <div className="overline">04 / CREDENTIALS</div>
              <h3>Licenses and certifications</h3>
              <p>Record expiry dates — the engine checks them against requirement dates.</p>
              <p className="label-hint">Licenses: {sourceStatus('licenses')}<br />Certifications: {sourceStatus('certifications')}</p>
            </div>
            <span>✳</span>
          </div>
          <CredentialEditor
            licenses={values.licenses}
            onChange={setLicenses}
            title="Licenses"
            namePlaceholder="e.g. Driving license"
          />
          <CredentialEditor
            licenses={values.certifications}
            onChange={setCertifications}
            title="Certifications"
            namePlaceholder="e.g. AWS Certified Solutions Architect"
          />
        </section>

        <section className="panel form-section">
          <div className="section-title">
            <div>
              <div className="overline">05 / WORK AUTHORIZATION</div>
              <h3>Where you can work</h3>
              <p>Describe your authorization and list the countries or regions you are authorized for.</p>
              <p className="label-hint">{sourceStatus('work_authorization')}</p>
            </div>
            <span>✳</span>
          </div>
          <label>
            Authorization description
            <input
              type="text"
              name="work_authorization_text"
              maxLength={400}
              value={values.work_authorization?.text ?? ''}
              placeholder="e.g. EU citizen authorized to work in Germany"
              onChange={(e) =>
                setValues((v) => ({
                  ...v,
                  work_authorization: {
                    ...(v.work_authorization ?? { text: '', countries: [], verified: false }),
                    text: e.target.value,
                    countries: v.work_authorization?.countries ?? [],
                    verified: v.work_authorization?.verified ?? false,
                  },
                }))
              }
            />
          </label>
          <label>
            Authorized countries or regions <span className="label-hint">Separate with commas.</span>
            <input
              type="text"
              name="work_authorization_countries"
              maxLength={2000}
              value={(values.work_authorization?.countries ?? []).join(', ')}
              placeholder="e.g. DE, NL, AT"
              onChange={(e) =>
                setValues((v) => ({
                  ...v,
                  work_authorization: {
                    ...(v.work_authorization ?? { text: '', countries: [], verified: false }),
                    text: v.work_authorization?.text ?? '',
                    countries: e.target.value
                      .split(/[,;|]/)
                      .map((s) => s.trim())
                      .filter(Boolean),
                    verified: v.work_authorization?.verified ?? false,
                  },
                }))
              }
            />
          </label>
        </section>

        <section className="panel form-section">
          <div className="section-title">
            <div>
              <div className="overline">06 / PREFERENCES</div>
              <h3>Work preferences</h3>
              <p>Where and how you prefer to work.</p>
              <p className="label-hint">{sourceStatus('employment_preferences')}</p>
            </div>
            <span>↗</span>
          </div>
          <div className="form-grid">
            <label>
              Workplace type
              <input
                type="text"
                name="workplace_type"
                maxLength={200}
                value={values.employment_preferences.workplace_type}
                placeholder="Remote, Hybrid or Onsite"
                onChange={(e) =>
                  setValues((v) => ({
                    ...v,
                    employment_preferences: { ...v.employment_preferences, workplace_type: e.target.value },
                  }))
                }
              />
            </label>
            <label>
              Employment type
              <input
                type="text"
                name="employment_type"
                maxLength={200}
                value={values.employment_preferences.employment_type}
                placeholder="Full-time, Part-time, Contract"
                onChange={(e) =>
                  setValues((v) => ({
                    ...v,
                    employment_preferences: { ...v.employment_preferences, employment_type: e.target.value },
                  }))
                }
              />
            </label>
          </div>
          <label>
            Preferred countries or regions <span className="label-hint">Separate with commas.</span>
            <input
              type="text"
              name="preferred_countries"
              maxLength={2000}
              value={values.employment_preferences.preferred_countries.join(', ')}
              placeholder="e.g. DE, NL, AT"
              onChange={(e) =>
                setValues((v) => ({
                  ...v,
                  employment_preferences: {
                    ...v.employment_preferences,
                    preferred_countries: e.target.value
                      .split(/[,;|]/)
                      .map((s) => s.trim())
                      .filter(Boolean),
                  },
                }))
              }
            />
          </label>
          <label className="check-label">
            <input
              type="checkbox"
              name="relocation"
              checked={values.employment_preferences.relocation}
              onChange={(e) =>
                setValues((v) => ({
                  ...v,
                  employment_preferences: { ...v.employment_preferences, relocation: e.target.checked },
                }))
              }
            />
            I am open to relocation.
          </label>
        </section>

        <section className="panel form-section">
          <div className="section-title">
            <div>
              <div className="overline">07 / YOUR GOALS</div>
              <h3>Expectations and goals</h3>
              <p>What you are looking for next.</p>
              <p className="label-hint">Salary: {sourceStatus('salary_expectations')}<br />Career goals: {sourceStatus('career_goals')}<br />Additional qualifications: {sourceStatus('additional_qualifications')}</p>
            </div>
            <span>↗</span>
          </div>
          <label>
            Salary expectations
            <input
              type="text"
              name="salary_expectations"
              maxLength={2000}
              value={values.salary_expectations}
              placeholder="e.g. €70,000 – €90,000"
              onChange={(e) => setValues((v) => ({ ...v, salary_expectations: e.target.value }))}
            />
          </label>
          <label>
            Career goals
            <textarea
              name="career_goals"
              rows={4}
              maxLength={4000}
              value={values.career_goals}
              placeholder="What are you working toward over the next few years?"
              onChange={(e) => setValues((v) => ({ ...v, career_goals: e.target.value }))}
            />
          </label>
          <label>
            Additional qualifications
            <textarea
              name="additional_qualifications"
              rows={4}
              maxLength={6000}
              value={values.additional_qualifications}
              placeholder="Anything else the eligibility engine should know — awards, clearances, memberships…"
              onChange={(e) =>
                setValues((v) => ({ ...v, additional_qualifications: e.target.value }))
              }
            />
          </label>
        </section>

        <section className="panel form-section profile-confirmation">
          <h3>Confirm your structured details.</h3>
          <p>Review the languages, credentials, work authorization, preferences and goals above. Confirm the populated sections so Meridian can use them as your assertions. This does not independently verify them.</p>
          {confirmationState.message && !dirty && (
            <div className={confirmationState.status === 'confirmed' ? 'alert' : 'alert error'} role={confirmationState.status === 'error' || confirmationState.status === 'conflict' ? 'alert' : 'status'}>
              {confirmationState.message}
            </div>
          )}
          <button className="button button-outline" type="submit" formAction={confirmAction} disabled={pending || disabled || confirming || dirty || !sharedVersion}>
            {confirming ? 'Confirming…' : 'I reviewed these sections — confirm for matching'}
          </button>
        </section>

        <button
          ref={saveButtonRef}
          className="button button-dark"
          type="submit"
          disabled={pending || disabled || state.kind === 'conflict'}
        >
          {pending ? 'Saving…' : dirty ? 'Save now' : 'Save sections'} <ArrowRight size={16} />
        </button>
      </div>

      <aside className="profile-aside">
        <div className="tip-icon">✳</div>
        <h3>Provenance, always visible.</h3>
        <p>
          Sections you save here are recorded as confirmed by you. The eligibility engine can use them as your assertions, but Meridian does not describe them as independently verified.
        </p>
        <p>
          Never record something you are unsure about: unknown facts stay unknown, and the engine will
          say so instead of guessing.
        </p>
        <div className="tip-divider" />
        <small>YOUR INFORMATION IS PRIVATE TO YOUR ACCOUNT.</small>
      </aside>
    </form>
  );
}

function LanguageEditor({
  languages,
  onChange,
}: {
  languages: ProfileLanguage[];
  onChange: (next: ProfileLanguage[]) => void;
}) {
  return (
    <div className="repeat-list">
      {languages.map((lang, idx) => (
        <div className="repeat-row" key={idx}>
          <input
            type="text"
            aria-label={`Language ${idx + 1}`}
            maxLength={80}
            value={lang.language}
            placeholder="Language"
            onChange={(e) =>
              onChange(languages.map((l, i) => (i === idx ? { ...l, language: e.target.value } : l)))
            }
          />
          <select
            aria-label={`${lang.language || 'Language'} level`}
            value={lang.level}
            onChange={(e) =>
              onChange(languages.map((l, i) => (i === idx ? { ...l, level: e.target.value } : l)))
            }
          >
            {CEFR_LEVELS.map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="icon-button danger"
            aria-label={`Remove ${lang.language}`}
            onClick={() => onChange(languages.filter((_, i) => i !== idx))}
          >
            <Trash2 size={15} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="button button-small button-ghost"
        onClick={() => onChange([...languages, { language: '', level: 'A1', verified: false }])}
      >
        <Plus size={14} /> Add language
      </button>
    </div>
  );
}

function CredentialEditor({
  licenses,
  onChange,
  title,
  namePlaceholder,
}: {
  licenses: ProfileLicense[];
  onChange: (next: ProfileLicense[]) => void;
  title: string;
  namePlaceholder: string;
}) {
  return (
    <div className="credential-editor">
      <h4>{title}</h4>
      <div className="repeat-list">
        {licenses.map((license, idx) => (
          <div className="repeat-row" key={idx}>
            <input
              type="text"
              aria-label={`${title} name ${idx + 1}`}
              maxLength={200}
              value={license.name}
              placeholder={namePlaceholder}
              onChange={(e) =>
                onChange(licenses.map((l, i) => (i === idx ? { ...l, name: e.target.value } : l)))
              }
            />
            <input
              type="date"
              aria-label={`${title} expiry ${idx + 1}`}
              value={license.expires_at ?? ''}
              onChange={(e) =>
                onChange(
                  licenses.map((l, i) =>
                    i === idx ? { ...l, expires_at: e.target.value || null } : l,
                  ),
                )
              }
            />
            <button
              type="button"
              className="icon-button danger"
              aria-label={`Remove ${license.name}`}
              onClick={() => onChange(licenses.filter((_, i) => i !== idx))}
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="button button-small button-ghost"
          onClick={() => onChange([...licenses, { name: '', expires_at: null, verified: false }])}
        >
          <Plus size={14} /> Add {title.toLowerCase().slice(0, -1)}
        </button>
      </div>
    </div>
  );
}
