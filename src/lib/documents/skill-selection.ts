import type { EvidenceLink } from './application-document';

export interface DraftSkillSelection {
  name: string;
  evidence: EvidenceLink[];
}

/**
 * Keep the CV Skills section strictly tied to exact, candidate-confirmed
 * entries in the profile Skills field. Languages, licences and certifications
 * have dedicated CV sections and must not make an otherwise valid CV fail.
 */
export function selectConfirmedSkills(
  drafted: readonly DraftSkillSelection[],
  confirmedSkillNames: readonly string[],
): DraftSkillSelection[] {
  const confirmed = new Map<string, string>();
  for (const name of confirmedSkillNames) {
    const key = normalize(name);
    if (key && !confirmed.has(key)) confirmed.set(key, name.trim());
  }

  const seen = new Set<string>();
  const result: DraftSkillSelection[] = [];
  for (const skill of drafted) {
    const key = normalize(skill.name);
    const canonicalName = confirmed.get(key);
    if (!canonicalName || seen.has(key)) continue;

    const directlyAnchored = skill.evidence.some((item) =>
      item.source_ref === 'profile:skills' &&
      normalize(item.quote) === normalize(canonicalName),
    );
    if (!directlyAnchored) continue;

    seen.add(key);
    result.push({
      name: canonicalName,
      evidence: [{ source_ref: 'profile:skills', quote: canonicalName }],
    });
  }
  return result;
}

function normalize(value: string): string {
  return value.normalize('NFKC').replace(/\\s+/g, ' ').trim().toLocaleLowerCase();
}
