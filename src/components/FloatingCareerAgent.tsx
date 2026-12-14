'use client';

import { useActionState, useState } from 'react';
import { MessageCircle, Send, Sparkles, X } from 'lucide-react';
import { askCareerAgent, type AgentState } from '@/app/agent/agent-actions';
import { ProfileProposalCard } from '@/components/ProfileProposalCard';
import { CAREER_AGENT_QUESTION_MAX_LENGTH } from '@/app/agent/agent-constants';

const initialState: AgentState = {
  turns: [],
  message: '',
  aiConfigured: true,
};

export function FloatingCareerAgent() {
  const [open, setOpen] = useState(false);
  const [questionLength, setQuestionLength] = useState(0);
  const [state, formAction, pending] = useActionState<AgentState, FormData>(
    askCareerAgent,
    initialState,
  );

  return (
    <div className="floating-agent">
      {open && (
        <section className="floating-agent-panel" role="dialog" aria-label="Ask Meridian">
          <header className="floating-agent-header">
            <div>
              <span className="floating-agent-title"><Sparkles size={15} /> Ask Meridian</span>
              <small>Your Career Agent</small>
            </div>
            <button type="button" className="floating-agent-close" onClick={() => setOpen(false)} aria-label="Close Ask Meridian">
              <X size={18} />
            </button>
          </header>
          <div className="floating-agent-messages" aria-live="polite">
            {state.turns.length === 0 ? (
              <div className="floating-agent-welcome">
                <span><MessageCircle size={18} /></span>
                <strong>What would you like to work through?</strong>
                <p>Ask about your career profile, an opportunity, or what to do next.</p>
              </div>
            ) : (
              state.turns.slice(-8).map((turn, index) => (
                <div className={'floating-agent-turn ' + turn.role} key={turn.role + '-' + index}>
                  <p>{turn.text}</p>
                  {turn.profileProposal && <ProfileProposalCard proposal={turn.profileProposal} />}
                  {turn.grounding && turn.grounding.length > 0 && (
                    <small className="floating-agent-grounding">
                      Context checked: {turn.grounding.join(' ')}
                    </small>
                  )}
                </div>
              ))
            )}
            {pending && <div className="floating-agent-thinking">Meridian is thinking…</div>}
          </div>
          {state.message && <div className="floating-agent-error" role="alert">{state.message}</div>}
          <form action={formAction} className="floating-agent-form" onSubmit={() => setQuestionLength(0)}>
            <label className="sr-only" htmlFor="floating-agent-question">Your question</label>
            <textarea id="floating-agent-question" name="question" rows={3} maxLength={CAREER_AGENT_QUESTION_MAX_LENGTH} onChange={(event) => setQuestionLength(event.currentTarget.value.length)} placeholder="Ask Meridian anything…" required />
            <button type="submit" disabled={pending} aria-label="Send message"><Send size={16} /></button>
          </form>
          <div className="floating-agent-compose-meta">
            <span className="floating-agent-disclaimer">AI advice is a starting point. Review important details before acting.</span>
            <span className="floating-agent-character-count" aria-live="polite">{questionLength.toLocaleString()} / {CAREER_AGENT_QUESTION_MAX_LENGTH.toLocaleString()}</span>
          </div>
        </section>
      )}
      <button type="button" className="floating-agent-trigger" onClick={() => setOpen(value => !value)} aria-expanded={open} aria-label={open ? 'Close Ask Meridian' : 'Open Ask Meridian'}>
        {open ? <X size={18} /> : <Sparkles size={18} />}
        <span>{open ? 'Close' : 'Ask Meridian'}</span>
      </button>
    </div>
  );
}
