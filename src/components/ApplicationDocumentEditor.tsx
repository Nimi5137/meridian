'use client';

import { useState } from 'react';
import { saveStructuredDocumentVersion } from '@/app/actions';
import type { ApplicationDocument, CvApplicationDocument, CoverLetterApplicationDocument } from '@/lib/documents/application-document';
import { normalizeCvSectionOrder, type CvSectionId } from '@/lib/documents/document-quality';

type Candidate = ApplicationDocument['candidate'];
type CareerEntry = CvApplicationDocument['experience'][number];

function Field({
  label,
  value,
  onChange,
  multiline = false,
  rows = 3,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  rows?: number;
}) {
  return (
    <label className="document-editor-field">
      <span>{label}</span>
      {multiline
        ? <textarea value={value} rows={rows} onChange={(event) => onChange(event.target.value)} />
        : <input value={value} onChange={(event) => onChange(event.target.value)} />}
    </label>
  );
}

function lines(value: string) {
  return value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
}

function CandidateEditor({
  candidate,
  onChange,
}: {
  candidate: Candidate;
  onChange: (candidate: Candidate) => void;
}) {
  const update = (field: keyof Candidate, value: string) => onChange({ ...candidate, [field]: value });
  return (
    <fieldset className="document-editor-group">
      <legend>Personal details</legend>
      <div className="document-editor-fields">
        <Field label="Full name" value={candidate.name} onChange={(value) => update('name', value)} />
        <Field label="Professional headline" value={candidate.headline} onChange={(value) => update('headline', value)} />
        <Field label="Email" value={candidate.email} onChange={(value) => update('email', value)} />
        <Field label="Phone" value={candidate.phone} onChange={(value) => update('phone', value)} />
        <Field label="Location" value={candidate.location} onChange={(value) => update('location', value)} />
        <Field label="LinkedIn URL" value={candidate.linkedin} onChange={(value) => update('linkedin', value)} />
        <Field label="Website / portfolio" value={candidate.website} onChange={(value) => update('website', value)} />
      </div>
    </fieldset>
  );
}

function CareerEntriesEditor({
  title,
  entries,
  onChange,
}: {
  title: string;
  entries: CareerEntry[];
  onChange: (entries: CareerEntry[]) => void;
}) {
  const updateEntry = (index: number, patch: Partial<CareerEntry>) => {
    onChange(entries.map((entry, current) => current === index ? { ...entry, ...patch } : entry));
  };
  return (
    <fieldset className="document-editor-group">
      <legend>{title}</legend>
      {entries.map((entry, index) => (
        <div className="document-editor-entry" key={entry.source_ref + '-' + index}>
          <div className="document-editor-entry-top">
            <strong>{title} {index + 1}</strong>
            <button type="button" className="document-editor-remove" onClick={() => onChange(entries.filter((_, current) => current !== index))}>Remove</button>
          </div>
          <div className="document-editor-fields">
            <Field label="Title / qualification" value={entry.title} onChange={(value) => updateEntry(index, { title: value })} />
            <Field label="Organization / institution" value={entry.organization} onChange={(value) => updateEntry(index, { organization: value })} />
            <Field label="Start date" value={entry.start_date} onChange={(value) => updateEntry(index, { start_date: value })} />
            <Field label="End date" value={entry.end_date} onChange={(value) => updateEntry(index, { end_date: value })} />
          </div>
          <Field
            label="Description or achievement bullets (one per line)"
            value={entry.bullets.map((bullet) => bullet.text).join('\n')}
            multiline
            rows={4}
            onChange={(value) => updateEntry(index, { bullets: lines(value).map((text) => ({ text, evidence: [] })) })}
          />
        </div>
      ))}
      <button
        type="button"
        className="button button-outline document-editor-add"
        onClick={() => onChange([...entries, {
          source_ref: 'manual-entry-' + (entries.length + 1),
          title: '',
          organization: '',
          start_date: '',
          end_date: '',
          bullets: [],
        }])}
      >
        Add {title.toLowerCase()}
      </button>
    </fieldset>
  );
}

function CvEditor({
  document,
  update,
}: {
  document: CvApplicationDocument;
  update: (next: CvApplicationDocument) => void;
}) {
  const setTextList = (field: 'skills' | 'licenses' | 'certifications', value: string) => {
    update({
      ...document,
      [field]: lines(value).map((text) => ({ text, evidence: [] })),
    });
  };
  return (
    <>
      <CandidateEditor candidate={document.candidate} onChange={(candidate) => update({ ...document, candidate })} />
      <fieldset className="document-editor-group">
        <legend>Photo</legend>
        {document.candidate.photo_path
          ? <label className="check-label">
              <input
                type="checkbox"
                checked={document.candidate.include_photo}
                onChange={(event) => update({
                  ...document,
                  candidate: { ...document.candidate, include_photo: event.target.checked },
                })}
              />
              Include my profile photo in this CV
            </label>
          : <p className="label-hint">No profile photo is saved. Upload one in your <a href="/profile">Career Profile</a> to use it in future CVs.</p>}
        <p className="label-hint">This choice affects this CV only. Your photo is not included in cover letters or job matching.</p>
      </fieldset>
      <fieldset className="document-editor-group">
        <legend>CV focus</legend>
        <div className="document-editor-fields">
          <Field label="Target role" value={document.target_role} onChange={(target_role) => update({ ...document, target_role })} />
          <Field label="Target company" value={document.company} onChange={(company) => update({ ...document, company })} />
        </div>
        <Field
          label="Professional summary"
          value={document.summary?.text ?? ''}
          multiline
          rows={5}
          onChange={(text) => update({ ...document, summary: text.trim() ? { text, evidence: [] } : null })}
        />
      </fieldset>
      <fieldset className="document-editor-group">
        <legend>Section order</legend>
        <p className="label-hint">Move the strongest, most relevant section higher. Meridian can suggest an order, but you control the final layout.</p>
        <ol className="document-section-order">
          {normalizeCvSectionOrder(document.section_order).map((section, index, sections) => {
            const labels: Record<CvSectionId, string> = {
              experience: 'Professional experience',
              education: 'Education',
              projects: 'Projects',
              additional: 'Additional experience',
            };
            const move = (direction: -1 | 1) => {
              const target = index + direction;
              if (target < 0 || target >= sections.length) return;
              const reordered = [...sections];
              [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
              update({ ...document, section_order: reordered });
            };
            return (
              <li key={section}>
                <span>{index + 1}. {labels[section]}</span>
                <span className="document-section-order-actions">
                  <button type="button" className="document-editor-remove" disabled={index === 0} onClick={() => move(-1)}>Move up</button>
                  <button type="button" className="document-editor-remove" disabled={index === sections.length - 1} onClick={() => move(1)}>Move down</button>
                </span>
              </li>
            );
          })}
        </ol>
      </fieldset>
      <fieldset className="document-editor-group">
        <legend>Skills and qualifications</legend>
        <Field label="Skills (one per line)" value={document.skills.map((item) => item.text).join('\n')} multiline rows={5} onChange={(value) => setTextList('skills', value)} />
        <Field label="Languages (one per line; use Language | level)" value={document.languages.map((item) => item.level ? item.name + ' | ' + item.level : item.name).join('\n')} multiline rows={3} onChange={(value) => update({ ...document, languages: lines(value).map((line) => { const [name, level = ''] = line.split('|'); return { name: name.trim(), level: level.trim() }; }) })} />
        <Field label="Licenses (one per line)" value={document.licenses.map((item) => item.text).join('\n')} multiline rows={3} onChange={(value) => setTextList('licenses', value)} />
        <Field label="Certifications (one per line)" value={document.certifications.map((item) => item.text).join('\n')} multiline rows={3} onChange={(value) => setTextList('certifications', value)} />
      </fieldset>
      <CareerEntriesEditor title="Experience" entries={document.experience} onChange={(experience) => update({ ...document, experience })} />
      <CareerEntriesEditor title="Education" entries={document.education} onChange={(education) => update({ ...document, education })} />
      <CareerEntriesEditor title="Projects" entries={document.projects} onChange={(projects) => update({ ...document, projects })} />
      <CareerEntriesEditor title="Additional experience" entries={document.additional} onChange={(additional) => update({ ...document, additional })} />
    </>
  );
}

function CoverLetterEditor({
  document,
  update,
}: {
  document: CoverLetterApplicationDocument;
  update: (next: CoverLetterApplicationDocument) => void;
}) {
  return (
    <>
      <CandidateEditor candidate={document.candidate} onChange={(candidate) => update({ ...document, candidate })} />
      <fieldset className="document-editor-group">
        <legend>Letter details</legend>
        <div className="document-editor-fields">
          <Field label="Target role" value={document.target_role} onChange={(target_role) => update({ ...document, target_role })} />
          <Field label="Company" value={document.company} onChange={(company) => update({ ...document, company })} />
          <Field label="Date" value={document.date} onChange={(date) => update({ ...document, date })} />
          <Field label="Recipient" value={document.recipient} onChange={(recipient) => update({ ...document, recipient })} />
        </div>
      </fieldset>
      <fieldset className="document-editor-group">
        <legend>Letter content</legend>
        {document.paragraphs.map((paragraph, index) => (
          <div className="document-editor-entry" key={index}>
            <div className="document-editor-entry-top">
              <strong>Paragraph {index + 1}</strong>
              {document.paragraphs.length > 3 && <button type="button" className="document-editor-remove" onClick={() => update({ ...document, paragraphs: document.paragraphs.filter((_, current) => current !== index) })}>Remove</button>}
            </div>
            <Field label="Paragraph text" value={paragraph.text} multiline rows={5} onChange={(text) => update({ ...document, paragraphs: document.paragraphs.map((item, current) => current === index ? { text, evidence: [] } : item) })} />
          </div>
        ))}
        {document.paragraphs.length < 4 && <button type="button" className="button button-outline document-editor-add" onClick={() => update({ ...document, paragraphs: [...document.paragraphs, { text: '', evidence: [] }] })}>Add paragraph</button>}
        <Field label="Sign-off" value={document.sign_off} onChange={(sign_off) => update({ ...document, sign_off })} />
      </fieldset>
    </>
  );
}

export function ApplicationDocumentEditor({
  applicationId,
  sourceDocumentId,
  initialDocument,
}: {
  applicationId: string;
  sourceDocumentId: string;
  initialDocument: ApplicationDocument;
}) {
  const [document, setDocument] = useState<ApplicationDocument>(initialDocument);
  const [factsConfirmed, setFactsConfirmed] = useState(false);
  return (
    <details className="document-edit-details structured-document-editor">
      <summary>Customize document</summary>
      <p className="label-hint">Edit the actual document sections below. Saving creates a new version and keeps the previous version in your history.</p>
      <form action={saveStructuredDocumentVersion} className="document-editor">
        <input type="hidden" name="application_id" value={applicationId} />
        <input type="hidden" name="source_document_id" value={sourceDocumentId} />
        <input type="hidden" name="kind" value={document.kind} />
        <input type="hidden" name="structured_content" value={JSON.stringify(document)} readOnly />
        {document.kind === 'cv'
          ? <CvEditor document={document} update={setDocument} />
          : <CoverLetterEditor document={document} update={setDocument} />}
        <div className="document-editor-attestation">
          <p>Saving a customized version removes the original AI evidence links. This version will be marked as manually edited and user-attested, not independently verified. You can always return to the original generated version in version history.</p>
          <label className="check-label">
            <input type="checkbox" checked={factsConfirmed} onChange={(event) => setFactsConfirmed(event.target.checked)} name="facts_confirmed" value="yes" required />
            I confirm that every factual statement in this edited document is accurate and reflects my own experience.
          </label>
        </div>
        <button className="button button-outline" disabled={!factsConfirmed}>Save customized version</button>
      </form>
    </details>
  );
}
