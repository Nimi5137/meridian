'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { saveProfile } from '@/app/actions';
import { useProfileVersion } from '@/components/ProfileVersionContext';
import { confirmCoreProfileFields, type ConfirmProfileFieldsState } from './provenance-actions';
import {
  changedProfileFields,
  profileLabels,
  type ProfileValues,
  type ProfileFormState,
} from '@/lib/cv/profile-form';

type Source = {
  field: string;
  source: string;
  import_id: string | null;
  recorded_at: string;
  review_state?: string;
  verification_level?: string;
};

export function ProfileForm({
  initial,
  version,
  sources,
  disabled,
}: {
  initial: ProfileValues;
  version: string | null;
  sources: Source[];
  disabled: boolean;
}) {
  const { version: sharedVersion, setVersion: setSharedVersion } = useProfileVersion();
  const [values, setValues] = useState(initial);
  const [approvedVersion, setApprovedVersion] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const initialState: ProfileFormState = {
    kind: 'idle',
    message: '',
    version,
  };
  const [state, action, pending] = useActionState(saveProfile, initialState);
  const [confirmationState, confirmAction, confirming] = useActionState<ConfirmProfileFieldsState, FormData>(
    confirmCoreProfileFields,
    { status: 'idle', message: '' },
  );

  // Save after a short pause in typing. The same version-guarded server action
  // is used by the manual button, so autosave retains conflict protection.
  useEffect(() => {
    if (!dirty || disabled || pending || state.kind === 'conflict') return;

    const timer = window.setTimeout(() => {
      formRef.current?.requestSubmit();
    }, 850);

    return () => window.clearTimeout(timer);
  }, [dirty, disabled, pending, state.kind]);

  useEffect(() => {
    if ((state.kind === 'saved' || state.kind === 'conflict') && state.version) {
      setSharedVersion(state.version);
    }
  }, [state.kind, state.version, setSharedVersion]);

  const set = (field: keyof ProfileValues) => (
    event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    const next = event.target.value;
    setApprovedVersion(null);
    setValues((previous) => (
      previous[field] === next ? previous : { ...previous, [field]: next }
    ));
    setDirty(true);
  };

  const sourceFor = (field: keyof ProfileValues) => {
    const item = sources.find((source) => source.field === field);
    if (!item) return null;

    return (
      <span className="label-hint">
        {item.review_state === 'accepted' && item.verification_level === 'independently_verified'
          ? 'Independently verified'
          : item.review_state === 'accepted' && item.verification_level === 'user_confirmed'
            ? item.source === 'cv_import' ? 'CV suggestion reviewed and confirmed by you' : item.source === 'conversation_proposal' ? 'Career Agent suggestion confirmed by you' : 'Confirmed by you'
            : item.review_state === 'pending'
              ? 'Needs your review'
              : item.review_state === 'rejected'
                ? 'Rejected — not used as confirmed evidence'
                : 'Source not recorded; confirmation status unknown'}
        {item.source === 'cv_import' && item.import_id ? (
          <> · <a href={`/profile/import/${item.import_id}`}>View review ↗</a></>
        ) : null}
      </span>
    );
  };

  const differences =
    state.kind === 'conflict' && state.current
      ? changedProfileFields(values, state.current)
      : [];
  const overwrite =
    state.kind === 'conflict' &&
    approvedVersion === state.version &&
    approvedVersion !== null;

  const autosaveMessage = disabled
    ? 'Profile editing is unavailable while profile data is loading.'
    : pending
      ? 'Saving your changes…'
      : state.kind === 'conflict'
        ? 'Your profile changed elsewhere. Review the differences below before saving.'
        : state.kind === 'error'
          ? 'Autosave failed. Your edits are still here; use Save profile to retry.'
          : dirty
            ? 'Unsaved changes — saving automatically…'
            : state.kind === 'saved'
              ? 'All changes saved.'
              : 'Changes save automatically as you edit.';

  return (
    <form
      ref={formRef}
      action={action}
      className="profile-layout"
      onSubmit={() => setDirty(false)}
    >
      <input type="hidden" name="version" value={sharedVersion || ''} />

      <div className="profile-main">
        <div
          className={state.kind === 'error' ? 'profile-save-status error' : 'profile-save-status'}
          role="status"
          aria-live="polite"
        >
          <span className="profile-save-indicator" aria-hidden="true" />
          {autosaveMessage}
        </div>

        {state.message && state.kind !== 'idle' && (
          <div
            role={state.kind === 'error' ? 'alert' : 'status'}
            className={state.kind === 'saved' ? 'alert' : 'alert error'}
          >
            {state.message}
          </div>
        )}

        {state.kind === 'conflict' && state.current && (
          <div className="panel form-section profile-conflict">
            <h3>Compare your edits with the saved profile.</h3>
            <p>
              Your text remains in the form below. Another edit changed the saved profile.
              Review the differences before choosing to replace the saved fields with your form values.
            </p>
            {differences.length ? (
              differences.map((field) => (
                <div className="conflict-row" key={field}>
                  <strong>{profileLabels[field]}</strong>
                  <div className="review-comparison">
                    <div>
                      <span className="overline">CURRENT SAVED VALUE</span>
                      <p>{state.current?.[field] || 'Not provided'}</p>
                    </div>
                    <div>
                      <span className="overline">YOUR FORM VALUE</span>
                      <p>{values[field] || 'Not provided'}</p>
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <p>Your form values currently match the saved profile.</p>
            )}
            <label className="check-label">
              <input
                type="checkbox"
                name="overwrite"
                value="yes"
                checked={overwrite}
                onChange={(event) => setApprovedVersion(event.target.checked ? state.version : null)}
              />
              I reviewed the differences and want to replace the current profile with all values in this form.
            </label>
            <p className="disclaimer">
              A further change before you save will be detected again. You can also copy your text and reload instead.
            </p>
          </div>
        )}

        <section className="panel form-section">
          <div className="section-title">
            <div>
              <div className="overline">01 / THE ESSENTIALS</div>
              <h3>Introduce yourself</h3>
              <p>The details that make your profile yours.</p>
            </div>
            <span>✳</span>
          </div>

          <div className="form-grid">
            <label>
              Full name
              {sourceFor('full_name')}
              <input
                name="full_name"
                maxLength={120}
                value={values.full_name}
                onChange={set('full_name')}
                placeholder="Your name"
              />
            </label>
            <label>
              Professional headline
              {sourceFor('headline')}
              <input
                name="headline"
                maxLength={200}
                value={values.headline}
                onChange={set('headline')}
                placeholder="e.g. Product designer & problem solver"
              />
            </label>
            <label>
              Location
              {sourceFor('location')}
              <input
                name="location"
                maxLength={200}
                value={values.location}
                onChange={set('location')}
                placeholder="City, country or region"
              />
            </label>
          </div>

          <label>
            About you
            <span className="label-hint">Your background, interests, or what you’re exploring.</span>
            {sourceFor('summary')}
            <textarea
              name="summary"
              rows={6}
              maxLength={6000}
              value={values.summary}
              onChange={set('summary')}
              placeholder="Tell your story in your own words..."
            />
          </label>
        </section>

        <section className="panel form-section">
          <div className="section-title">
            <div>
              <div className="overline">02 / LOOKING AHEAD</div>
              <h3>What matters to you</h3>
              <p>There’s no one right path. Define what you’re looking for.</p>
            </div>
            <span>↗</span>
          </div>

          <label>
            Skills and strengths
            <span className="label-hint">Separate skills with commas.</span>
            {sourceFor('skills')}
            <textarea
              name="skills"
              rows={3}
              maxLength={3000}
              value={values.skills}
              onChange={set('skills')}
              placeholder="Research, communication, Python..."
            />
          </label>
          <label>
            Roles you’re interested in
            {sourceFor('desired_roles')}
            <textarea
              name="desired_roles"
              rows={3}
              maxLength={2000}
              value={values.desired_roles}
              onChange={set('desired_roles')}
              placeholder="What would you like to do next?"
            />
          </label>
          <label>
            Work preferences
            {sourceFor('work_preferences')}
            <textarea
              name="work_preferences"
              rows={3}
              maxLength={2000}
              value={values.work_preferences}
              onChange={set('work_preferences')}
              placeholder="Locations, remote preferences, working style..."
            />
          </label>
        </section>

        <section className="panel form-section profile-confirmation">
          <h3>Confirm the details Meridian can use.</h3>
          <p>Some older profile values may not have a recorded confirmation. Review the fields above, then confirm the populated details so matching and the Career Agent can rely on them as your own assertions. This does not independently verify them.</p>
          {confirmationState.message && (
            <div className={confirmationState.status === 'confirmed' ? 'alert' : 'alert error'} role={confirmationState.status === 'error' || confirmationState.status === 'conflict' ? 'alert' : 'status'}>
              {confirmationState.message}
            </div>
          )}
          <button
            className="button button-outline"
            type="submit"
            formAction={confirmAction}
            disabled={disabled || pending || confirming || dirty || !sharedVersion}
          >
            {confirming ? 'Confirming…' : 'I reviewed these details — confirm for matching'}
          </button>
        </section>

        <button
          className="button button-dark"
          type="submit"
          disabled={disabled || pending || (state.kind === 'conflict' && !overwrite)}
        >
          {pending ? 'Saving…' : state.kind === 'conflict' ? 'Save reviewed values' : 'Save now'}
          <ArrowRight size={16} />
        </button>
      </div>

      <aside className="profile-aside">
        <div className="tip-icon">✳</div>
        <h3>A profile that grows with you.</h3>
        <p>You don’t need to have it all figured out. Add what you know today and come back whenever you’re ready.</p>
        <p>Source labels record how a field was last changed, not independent verification of its contents.</p>
        <div className="tip-divider" />
        <small>YOUR INFORMATION IS PRIVATE TO YOUR ACCOUNT.</small>
      </aside>
    </form>
  );
}
