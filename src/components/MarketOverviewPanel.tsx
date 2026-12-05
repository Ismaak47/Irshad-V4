import React from 'react';
import { RefreshCw } from 'lucide-react';
import { WATCHED_SYMBOLS } from '../data/agents';
import type { KlinePoint, MarketTicker, TechnicalSummary, TradingSymbol } from '../types/trading';
import { formatCompactVolume, formatPrice } from '../utils/quantEngine';

interface MarketOverviewPanelProps {
  tickers: Record<string, MarketTicker>;
  selectedSymbol: TradingSymbol;
  interval: string;
  klines: KlinePoint[];
  technicals?: TechnicalSummary;
  isLoadingMarket: boolean;
  marketError: string | null;
  onSelectSymbol: (symbol: TradingSymbol) => void;
  onChangeInterval: (interval: string) => void;
  onRefreshMarket: () => void;
}

export const MarketOverviewPanel: React.FC<MarketOverviewPanelProps> = ({
  tickers,
  selectedSymbol,
  interval,
  klines,
  technicals,
  isLoadingMarket,
  marketError,
  onSelectSymbol,
  onChangeInterval,
  onRefreshMarket,
}) => {
  const selectedTicker = tickers[selectedSymbol];

  // Build crisp SVG candlestick + trend path
  const width = 760;
  const height = 270;
  const padX = 18;
  const padY = 20;

  let minPrice = Infinity;
  let maxPrice = -Infinity;
  for (const k of klines) {
    if (k.low < minPrice) minPrice = k.low;
    if (k.high > maxPrice) maxPrice = k.high;
  }
  if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice) || minPrice === maxPrice) {
    minPrice = (selectedTicker?.lastPrice || 100) * 0.99;
    maxPrice = (selectedTicker?.lastPrice || 100) * 1.01;
  }
  const range = maxPrice - minPrice;
  const yFor = (val: number) => height - padY - ((val - minPrice) / range) * (height - padY * 2);
  const stepX = klines.length > 1 ? (width - padX * 2) / klines.length : 12;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left 5 cols: Live Spot Watchlist */}
      <section
        aria-label="Live Binance Market Watchlist"
        className="lg:col-span-5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900">Live Spot Markets</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {selectedTicker?.source === 'coingecko-live'
                ? 'CoinGecko Live Feed'
                : 'Binance Vision Public Market Feed'}
            </p>
          </div>
          <button
            type="button"
            onClick={onRefreshMarket}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoadingMarket ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {marketError && (
          <div className="border-b border-rose-200 bg-rose-50 px-5 py-2.5 text-xs text-rose-700">
            {marketError}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-4 py-2.5 font-medium">Pair</th>
                <th className="px-4 py-2.5 font-medium text-right">Last Price</th>
                <th className="px-4 py-2.5 font-medium text-right">24h %</th>
                <th className="px-4 py-2.5 font-medium text-right">24h Vol</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {WATCHED_SYMBOLS.map((sym) => {
                const t = tickers[sym];
                const isSelected = sym === selectedSymbol;
                const pct = t?.priceChangePercent ?? 0;
                return (
                  <tr
                    key={sym}
                    onClick={() => onSelectSymbol(sym)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-sky-50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                      {sym.replace('USDT', '')}
                      <span className="text-slate-400">/USDT</span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-900 tabular-nums">
                      {t ? formatPrice(t.lastPrice) : '—'}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                        pct >= 0 ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {t ? `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%` : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-500 tabular-nums">
                      {t ? formatCompactVolume(t.quoteVolume) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Right 7 cols: Interactive Candlestick Chart & Technical Summary */}
      <section
        aria-label="Live Candlestick Chart and Indicators"
        className="lg:col-span-7 flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-baseline gap-2.5">
              <h2 className="font-display text-base font-semibold text-slate-900">
                {selectedSymbol}
              </h2>
              <span className="font-mono text-lg font-semibold text-slate-950 tabular-nums">
                {selectedTicker ? formatPrice(selectedTicker.lastPrice) : 'Loading...'}
              </span>
              {selectedTicker && (
                <span
                  className={`font-mono text-xs font-semibold tabular-nums ${
                    selectedTicker.priceChangePercent >= 0 ? 'text-emerald-600' : 'text-rose-600'
                  }`}
                >
                  {selectedTicker.priceChangePercent >= 0 ? '+' : ''}
                  {selectedTicker.priceChangePercent.toFixed(2)}%
                </span>
              )}
            </div>
            {technicals && (
              <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
                RSI(14) {technicals.rsi14.toFixed(1)} · EMA9 {formatPrice(technicals.ema9)} · EMA21{' '}
                {formatPrice(technicals.ema21)} · VWAP {formatPrice(technicals.vwap)} · Bias{' '}
                <span
                  className={
                    technicals.trendBias === 'BULLISH'
                      ? 'font-semibold text-emerald-600'
                      : technicals.trendBias === 'BEARISH'
                      ? 'font-semibold text-rose-600'
                      : 'text-slate-700'
                  }
                >
                  {technicals.trendBias}
                </span>
              </p>
            )}
          </div>

          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            {['5m', '15m', '1h', '4h'].map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => onChangeInterval(tf)}
                className={`rounded-md px-2.5 py-1 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  interval === tf
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>

        {/* Candlestick SVG */}
        <div className="mt-4 flex-1 rounded-lg border border-slate-200 bg-slate-50 p-2">
          {klines.length === 0 ? (
            <div className="flex h-[270px] items-center justify-center text-xs text-slate-500">
              Loading live OHLC candles...
            </div>
          ) : (
            <svg viewBox={`0 0 ${width} ${height}`} className="h-[270px] w-full">
              {/* Horizontal reference gridlines */}
              {[0.2, 0.5, 0.8].map((ratio) => {
                const y = padY + ratio * (height - padY * 2);
                const priceAtLine = maxPrice - ratio * range;
                return (
                  <g key={ratio}>
                    <line
                      x1={padX}
                      y1={y}
                      x2={width - padX}
                      y2={y}
                      stroke="#E2E8F0"
                      strokeDasharray="3 4"
                      strokeWidth={1}
                    />
                    <text
                      x={width - padX}
                      y={y - 4}
                      textAnchor="end"
                      fill="#64748B"
                      fontSize="10"
                      style={{ fontFamily: 'JetBrains Mono, monospace' }}
                    >
                      {formatPrice(priceAtLine)}
                    </text>
                  </g>
                );
              })}

              {/* Candles */}
              {klines.map((k, idx) => {
                const cx = padX + idx * stepX + stepX / 2;
                const yHigh = yFor(k.high);
                const yLow = yFor(k.low);
                const yOpen = yFor(k.open);
                const yClose = yFor(k.close);
                const isUp = k.close >= k.open;
                const color = isUp ? '#059669' : '#DC2626';
                const bodyTop = Math.min(yOpen, yClose);
                const bodyHeight = Math.max(2, Math.abs(yClose - yOpen));
                const bodyWidth = Math.max(3, Math.min(10, stepX * 0.58));

                return (
                  <g key={k.openTime}>
                    <line x1={cx} y1={yHigh} x2={cx} y2={yLow} stroke={color} strokeWidth={1.2} />
                    <rect
                      x={cx - bodyWidth / 2}
                      y={bodyTop}
                      width={bodyWidth}
                      height={bodyHeight}
                      rx={1}
                      fill={color}
                    />
                  </g>
                );
              })}
            </svg>
          )}
        </div>
      </section>
    </div>
  );
};
