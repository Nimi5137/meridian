'use client';

import { useActionState, useState } from 'react';
import { saveCareerEntry } from '../../entry-actions';
import { careerKinds, type CareerEntryFormState } from '@/lib/cv/career-entry';

type DateField = 'start_date' | 'end_date';
type PrecisionField = 'start_date_precision' | 'end_date_precision';
type Values = {
  kind: string;
  title: string;
  organization: string;
  start_date: string;
  start_date_precision: string;
  end_date: string;
  end_date_precision: string;
  description: string;
};

const initialState: CareerEntryFormState = { kind: 'idle', message: '' };

const precisionOptions = [
  { value: 'unknown', label: 'Not known' },
  { value: 'day', label: 'Exact day' },
  { value: 'month', label: 'Month and year' },
  { value: 'year', label: 'Year only' },
] as const;

export function CareerEntryForm({ id, version, initial }: { id: string; version: string; initial: Values }) {
  const [values, setValues] = useState(initial);
  const [state, action, pending] = useActionState(saveCareerEntry, initialState);
  const usesDateRange = !['award', 'publication', 'presentation'].includes(values.kind);
  const setText = (field: 'title' | 'organization' | 'description') =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setValues((previous) => ({ ...previous, [field]: event.target.value }));

  function dateControl(field: DateField, precisionField: PrecisionField, label: string, isEnd = false) {
    const precision = values[precisionField];
    const rawDate = values[field];
    const unknownStoredDate = precision === 'unknown' && !!rawDate;
    const isPresent = isEnd && precision === 'present_at_document_date';
    const inputType = precision === 'month' ? 'month' : precision === 'year' ? 'number' : 'date';
    const displayValue = precision === 'month'
      ? rawDate.slice(0, 7)
      : precision === 'year'
        ? rawDate.slice(0, 4)
        : rawDate;

    function changePrecision(nextPrecision: string) {
      setValues((previous) => {
        const previousPrecision = previous[precisionField];
        const previousDate = previous[field];
        let nextDate = previousDate;
        if (nextPrecision === 'unknown' || nextPrecision === 'present_at_document_date') {
          nextDate = '';
        } else if (nextPrecision === 'month') {
          nextDate = previousPrecision === 'day' && previousDate
            ? previousDate.slice(0, 7) + '-01'
            : '';
        } else if (nextPrecision === 'year') {
          nextDate = previousDate ? previousDate.slice(0, 4) + '-01-01' : '';
        } else if (nextPrecision === 'day' && previousPrecision !== 'day') {
          // A month/year sentinel is not an exact day. Ask the user to enter
          // an actual day instead of silently retaining the sentinel.
          nextDate = '';
        }
        return { ...previous, [precisionField]: nextPrecision, [field]: nextDate };
      });
    }

    function changeDate(nextValue: string) {
      setValues((previous) => {
        if (precision === 'month') {
          return { ...previous, [field]: nextValue ? nextValue + '-01' : '' };
        }
        if (precision === 'year') {
          return { ...previous, [field]: nextValue ? nextValue + '-01-01' : '' };
        }
        return {
          ...previous,
          [field]: nextValue,
          [precisionField]: nextValue ? 'day' : 'unknown',
        };
      });
    }

    return (
      <div className="date-precision-control">
        <label>
          {label} precision
          <select
            name={precisionField}
            value={precision}
            onChange={(event) => changePrecision(event.target.value)}
          >
            {precisionOptions.map((option) => (
              <option value={option.value} key={option.value}>{option.label}</option>
            ))}
            {isEnd && <option value="present_at_document_date">Present at time CV was written</option>}
          </select>
        </label>
        {isPresent ? (
          <>
            <input type="hidden" name={field} value="" />
            <p className="field-note">The CV listed this as present at the time it was written. It is not assumed to be ongoing today.</p>
          </>
        ) : unknownStoredDate ? (
          <>
            <input type="hidden" name={field} value={rawDate} />
            <p className="field-note">A date is stored, but its original precision is unknown. Check the original document before changing it.</p>
          </>
        ) : (
          <label>
            {label}
            <input
              type={inputType}
              name={field}
              min={precision === 'year' ? 1900 : undefined}
              max={precision === 'year' ? 2200 : undefined}
              value={displayValue}
              onChange={(event) => changeDate(event.target.value)}
            />
          </label>
        )}
      </div>
    );
  }

  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      {id && <input type="hidden" name="version" value={version} />}
      {state.message && <div role="alert" className="alert error">{state.message}</div>}
      <label>
        Type
        <select
          name="kind"
          value={values.kind}
          onChange={(event) => setValues((previous) => ({
            ...previous,
            kind: event.target.value,
            start_date: '',
            start_date_precision: 'unknown',
            end_date: '',
            end_date_precision: 'unknown',
          }))}
        >
          {careerKinds.map((kind) => (
            <option value={kind} key={kind}>{kind[0].toUpperCase() + kind.slice(1)}</option>
          ))}
        </select>
      </label>
      <label>
        Title
        <input name="title" maxLength={200} required value={values.title} onChange={setText('title')} placeholder="Role, degree, project or achievement" />
      </label>
      <label>
        Organization
        <input name="organization" maxLength={200} value={values.organization} onChange={setText('organization')} placeholder="Company, school or organization (optional)" />
      </label>
      {usesDateRange ? (
        <div className="form-grid">
          {dateControl('start_date', 'start_date_precision', 'Start date')}
          {dateControl('end_date', 'end_date_precision', 'End date', true)}
        </div>
      ) : (
        dateControl('start_date', 'start_date_precision', values.kind === 'award'
          ? 'Date received'
          : values.kind === 'presentation'
            ? 'Presentation date'
            : 'Publication date')
      )}
      <label>
        Details
        <textarea name="description" maxLength={6000} rows={7} value={values.description} onChange={setText('description')} placeholder="Responsibilities, accomplishments, context or results" />
      </label>
      <button className="button button-dark" disabled={pending || state.kind === 'conflict'}>
        {pending ? 'Saving…' : 'Save entry'}
      </button>
    </form>
  );
}
