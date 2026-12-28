/**
 * Provider-independent mapping from employer form descriptors to confirmed
 * candidate profile facts. This module is deterministic: external form labels
 * are untrusted input and are never sent to an AI model.
 */
export interface BrowserApplicationField {
  id: string;
  name: string;
  label: string;
  type: string;
  autocomplete: string;
  required: boolean;
  options: Array<{ value: string; label: string }>;
}

export interface BrowserCandidateContext {
  profile: Record<string, unknown>;
  email: string | null;
  careerEntries: Array<{
    kind: string;
    title: string;
    organization?: string | null;
    start_date?: string | null;
    end_date?: string | null;
    description?: string | null;
  }>;
}

export interface BrowserFieldSuggestion {
  fieldId: string;
  value: string;
  source: string;
}

function clean(value: unknown, max = 2500): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function normalize(value: string): string {
  return value.toLocaleLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function valuesFromSection(value: unknown): string[] {
  if (typeof value === 'string') {
    return value.split(/[,;\n|•]+/).map((part) => part.trim()).filter(Boolean).slice(0, 40);
  }
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    if (typeof entry === 'string') return entry.trim();
    if (entry && typeof entry === 'object') {
      const row = entry as Record<string, unknown>;
      return clean(row.name ?? row.language ?? row.title ?? row.label ?? row.value, 180);
    }
    return '';
  }).filter(Boolean).slice(0, 40);
}

function formatCareerEntry(entry: BrowserCandidateContext['careerEntries'][number]): string {
  const role = clean(entry.title, 180);
  const organization = clean(entry.organization, 180);
  const dates = [clean(entry.start_date, 40), clean(entry.end_date, 40)].filter(Boolean).join(' – ');
  const description = clean(entry.description, 650);
  return [role, organization, dates, description].filter(Boolean).join(' · ');
}

function matchSelectOption(value: string, options: BrowserApplicationField['options']): string | null {
  const candidate = normalize(value);
  if (!candidate) return null;
  for (const option of options) {
    if (normalize(option.value) === candidate || normalize(option.label) === candidate) return option.value;
  }
  return null;
}

function resolveValue(
  field: BrowserApplicationField,
  candidate: BrowserCandidateContext,
): { value: string; source: string } | null {
  const profile = candidate.profile;
  const haystack = normalize([field.label, field.name, field.autocomplete].join(' '));
  const compactHaystack = haystack.replace(/\s+/g, '');

  // Never infer or auto-complete sensitive, regulated, or high-impact answers.
  if (/(salary|pay|compensation|expected wage|work authori[sz]|right to work|visa|sponsor|sponsorship|date of birth|birth date|\bdob\b|gender|sex|ethnic|race|disab|veteran|military|criminal|background check|nationality|passport|social security|tax id|citizenship|security clearance)/i.test(haystack)) {
    return null;
  }

  let value = '';
  let source = '';
  const fullName = clean(profile.full_name, 180);
  const nameParts = fullName.split(/\s+/).filter(Boolean);
  const firstName = nameParts[0] ?? '';
  const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : '';

  if (field.autocomplete === 'email' || field.type === 'email' || /\bemail\b/.test(haystack)) {
    value = clean(candidate.email, 320);
    source = 'Verified account email';
  } else if (field.autocomplete === 'given-name' || /\b(first name|given name|forename)\b/.test(haystack) || compactHaystack.includes('firstname')) {
    value = firstName;
    source = 'Confirmed profile name';
  } else if (field.autocomplete === 'family-name' || /\b(last name|family name|surname)\b/.test(haystack) || compactHaystack.includes('lastname')) {
    value = lastName;
    source = 'Confirmed profile name';
  } else if (field.autocomplete === 'name' || /\b(full name|applicant name|your name)\b/.test(haystack) || compactHaystack.includes('fullname')) {
    value = fullName;
    source = 'Confirmed profile name';
  } else if (/\b(city|town|current location|location)\b/.test(haystack) || field.autocomplete === 'address-level2') {
    value = clean(profile.location, 180);
    source = 'Confirmed profile location';
  } else if (/\b(headline|professional title|current role|current job title)\b/.test(haystack)) {
    value = clean(profile.headline, 240);
    source = 'Confirmed profile headline';
  } else if (/\b(skills|technical skills|key skills)\b/.test(haystack)) {
    value = valuesFromSection(profile.skills).join(', ');
    source = 'Confirmed profile skills';
  } else if (/\b(languages|spoken languages)\b/.test(haystack)) {
    value = valuesFromSection(profile.languages).join(', ');
    source = 'Confirmed profile languages';
  } else if (/\b(certifications|certificates)\b/.test(haystack)) {
    value = valuesFromSection(profile.certifications).join(', ');
    source = 'Confirmed profile certifications';
  } else if (/\b(licenses|licences|professional licenses)\b/.test(haystack)) {
    value = valuesFromSection(profile.licenses).join(', ');
    source = 'Confirmed profile licenses';
  } else if (/\b(education|educational background|academic history)\b/.test(haystack)) {
    value = candidate.careerEntries.filter((entry) => entry.kind === 'education').map(formatCareerEntry).filter(Boolean).join('\n').slice(0, 2500);
    source = 'Candidate-confirmed education history';
  } else if (/\b(work experience|employment history|professional experience|career history)\b/.test(haystack)) {
    value = candidate.careerEntries.filter((entry) => entry.kind === 'experience').map(formatCareerEntry).filter(Boolean).join('\n').slice(0, 2500);
    source = 'Candidate-confirmed work history';
  } else if (/\b(about me|professional summary|profile summary|summary)\b/.test(haystack)) {
    value = clean(profile.summary, 1800);
    source = 'Confirmed profile summary';
  }

  value = clean(value, 2500);
  if (!value) return null;

  if (field.type === 'select-one' || field.options.length > 0) {
    const optionValue = matchSelectOption(value, field.options);
    if (!optionValue) return null;
    value = optionValue;
  } else if (!['text', 'email', 'tel', 'url', 'search', 'textarea'].includes(field.type)) {
    return null;
  }

  return { value, source };
}

export function mapBrowserApplicationFields(
  fields: BrowserApplicationField[],
  candidate: BrowserCandidateContext,
): BrowserFieldSuggestion[] {
  const suggestions: BrowserFieldSuggestion[] = [];
  for (const field of fields.slice(0, 100)) {
    if (!field.id || (!field.label && !field.name && !field.autocomplete)) continue;
    const resolved = resolveValue(field, candidate);
    if (!resolved) continue;
    suggestions.push({ fieldId: field.id, value: resolved.value, source: resolved.source });
  }
  return suggestions;
}
