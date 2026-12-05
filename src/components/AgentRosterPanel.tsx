import React from 'react';
import { Play } from 'lucide-react';
import { FREE_OPENROUTER_MODELS } from '../data/agents';
import type { AgentProfile, AgentRuntimeState, OpenRouterModelOption } from '../types/trading';
import { formatUsdSigned } from '../utils/quantEngine';

interface AgentRosterPanelProps {
  agents: AgentProfile[];
  agentStates: Record<string, AgentRuntimeState>;
  isRunningCycle: boolean;
  isTradingHalted?: boolean;
  freeModels?: OpenRouterModelOption[];
  onChangeModel: (agentId: string, model: string) => void;
  onRunSingleAgent: (agentId: string) => void;
  onAssignAllFreeModel: (modelId: string) => void;
}

export const AgentRosterPanel: React.FC<AgentRosterPanelProps> = ({
  agents,
  agentStates,
  isRunningCycle,
  isTradingHalted = false,
  freeModels = FREE_OPENROUTER_MODELS,
  onChangeModel,
  onRunSingleAgent,
  onAssignAllFreeModel,
}) => {
  return (
    <section
      aria-label="10 Autonomous Trading Agents Roster"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            10 Autonomous Agent Roster
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Assign free-tier OpenRouter LLM models per desk strategist or run individual market analyses
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="bulk-model-select" className="text-xs text-slate-600 whitespace-nowrap">
            Apply to all 10:
          </label>
          <select
            id="bulk-model-select"
            defaultValue=""
            onChange={(e) => {
              if (e.target.value) onAssignAllFreeModel(e.target.value);
            }}
            className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none"
          >
            <option value="" disabled>
              Select free-tier model...
            </option>
            {freeModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <th className="px-4 py-3 font-medium">Seat &amp; Agent</th>
              <th className="px-4 py-3 font-medium">Role &amp; Strategy</th>
              <th className="px-4 py-3 font-medium">Primary Pair</th>
              <th className="px-4 py-3 font-medium">OpenRouter Model</th>
              <th className="px-4 py-3 font-medium">Latest Signal</th>
              <th className="px-4 py-3 font-medium text-right">Trades</th>
              <th className="px-4 py-3 font-medium text-right">Realized P&amp;L</th>
              <th className="px-4 py-3 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {agents.map((agent) => {
              const runtime = agentStates[agent.id];
              const winRate =
                runtime.tradesCount > 0
                  ? `${((runtime.winCount / runtime.tradesCount) * 100).toFixed(0)}% win`
                  : 'No closed';

              return (
                <tr key={agent.id} className="hover:bg-slate-50 transition-colors">
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="inline-block h-2.5 w-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: agent.accentHex }}
                      />
                      <div>
                        <div className="font-display font-semibold text-slate-900">
                          {agent.name}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          Seat {agent.seatNumber}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 max-w-[260px]">
                    <div className="font-medium text-slate-800">{agent.role}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500 truncate">
                      {agent.specialty}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-800 whitespace-nowrap">
                    {agent.primarySymbol}
                  </td>
                  <td className="px-4 py-3">
                    <select
                      aria-label={`OpenRouter model for ${agent.name}`}
                      value={runtime.model}
                      onChange={(e) => onChangeModel(agent.id, e.target.value)}
                      className="w-56 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none"
                    >
                      {freeModels.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3 font-mono whitespace-nowrap tabular-nums">
                    <span
                      className={`font-semibold ${
                        runtime.lastSignal === 'BUY'
                          ? 'text-emerald-600'
                          : runtime.lastSignal === 'SELL'
                          ? 'text-rose-600'
                          : 'text-slate-700'
                      }`}
                    >
                      {runtime.lastSignal}
                    </span>
                    <span className="mx-1 text-slate-400">·</span>
                    <span className="text-slate-600">{runtime.confidence}%</span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-slate-700 whitespace-nowrap tabular-nums">
                    {runtime.tradesCount} ({winRate})
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-mono font-semibold whitespace-nowrap tabular-nums ${
                      runtime.realizedPnl > 0
                        ? 'text-emerald-600'
                        : runtime.realizedPnl < 0
                        ? 'text-rose-600'
                        : 'text-slate-700'
                    }`}
                  >
                    {formatUsdSigned(runtime.realizedPnl)}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      disabled={isRunningCycle || isTradingHalted}
                      onClick={() => onRunSingleAgent(agent.id)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-slate-400 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Play className="h-3 w-3 text-sky-600" />
                      Run
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};
