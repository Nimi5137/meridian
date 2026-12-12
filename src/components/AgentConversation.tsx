'use client';
import { useActionState, useEffect, useRef } from 'react';
import { Send, Sparkles } from 'lucide-react';
import { askCareerAgent, type AgentState, type AgentTurn } from '@/app/agent/agent-actions';
import { ProfileProposalCard } from '@/components/ProfileProposalCard';

function TurnView({ turn }: { turn: AgentTurn }) {
  return (
    <div className={`agent-turn ${turn.role}`}>
      <div className="agent-turn-bubble">
        <p>{turn.text}</p>
        {turn.profileProposal && <ProfileProposalCard proposal={turn.profileProposal} />}
        {turn.grounding && turn.grounding.length > 0 && (
          <div className="agent-grounding">
            <strong>Grounded in your data:</strong>
            <ul>
              {turn.grounding.map((g) => (
                <li key={g}>{g}</li>
              ))}
            </ul>
          </div>
        )}
        {turn.provider && (
          <div className="turn-meta">via {turn.provider} · {turn.model}</div>
        )}
      </div>
    </div>
  );
}

export function AgentConversation({ initial }: { initial: AgentState }) {
  const [state, form, pending] = useActionState<AgentState, FormData>(askCareerAgent, initial);
  const messagesRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const messages = messagesRef.current;
    if (!messages) return;
    messages.scrollTo({
      top: messages.scrollHeight,
      behavior: 'smooth',
    });
  }, [state.turns.length, pending]);

  return (
    <div className="agent-conversation-panel">
      <div className="agent-messages" ref={messagesRef} role="log" aria-label="Career Agent conversation" aria-live="polite">
        {state.turns.map((turn, i) => (
          <TurnView key={i} turn={turn} />
        ))}
      </div>
      {state.message && <div className="alert error">{state.message}</div>}
      <form className="agent-form" action={form}>
        <label htmlFor="agent-question">Ask the Career Agent</label>
        <div className="agent-input-row">
          <textarea
            id="agent-question"
            name="question"
            rows={2}
            maxLength={2000}
            placeholder="e.g. Which opportunity should I prioritize, and what is holding it back?"
            required
          />
          <button className="button button-dark" type="submit" disabled={pending}>
            <Send size={15} /> {pending ? 'Thinking…' : 'Send'}
          </button>
        </div>
        <p className="disclaimer small">
          <Sparkles size={12} /> Responses are AI-generated interpretations grounded in your profile; the
          eligibility verdicts they reference are deterministic.
        </p>
      </form>
    </div>
  );
}
