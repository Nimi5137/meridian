'use client';
import { useActionState, useEffect, useRef, useState } from 'react';
import { Send, Sparkles } from 'lucide-react';
import { askCareerAgent, type AgentState, type AgentTurn } from '@/app/agent/agent-actions';
import { ProfileProposalCard } from '@/components/ProfileProposalCard';
import { CAREER_AGENT_QUESTION_MAX_LENGTH } from '@/app/agent/agent-constants';

function TurnView({ turn }: { turn: AgentTurn }) {
  return (
    <div className={`agent-turn ${turn.role}`}>
      <div className="agent-turn-bubble">
        <p>{turn.text}</p>
        {turn.profileProposal && <ProfileProposalCard proposal={turn.profileProposal} />}
      </div>
    </div>
  );
}

export function AgentConversation({ initial }: { initial: AgentState }) {
  const [state, form, pending] = useActionState<AgentState, FormData>(askCareerAgent, initial);
  const messagesRef = useRef<HTMLDivElement>(null);
  const [questionLength, setQuestionLength] = useState(0);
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
      <form className="agent-form" action={form} onSubmit={() => setQuestionLength(0)}>
        <label htmlFor="agent-question">Ask the Career Agent</label>
        <div className="agent-input-row">
          <textarea
            id="agent-question"
            name="question"
            rows={4}
            maxLength={CAREER_AGENT_QUESTION_MAX_LENGTH}
            onChange={(event) => setQuestionLength(event.currentTarget.value.length)}
            placeholder="e.g. Which opportunity should I prioritize, and what is holding it back?"
            required
          />
          <button className="button button-dark" type="submit" disabled={pending}>
            <Send size={15} /> {pending ? 'Thinking…' : 'Send'}
          </button>
        </div>
        <div className="agent-compose-meta">
          <span className="disclaimer small">
            <Sparkles size={12} /> Responses are AI-generated interpretations grounded in your profile; the
            eligibility verdicts they reference are deterministic.
          </span>
          <span className="agent-character-count" aria-live="polite">
            {questionLength.toLocaleString()} / {CAREER_AGENT_QUESTION_MAX_LENGTH.toLocaleString()}
          </span>
        </div>
      </form>
    </div>
  );
}

