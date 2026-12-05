import React from 'react';
import type { ExecutionVenue, MarketTicker, TradeRecord } from '../types/trading';
import { computeUnrealizedPnl, formatUsdSigned } from '../utils/quantEngine';

interface PerformanceMetricsStripProps {
  trades: TradeRecord[];
  tickers: Record<string, MarketTicker>;
  startingBalance: number;
  venue: ExecutionVenue;
}

export const PerformanceMetricsStrip: React.FC<PerformanceMetricsStripProps> = ({
  trades,
  tickers,
  startingBalance,
  venue,
}) => {
  const closedTrades = trades.filter((t) => t.status === 'CLOSED');
  const openTrades = trades.filter((t) => t.status === 'OPEN');

  const realizedPnl = closedTrades.reduce((acc, t) => acc + t.realizedPnl, 0);
  const unrealizedPnl = openTrades.reduce((acc, t) => acc + computeUnrealizedPnl(t, tickers), 0);
  const totalPnl = realizedPnl + unrealizedPnl;
  const netEquity = startingBalance + totalPnl;
  const returnPct = startingBalance > 0 ? (totalPnl / startingBalance) * 100 : 0;

  const winningClosed = closedTrades.filter((t) => t.realizedPnl > 0).length;
  const winRate = closedTrades.length > 0 ? (winningClosed / closedTrades.length) * 100 : 0;
  const activeExposure = openTrades.reduce((acc, t) => acc + t.notionalUsdt, 0);
  const openRiskUsdt = openTrades.reduce((acc, t) => {
    if (typeof t.riskUsdt === 'number') return acc + t.riskUsdt;
    const slDistPct = t.entryPrice > 0 ? Math.abs(t.entryPrice - t.stopLossPrice) / t.entryPrice : 0.015;
    return acc + t.notionalUsdt * slDistPct;
  }, 0);
  const capitalUtilPct = startingBalance > 0 ? (activeExposure / startingBalance) * 100 : 0;
  const portfolioRiskPct = startingBalance > 0 ? (openRiskUsdt / startingBalance) * 100 : 0;
  const drawdownPct = startingBalance > 0 ? Math.max(0, ((startingBalance - netEquity) / startingBalance) * 100) : 0;
  const shieldLabel =
    drawdownPct >= 5
      ? 'Drawdown Halt'
      : portfolioRiskPct >= 3.8 || capitalUtilPct >= 58 || unrealizedPnl < -(startingBalance * 0.01)
      ? 'Caution Cap'
      : 'Capital Safe';
  const shieldClass =
    drawdownPct >= 5
      ? 'font-semibold text-rose-600'
      : shieldLabel === 'Caution Cap'
      ? 'font-semibold text-amber-600'
      : 'font-semibold text-emerald-600';
  const totalVolume = trades.reduce((acc, t) => acc + t.notionalUsdt, 0);

  const venueLabel =
    venue === 'live'
      ? 'Binance Live Spot'
      : venue === 'testnet'
      ? 'Binance Spot Testnet'
      : `Paper Desk · $${startingBalance.toFixed(2)} start`;

  const pnlColor =
    totalPnl > 0 ? 'text-emerald-600' : totalPnl < 0 ? 'text-rose-600' : 'text-slate-900';

  return (
    <section
      aria-label="Portfolio Performance Summary"
      className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 shadow-xs sm:grid-cols-3 lg:grid-cols-5"
    >
      <div className="bg-white px-5 py-4">
        <div className="text-xs font-medium text-slate-500">Net Desk Equity</div>
        <div className="mt-1.5 font-mono text-xl font-semibold text-slate-900 tabular-nums">
          ${netEquity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </div>
        <div className="mt-1 text-xs text-slate-500 truncate">{venueLabel}</div>
      </div>

      <div className="bg-white px-5 py-4">
        <div className="text-xs font-medium text-slate-500">Total P&amp;L (Realized + Live)</div>
        <div className={`mt-1.5 font-mono text-xl font-semibold tabular-nums ${pnlColor}`}>
          {formatUsdSigned(totalPnl)}
        </div>
        <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
          {returnPct >= 0 ? '+' : ''}
          {returnPct.toFixed(2)}% on ${startingBalance.toFixed(2)}
        </div>
      </div>

      <div className="bg-white px-5 py-4">
        <div className="text-xs font-medium text-slate-500">Win Rate (Closed)</div>
        <div className="mt-1.5 font-mono text-xl font-semibold text-slate-900 tabular-nums">
          {closedTrades.length > 0 ? `${winRate.toFixed(1)}%` : '—'}
        </div>
        <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
          {winningClosed}W / {closedTrades.length - winningClosed}L settled
        </div>
      </div>

      <div className="bg-white px-5 py-4">
        <div className="text-xs font-medium text-slate-500">Open Exposure &amp; Risk</div>
        <div className="mt-1.5 font-mono text-xl font-semibold text-slate-900 tabular-nums">
          ${activeExposure.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </div>
        <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
          {openTrades.length} pos · {portfolioRiskPct.toFixed(2)}% risk ·{' '}
          <span className={shieldClass}>{shieldLabel}</span>
        </div>
      </div>

      <div className="col-span-2 bg-white px-5 py-4 sm:col-span-1">
        <div className="text-xs font-medium text-slate-500">Executed Volume</div>
        <div className="mt-1.5 font-mono text-xl font-semibold text-slate-900 tabular-nums">
          ${totalVolume.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </div>
        <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
          {trades.length} order{trades.length === 1 ? '' : 's'} logged
        </div>
      </div>
    </section>
  );
};
