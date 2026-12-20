import { z } from 'zod';

export const careerKinds = [
  'experience',
  'education',
  'project',
  'certification',
  'volunteering',
  'award',
  'publication',
  'presentation',
  'membership',
] as const;

const date = z.union([z.literal(''), z.iso.date()]);
const startPrecision = z.enum(['unknown', 'day', 'month', 'year']);
const endPrecision = z.enum(['unknown', 'day', 'month', 'year', 'present_at_document_date']);

function precisionMatchesDate(value: string, precision: string, allowPresent = false): boolean {
  if (!value) {
    return precision === 'unknown' || (allowPresent && precision === 'present_at_document_date');
  }
  if (precision === 'unknown') return z.iso.date().safeParse(value).success;
  if (precision === 'day') return z.iso.date().safeParse(value).success;
  if (precision === 'month') return /^\d{4}-\d{2}-01$/.test(value);
  if (precision === 'year') return /^\d{4}-01-01$/.test(value);
  return false;
}

export const careerEntrySchema = z
  .object({
    kind: z.enum(careerKinds),
    title: z.string().trim().min(1).max(200),
    organization: z.string().trim().max(200),
    start_date: date,
    start_date_precision: startPrecision,
    end_date: date,
    end_date_precision: endPrecision,
    description: z.string().trim().max(6000),
  })
  .superRefine((entry, context) => {
    if (!precisionMatchesDate(entry.start_date, entry.start_date_precision)) {
      context.addIssue({ code: 'custom', path: ['start_date_precision'], message: 'Choose a precision that matches the start date.' });
    }
    if (!precisionMatchesDate(entry.end_date, entry.end_date_precision, true)) {
      context.addIssue({ code: 'custom', path: ['end_date_precision'], message: 'Choose a precision that matches the end date.' });
    }
    if (entry.start_date && entry.end_date && entry.end_date < entry.start_date) {
      context.addIssue({ code: 'custom', path: ['end_date'], message: 'End date must not precede start date.' });
    }
    if (['award', 'publication', 'presentation'].includes(entry.kind) && entry.end_date) {
      context.addIssue({ code: 'custom', path: ['end_date'], message: 'This category uses a single date, not a date range.' });
    }
  });

export type CareerEntryFormState = { kind: 'idle' | 'error' | 'conflict'; message: string };

/** Accept PostgREST timestamps, including microseconds and explicit UTC offsets. */
export function careerEntryVersion(value: FormDataEntryValue | null): string | null {
  if (
    typeof value !== 'string' ||
    value.length > 80 ||
    !z.iso.datetime({ offset: true }).safeParse(value).success ||
    !Number.isFinite(Date.parse(value))
  ) return null;
  return value;
}
