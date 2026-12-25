import Image from 'next/image';
import {
  applicationDocumentToBlocks,
  parseApplicationDocumentContent,
} from '@/lib/documents/application-document';
import { normalizeCvSectionOrder } from '@/lib/documents/document-quality';

export function ApplicationDocumentPreview({
  content,
  kind,
  compact = false,
  photoSrc = null,
}: {
  content: string;
  kind: 'cv' | 'cover_letter';
  compact?: boolean;
  photoSrc?: string | null;
}) {
  const document = parseApplicationDocumentContent(content);
  const blocks = applicationDocumentToBlocks(content);
  if (!document) {
    return (
      <article className={'document-paper legacy-document' + (compact ? ' compact' : '')} aria-label={kind === 'cv' ? 'CV preview' : 'Cover letter preview'}>
        {blocks.map((block, index) => block.type === 'spacer'
          ? <div className="document-space" key={index}/>
          : block.type === 'heading'
            ? <h2 key={index}>{block.text}</h2>
            : <p className={block.type === 'title' ? 'document-name' : 'document-legacy-line'} key={index}>{block.text}</p>)}
      </article>
    );
  }

  if (document.kind === 'cover_letter') {
    return (
      <article className={'document-paper cover-letter-paper' + (compact ? ' compact' : '')} aria-label="Cover letter preview">
        <header className="document-header">
          <h1>{document.candidate.name || 'Your name'}</h1>
          <div className="document-contact">
            {[document.candidate.email, document.candidate.phone, document.candidate.location, document.candidate.linkedin, document.candidate.website].filter(Boolean).join('  ·  ')}
          </div>
          <div className="document-rule"/>
        </header>
        <div className="letter-meta">{document.date}</div>
        <div className="letter-company"><strong>{document.company}</strong></div>
        <div className="letter-role">Application: {document.target_role}</div>
        <p className="letter-salutation">Dear {document.recipient},</p>
        <div className="letter-body">
          {document.paragraphs.map((paragraph, index) => <p key={index}>{paragraph.text}</p>)}
        </div>
        <div className="letter-signoff">{document.sign_off}</div>
        <div className="letter-name">{document.candidate.name || 'Your name'}</div>
      </article>
    );
  }

  const renderEntries = (heading: string, entries: typeof document.experience, className = '', key = heading) => entries.length ? (
    <section className={'document-section ' + className} key={key}>
      <h2>{heading}</h2>
      {entries.map((entry) => (
        <div className="document-entry" key={entry.source_ref}>
          <div className="document-entry-heading">
            <strong>{entry.title}</strong>
            <span>{entry.start_date}{entry.start_date && entry.end_date ? ' – ' : ''}{entry.end_date}</span>
          </div>
          {entry.organization && <div className="document-entry-org">{entry.organization}</div>}
          {entry.bullets.length > 0 && <ul>{entry.bullets.map((bullet, index) => <li key={index}>{bullet.text}</li>)}</ul>}
        </div>
      ))}
    </section>
  ) : null;

  return (
    <article className={'document-paper cv-paper' + (compact ? ' compact' : '')} aria-label="CV preview">
      <header className={'document-header' + (document.candidate.include_photo && photoSrc ? ' document-header-photo' : '')}>
        <div className="document-header-copy">
          <h1>{document.candidate.name || 'Your name'}</h1>
          <p className="document-headline">{document.candidate.headline || document.target_role}</p>
          <div className="document-contact">
            {[document.candidate.email, document.candidate.phone, document.candidate.location, document.candidate.linkedin, document.candidate.website].filter(Boolean).join('  ·  ')}
          </div>
          <div className="document-rule"/>
        </div>
        {document.candidate.include_photo && photoSrc
          ? <Image src={photoSrc} alt="Candidate profile photo" width={88} height={110} className="document-profile-photo" unoptimized />
          : null}
      </header>
      {document.summary && <section className="document-section"><h2>Professional Summary</h2><p>{document.summary.text}</p></section>}
      {document.skills.length > 0 && <section className="document-section"><h2>Core Skills</h2><p className="document-skills">{document.skills.map((skill) => skill.text).join('  ·  ')}</p></section>}
      {(() => {
        const sections = {
          experience: ['Professional Experience', document.experience] as const,
          education: ['Education', document.education] as const,
          projects: ['Projects', document.projects] as const,
          additional: ['Additional Experience', document.additional] as const,
        };
        return normalizeCvSectionOrder(document.section_order).map((section) => {
          const [heading, entries] = sections[section];
          return renderEntries(heading, entries, '', section);
        });
      })()}
      {document.languages.length > 0 && <section className="document-section"><h2>Languages</h2><p>{document.languages.map((item) => item.level ? item.name + ' — ' + item.level : item.name).join('  ·  ')}</p></section>}
      {document.licenses.length > 0 && <section className="document-section"><h2>Licenses</h2><ul>{document.licenses.map((item, index) => <li key={index}>{item.text}</li>)}</ul></section>}
      {document.certifications.length > 0 && <section className="document-section"><h2>Certifications</h2><ul>{document.certifications.map((item, index) => <li key={index}>{item.text}</li>)}</ul></section>}
    </article>
  );
}

export function DocumentEvidenceNotes({ content, manual = false }: { content: string; manual?: boolean }) {
  const document = parseApplicationDocumentContent(content);
  if (!document) return null;
  if (manual) return <section className="document-evidence-notes"><p>This version was manually edited and user-attested. Its statements have not been independently verified by Meridian.</p></section>;
  const represented = document.tailoring.represented_requirements;
  const review = document.tailoring.requirements_to_review;
  const assessments = document.tailoring.requirement_assessments;
  const assessmentLabels = {
    demonstrated: 'Demonstrated in confirmed experience or projects',
    listed: 'Explicitly listed in the confirmed profile',
    transferable: 'Related transferable evidence found',
    not_evidenced: 'Not evidenced in the current confirmed profile',
  } as const;
  if (!represented.length && !review.length && !assessments.length && document.tailoring.assessment_status === 'complete') return null;
  return (
    <section className="document-evidence-notes" aria-label="Role tailoring notes">
      {document.tailoring.assessment_status === 'unavailable'
        ? <div>
            <strong>Requirement assessment needs review</strong>
            <p>Meridian could not complete a reliable evidence map for every extracted job requirement. No requirement is marked as satisfied by this assessment. Review the job criteria manually.</p>
            {review.length > 0 && <ul>{review.map((item, index) => <li key={index}>{item}</li>)}</ul>}
          </div>
        : assessments.length > 0
          ? <div>
              <strong>How each job requirement maps to your confirmed evidence</strong>
              <ul>
                {assessments.map((item, index) => (
                  <li key={index}>
                    <strong>{assessmentLabels[item.status]}:</strong> {item.requirement}
                    {item.evidence.length > 0 && <span className="document-evidence-quote">Evidence: {item.evidence.map((link) => '“' + link.quote + '”').join(' · ')}</span>}
                  </li>
                ))}
              </ul>
              <p>“Transferable” means the profile contains related evidence, not proof of the exact requirement. “Not evidenced” means Meridian could not find supporting information; it is not a judgment about your ability.</p>
            </div>
          : <div>
              <strong>Evidence represented in this draft</strong>
              {represented.length ? <ul>{represented.map((item, index) => <li key={index}>{item}</li>)}</ul> : <p>No job requirements have been mapped to this draft.</p>}
              {review.length > 0 && <><strong>Requirements to review</strong><ul>{review.map((item, index) => <li key={index}>{item}</li>)}</ul></>}
            </div>}
      <p className="document-evidence-footnote">These notes are for your review and are not included in the exported document.</p>
    </section>
  );
}
