import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { normalizeExtractedDate, formatCareerDate } from '../src/lib/cv/date-precision';
import { normalizeExtractedCareerEntries, normalizeExtractedLocation } from '../src/lib/cv/extraction-normalization';
import type { CareerEntryProvider } from '../src/lib/cv/schemas';

const academicCv = readFileSync(new URL('./fixtures/cv-extraction/guelph-humber-sample.txt', import.meta.url), 'utf8');
const mixedDateCv = readFileSync(new URL('./fixtures/cv-extraction/month-year-and-year-only.txt', import.meta.url), 'utf8');
const membershipCv = readFileSync(new URL('./fixtures/cv-extraction/membership-presentation.txt', import.meta.url), 'utf8');

function providerEntry(
  overrides: Partial<CareerEntryProvider> & Pick<CareerEntryProvider, 'kind' | 'title' | 'evidence_excerpt'>,
): CareerEntryProvider {
  return {
    kind: overrides.kind,
    title: overrides.title,
    organization: overrides.organization ?? '',
    start_date: overrides.start_date ?? '',
    start_date_precision: overrides.start_date_precision ?? 'unknown',
    end_date: overrides.end_date ?? '',
    end_date_precision: overrides.end_date_precision ?? 'unknown',
    description: overrides.description ?? '',
    evidence_excerpt: overrides.evidence_excerpt,
  };
}

describe('CV profile location normalization', () => {
  it('keeps extracted profile location at city/region granularity', () => {
    expect(normalizeExtractedLocation('123 First St. Toronto, ON N0N 0N0')).toBe('Toronto, ON');
    expect(normalizeExtractedLocation('Toronto, ON N0N 0N0')).toBe('Toronto, ON');
    expect(normalizeExtractedLocation('123 Main Avenue, New York, NY 10001')).toBe('New York, NY');
    expect(normalizeExtractedLocation('Toronto, ON')).toBe('Toronto, ON');
  });
});

describe('CV date precision normalization', () => {
  it('downgrades a model-invented first-of-month day to month precision', () => {
    const result = normalizeExtractedDate(
      '2012-09-01',
      'day',
      'Research Assistant — September 2012-April 2013',
    );
    expect(result).toEqual({ value: '2012-09-01', precision: 'month' });
    expect(formatCareerDate(result.value, result.precision)).toMatch(/September 2012/i);
  });

  it('downgrades month/day sentinels to year precision when only a year is stated', () => {
    const result = normalizeExtractedDate('2017-01-01', 'day', 'Community Transit Survey — 2017');
    expect(result).toEqual({ value: '2017-01-01', precision: 'year' });
    expect(formatCareerDate(result.value, result.precision)).toBe('2017');
  });

  it('keeps an exact calendar day only when the quoted CV supports it', () => {
    const exact = normalizeExtractedDate('2014-05-09', 'day', 'Conference presentation at Queen’s University, May 9, 2014');
    const unsupported = normalizeExtractedDate('2014-05-09', 'day', 'Conference presentation at Queen’s University, May 2014');
    expect(exact).toEqual({ value: '2014-05-09', precision: 'day' });
    expect(unsupported).toEqual({ value: '2014-05-01', precision: 'month' });
  });

  it('preserves a month shared by two years in a repeated-award line', () => {
    const result = normalizeExtractedDate(
      '2013-09-01',
      'month',
      'Academic Merit Scholarship — September 2012, 2013',
    );
    expect(result).toEqual({ value: '2013-09-01', precision: 'month' });
  });

  it('labels legacy date sentinels as precision-unknown instead of showing the sentinel day', () => {
    expect(formatCareerDate('2012-09-01', 'unknown')).toBe('Date found; precision unknown');
    expect(formatCareerDate('', 'unknown')).toBe('');
  });

  it('records Present as a statement made when the CV was written, not today', () => {
    const result = normalizeExtractedDate(
      '',
      'present_at_document_date',
      'Canadian Psychological Association Student Affiliate — October 2011-Present',
      true,
    );
    expect(result).toEqual({ value: '', precision: 'present_at_document_date' });
    expect(formatCareerDate(result.value, result.precision)).toBe('Present (as stated on CV)');
  });

  it('does not trust a provider precision label without supporting evidence', () => {
    expect(
      normalizeExtractedDate('2020-06-15', 'day', 'Volunteer role — 2020'),
    ).toEqual({ value: '2020-01-01', precision: 'year' });
    expect(
      normalizeExtractedDate('2020-06-01', 'month', 'Volunteer role without a date'),
    ).toEqual({ value: '', precision: 'unknown' });
  });
});

describe('synthetic CV extraction quality fixtures', () => {
  it('recovers detailed bullet descriptions and source-supported month dates from the Guelph-Humber CV', () => {
    const excerpt = [
      'Research Assistant to Dr. Russell Walsh — September 2012-April 2013',
      'University of Guelph-Humber, Toronto, ON',
      '• Study on spirituality in youth and the correlation between different types of spirituality and its effect on mental health',
      '• Collected data by interviewing research participants, controlling for confounding variables by closely following interview guidelines set out by Dr. Walsh',
      '• Recorded all data obtained in interviews in Excel documents, ensuring accuracy and maintaining consistent formatting so data could be transferred to SPSS upon completion of data collection',
    ].join('\n');

    const result = normalizeExtractedCareerEntries([
      providerEntry({
        kind: 'work_experience',
        title: 'Research Assistant to Dr. Russell Walsh',
        organization: 'University of Guelph-Humber',
        start_date: '2012-09-01',
        start_date_precision: 'day',
        end_date: '2013-04-01',
        end_date_precision: 'day',
        description: 'Improved mental health outcomes by 50% and managed a team of ten.',
        evidence_excerpt: excerpt,
      }),
    ], academicCv);

    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].kind).toBe('experience');
    expect(result.entries[0].start_date_precision).toBe('month');
    expect(result.entries[0].end_date_precision).toBe('month');
    expect(result.entries[0].description).toContain('interviewing research participants');
    expect(result.entries[0].description).toContain('Excel documents');
    expect(result.entries[0].description).toContain('SPSS');
    expect(result.entries[0].description).not.toContain('50%');
    expect(result.entries[0].description).not.toContain('team of ten');
    expect(result.rejectedCount).toBe(0);
    expect(result.evidenceRejectedCount).toBe(0);
  });


  it('keeps an honours thesis as a project without using supervisor metadata as its description', () => {
    const excerpt = [
      '• Honours Thesis: Aboriginal Community Mental Health in James Bay: Factors That Contribute to Positive Mental Health Outcomes in a Cree community in northern Ontario',
      '• Honours Thesis Supervisor: Dr. David Danto, University of Guelph-Humber',
    ].join('\n');

    const result = normalizeExtractedCareerEntries([
      providerEntry({
        kind: 'education',
        title: 'Honours Thesis: Aboriginal Community Mental Health in James Bay',
        organization: 'University of Guelph-Humber',
        evidence_excerpt: excerpt,
      }),
    ], academicCv);

    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].kind).toBe('project');
    expect(result.entries[0].description).toBe('');
    expect(result.evidenceRejectedCount).toBe(0);
  });

  it('corrects conference presentations and professional memberships from section headings', () => {
    const presentationExcerpt = [
      'Inclusive Public Events: Practical Access Design',
      'Community Communications Forum, Ottawa — 18 October 2023',
    ].join('\n');
    const membershipExcerpt = 'Member, Canadian Public Relations Society — March 2021 to Present';

    const result = normalizeExtractedCareerEntries([
      providerEntry({
        kind: 'publication',
        title: 'Inclusive Public Events: Practical Access Design',
        organization: 'Community Communications Forum, Ottawa',
        start_date: '2023-10-18',
        start_date_precision: 'day',
        evidence_excerpt: presentationExcerpt,
      }),
      providerEntry({
        kind: 'experience',
        title: 'Member, Canadian Public Relations Society',
        organization: 'Canadian Public Relations Society',
        start_date: '2021-03-01',
        start_date_precision: 'month',
        end_date_precision: 'present_at_document_date',
        evidence_excerpt: membershipExcerpt,
      }),
    ], membershipCv);

    expect(result.entries.map((entry) => entry.kind)).toEqual(['presentation', 'membership']);
    expect(result.entries[0].start_date_precision).toBe('day');
    expect(result.entries[1].start_date_precision).toBe('month');
    expect(result.entries[1].end_date_precision).toBe('present_at_document_date');
    expect(result.evidenceRejectedCount).toBe(0);
  });

  it('retains year-only dates and does not fabricate a month for project history', () => {
    const excerpt = 'Community Transit Survey — 2017\n• Designed a student survey and summarized 120 responses for a campus planning group';
    const result = normalizeExtractedCareerEntries([
      providerEntry({
        kind: 'project',
        title: 'Community Transit Survey',
        start_date: '2017-01-01',
        start_date_precision: 'day',
        evidence_excerpt: excerpt,
      }),
    ], mixedDateCv);

    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].start_date).toBe('2017-01-01');
    expect(result.entries[0].start_date_precision).toBe('year');
    expect(result.entries[0].description).toContain('summarized 120 responses');
  });

  it('recovers every inline PDF bullet and ignores an unsupported model summary', () => {
    const excerpt = 'Research Assistant to Dr. Russell Walsh — September 2012-April 2013 University of Guelph-Humber, Toronto, ON • Study on spirituality in youth and the correlation between different types of spirituality and its effect on mental health • Collected data by interviewing research participants, controlling for confounding variables by closely following interview guidelines set out by Dr. Walsh • Recorded all data obtained in interviews in Excel documents, ensuring accuracy and maintaining consistent formatting so data could be transferred to SPSS upon completion of data collection';

    const result = normalizeExtractedCareerEntries([
      providerEntry({
        kind: 'work_experience',
        title: 'Research Assistant to Dr. Russell Walsh',
        organization: 'University of Guelph-Humber',
        start_date: '2012-09-01',
        start_date_precision: 'month',
        end_date: '2013-04-01',
        end_date_precision: 'month',
        description: 'Study on spirituality in youth and its Collected data by interviewing research participants.',
        evidence_excerpt: excerpt,
      }),
    ], academicCv);

    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].description).toContain('its effect on mental health');
    expect(result.entries[0].description).toContain('interview guidelines set out by Dr. Walsh');
    expect(result.entries[0].description).toContain('consistent formatting so data could be transferred to SPSS');
    expect(result.entries[0].description).not.toContain('its Collected');
  });

  it('does not retain an unsupported description when the source only names an award', () => {
    const result = normalizeExtractedCareerEntries([
      providerEntry({
        kind: 'award',
        title: 'Student Leadership Scholarship',
        organization: 'University of Guelph-Humber',
        start_date: '2013-09-01',
        start_date_precision: 'month',
        description: 'Awarded for leadership contributions within the university community.',
        evidence_excerpt: 'Student Leadership Scholarship, University of Guelph-Humber — September 2013',
      }),
    ], academicCv);

    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].description).toBe('');
  });

  it('keeps the placement role when PDF punctuation differs but the quoted words match', () => {
    const excerpt = 'Psycho Social Group Facilitator | January 2012 April 2012 | Peel Halton Dufferin Acquired Brain Injury, Mississauga, ON • Assisted in the facilitation of group sessions for clients with acquired brain injury';
    const result = normalizeExtractedCareerEntries([
      providerEntry({
        kind: 'work_experience',
        title: 'Psycho Social Group Facilitator',
        organization: 'Peel Halton Dufferin Acquired Brain Injury',
        start_date: '2012-01-01',
        start_date_precision: 'month',
        end_date: '2012-04-01',
        end_date_precision: 'month',
        description: 'Assisted in group sessions.',
        evidence_excerpt: excerpt,
      }),
    ], academicCv);

    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].kind).toBe('experience');
    expect(result.entries[0].description).toContain('Assisted in the facilitation of group sessions');
    expect(result.evidenceRejectedCount).toBe(0);
  });

  it('keeps repeated annual awards separate when the same title has different dates', () => {
    const line = [
      'Academic Merit Scholarship, University of Guelph-Humber — September 2012, 2013',
      '• Awarded two consecutive years for attaining a minimum GPA of 80%',
    ].join('\n');
    const result = normalizeExtractedCareerEntries([
      providerEntry({
        kind: 'award',
        title: 'Academic Merit Scholarship',
        organization: 'University of Guelph-Humber',
        start_date: '2012-09-01',
        start_date_precision: 'month',
        description: 'Awarded for attaining a minimum GPA of 80% in 2012.',
        evidence_excerpt: line,
      }),
      providerEntry({
        kind: 'award',
        title: 'Academic Merit Scholarship',
        organization: 'University of Guelph-Humber',
        start_date: '2013-09-01',
        start_date_precision: 'month',
        description: 'Awarded for attaining a minimum GPA of 80% in 2013.',
        evidence_excerpt: line,
      }),
    ], academicCv);

    expect(result.entries).toHaveLength(2);
    expect(result.entries.map((entry) => entry.start_date)).toEqual(['2012-09-01', '2013-09-01']);
    expect(result.entries.every((entry) => entry.start_date_precision === 'month')).toBe(true);
  });

  it('reports unsupported evidence and unnormalizable categories separately', () => {
    const result = normalizeExtractedCareerEntries([
      providerEntry({
        kind: 'work_experience',
        title: 'Invented Senior Director Role',
        organization: 'Imaginary Corp',
        start_date: '2022-01-01',
        start_date_precision: 'month',
        evidence_excerpt: 'Senior Director at Imaginary Corp from January 2022',
      }),
      providerEntry({
        kind: 'unknown_custom_category',
        title: 'Unknown item',
        evidence_excerpt: 'A real but uncategorized CV item',
      }),
    ], 'Candidate CV without those claims.');

    expect(result.entries).toEqual([]);
    expect(result.evidenceRejectedCount).toBe(1);
    expect(result.rejectedCount).toBe(1);
  });

  it('fixture source text includes the expected synthetic CV sections', () => {
    expect(academicCv).toContain('ACADEMIC AWARDS AND SCHOLARSHIPS');
    expect(academicCv).toContain('RESEARCH EXPERIENCE');
    expect(academicCv).toContain('ACADEMIC PAPERS PRESENTED');
    expect(mixedDateCv).toContain('Community Transit Survey — 2017');
    expect(membershipCv).toContain('PROFESSIONAL AFFILIATIONS');
  });
});
