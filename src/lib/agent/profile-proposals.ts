import type { ProfileLanguage } from '@/lib/jobs/profile-model';
import { cefrRank, normalizeCefrLevel } from '@/lib/jobs/profile-model';

export interface LanguageProfileProposal {
  kind: 'language';
  language: string;
  level: string;
  previousLevel?: string;
  explanation: string;
}

const LANGUAGE_NAMES = [
  'English', 'German', 'French', 'Spanish', 'Italian', 'Portuguese',
  'Dutch', 'Hungarian', 'Polish', 'Czech', 'Slovak', 'Romanian',
  'Swedish', 'Norwegian', 'Danish', 'Finnish', 'Greek', 'Turkish',
  'Ukrainian', 'Russian', 'Arabic', 'Chinese', 'Japanese', 'Korean',
];

/**
 * Conservative deterministic detector for explicit CEFR language updates.
 * It creates a review proposal only; it never writes to the profile.
 */
export function detectLanguageProfileProposal(
  message: string,
  currentLanguages: ProfileLanguage[],
): LanguageProfileProposal | null {
  if (!/\b(language|certificate|certification|proficiency|CEFR|level)\b/i.test(message)) {
    return null;
  }
  const levelMatch = message.match(/\b(A1|A2|B1|B2|C1|C2)\b/i);
  if (!levelMatch) return null;
  const level = normalizeCefrLevel(levelMatch[1]);
  if (!level) return null;
  const lower = message.toLowerCase();
  const language = LANGUAGE_NAMES.find((name) =>
    new RegExp('\\\\b' + name.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&') + '\\\\b', 'i').test(lower),
  );
  if (!language) return null;

  const existing = currentLanguages.find(
    (item) => item.language.trim().toLowerCase() === language.toLowerCase(),
  );
  if (existing && cefrRank(existing.level) !== null && cefrRank(existing.level)! >= cefrRank(level)!) {
    return null;
  }
  return {
    kind: 'language',
    language,
    level,
    previousLevel: existing?.level,
    explanation: existing
      ? 'This will update the level already recorded in your profile.'
      : 'This will add a language and CEFR level to your profile. It will not add an exam provider or certificate title.',
  };
}
