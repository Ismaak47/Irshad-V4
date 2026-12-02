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
  const totalVolume = trades.reduce((acc, t) => acc + t.notionalUsdt, 0);

  const venueLabel =
    venue === 'live'
      ? 'Binance Live Spot'
      : venue === 'testnet'
      ? 'Binance Spot Testnet'
      : 'Paper Desk (Live Prices)';

  const pnlColor =
    totalPnl > 0 ? 'text-emerald-400' : totalPnl < 0 ? 'text-rose-400' : 'text-slate-100';

  return (
    <section
      aria-label="Portfolio Performance Summary"
      className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-800 bg-slate-800 sm:grid-cols-3 lg:grid-cols-5"
    >
      <div className="bg-[#111827] px-5 py-4">
        <div className="text-xs font-medium text-slate-400">Net Desk Equity</div>
        <div className="mt-1.5 font-mono text-xl font-semibold text-slate-50 tabular-nums">
          ${netEquity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </div>
        <div className="mt-1 text-xs text-slate-400 truncate">{venueLabel}</div>
      </div>

      <div className="bg-[#111827] px-5 py-4">
        <div className="text-xs font-medium text-slate-400">Total P&amp;L (Realized + Live)</div>
        <div className={`mt-1.5 font-mono text-xl font-semibold tabular-nums ${pnlColor}`}>
          {formatUsdSigned(totalPnl)}
        </div>
        <div className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
          {returnPct >= 0 ? '+' : ''}
          {returnPct.toFixed(2)}% return
        </div>
      </div>

      <div className="bg-[#111827] px-5 py-4">
        <div className="text-xs font-medium text-slate-400">Win Rate (Closed)</div>
        <div className="mt-1.5 font-mono text-xl font-semibold text-slate-50 tabular-nums">
          {closedTrades.length > 0 ? `${winRate.toFixed(1)}%` : '—'}
        </div>
        <div className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
          {winningClosed}W / {closedTrades.length - winningClosed}L settled
        </div>
      </div>

      <div className="bg-[#111827] px-5 py-4">
        <div className="text-xs font-medium text-slate-400">Open Exposure</div>
        <div className="mt-1.5 font-mono text-xl font-semibold text-slate-50 tabular-nums">
          ${activeExposure.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </div>
        <div className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
          {openTrades.length} active position{openTrades.length === 1 ? '' : 's'}
        </div>
      </div>

      <div className="col-span-2 bg-[#111827] px-5 py-4 sm:col-span-1">
        <div className="text-xs font-medium text-slate-400">Executed Volume</div>
        <div className="mt-1.5 font-mono text-xl font-semibold text-slate-50 tabular-nums">
          ${totalVolume.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
        </div>
        <div className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
          {trades.length} order{trades.length === 1 ? '' : 's'} logged
        </div>
      </div>
    </section>
  );
};
