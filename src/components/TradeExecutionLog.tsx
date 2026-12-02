import React, { useState } from 'react';
import { Download, Search } from 'lucide-react';
import type { MarketTicker, TradeRecord } from '../types/trading';
import { computeUnrealizedPnl, formatPrice, formatTimeShort, formatUsdSigned } from '../utils/quantEngine';

interface TradeExecutionLogProps {
  trades: TradeRecord[];
  tickers: Record<string, MarketTicker>;
  onClosePosition: (tradeId: string) => void;
}

type LedgerFilter = 'ALL' | 'OPEN' | 'CLOSED';

export const TradeExecutionLog: React.FC<TradeExecutionLogProps> = ({
  trades,
  tickers,
  onClosePosition,
}) => {
  const [filter, setFilter] = useState<LedgerFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredTrades = trades
    .filter((t) => {
      if (filter === 'OPEN' && t.status !== 'OPEN') return false;
      if (filter === 'CLOSED' && t.status === 'OPEN') return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          t.symbol.toLowerCase().includes(q) ||
          t.agentName.toLowerCase().includes(q) ||
          t.orderId.toLowerCase().includes(q) ||
          t.side.toLowerCase().includes(q)
        );
      }
      return true;
    })
    .slice()
    .reverse();

  const handleExportCsv = () => {
    const headers = [
      'Timestamp',
      'OrderID',
      'Agent',
      'Symbol',
      'Side',
      'Quantity',
      'EntryPrice',
      'NotionalUSDT',
      'Venue',
      'Status',
      'PnL_USDT',
      'Model',
    ];
    const rows = trades.map((t) => {
      const pnl = t.status === 'OPEN' ? computeUnrealizedPnl(t, tickers) : t.realizedPnl;
      return [
        new Date(t.timestamp).toISOString(),
        t.orderId,
        t.agentName,
        t.symbol,
        t.side,
        t.quantity.toFixed(6),
        t.entryPrice.toFixed(4),
        t.notionalUsdt.toFixed(2),
        t.venue,
        t.status,
        pnl.toFixed(2),
        `"${t.modelUsed.replace(/"/g, '""')}"`,
      ].join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `irshad-v4-trades-${Date.now()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section
      aria-label="Live Trade Execution Ledger"
      className="overflow-hidden rounded-xl border border-slate-800 bg-[#111827]"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 px-5 py-3.5">
        <div>
          <h2 className="font-display text-sm font-semibold text-slate-50">
            Trade Execution Ledger
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Live agent fills, stop-loss / take-profit targets, and mark-to-market P&amp;L
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Segmented Filter */}
          <div className="flex items-center rounded-lg border border-slate-800 bg-[#0B0F17] p-0.5">
            {(['ALL', 'OPEN', 'CLOSED'] as LedgerFilter[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filter === tab ? 'bg-slate-800 text-slate-50' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab === 'ALL' ? 'All Orders' : tab === 'OPEN' ? 'Open Positions' : 'Settled'}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter pair or agent..."
              aria-label="Filter trades by symbol or agent"
              className="w-44 rounded-lg border border-slate-700 bg-[#0B0F17] py-1.5 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <button
            type="button"
            disabled={trades.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Download CSV
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 bg-[#0B0F17]/70 text-slate-400">
              <th className="px-4 py-2.5 font-medium">Time</th>
              <th className="px-4 py-2.5 font-medium">Agent</th>
              <th className="px-4 py-2.5 font-medium">Pair</th>
              <th className="px-4 py-2.5 font-medium">Side</th>
              <th className="px-4 py-2.5 font-medium text-right">Entry</th>
              <th className="px-4 py-2.5 font-medium text-right">Live / Exit</th>
              <th className="px-4 py-2.5 font-medium text-right">SL / TP (R:R)</th>
              <th className="px-4 py-2.5 font-medium text-right">Notional</th>
              <th className="px-4 py-2.5 font-medium">Venue</th>
              <th className="px-4 py-2.5 font-medium text-right">P&amp;L</th>
              <th className="px-4 py-2.5 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {filteredTrades.length === 0 ? (
              <tr>
                <td colSpan={11} className="px-4 py-10 text-center text-slate-400">
                  No executed trades match the current filter. Run a debate round to generate agent orders.
                </td>
              </tr>
            ) : (
              filteredTrades.map((trade) => {
                const livePrice = tickers[trade.symbol]?.lastPrice ?? trade.entryPrice;
                const displayPrice = trade.status === 'CLOSED' && trade.exitPrice ? trade.exitPrice : livePrice;
                const pnl =
                  trade.status === 'OPEN' ? computeUnrealizedPnl(trade, tickers) : trade.realizedPnl;

                const riskDist = Math.abs(trade.entryPrice - trade.stopLossPrice);
                const rewardDist = Math.abs(trade.takeProfitPrice - trade.entryPrice);
                const rr = riskDist > 0 ? rewardDist / riskDist : 2.5;

                return (
                  <tr key={trade.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="px-4 py-2.5 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                      {formatTimeShort(trade.timestamp)}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-100 whitespace-nowrap">
                      {trade.agentName}
                    </td>
                    <td className="px-4 py-2.5 font-mono font-medium text-slate-200 whitespace-nowrap">
                      {trade.symbol}
                    </td>
                    <td className="px-4 py-2.5 font-mono font-semibold whitespace-nowrap">
                      <span className={trade.side === 'BUY' ? 'text-emerald-400' : 'text-rose-400'}>
                        {trade.side}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-200 tabular-nums whitespace-nowrap">
                      {formatPrice(trade.entryPrice)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-300 tabular-nums whitespace-nowrap">
                      {formatPrice(displayPrice)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                      <span className="text-rose-400">{formatPrice(trade.stopLossPrice)}</span>
                      <span className="mx-1 text-slate-600">/</span>
                      <span className="text-emerald-400">{formatPrice(trade.takeProfitPrice)}</span>
                      <span className="ml-1 text-slate-500">(1:{rr.toFixed(1)})</span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-200 tabular-nums whitespace-nowrap">
                      ${trade.notionalUsdt.toFixed(2)}
                    </td>
                    <td className="px-4 py-2.5 text-slate-400 whitespace-nowrap">
                      {trade.venue === 'live'
                        ? 'Binance Live'
                        : trade.venue === 'testnet'
                        ? 'Binance Testnet'
                        : 'Paper Desk'}
                      <span className="mx-1 text-slate-600">·</span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {trade.status === 'OPEN' ? 'Open' : trade.status === 'CLOSED' ? 'Closed' : 'Filled'}
                      </span>
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                        pnl > 0 ? 'text-emerald-400' : pnl < 0 ? 'text-rose-400' : 'text-slate-300'
                      }`}
                    >
                      {formatUsdSigned(pnl)}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      {trade.status === 'OPEN' ? (
                        <button
                          type="button"
                          onClick={() => onClosePosition(trade.id)}
                          className="rounded-md border border-slate-700 bg-[#0B0F17] px-2.5 py-1 text-[11px] font-medium text-slate-200 transition-colors hover:border-slate-500 hover:bg-slate-800"
                        >
                          Close
                        </button>
                      ) : (
                        <span className="font-mono text-[11px] text-slate-500">{trade.orderId}</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};
