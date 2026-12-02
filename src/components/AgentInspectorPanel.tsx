import React, { useMemo, useState } from 'react';
import { Play, Cpu } from 'lucide-react';
import { FREE_OPENROUTER_MODELS } from '../data/agents';
import type {
  AgentProfile,
  AgentRuntimeState,
  KlinePoint,
  MarketTicker,
  OpenRouterModelOption,
  TechnicalSummary,
} from '../types/trading';
import { formatPrice, formatUsdSigned } from '../utils/quantEngine';

export type ChartTimeframe = '1m' | '5m' | '15m' | '1h';

interface AgentInspectorPanelProps {
  agent: AgentProfile;
  runtime: AgentRuntimeState;
  isBusy: boolean;
  hasOpenRouterKey: boolean;
  freeModels?: OpenRouterModelOption[];
  ticker?: MarketTicker;
  klines: KlinePoint[];
  technicals?: TechnicalSummary;
  timeframe: ChartTimeframe;
  isLoadingChart: boolean;
  onChangeTimeframe: (tf: ChartTimeframe) => void;
  onChangeModel: (agentId: string, model: string) => void;
  onRunSingleAgent: (agentId: string) => void;
}

const TIMEFRAMES: ChartTimeframe[] = ['1m', '5m', '15m', '1h'];

function computeEmaSeries(closes: number[], period: number): number[] {
  if (closes.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [closes[0]];
  for (let i = 1; i < closes.length; i++) {
    out.push(closes[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

function computeVwapSeries(klines: KlinePoint[]): number[] {
  const out: number[] = [];
  let pvSum = 0;
  let vSum = 0;
  for (const k of klines) {
    const typical = (k.high + k.low + k.close) / 3;
    const vol = k.volume > 0 ? k.volume : 1;
    pvSum += typical * vol;
    vSum += vol;
    out.push(vSum > 0 ? pvSum / vSum : k.close);
  }
  return out;
}

export const AgentInspectorPanel: React.FC<AgentInspectorPanelProps> = ({
  agent,
  runtime,
  isBusy,
  hasOpenRouterKey,
  freeModels = FREE_OPENROUTER_MODELS,
  ticker,
  klines,
  technicals,
  timeframe,
  isLoadingChart,
  onChangeTimeframe,
  onChangeModel,
  onRunSingleAgent,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const winRate =
    runtime.tradesCount > 0 ? `${((runtime.winCount / runtime.tradesCount) * 100).toFixed(0)}%` : '—';

  const activeSymbol = runtime.targetSymbol || agent.primarySymbol;

  const chartGeometry = useMemo(() => {
    const width = 560;
    const height = 176;
    const padX = 10;
    const padY = 16;

    if (klines.length === 0) {
      return null;
    }

    const closes = klines.map((k) => k.close);
    const ema9Series = computeEmaSeries(closes, 9);
    const ema21Series = computeEmaSeries(closes, 21);
    const vwapSeries = computeVwapSeries(klines);

    let minVal = Infinity;
    let maxVal = -Infinity;
    for (let i = 0; i < klines.length; i++) {
      minVal = Math.min(minVal, klines[i].low, ema9Series[i], ema21Series[i], vwapSeries[i]);
      maxVal = Math.max(maxVal, klines[i].high, ema9Series[i], ema21Series[i], vwapSeries[i]);
    }
    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal) || minVal === maxVal) {
      const ref = closes[closes.length - 1] || 100;
      minVal = ref * 0.995;
      maxVal = ref * 1.005;
    }

    const span = maxVal - minVal;
    const yFor = (val: number) => height - padY - ((val - minVal) / span) * (height - padY * 2);
    const stepX = (width - padX * 2) / klines.length;

    const toPolyline = (series: number[]) =>
      series
        .map((val, idx) => `${(padX + idx * stepX + stepX / 2).toFixed(1)},${yFor(val).toFixed(1)}`)
        .join(' ');

    return {
      width,
      height,
      padX,
      padY,
      minVal,
      maxVal,
      span,
      stepX,
      yFor,
      ema9Points: toPolyline(ema9Series),
      ema21Points: toPolyline(ema21Series),
      vwapPoints: toPolyline(vwapSeries),
    };
  }, [klines]);

  const inspectedCandle =
    hoveredIdx !== null && klines[hoveredIdx]
      ? klines[hoveredIdx]
      : klines[klines.length - 1];

  const rsiValue = technicals?.rsi14 ?? 50;
  const rsiClass =
    rsiValue >= 70 ? 'text-rose-400' : rsiValue <= 30 ? 'text-emerald-400' : 'text-slate-100';

  const biasClass =
    technicals?.trendBias === 'BULLISH'
      ? 'text-emerald-400'
      : technicals?.trendBias === 'BEARISH'
      ? 'text-rose-400'
      : 'text-slate-300';

  return (
    <section
      aria-label="Selected Agent Strategy Inspector"
      className="flex h-full flex-col rounded-xl border border-slate-800 bg-[#111827] p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="inline-block h-2.5 w-2.5 rounded-sm"
              style={{ backgroundColor: agent.accentHex }}
            />
            <h2 className="font-display text-base font-semibold text-slate-50">{agent.name}</h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Seat {agent.seatNumber} · {agent.role} · {agent.specialty}
          </p>
        </div>

        <button
          type="button"
          disabled={isBusy}
          onClick={() => onRunSingleAgent(agent.id)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Play className="h-3 w-3 text-sky-400" />
          Analyze Now
        </button>
      </div>

      {/* Strategy Mandate */}
      <p className="mt-3 text-xs leading-relaxed text-slate-300">{agent.strategyStyle}</p>

      {/* Live Metrics Grid */}
      <div className="mt-4 grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-slate-800 bg-slate-800">
        <div className="bg-[#0B0F17] px-3 py-2.5">
          <div className="text-[11px] text-slate-400">Signal</div>
          <div
            className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${
              runtime.lastSignal === 'BUY'
                ? 'text-emerald-400'
                : runtime.lastSignal === 'SELL'
                ? 'text-rose-400'
                : 'text-slate-200'
            }`}
          >
            {runtime.lastSignal} ({runtime.confidence}%)
          </div>
        </div>
        <div className="bg-[#0B0F17] px-3 py-2.5">
          <div className="text-[11px] text-slate-400">Trades / Win</div>
          <div className="mt-0.5 font-mono text-sm font-semibold text-slate-100 tabular-nums">
            {runtime.tradesCount} · {winRate}
          </div>
        </div>
        <div className="bg-[#0B0F17] px-3 py-2.5">
          <div className="text-[11px] text-slate-400">Agent P&amp;L</div>
          <div
            className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${
              runtime.realizedPnl > 0
                ? 'text-emerald-400'
                : runtime.realizedPnl < 0
                ? 'text-rose-400'
                : 'text-slate-100'
            }`}
          >
            {formatUsdSigned(runtime.realizedPnl)}
          </div>
        </div>
      </div>

      {/* Latest Speech / Thesis */}
      <div className="mt-4 border-t border-slate-800 pt-3.5">
        <div className="text-[11px] font-medium text-slate-400">
          Latest Desk Output ({activeSymbol})
        </div>
        <p className="mt-1 text-xs leading-relaxed text-slate-200">
          {runtime.currentSpeech || 'Ready on the desk. Run a debate round to generate live strategy output.'}
        </p>
      </div>

      {/* OpenRouter Model Selector */}
      <div className="mt-4 border-t border-slate-800 pt-3.5">
        <label
          htmlFor={`inspector-model-${agent.id}`}
          className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400"
        >
          <Cpu className="h-3.5 w-3.5 text-slate-400" />
          OpenRouter Model ({hasOpenRouterKey ? 'Live LLM' : 'Ready for Key'})
        </label>
        <select
          id={`inspector-model-${agent.id}`}
          value={runtime.model}
          onChange={(e) => onChangeModel(agent.id, e.target.value)}
          className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
        >
          {freeModels.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </div>

      {/* Live Crypto Market Chart Panel directly below OpenRouter Model selector */}
      <div className="mt-4 border-t border-slate-800 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-xs font-semibold text-slate-100">
                {activeSymbol}
              </span>
              <span className="font-mono text-sm font-semibold text-slate-50 tabular-nums">
                {ticker ? formatPrice(ticker.lastPrice) : 'Loading...'}
              </span>
              {ticker && (
                <span
                  className={`font-mono text-[11px] font-medium tabular-nums ${
                    ticker.priceChangePercent >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {ticker.priceChangePercent >= 0 ? '+' : ''}
                  {ticker.priceChangePercent.toFixed(2)}%
                </span>
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              <span>
                {ticker?.source === 'coingecko-live' ? 'CoinGecko Live Feed' : 'Binance Spot Feed'}
              </span>
              {technicals && (
                <>
                  <span aria-hidden="true" className="mx-1.5">·</span>
                  <span className={`font-mono font-medium ${biasClass}`}>
                    {technicals.trendBias}
                  </span>
                </>
              )}
            </div>
          </div>

          <div
            role="group"
            aria-label="Chart timeframe"
            className="flex items-center rounded-lg border border-slate-800 bg-[#0B0F17] p-0.5"
          >
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => onChangeTimeframe(tf)}
                className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  timeframe === tf
                    ? 'bg-slate-800 text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>

        {/* Chart Legend & OHLC Readout */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] text-slate-400 tabular-nums">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <span aria-hidden="true" className="inline-block h-0.5 w-2.5 bg-sky-400" />
              EMA9
            </span>
            <span className="inline-flex items-center gap-1">
              <span aria-hidden="true" className="inline-block h-0.5 w-2.5 bg-amber-400" />
              EMA21
            </span>
            <span className="inline-flex items-center gap-1">
              <span aria-hidden="true" className="inline-block h-0.5 w-2.5 border-b border-dashed border-violet-400" />
              VWAP
            </span>
          </div>
          {inspectedCandle && (
            <div className="truncate text-slate-300">
              O {formatPrice(inspectedCandle.open)} · H {formatPrice(inspectedCandle.high)} · L{' '}
              {formatPrice(inspectedCandle.low)} · C {formatPrice(inspectedCandle.close)}
            </div>
          )}
        </div>

        {/* SVG Candlestick & Indicator Overlay */}
        <div
          className="mt-2 rounded-lg bg-[#0B0F17] p-2"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          {!chartGeometry ? (
            <div className="flex h-[176px] items-center justify-center text-xs text-slate-400">
              {isLoadingChart
                ? `Syncing ${activeSymbol} (${timeframe}) from Binance Spot...`
                : 'Awaiting live candlestick feed...'}
            </div>
          ) : (
            <svg
              viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
              className="block h-[176px] w-full select-none"
              role="img"
              aria-label={`Live ${activeSymbol} ${timeframe} candlestick chart with EMA9, EMA21, and VWAP`}
            >
              {/* Reference price gridlines */}
              {[0.2, 0.5, 0.8].map((ratio) => {
                const y = chartGeometry.padY + ratio * (chartGeometry.height - chartGeometry.padY * 2);
                const priceAtLine = chartGeometry.maxVal - ratio * chartGeometry.span;
                return (
                  <g key={ratio}>
                    <line
                      x1={chartGeometry.padX}
                      y1={y}
                      x2={chartGeometry.width - chartGeometry.padX}
                      y2={y}
                      stroke="#1E293B"
                      strokeDasharray="2 4"
                      strokeWidth={0.9}
                    />
                    <text
                      x={chartGeometry.width - chartGeometry.padX}
                      y={y - 3}
                      textAnchor="end"
                      fill="#64748B"
                      fontSize="9.5"
                      style={{ fontFamily: 'JetBrains Mono, monospace' }}
                    >
                      {formatPrice(priceAtLine)}
                    </text>
                  </g>
                );
              })}

              {/* VWAP Running Line */}
              <polyline
                points={chartGeometry.vwapPoints}
                fill="none"
                stroke="#A78BFA"
                strokeWidth={1.1}
                strokeDasharray="4 3"
                opacity={0.85}
              />

              {/* EMA21 & EMA9 Curves */}
              <polyline
                points={chartGeometry.ema21Points}
                fill="none"
                stroke="#F59E0B"
                strokeWidth={1.25}
                opacity={0.9}
              />
              <polyline
                points={chartGeometry.ema9Points}
                fill="none"
                stroke="#38BDF8"
                strokeWidth={1.35}
                opacity={0.95}
              />

              {/* Candlesticks */}
              {klines.map((k, idx) => {
                const cx = chartGeometry.padX + idx * chartGeometry.stepX + chartGeometry.stepX / 2;
                const yHigh = chartGeometry.yFor(k.high);
                const yLow = chartGeometry.yFor(k.low);
                const yOpen = chartGeometry.yFor(k.open);
                const yClose = chartGeometry.yFor(k.close);
                const isUp = k.close >= k.open;
                const color = isUp ? '#10B981' : '#EF4444';
                const bodyTop = Math.min(yOpen, yClose);
                const bodyHeight = Math.max(1.8, Math.abs(yClose - yOpen));
                const bodyWidth = Math.max(3, Math.min(8, chartGeometry.stepX * 0.56));
                const isHovered = hoveredIdx === idx;

                return (
                  <g
                    key={k.openTime}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    style={{ cursor: 'crosshair' }}
                  >
                    {isHovered && (
                      <line
                        x1={cx}
                        y1={chartGeometry.padY}
                        x2={cx}
                        y2={chartGeometry.height - chartGeometry.padY}
                        stroke="#475569"
                        strokeDasharray="2 2"
                        strokeWidth={1}
                      />
                    )}
                    <line x1={cx} y1={yHigh} x2={cx} y2={yLow} stroke={color} strokeWidth={1.1} />
                    <rect
                      x={cx - bodyWidth / 2}
                      y={bodyTop}
                      width={bodyWidth}
                      height={bodyHeight}
                      rx={0.8}
                      fill={color}
                      opacity={isHovered ? 1 : 0.9}
                    />
                    {/* Wide invisible hit target for smooth scrubbing */}
                    <rect
                      x={cx - chartGeometry.stepX / 2}
                      y={0}
                      width={chartGeometry.stepX}
                      height={chartGeometry.height}
                      fill="transparent"
                    />
                  </g>
                );
              })}
            </svg>
          )}
        </div>

        {/* Technical Indicators Strip */}
        <div className="mt-2.5 grid grid-cols-4 gap-px overflow-hidden rounded-lg border border-slate-800 bg-slate-800">
          <div className="bg-[#0B0F17] px-2.5 py-2">
            <div className="text-[10px] text-slate-400">RSI-14</div>
            <div className={`mt-0.5 font-mono text-xs font-semibold tabular-nums ${rsiClass}`}>
              {technicals ? technicals.rsi14.toFixed(1) : '—'}
            </div>
          </div>
          <div className="bg-[#0B0F17] px-2.5 py-2">
            <div className="text-[10px] text-slate-400">EMA 9</div>
            <div className="mt-0.5 font-mono text-xs font-semibold text-sky-300 tabular-nums truncate">
              {technicals ? formatPrice(technicals.ema9) : '—'}
            </div>
          </div>
          <div className="bg-[#0B0F17] px-2.5 py-2">
            <div className="text-[10px] text-slate-400">EMA 21</div>
            <div className="mt-0.5 font-mono text-xs font-semibold text-amber-300 tabular-nums truncate">
              {technicals ? formatPrice(technicals.ema21) : '—'}
            </div>
          </div>
          <div className="bg-[#0B0F17] px-2.5 py-2">
            <div className="text-[10px] text-slate-400">VWAP</div>
            <div className="mt-0.5 font-mono text-xs font-semibold text-violet-300 tabular-nums truncate">
              {technicals ? formatPrice(technicals.vwap) : '—'}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
