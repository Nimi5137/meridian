'use client';

import { useActionState } from 'react';
import { Check, X } from 'lucide-react';
import { applyLanguageProposal, type ApplyLanguageProposalState } from '@/app/agent/profile-proposal-actions';
import type { LanguageProfileProposal } from '@/lib/agent/profile-proposals';

const initialState: ApplyLanguageProposalState = { status: 'idle', message: '' };

export function ProfileProposalCard({ proposal }: { proposal: LanguageProfileProposal }) {
  const [state, action, pending] = useActionState(applyLanguageProposal, initialState);

  return (
    <section className="agent-profile-proposal" aria-label="Suggested profile update">
      <div className="agent-profile-proposal-heading">PROFILE UPDATE PROPOSED</div>
      <strong>{proposal.language} — {proposal.level}</strong>
      {proposal.previousLevel ? (
        <p>Current saved level: {proposal.previousLevel}. Proposed new level: {proposal.level}.</p>
      ) : (
        <p>Add this language and proficiency level to your career profile.</p>
      )}
      <p className="agent-profile-proposal-note">{proposal.explanation}</p>
      {state.status === 'saved' ? (
        <p className="agent-profile-proposal-result" role="status"><Check size={15} /> {state.message}</p>
      ) : (
        <form action={action} className="agent-profile-proposal-actions">
          <input type="hidden" name="language" value={proposal.language} />
          <input type="hidden" name="level" value={proposal.level} />
          <button type="submit" className="button button-dark" disabled={pending}>
            <Check size={15} /> {pending ? 'Saving…' : 'Confirm and save'}
          </button>
          <span className="agent-profile-proposal-note">Nothing changes until you confirm.</span>
        </form>
      )}
      {state.status === 'error' && <p className="agent-profile-proposal-error" role="alert">{state.message}</p>}
    </section>
  );
}
