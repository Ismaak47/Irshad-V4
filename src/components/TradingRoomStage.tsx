import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Play, Pause, Sparkles, SlidersHorizontal, OctagonAlert, RotateCcw } from 'lucide-react';
import type {
  AgentProfile,
  AgentRuntimeState,
  DebateMessage,
  ExecutionVenue,
  MarketTicker,
} from '../types/trading';
import { formatPrice } from '../utils/quantEngine';
import { RobotAvatar } from './RobotAvatar';

interface TradingRoomStageProps {
  agents: AgentProfile[];
  agentStates: Record<string, AgentRuntimeState>;
  tickers: Record<string, MarketTicker>;
  selectedAgentId: string;
  activeSpeakerIds: string[];
  latestDebate: DebateMessage[];
  isRunningCycle: boolean;
  isTradingHalted: boolean;
  openPositionsCount: number;
  hasOpenRouterKey: boolean;
  autoCycleSeconds: number;
  venue: ExecutionVenue;
  onSelectAgent: (agentId: string) => void;
  onRunCycle: (mode: 'openrouter' | 'quant') => void;
  onKillSwitch: () => void;
  onResumeTrading: () => void;
  onChangeAutoCycle: (seconds: number) => void;
  onOpenSettings: () => void;
}

const WALLBOARD_SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT'];

export const TradingRoomStage: React.FC<TradingRoomStageProps> = ({
  agents,
  agentStates,
  tickers,
  selectedAgentId,
  activeSpeakerIds,
  latestDebate,
  isRunningCycle,
  isTradingHalted,
  openPositionsCount,
  hasOpenRouterKey,
  autoCycleSeconds,
  venue,
  onSelectAgent,
  onRunCycle,
  onKillSwitch,
  onResumeTrading,
  onChangeAutoCycle,
  onOpenSettings,
}) => {
  const recentMessages = latestDebate.slice(-2);
  const primarySpeakerId = activeSpeakerIds[0] || recentMessages[recentMessages.length - 1]?.agentId;
  const primarySpeaker = agents.find((a) => a.id === primarySpeakerId);
  const primaryRuntime = primarySpeaker ? agentStates[primarySpeaker.id] : undefined;

  // Build dynamic collaboration arcs between latest speaker and Nexus-10 / Sentinel-05
  const collaborationLinks = recentMessages
    .map((msg) => {
      const from = agents.find((a) => a.id === msg.agentId);
      const targetId = msg.replyToAgentId || (msg.agentId === 'agent-10' ? 'agent-05' : 'agent-10');
      const to = agents.find((a) => a.id === targetId);
      if (!from || !to || from.id === to.id) return null;
      return { id: msg.id, from, to, color: from.accentHex };
    })
    .filter(Boolean) as Array<{ id: string; from: AgentProfile; to: AgentProfile; color: string }>;

  const venueLabel =
    venue === 'live' ? 'Binance Live' : venue === 'testnet' ? 'Binance Testnet' : 'Paper Desk';

  return (
    <section
      aria-label="Virtual Trading Room"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      {/* Room Header & Controls Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-3.5">
        <div>
          <h1 className="font-display text-base font-semibold text-slate-900">
            Autonomous Trading Floor
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            <span>10 Seated Robot Strategists</span>
            <span aria-hidden="true" className="mx-1.5">·</span>
            <span>
              {hasOpenRouterKey
                ? 'OpenRouter AI Active'
                : 'Quant Preview Ready (Add OpenRouter Key for LLM)'}
            </span>
            <span aria-hidden="true" className="mx-1.5">·</span>
            <span>{venueLabel}</span>
            {isTradingHalted && (
              <>
                <span aria-hidden="true" className="mx-1.5">·</span>
                <span className="font-semibold text-rose-600">Emergency Halt Active</span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Auto-Cycle Segmented Control */}
          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            {[
              { label: 'Manual', value: 0 },
              { label: '15s', value: 15 },
              { label: '30s', value: 30 },
              { label: '60s', value: 60 },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={isTradingHalted && opt.value > 0}
                onClick={() => onChangeAutoCycle(opt.value)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:cursor-not-allowed disabled:opacity-40 ${
                  autoCycleSeconds === opt.value
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {!hasOpenRouterKey && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-slate-400 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-sky-600" />
              Connect OpenRouter Key
            </button>
          )}

          {isTradingHalted ? (
            <button
              type="button"
              onClick={onResumeTrading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Resume Trading
            </button>
          ) : (
            <button
              type="button"
              disabled={isRunningCycle}
              onClick={() => onRunCycle(hasOpenRouterKey ? 'openrouter' : 'quant')}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {isRunningCycle ? (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  Debating Market...
                </>
              ) : hasOpenRouterKey ? (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  Run OpenRouter Debate
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  Run Quant Debate Round
                </>
              )}
            </button>
          )}

          {/* Emergency Kill Switch */}
          <button
            type="button"
            onClick={onKillSwitch}
            disabled={isTradingHalted && !isRunningCycle && openPositionsCount === 0}
            title="Immediately halt all agent trading and close every open position"
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600 focus-visible:ring-offset-2 focus-visible:ring-offset-white"
          >
            <OctagonAlert className="h-3.5 w-3.5" />
            Kill Switch
          </button>
        </div>
      </div>

      {/* Interactive Virtual Trading Floor Canvas */}
      <div className="relative w-full overflow-hidden bg-gradient-to-b from-slate-50 via-white to-slate-100/80">
        {/* Floating Speech Bubble for Active Speaker */}
        <AnimatePresence mode="wait">
          {primarySpeaker && primaryRuntime?.currentSpeech && (
            <motion.div
              key={`${primarySpeaker.id}-${primaryRuntime.speechUpdatedAt}`}
              initial={{ opacity: 0, y: 6, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22 }}
              style={{
                left: `${Math.min(72, Math.max(28, primarySpeaker.seatX / 10))}%`,
                top: primarySpeaker.tier === 'back' ? '26%' : '47%',
              }}
              className="pointer-events-none absolute z-20 w-[300px] -translate-x-1/2 -translate-y-full rounded-xl border border-slate-200 bg-white/95 px-3.5 py-2.5 shadow-lg backdrop-blur-md hidden sm:block"
            >
              <div className="flex items-center justify-between gap-2 text-[11px] font-medium">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                  <span
                    aria-hidden="true"
                    className="inline-block h-2 w-2 rounded-xs"
                    style={{ backgroundColor: primarySpeaker.accentHex }}
                  />
                  {primarySpeaker.name}
                </span>
                <span className="font-mono text-slate-500 tabular-nums">
                  {primaryRuntime.targetSymbol} · {primaryRuntime.lastSignal}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-700 line-clamp-2">
                {primaryRuntime.currentSpeech}
              </p>
            </motion.div>
          )}
        </AnimatePresence>

        <svg
          viewBox="0 0 1000 465"
          className="block h-auto w-full select-none"
          role="img"
          aria-label="Virtual Trading Room with 10 seated animated robot avatars"
        >
          <defs>
            <radialGradient id="floorGlow" cx="50%" cy="62%" r="55%">
              <stop offset="0%" stopColor="#0284C7" stopOpacity="0.07" />
              <stop offset="55%" stopColor="#E2E8F0" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#F8FAFC" stopOpacity="0" />
            </radialGradient>
            <pattern id="gridFloor" width="40" height="40" patternUnits="userSpaceOnUse">
              <path
                d="M 40 0 L 0 0 0 40"
                fill="none"
                stroke="#E2E8F0"
                strokeOpacity="0.75"
                strokeWidth="0.8"
              />
            </pattern>
          </defs>

          {/* Architectural Grid & Ambient Spotlight */}
          <rect x={0} y={0} width={1000} height={465} fill="url(#gridFloor)" />
          <rect x={0} y={0} width={1000} height={465} fill="url(#floorGlow)" />

          {/* Curved Semicircular Quant Desk Arcs */}
          <path
            d="M 110 278 Q 500 185 890 278"
            fill="none"
            stroke="#CBD5E1"
            strokeWidth={22}
            strokeLinecap="round"
            opacity={0.6}
          />
          <path
            d="M 85 402 Q 500 302 915 402"
            fill="none"
            stroke="#CBD5E1"
            strokeWidth={24}
            strokeLinecap="round"
            opacity={0.75}
          />

          {/* Central Overhead Market Wallboard */}
          <g transform="translate(155, 16)">
            <rect
              x={0}
              y={0}
              width={690}
              height={94}
              rx={10}
              fill="#FFFFFF"
              stroke={isTradingHalted ? '#FCA5A5' : '#CBD5E1'}
              strokeWidth={1.5}
            />
            <line x1={0} y1={28} x2={690} y2={28} stroke="#E2E8F0" strokeWidth={1} />
            <text
              x={16}
              y={18.5}
              fill="#64748B"
              fontSize="10.5"
              fontWeight="600"
              style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
            >
              LIVE EXCHANGE WALLBOARD · BINANCE SPOT FEED
            </text>
            <text
              x={674}
              y={18.5}
              textAnchor="end"
              fill={isTradingHalted ? '#DC2626' : isRunningCycle ? '#0284C7' : '#059669'}
              fontSize="10.5"
              fontWeight="600"
              style={{ fontFamily: 'JetBrains Mono, monospace' }}
            >
              {isTradingHalted
                ? 'TRADING HALTED — KILL SWITCH'
                : isRunningCycle
                ? 'FLOOR DEBATE IN PROGRESS'
                : '10 AGENTS SYNCHRONIZED'}
            </text>

            {WALLBOARD_SYMBOLS.map((sym, idx) => {
              const t = tickers[sym];
              const colX = 18 + idx * 168;
              const isPositive = (t?.priceChangePercent ?? 0) >= 0;
              return (
                <g key={sym} transform={`translate(${colX}, 40)`}>
                  <text
                    x={0}
                    y={12}
                    fill="#64748B"
                    fontSize="10.5"
                    fontWeight="600"
                    style={{ fontFamily: 'JetBrains Mono, monospace' }}
                  >
                    {sym}
                  </text>
                  <text
                    x={0}
                    y={34}
                    fill="#0F172A"
                    fontSize="15.5"
                    fontWeight="600"
                    style={{ fontFamily: 'JetBrains Mono, monospace' }}
                  >
                    {t ? formatPrice(t.lastPrice) : 'Loading...'}
                  </text>
                  <text
                    x={145}
                    y={34}
                    textAnchor="end"
                    fill={isPositive ? '#059669' : '#DC2626'}
                    fontSize="11"
                    fontWeight="600"
                    style={{ fontFamily: 'JetBrains Mono, monospace' }}
                  >
                    {t ? `${isPositive ? '+' : ''}${t.priceChangePercent.toFixed(2)}%` : ''}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Collaboration / Debate Arcs between Robots */}
          {collaborationLinks.map((link) => {
            const midX = (link.from.seatX + link.to.seatX) / 2;
            const midY = Math.min(link.from.seatY, link.to.seatY) - 55;
            const pathD = `M ${link.from.seatX} ${link.from.seatY - 34} Q ${midX} ${midY} ${link.to.seatX} ${
              link.to.seatY - 34
            }`;
            return (
              <g key={link.id} opacity={0.85}>
                <motion.path
                  d={pathD}
                  fill="none"
                  stroke={link.color}
                  strokeWidth={1.8}
                  strokeDasharray="5 5"
                  initial={{ pathLength: 0, opacity: 0.25 }}
                  animate={{ pathLength: 1, opacity: 0.8 }}
                  transition={{ duration: 0.8, ease: 'easeOut' }}
                />
              </g>
            );
          })}

          {/* Back Tier Robots (Seats 1-5) */}
          {agents
            .filter((a) => a.tier === 'back')
            .map((agent) => (
              <RobotAvatar
                key={agent.id}
                agent={agent}
                runtime={agentStates[agent.id]}
                isSelected={selectedAgentId === agent.id}
                isSpeaker={activeSpeakerIds.includes(agent.id)}
                onSelect={onSelectAgent}
              />
            ))}

          {/* Front Tier Robots (Seats 6-10) */}
          {agents
            .filter((a) => a.tier === 'front')
            .map((agent) => (
              <RobotAvatar
                key={agent.id}
                agent={agent}
                runtime={agentStates[agent.id]}
                isSelected={selectedAgentId === agent.id}
                isSpeaker={activeSpeakerIds.includes(agent.id)}
                onSelect={onSelectAgent}
              />
            ))}
        </svg>

        {/* Mobile-friendly Active Speaker Caption below SVG */}
        {primarySpeaker && primaryRuntime?.currentSpeech && (
          <div className="border-t border-slate-200 bg-slate-50 px-4 py-2.5 sm:hidden">
            <div className="flex items-center justify-between text-xs font-medium">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                <span
                  aria-hidden="true"
                  className="inline-block h-2 w-2 rounded-xs"
                  style={{ backgroundColor: primarySpeaker.accentHex }}
                />
                {primarySpeaker.name}
              </span>
              <span className="font-mono text-slate-500">
                {primaryRuntime.targetSymbol} · {primaryRuntime.lastSignal}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-700">{primaryRuntime.currentSpeech}</p>
          </div>
        )}
      </div>
    </section>
  );
};
