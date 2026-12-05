import React, { useState } from 'react';
import { Send } from 'lucide-react';
import type { DebateMessage } from '../types/trading';
import { formatPrice, formatTimeShort } from '../utils/quantEngine';

interface DebateFeedProps {
  messages: DebateMessage[];
  isRunningCycle: boolean;
  isTradingHalted?: boolean;
  onSendDeskPrompt: (prompt: string) => void;
  onSelectAgent: (agentId: string) => void;
}

const STANCE_STYLES: Record<DebateMessage['stance'], string> = {
  PROPOSE: 'text-sky-600',
  AGREE: 'text-emerald-600',
  CHALLENGE: 'text-amber-600',
  VETO: 'text-rose-600',
  EXECUTE: 'text-cyan-700',
};

export const DebateFeed: React.FC<DebateFeedProps> = ({
  messages,
  isRunningCycle,
  isTradingHalted = false,
  onSendDeskPrompt,
  onSelectAgent,
}) => {
  const [promptInput, setPromptInput] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = promptInput.trim();
    if (!trimmed || isRunningCycle || isTradingHalted) return;
    onSendDeskPrompt(trimmed);
    setPromptInput('');
  };

  return (
    <section
      aria-label="Live Strategy Debate Stream"
      className="flex h-full flex-col rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
        <div>
          <h2 className="font-display text-sm font-semibold text-slate-900">
            Floor Strategy Debate
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Real-time peer critique, risk vetoes, and quorum consensus
          </p>
        </div>
        <span className="font-mono text-xs text-slate-500 tabular-nums">
          {messages.length} entries
        </span>
      </div>

      {/* Scrollable Feed */}
      <div className="flex-1 divide-y divide-slate-200 overflow-y-auto px-5 py-2 max-h-[420px]">
        {messages.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm font-medium text-slate-700">No debate rounds recorded yet</p>
            <p className="mt-1 text-xs text-slate-500">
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
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectAgent(msg.agentId)}
                      className="inline-flex items-center gap-1.5 font-display font-semibold text-slate-900 hover:underline"
                    >
                      <span
                        aria-hidden="true"
                        className="inline-block h-2 w-2 rounded-xs shrink-0"
                        style={{ backgroundColor: msg.accentHex }}
                      />
                      {msg.agentName}
                    </button>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-500">{msg.agentRole}</span>
                    <span className="text-slate-400">·</span>
                    <span className={`font-mono font-semibold ${STANCE_STYLES[msg.stance]}`}>
                      {msg.stance}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {formatTimeShort(msg.timestamp)}
                  </span>
                </div>

                <p className="mt-1.5 text-[13px] leading-relaxed text-slate-700">{msg.message}</p>

                <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-500 tabular-nums">
                  <span className="font-medium text-slate-700">{msg.symbol}</span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      msg.proposedAction === 'BUY'
                        ? 'font-semibold text-emerald-600'
                        : msg.proposedAction === 'SELL'
                        ? 'font-semibold text-rose-600'
                        : 'text-slate-600'
                    }
                  >
                    {msg.proposedAction}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{msg.confidence}% conf</span>
                  {msg.triggerType && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-sky-700">{msg.triggerType.replace('_', ' ')}</span>
                    </>
                  )}
                  {msg.proposedAction !== 'HOLD' &&
                    msg.entryPrice !== undefined &&
                    msg.stopLossPrice !== undefined &&
                    msg.takeProfitPrice !== undefined && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-600">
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
      <form onSubmit={handleSubmit} className="border-t border-slate-200 p-3.5">
        <label htmlFor="desk-prompt-input" className="sr-only">
          Ask the 10 trading agents to evaluate a market setup
        </label>
        <div className="flex items-center gap-2">
          <input
            id="desk-prompt-input"
            type="text"
            disabled={isTradingHalted}
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            placeholder={
              isTradingHalted
                ? 'Trading halted via Kill Switch — resume trading to dispatch prompts'
                : 'Direct the floor (e.g. Debate BTC breakout vs SOL pullback)...'
            }
            className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:bg-white focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={isRunningCycle || isTradingHalted || !promptInput.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Send className="h-3.5 w-3.5" />
            Dispatch
          </button>
        </div>
      </form>
    </section>
  );
};
