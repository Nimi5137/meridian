import { describe, expect, it } from 'vitest';
import { mapBrowserApplicationFields, type BrowserApplicationField } from '../src/lib/applications/browser-agent-mapping';

const baseFields: BrowserApplicationField[] = [
  { id: 'full', name: 'full_name', label: 'Full name', type: 'text', autocomplete: 'name', required: true, options: [] },
  { id: 'first', name: 'first_name', label: 'First name', type: 'text', autocomplete: 'given-name', required: true, options: [] },
  { id: 'last', name: 'last_name', label: 'Last name', type: 'text', autocomplete: 'family-name', required: true, options: [] },
  { id: 'email', name: 'email', label: 'Email address', type: 'email', autocomplete: 'email', required: true, options: [] },
  { id: 'salary', name: 'salary_expectation', label: 'Expected salary', type: 'text', autocomplete: '', required: true, options: [] },
  { id: 'visa', name: 'visa', label: 'Do you need sponsorship or a visa?', type: 'text', autocomplete: '', required: true, options: [] },
];

describe('browser application field mapper', () => {
  it('maps candidate-confirmed identity and verified email but skips sensitive or unavailable facts', () => {
    const suggestions = mapBrowserApplicationFields(baseFields, {
      profile: { full_name: 'Ada Lovelace', location: 'Budapest, Hungary' },
      email: 'ada@example.com',
      careerEntries: [],
    });
    expect(suggestions).toEqual([
      { fieldId: 'full', value: 'Ada Lovelace', source: 'Confirmed profile name' },
      { fieldId: 'first', value: 'Ada', source: 'Confirmed profile name' },
      { fieldId: 'last', value: 'Lovelace', source: 'Confirmed profile name' },
      { fieldId: 'email', value: 'ada@example.com', source: 'Verified account email' },
    ]);
  });

  it('uses only candidate-confirmed work and education entries', () => {
    const fields: BrowserApplicationField[] = [
      { id: 'exp', name: 'work_history', label: 'Professional experience', type: 'textarea', autocomplete: '', required: true, options: [] },
      { id: 'edu', name: 'education', label: 'Education history', type: 'textarea', autocomplete: '', required: false, options: [] },
    ];
    const suggestions = mapBrowserApplicationFields(fields, {
      profile: {},
      email: null,
      careerEntries: [
        { kind: 'experience', title: 'Engineer', organization: 'Example Co', start_date: '2021', end_date: '2024', description: 'Built software.' },
        { kind: 'education', title: 'BSc Computer Science', organization: 'Example University', start_date: '2017', end_date: '2020', description: '' },
      ],
    });
    expect(suggestions).toHaveLength(2);
    expect(suggestions[0].value).toContain('Engineer · Example Co');
    expect(suggestions[1].value).toContain('BSc Computer Science · Example University');
  });

  it('fills a select only when a candidate value exactly matches an available option', () => {
    const fields: BrowserApplicationField[] = [
      { id: 'location', name: 'location', label: 'Current location', type: 'select-one', autocomplete: '', required: true, options: [
        { value: 'Budapest', label: 'Budapest' },
        { value: 'Vienna', label: 'Vienna' },
      ] },
    ];
    const suggestions = mapBrowserApplicationFields(fields, {
      profile: { location: 'Budapest' },
      email: null,
      careerEntries: [],
    });
    expect(suggestions).toEqual([
      { fieldId: 'location', value: 'Budapest', source: 'Confirmed profile location' },
    ]);
  });
});
