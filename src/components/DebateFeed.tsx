import React, { useState } from 'react';
import { Send } from 'lucide-react';
import type { DebateMessage } from '../types/trading';
import { formatPrice, formatTimeShort } from '../utils/quantEngine';

interface DebateFeedProps {
  messages: DebateMessage[];
  isRunningCycle: boolean;
  onSendDeskPrompt: (prompt: string) => void;
  onSelectAgent: (agentId: string) => void;
}

const STANCE_STYLES: Record<DebateMessage['stance'], string> = {
  PROPOSE: 'text-sky-400',
  AGREE: 'text-emerald-400',
  CHALLENGE: 'text-amber-400',
  VETO: 'text-rose-400',
  EXECUTE: 'text-cyan-300',
};

export const DebateFeed: React.FC<DebateFeedProps> = ({
  messages,
  isRunningCycle,
  onSendDeskPrompt,
  onSelectAgent,
}) => {
  const [promptInput, setPromptInput] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = promptInput.trim();
    if (!trimmed || isRunningCycle) return;
    onSendDeskPrompt(trimmed);
    setPromptInput('');
  };

  return (
    <section
      aria-label="Live Strategy Debate Stream"
      className="flex h-full flex-col rounded-xl border border-slate-800 bg-[#111827]"
    >
      <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
        <div>
          <h2 className="font-display text-sm font-semibold text-slate-50">
            Floor Strategy Debate
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Real-time peer critique, risk vetoes, and quorum consensus
          </p>
        </div>
        <span className="font-mono text-xs text-slate-400 tabular-nums">
          {messages.length} entries
        </span>
      </div>

      {/* Scrollable Feed */}
      <div className="flex-1 divide-y divide-slate-800/80 overflow-y-auto px-5 py-2 max-h-[420px]">
        {messages.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm font-medium text-slate-300">No debate rounds recorded yet</p>
            <p className="mt-1 text-xs text-slate-400">
              Start a debate round above or send a market question below to convene the 10 agents.
            </p>
          </div>
        ) : (
          messages
            .slice()
            .reverse()
            .map((msg) => (
              <article key={msg.id} className="py-3.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-baseline gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectAgent(msg.agentId)}
                      className="font-display font-semibold hover:underline"
                      style={{ color: msg.accentHex }}
                    >
                      {msg.agentName}
                    </button>
                    <span className="text-slate-500">·</span>
                    <span className="text-slate-400">{msg.agentRole}</span>
                    <span className="text-slate-500">·</span>
                    <span className={`font-mono font-semibold ${STANCE_STYLES[msg.stance]}`}>
                      {msg.stance}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {formatTimeShort(msg.timestamp)}
                  </span>
                </div>

                <p className="mt-1.5 text-[13px] leading-relaxed text-slate-200">{msg.message}</p>

                <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400 tabular-nums">
                  <span>{msg.symbol}</span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      msg.proposedAction === 'BUY'
                        ? 'text-emerald-400'
                        : msg.proposedAction === 'SELL'
                        ? 'text-rose-400'
                        : 'text-slate-300'
                    }
                  >
                    {msg.proposedAction}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{msg.confidence}% conf</span>
                  {msg.triggerType && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-sky-300">{msg.triggerType.replace('_', ' ')}</span>
                    </>
                  )}
                  {msg.proposedAction !== 'HOLD' &&
                    msg.entryPrice !== undefined &&
                    msg.stopLossPrice !== undefined &&
                    msg.takeProfitPrice !== undefined && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-300">
                          Entry {formatPrice(msg.entryPrice)} / SL {formatPrice(msg.stopLossPrice)} / TP{' '}
                          {formatPrice(msg.takeProfitPrice)} (1:{msg.riskRewardRatio?.toFixed(2) ?? '2.50'})
                        </span>
                      </>
                    )}
                </div>
              </article>
            ))
        )}
      </div>

      {/* Desk Operator Prompt Bar */}
      <form onSubmit={handleSubmit} className="border-t border-slate-800 p-3.5">
        <label htmlFor="desk-prompt-input" className="sr-only">
          Ask the 10 trading agents to evaluate a market setup
        </label>
        <div className="flex items-center gap-2">
          <input
            id="desk-prompt-input"
            type="text"
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            placeholder="Direct the floor (e.g. Debate BTC breakout vs SOL pullback)..."
            className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={isRunningCycle || !promptInput.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Send className="h-3.5 w-3.5" />
            Dispatch
          </button>
        </div>
      </form>
    </section>
  );
};
