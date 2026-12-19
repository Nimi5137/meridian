import { buildCandidateEvidence } from '@/lib/jobs/match';
import { profileFromRaw } from '@/lib/jobs/profile-model';
import { applyProfileFieldProvenance, confirmedProfileFacts } from '@/lib/profile/provenance';

type FieldSource = {
  field: string;
  review_state?: unknown;
  verification_level?: unknown;
};

type CareerEntry = {
  kind: string;
  title: string;
  organization: string | null;
  start_date: string | null;
  end_date: string | null;
  description: string | null;
  review_state?: unknown;
  verification_level?: unknown;
};

const MAX_SCORING_ENTRIES = 50;

/**
 * Build feed scoring inputs exclusively from candidate-confirmed evidence.
 * Missing provenance (including a failed source-table lookup) is deliberately
 * treated as unknown, never as implicit confirmation.
 */
export function buildFeedProfileEvidence(
  rawProfile: Record<string, unknown> | null,
  fieldSources: readonly FieldSource[],
  rawEntries: readonly CareerEntry[],
) {
  const confirmedProfileData = applyProfileFieldProvenance(rawProfile ?? {}, fieldSources);
  const confirmedProfile = profileFromRaw(confirmedProfileData);
  const scoringEntries = confirmedProfileFacts(rawEntries).slice(0, MAX_SCORING_ENTRIES);

  const candidateEvidence = buildCandidateEvidence({
    profile: {
      summary: confirmedProfile.summary,
      skills: confirmedProfile.skills,
    },
    careerEntries: scoringEntries,
  });

  const candidateProfile = profileFromRaw({
    ...confirmedProfileData,
    experience: scoringEntries.filter((entry) => entry.kind === 'experience').map((entry) => ({
      kind: 'experience' as const,
      title: entry.title,
      organization: entry.organization ?? '',
      start_date: entry.start_date,
      end_date: entry.end_date,
      description: entry.description ?? '',
      verified: true,
    })),
    education: scoringEntries.filter((entry) => entry.kind === 'education').map((entry) => ({
      kind: 'education' as const,
      title: entry.title,
      organization: entry.organization ?? '',
      start_date: entry.start_date,
      end_date: entry.end_date,
      description: entry.description ?? '',
      verified: true,
    })),
  });

  candidateProfile.certifications = [
    ...candidateProfile.certifications,
    ...scoringEntries.filter((entry) => entry.kind === 'certification').map((entry) => ({
      name: entry.title,
      expires_at: null,
      verified: true,
    })),
  ];

  candidateProfile.licenses = [
    ...candidateProfile.licenses,
    ...scoringEntries.filter((entry) => entry.kind === 'license').map((entry) => ({
      name: entry.title,
      expires_at: null,
      verified: true,
    })),
  ];

  return { candidateProfile, candidateEvidence, scoringEntries };
}
