import type {
  AgentProfile,
  DebateMessage,
  DebateStance,
  MarketTicker,
  SetupTrigger,
  TechnicalSummary,
  TradeRecord,
  TradeSide,
  TradingSymbol,
} from '../types/trading';

export function formatPrice(price: number): string {
  if (!Number.isFinite(price) || price === 0) return '$0.00';
  if (price >= 1000) {
    return `$${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (price >= 1) {
    return `$${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
  }
  return `$${price.toFixed(5)}`;
}

export function formatUsdSigned(amount: number): string {
  if (!Number.isFinite(amount)) return '$0.00';
  const sign = amount > 0 ? '+' : amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  const decimals = abs > 0 && abs < 0.01 ? 3 : 2;
  return `${sign}$${abs.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatCompactVolume(vol: number): string {
  if (!Number.isFinite(vol) || vol <= 0) return '$0';
  if (vol >= 1_000_000_000) return `$${(vol / 1_000_000_000).toFixed(2)}B`;
  if (vol >= 1_000_000) return `$${(vol / 1_000_000).toFixed(1)}M`;
  if (vol >= 1_000) return `$${(vol / 1_000).toFixed(1)}K`;
  return `$${vol.toFixed(0)}`;
}

export function formatTimeShort(ts: number): string {
  return new Date(ts).toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function computeUnrealizedPnl(trade: TradeRecord, tickers: Record<string, MarketTicker>): number {
  if (trade.status !== 'OPEN') return trade.realizedPnl;
  const ticker = tickers[trade.symbol];
  if (!ticker || ticker.lastPrice <= 0) return 0;
  const delta =
    trade.side === 'BUY'
      ? (ticker.lastPrice - trade.entryPrice) * trade.quantity
      : (trade.entryPrice - ticker.lastPrice) * trade.quantity;
  return Number(delta.toFixed(4));
}

export interface AgentAnalysisOutput {
  stance: DebateStance;
  action: TradeSide;
  symbol: TradingSymbol;
  triggerType: SetupTrigger;
  confidence: number;
  notionalPct: number;
  stopLossPct: number;
  takeProfitPct: number;
  entryPrice: number;
  stopLossPrice: number;
  takeProfitPrice: number;
  riskRewardRatio: number;
  speech: string;
  thesis: string;
  modelUsed: string;
}

export function computeTradeLevels(
  entryPrice: number,
  action: TradeSide,
  stopLossPct: number,
  takeProfitPct: number
) {
  // Capital preservation: cap hard stop-loss tightly between 0.50% and 2.50%
  const safeSlPct = Number(Math.max(0.5, Math.min(2.5, stopLossPct)).toFixed(2));
  const minTpPct = Number((safeSlPct * 2.5).toFixed(2));
  const safeTpPct = Number(Math.max(minTpPct, takeProfitPct).toFixed(2));
  const rr = Number((safeTpPct / safeSlPct).toFixed(2));

  if (action === 'SELL') {
    return {
      stopLossPct: safeSlPct,
      takeProfitPct: safeTpPct,
      stopLossPrice: entryPrice * (1 + safeSlPct / 100),
      takeProfitPrice: entryPrice * (1 - safeTpPct / 100),
      riskRewardRatio: rr,
    };
  }
  return {
    stopLossPct: safeSlPct,
    takeProfitPct: safeTpPct,
    stopLossPrice: entryPrice * (1 - safeSlPct / 100),
    takeProfitPrice: entryPrice * (1 + safeTpPct / 100),
    riskRewardRatio: rr,
  };
}

export interface SignalStrengthAssessment {
  isHighProbability: boolean;
  score: number;
  bias: 'BUY' | 'SELL' | 'NEUTRAL';
  reason: string;
}

/**
 * Evaluates live Binance Spot ticker + technical indicators and rejects weak,
 * choppy, wide-spread, or conflicting setups so capital is preserved first.
 */
export function assessMarketSignalStrength(
  ticker: MarketTicker,
  technicals?: TechnicalSummary
): SignalStrengthAssessment {
  const price = ticker.lastPrice;
  if (!Number.isFinite(price) || price <= 0) {
    return {
      isHighProbability: false,
      score: 0,
      bias: 'NEUTRAL',
      reason: 'Missing live market price feed.',
    };
  }

  if (ticker.spreadBps > 8.0) {
    return {
      isHighProbability: false,
      score: 28,
      bias: 'NEUTRAL',
      reason: `Wide bid-ask spread (${ticker.spreadBps.toFixed(1)} bps > 8.0 bps limit).`,
    };
  }

  if (!technicals) {
    return {
      isHighProbability: false,
      score: 35,
      bias: 'NEUTRAL',
      reason: 'Awaiting live candlestick technicals before risking capital.',
    };
  }

  const { rsi14: rsi, ema9, ema21, vwap, atrPct, vwapDeviationPct, liquiditySweep, rsiDivergence, emaCrossover, trendBias } =
    technicals;

  if (atrPct < 0.08) {
    return {
      isHighProbability: false,
      score: 32,
      bias: 'NEUTRAL',
      reason: `Low-volatility chop (ATR ${atrPct.toFixed(2)}% < 0.08% minimum edge).`,
    };
  }

  if (atrPct > 2.2) {
    return {
      isHighProbability: false,
      score: 30,
      bias: 'NEUTRAL',
      reason: `Excessive volatility spike (ATR ${atrPct.toFixed(2)}% > 2.20% safety cap).`,
    };
  }

  const emaDiffPct = ema21 > 0 ? ((ema9 - ema21) / ema21) * 100 : 0;
  const vwapDiffPct = Number.isFinite(vwapDeviationPct)
    ? vwapDeviationPct
    : vwap > 0
    ? ((price - vwap) / vwap) * 100
    : 0;

  let bullScore = 0;
  let bearScore = 0;
  const bullReasons: string[] = [];
  const bearReasons: string[] = [];

  if (liquiditySweep === 'SWEEP_LOW') {
    bullScore += 38;
    bullReasons.push('swing-low liquidity sweep reclaim');
  } else if (liquiditySweep === 'SWEEP_HIGH') {
    bearScore += 38;
    bearReasons.push('swing-high liquidity sweep rejection');
  }

  if (rsiDivergence === 'BULLISH_DIV') {
    bullScore += 34;
    bullReasons.push('bullish RSI-14 divergence');
  } else if (rsiDivergence === 'BEARISH_DIV') {
    bearScore += 34;
    bearReasons.push('bearish RSI-14 divergence');
  }

  if (emaCrossover === 'BULLISH_CROSS' && rsi < 68) {
    bullScore += 32;
    bullReasons.push('EMA9/EMA21 bullish crossover');
  } else if (emaCrossover === 'BEARISH_CROSS' && rsi > 32) {
    bearScore += 32;
    bearReasons.push('EMA9/EMA21 bearish crossover');
  }

  if (emaDiffPct >= 0.04 && vwapDiffPct >= 0.12 && rsi >= 48 && rsi <= 66 && trendBias === 'BULLISH') {
    bullScore += 48;
    bullReasons.push(`aligned EMA9>EMA21 (+${emaDiffPct.toFixed(2)}%) & VWAP momentum`);
  } else if (emaDiffPct <= -0.04 && vwapDiffPct <= -0.12 && rsi <= 52 && rsi >= 34 && trendBias === 'BEARISH') {
    bearScore += 48;
    bearReasons.push(`aligned EMA9<EMA21 (${emaDiffPct.toFixed(2)}%) & VWAP weakness`);
  }

  if (rsi <= 34 && vwapDiffPct <= -0.55) {
    bullScore += 45;
    bullReasons.push(`oversold RSI ${rsi.toFixed(1)} & stretched VWAP (${vwapDiffPct.toFixed(2)}%)`);
  } else if (rsi >= 66 && vwapDiffPct >= 0.55) {
    bearScore += 45;
    bearReasons.push(`overbought RSI ${rsi.toFixed(1)} & stretched VWAP (+${vwapDiffPct.toFixed(2)}%)`);
  }

  // Bonus for tight spread and clear trend bias agreement
  if (bullScore > 0 && trendBias === 'BULLISH') bullScore += 18;
  if (bearScore > 0 && trendBias === 'BEARISH') bearScore += 18;
  if (bullScore > 0 && ticker.spreadBps <= 4) bullScore += 10;
  if (bearScore > 0 && ticker.spreadBps <= 4) bearScore += 10;

  // Conflicting signals must stand down
  if (bullScore >= 30 && bearScore >= 30) {
    return {
      isHighProbability: false,
      score: 48,
      bias: 'NEUTRAL',
      reason: 'Conflicting bullish and bearish indicators; standing down until signals align.',
    };
  }

  const bestScore = Math.min(96, Math.max(bullScore, bearScore));
  const HIGH_PROBABILITY_THRESHOLD = 62;

  if (bullScore >= HIGH_PROBABILITY_THRESHOLD && bullScore > bearScore) {
    return {
      isHighProbability: true,
      score: Math.max(82, bestScore),
      bias: 'BUY',
      reason: bullReasons.join(' + '),
    };
  }

  if (bearScore >= HIGH_PROBABILITY_THRESHOLD && bearScore > bullScore) {
    return {
      isHighProbability: true,
      score: Math.max(82, bestScore),
      bias: 'SELL',
      reason: bearReasons.join(' + '),
    };
  }

  return {
    isHighProbability: false,
    score: Math.min(60, Math.max(40, bestScore)),
    bias: 'NEUTRAL',
    reason: `Weak setup on ${ticker.symbol} (RSI ${rsi.toFixed(1)}, trend ${trendBias}, EMA diff ${emaDiffPct.toFixed(
      2
    )}%, VWAP dev ${vwapDiffPct.toFixed(2)}%) — no high-probability edge.`,
  };
}

export interface CapitalSafetyAssessment {
  canOpenNewPosition: boolean;
  drawdownHalt: boolean;
  drawdownPct: number;
  openRiskPct: number;
  reserveBufferPct: number;
  riskScaleMultiplier: number;
  statusLabel: 'SAFE' | 'CAUTION' | 'PROTECTED_HALT';
  reason: string;
}

/**
 * Enforces strict portfolio capital preservation:
 * - Halts new entries if equity drawdown hits >= 5% of starting capital (or 3 consecutive losses with drawdown).
 * - Blocks scaling while existing positions are in floating drawdown > 1%.
 * - Enforces <= 4.0% combined open risk at stop-loss across all positions.
 * - Preserves >= 40% cash safety reserve buffer and max 1 active position per symbol (max 3 total).
 */
export function assessCapitalSafety(params: {
  startingEquityUsd: number;
  currentEquityUsd: number;
  availableEquityUsd: number;
  activeExposureUsd: number;
  openRiskUsdt: number;
  unrealizedPnlUsd: number;
  openPositionsCount: number;
  openSymbols?: Iterable<string>;
  targetSymbol?: string;
  proposedRiskUsdt?: number;
  proposedNotionalUsdt?: number;
  consecutiveLosses?: number;
}): CapitalSafetyAssessment {
  const startEq = Math.max(1, params.startingEquityUsd);
  const drawdownPct = Number(Math.max(0, ((startEq - params.currentEquityUsd) / startEq) * 100).toFixed(2));
  const consecutiveLosses = params.consecutiveLosses ?? 0;
  const openRiskPct = Number(((params.openRiskUsdt / startEq) * 100).toFixed(2));
  const reserveBufferPct = Number(
    (Math.max(0, (startEq - params.activeExposureUsd) / startEq) * 100).toFixed(1)
  );
  const openSet = params.openSymbols ? new Set(params.openSymbols) : new Set<string>();

  const drawdownHalt = drawdownPct >= 5.0 || (consecutiveLosses >= 3 && drawdownPct >= 2.5);
  const isCaution = drawdownPct >= 2.0 || consecutiveLosses >= 2 || params.unrealizedPnlUsd < 0;
  const riskScaleMultiplier = drawdownHalt ? 0 : isCaution ? 0.5 : 1.0;

  if (drawdownHalt) {
    return {
      canOpenNewPosition: false,
      drawdownHalt: true,
      drawdownPct,
      openRiskPct,
      reserveBufferPct,
      riskScaleMultiplier: 0,
      statusLabel: 'PROTECTED_HALT',
      reason: `Capital Preservation Circuit Breaker: equity drawdown is ${drawdownPct.toFixed(
        2
      )}% (>= 5.0% limit). All new entries halted.`,
    };
  }

  if (params.unrealizedPnlUsd < -(startEq * 0.01)) {
    return {
      canOpenNewPosition: false,
      drawdownHalt: false,
      drawdownPct,
      openRiskPct,
      reserveBufferPct,
      riskScaleMultiplier,
      statusLabel: 'CAUTION',
      reason: `Existing open positions show floating drawdown (${formatUsdSigned(
        params.unrealizedPnlUsd
      )}); scaling blocked until capital is safe.`,
    };
  }

  if (params.targetSymbol && openSet.has(params.targetSymbol)) {
    return {
      canOpenNewPosition: false,
      drawdownHalt: false,
      drawdownPct,
      openRiskPct,
      reserveBufferPct,
      riskScaleMultiplier,
      statusLabel: isCaution ? 'CAUTION' : 'SAFE',
      reason: `Position already open on ${params.targetSymbol}; duplicate exposure blocked to protect capital.`,
    };
  }

  if (params.openPositionsCount >= 3) {
    return {
      canOpenNewPosition: false,
      drawdownHalt: false,
      drawdownPct,
      openRiskPct,
      reserveBufferPct,
      riskScaleMultiplier,
      statusLabel: 'CAUTION',
      reason: `Maximum 3 concurrent open positions active; preserving capital buffer.`,
    };
  }

  const nextRisk = params.proposedRiskUsdt ?? 0;
  if (params.openRiskUsdt + nextRisk > startEq * 0.04) {
    return {
      canOpenNewPosition: false,
      drawdownHalt: false,
      drawdownPct,
      openRiskPct,
      reserveBufferPct,
      riskScaleMultiplier,
      statusLabel: 'CAUTION',
      reason: `Open portfolio risk (${openRiskPct.toFixed(
        2
      )}%) would exceed 4.0% capital preservation limit.`,
    };
  }

  const nextNotional = params.proposedNotionalUsdt ?? 0;
  if (params.activeExposureUsd + nextNotional > startEq * 0.6) {
    return {
      canOpenNewPosition: false,
      drawdownHalt: false,
      drawdownPct,
      openRiskPct,
      reserveBufferPct,
      riskScaleMultiplier,
      statusLabel: 'CAUTION',
      reason: `Reserve protection active: must keep at least 40% of $${startEq.toFixed(
        2
      )} equity in safe cash reserve.`,
    };
  }

  return {
    canOpenNewPosition: true,
    drawdownHalt: false,
    drawdownPct,
    openRiskPct,
    reserveBufferPct,
    riskScaleMultiplier,
    statusLabel: isCaution ? 'CAUTION' : 'SAFE',
    reason: isCaution
      ? 'Caution mode active (sizing halved to 0.75% max risk per trade).'
      : 'Account capital healthy and within strict protection thresholds.',
  };
}

export interface CapitalRiskContext {
  startingEquityUsd: number;
  currentEquityUsd?: number;
  availableEquityUsd: number;
  activeExposureUsd?: number;
  openRiskUsdt?: number;
  unrealizedPnlUsd?: number;
  openPositionsCount?: number;
  openSymbols?: string[];
  consecutiveLosses?: number;
  maxTradeUsdt: number;
  venue: 'paper' | 'testnet' | 'live';
}

export interface OrderSizingResult {
  notionalUsdt: number;
  riskUsdt: number;
  capitalRiskPct: number;
  capitalAllocationPct: number;
  effectiveOrderCapUsd: number;
  canExecute: boolean;
  reason?: string;
}

/**
 * Computes order notional and risk ratios directly from the desk's starting capital.
 * - Caps single-order allocation at min(maxTradeUsdt, 50% of starting capital) on Paper Desk.
 * - Enforces a 1.5% max single-trade capital risk ceiling (halved to 0.75% in caution mode).
 * - Preserves at least a 40% cash safety reserve on Paper Desk.
 */
export function computeEquityOrderSizing(args: {
  startingEquityUsd: number;
  availableEquityUsd: number;
  activeExposureUsd?: number;
  maxTradeUsdt: number;
  notionalPct: number;
  stopLossPct: number;
  riskScaleMultiplier?: number;
  venue: 'paper' | 'testnet' | 'live';
}): OrderSizingResult {
  const equityBase = Math.max(1, args.startingEquityUsd);
  const safeSlPct = Math.max(0.5, Math.min(2.5, args.stopLossPct || 1.2));
  const safeNotionalPct = Math.max(15, Math.min(100, args.notionalPct || 50));
  const scale = args.riskScaleMultiplier ?? 1;

  if (scale <= 0) {
    return {
      notionalUsdt: 0,
      riskUsdt: 0,
      capitalRiskPct: 0,
      capitalAllocationPct: 0,
      effectiveOrderCapUsd: 0,
      canExecute: false,
      reason: 'Capital preservation halt active; sizing set to zero.',
    };
  }

  if (args.venue !== 'paper') {
    const rawExchangeUsdt = ((args.maxTradeUsdt * safeNotionalPct) / 100) * scale;
    const notionalUsdt = Number(Math.min(25000, Math.max(10, rawExchangeUsdt)).toFixed(2));
    const riskUsdt = Number((notionalUsdt * (safeSlPct / 100)).toFixed(4));
    return {
      notionalUsdt,
      riskUsdt,
      capitalRiskPct: Number(((riskUsdt / equityBase) * 100).toFixed(2)),
      capitalAllocationPct: Number(((notionalUsdt / equityBase) * 100).toFixed(1)),
      effectiveOrderCapUsd: args.maxTradeUsdt,
      canExecute: true,
    };
  }

  // Paper Desk: strictly anchored to starting capital (e.g. $20.00) with 40% reserve protection
  const effectiveOrderCapUsd = Number(
    Math.min(Math.max(0.5, args.maxTradeUsdt), equityBase * 0.5).toFixed(2)
  );
  const minPaperOrderUsd = Number(Math.max(0.25, Math.min(1, equityBase * 0.02)).toFixed(2));
  const maxRemainingExposure = Math.max(0, equityBase * 0.6 - (args.activeExposureUsd ?? 0));
  const deployableCash = Math.min(args.availableEquityUsd, maxRemainingExposure);

  if (deployableCash < minPaperOrderUsd) {
    return {
      notionalUsdt: 0,
      riskUsdt: 0,
      capitalRiskPct: 0,
      capitalAllocationPct: 0,
      effectiveOrderCapUsd,
      canExecute: false,
      reason: `Deployable safe capital ($${Math.max(0, deployableCash).toFixed(
        2
      )}) is below minimum safe order size ($${minPaperOrderUsd.toFixed(2)}).`,
    };
  }

  const convictionNotional = (effectiveOrderCapUsd * safeNotionalPct) / 100;
  // Max 1.5% of starting capital risked on a single stop-loss (0.75% when scaled down in caution)
  const maxRiskBudgetUsd = equityBase * 0.015 * scale;
  const riskCappedNotional = maxRiskBudgetUsd / (safeSlPct / 100);

  const targetNotional = Math.min(convictionNotional, riskCappedNotional, deployableCash);
  const finalNotional = Number(
    Math.min(deployableCash, Math.max(minPaperOrderUsd, targetNotional)).toFixed(2)
  );
  const riskUsdt = Number((finalNotional * (safeSlPct / 100)).toFixed(4));

  return {
    notionalUsdt: finalNotional,
    riskUsdt,
    capitalRiskPct: Number(((riskUsdt / equityBase) * 100).toFixed(2)),
    capitalAllocationPct: Number(((finalNotional / equityBase) * 100).toFixed(1)),
    effectiveOrderCapUsd,
    canExecute: finalNotional >= minPaperOrderUsd,
  };
}

/**
 * Deterministic institutional quantitative engine operating over live Binance Spot tickers & klines.
 * Enforces high-probability setup gating, immediate stand-down on weak signals, tight protective SL,
 * minimum 1:2.5 risk-to-reward targets, and strict capital preservation sizing.
 */
export function runQuantPreviewAnalysis(
  agent: AgentProfile,
  ticker: MarketTicker,
  technicals: TechnicalSummary | undefined,
  recentDebate: DebateMessage[],
  capitalContext?: CapitalRiskContext
): AgentAnalysisOutput {
  const price = ticker.lastPrice;
  const rsi = technicals?.rsi14 ?? 50;
  const ema9 = technicals?.ema9 || price;
  const ema21 = technicals?.ema21 || price;
  const vwap = technicals?.vwap || price;
  const atrPct = technicals?.atrPct ?? 0.75;
  const emaDiffPct = ema21 > 0 ? ((ema9 - ema21) / ema21) * 100 : 0;
  const vwapDiffPct = technicals?.vwapDeviationPct ?? (vwap > 0 ? ((price - vwap) / vwap) * 100 : 0);
  const sweep = technicals?.liquiditySweep ?? 'NONE';
  const div = technicals?.rsiDivergence ?? 'NONE';
  const cross = technicals?.emaCrossover ?? 'NONE';
  const dynamicSl = Number(
    Math.max(0.5, Math.min(2.5, technicals?.dynamicStopPct ?? atrPct * 1.45)).toFixed(2)
  );
  const dynamicTp = Number(Math.max(dynamicSl * 2.5, technicals?.asymmetricTpPct ?? dynamicSl * 2.6).toFixed(2));

  const signalHealth = assessMarketSignalStrength(ticker, technicals);
  const safety = capitalContext
    ? assessCapitalSafety({
        startingEquityUsd: capitalContext.startingEquityUsd,
        currentEquityUsd: capitalContext.currentEquityUsd ?? capitalContext.startingEquityUsd,
        availableEquityUsd: capitalContext.availableEquityUsd,
        activeExposureUsd: capitalContext.activeExposureUsd ?? 0,
        openRiskUsdt: capitalContext.openRiskUsdt ?? 0,
        unrealizedPnlUsd: capitalContext.unrealizedPnlUsd ?? 0,
        openPositionsCount: capitalContext.openPositionsCount ?? 0,
        openSymbols: capitalContext.openSymbols,
        targetSymbol: ticker.symbol,
        consecutiveLosses: capitalContext.consecutiveLosses ?? 0,
      })
    : null;

  const lastPeer = recentDebate[recentDebate.length - 1];

  let action: TradeSide = 'HOLD';
  let stance: DebateStance = 'PROPOSE';
  let triggerType: SetupTrigger = 'CONSENSUS';
  let confidence = 60;
  let notionalPct = 45;
  const stopLossPct = dynamicSl;
  let takeProfitPct = dynamicTp;
  let speech = '';
  let thesis = '';

  // Gate 1: Capital Preservation Safety Check (Halts additions unless capital is completely safe)
  if (safety && !safety.canOpenNewPosition) {
    const levels = computeTradeLevels(price, 'BUY', stopLossPct, takeProfitPct);
    return {
      stance: 'VETO',
      action: 'HOLD',
      symbol: ticker.symbol,
      triggerType: 'CONSENSUS',
      confidence: 90,
      notionalPct: 0,
      stopLossPct: levels.stopLossPct,
      takeProfitPct: levels.takeProfitPct,
      entryPrice: price,
      stopLossPrice: levels.stopLossPrice,
      takeProfitPrice: levels.takeProfitPrice,
      riskRewardRatio: levels.riskRewardRatio,
      speech: `CAPITAL SHIELD VETO on ${ticker.symbol}: ${safety.reason} Standing down.`,
      thesis: `Capital preservation gate active (${safety.statusLabel}): preserving $${capitalContext?.startingEquityUsd.toFixed(
        2
      )} equity buffer.`,
      modelUsed: 'Quant Rule Engine (Capital Shield)',
    };
  }

  // Gate 2: Sentinel-05 audits peers and enforces strict risk + weak-signal vetoes
  if (agent.id === 'agent-05') {
    const activePeers = recentDebate.slice(-8);
    const highConviction = activePeers.filter(
      (m) => m.proposedAction !== 'HOLD' && m.confidence >= 82 && m.stance !== 'VETO'
    );

    if (!signalHealth.isHighProbability) {
      stance = 'VETO';
      action = 'HOLD';
      triggerType = 'MEAN_REVERSION';
      confidence = 88;
      notionalPct = 0;
      speech = `VETO on ${ticker.symbol}: ${signalHealth.reason} Halting execution to protect capital.`;
      thesis = `Risk Officer blocked low-probability entry; protective capital preservation active.`;
    } else if (highConviction.length > 0) {
      const targetMsg = highConviction[highConviction.length - 1];
      stance = 'AGREE';
      action = 'HOLD'; // Risk officer audits & approves without opening a duplicate order
      triggerType = targetMsg.triggerType || 'CONSENSUS';
      confidence = 86;
      notionalPct = 45;
      const lvls = computeTradeLevels(price, targetMsg.proposedAction === 'SELL' ? 'SELL' : 'BUY', stopLossPct, takeProfitPct);
      speech = `RISK APPROVED for ${targetMsg.symbol} ${targetMsg.proposedAction}: ATR ${atrPct.toFixed(
        2
      )}% -> Protective SL ${formatPrice(lvls.stopLossPrice)} (-${lvls.stopLossPct}%), TP ${formatPrice(
        lvls.takeProfitPrice
      )} (1:${lvls.riskRewardRatio} R:R).`;
      thesis = `Capital safety verified (${safety ? safety.statusLabel : 'SAFE'}) with hard ${lvls.stopLossPct}% stop-loss.`;
    } else {
      stance = 'PROPOSE';
      action = 'HOLD';
      confidence = 70;
      speech = `Risk guard active on ${ticker.symbol} (ATR ${atrPct.toFixed(
        2
      )}%, SL ${stopLossPct}%). Awaiting >= 82% high-probability peer trigger.`;
      thesis = `No confirmed peer setup meets capital-preservation thresholds.`;
    }
  } else if (!signalHealth.isHighProbability) {
    // Gate 3: Immediate stand-down on weak/choppy/conflicting signals for all trading desks
    stance = 'VETO';
    action = 'HOLD';
    triggerType = 'CONSENSUS';
    confidence = signalHealth.score;
    notionalPct = 0;
    speech = `WEAK SIGNAL — STANDING DOWN on ${ticker.symbol} @ ${formatPrice(price)}: ${signalHealth.reason}`;
    thesis = `Capital preservation discipline: refusing low-probability noise to avoid stop-loss erosion.`;
  } else if (agent.id === 'agent-06' || sweep !== 'NONE') {
    // Pulse-06 or confirmed Liquidity Sweep
    if (signalHealth.bias === 'BUY' && (sweep === 'SWEEP_LOW' || (rsi <= 35 && vwapDiffPct <= -0.55))) {
      action = 'BUY';
      stance = 'PROPOSE';
      triggerType = 'LIQUIDITY_SWEEP';
      confidence = Math.max(84, signalHealth.score);
      notionalPct = 60;
      const lvls = computeTradeLevels(price, action, stopLossPct, takeProfitPct * 1.05);
      takeProfitPct = lvls.takeProfitPct;
      speech = `HIGH-PROB SWEEP LONG on ${ticker.symbol} @ ${formatPrice(price)} (${signalHealth.reason}). Hard SL ${formatPrice(
        lvls.stopLossPrice
      )} (-${lvls.stopLossPct}%) | TP ${formatPrice(lvls.takeProfitPrice)} (1:${lvls.riskRewardRatio}).`;
      thesis = `Confirmed swing-low sweep reclaim with tight ${lvls.stopLossPct}% capital-protection stop.`;
    } else if (signalHealth.bias === 'SELL' && (sweep === 'SWEEP_HIGH' || (rsi >= 65 && vwapDiffPct >= 0.55))) {
      action = 'SELL';
      stance = lastPeer?.proposedAction === 'BUY' ? 'CHALLENGE' : 'PROPOSE';
      triggerType = 'LIQUIDITY_SWEEP';
      confidence = Math.max(83, signalHealth.score);
      notionalPct = 55;
      const lvls = computeTradeLevels(price, action, stopLossPct, takeProfitPct * 1.05);
      takeProfitPct = lvls.takeProfitPct;
      speech = `HIGH-PROB SWEEP SHORT on ${ticker.symbol} @ ${formatPrice(price)} (${signalHealth.reason}). Hard SL ${formatPrice(
        lvls.stopLossPrice
      )} (+${lvls.stopLossPct}%) | TP ${formatPrice(lvls.takeProfitPrice)} (1:${lvls.riskRewardRatio}).`;
      thesis = `Confirmed buy-side sweep failure with tight ${lvls.stopLossPct}% protective stop.`;
    } else {
      action = 'HOLD';
      stance = 'PROPOSE';
      triggerType = 'LIQUIDITY_SWEEP';
      confidence = 60;
      speech = `Standing down on ${ticker.symbol}: no confirmed sweep edge at ${formatPrice(price)}.`;
      thesis = `Preserving capital until swing extremes sweep cleanly.`;
    }
  } else if (agent.id === 'agent-09' || agent.id === 'agent-02' || div !== 'NONE') {
    // Mean-Reversion / Volatility / RSI-14 Divergence (high-probability only)
    if (signalHealth.bias === 'BUY' && (div === 'BULLISH_DIV' || (rsi <= 34 && vwapDiffPct <= -0.55))) {
      action = 'BUY';
      stance = lastPeer?.proposedAction === 'SELL' ? 'CHALLENGE' : 'PROPOSE';
      triggerType = div === 'BULLISH_DIV' ? 'RSI_DIVERGENCE' : 'MEAN_REVERSION';
      confidence = Math.max(84, signalHealth.score);
      notionalPct = 55;
      const lvls = computeTradeLevels(price, action, stopLossPct, takeProfitPct);
      speech = `HIGH-PROB ${div === 'BULLISH_DIV' ? 'BULLISH RSI DIV' : 'VWAP SNAPBACK'} on ${
        ticker.symbol
      } (RSI ${rsi.toFixed(1)}, dev ${vwapDiffPct.toFixed(2)}%). LONG ${formatPrice(price)} | Hard SL ${formatPrice(
        lvls.stopLossPrice
      )} | TP ${formatPrice(lvls.takeProfitPrice)} (1:${lvls.riskRewardRatio}).`;
      thesis = `High-probability oversold divergence protected by ${lvls.stopLossPct}% stop-loss.`;
    } else if (signalHealth.bias === 'SELL' && (div === 'BEARISH_DIV' || (rsi >= 66 && vwapDiffPct >= 0.55))) {
      action = 'SELL';
      stance = lastPeer?.proposedAction === 'BUY' ? 'CHALLENGE' : 'PROPOSE';
      triggerType = div === 'BEARISH_DIV' ? 'RSI_DIVERGENCE' : 'MEAN_REVERSION';
      confidence = Math.max(83, signalHealth.score);
      notionalPct = 55;
      const lvls = computeTradeLevels(price, action, stopLossPct, takeProfitPct);
      speech = `HIGH-PROB ${div === 'BEARISH_DIV' ? 'BEARISH RSI DIV' : 'OVEREXTENDED VWAP'} on ${
        ticker.symbol
      } (RSI ${rsi.toFixed(1)}, +${vwapDiffPct.toFixed(2)}%). SHORT ${formatPrice(price)} | Hard SL ${formatPrice(
        lvls.stopLossPrice
      )} | TP ${formatPrice(lvls.takeProfitPrice)} (1:${lvls.riskRewardRatio}).`;
      thesis = `High-probability overbought fade protected by ${lvls.stopLossPct}% stop-loss.`;
    } else {
      action = 'HOLD';
      stance = 'PROPOSE';
      triggerType = 'MEAN_REVERSION';
      confidence = 61;
      speech = `HOLDING on ${ticker.symbol}: RSI ${rsi.toFixed(1)} and VWAP (${vwapDiffPct.toFixed(
        2
      )}%) lack statistical extreme for safe entry.`;
      thesis = `Refusing low-probability mid-range reversion trades to preserve capital.`;
    }
  } else if (agent.id === 'agent-10') {
    // Nexus-10: Executes ONLY when strong directional quorum aligns with high-probability signal & safe capital
    const floorVotes = recentDebate.slice(-9);
    const buys = floorVotes.filter((m) => m.proposedAction === 'BUY' && m.confidence >= 82).length;
    const sells = floorVotes.filter((m) => m.proposedAction === 'SELL' && m.confidence >= 82).length;
    const vetoes = floorVotes.filter((m) => m.stance === 'VETO').length;

    if (vetoes >= 2) {
      action = 'HOLD';
      stance = 'VETO';
      triggerType = 'CONSENSUS';
      confidence = 88;
      speech = `CONSENSUS HALT on ${ticker.symbol}: ${vetoes} capital-preservation vetoes active on the floor.`;
      thesis = `Standing down until peer risk vetoes clear and signals strengthen.`;
    } else if (signalHealth.bias === 'BUY' && buys >= 2 && buys > sells) {
      action = 'BUY';
      stance = 'EXECUTE';
      triggerType = cross === 'BULLISH_CROSS' ? 'EMA_CROSSOVER' : 'CONSENSUS';
      confidence = Math.min(95, Math.max(84, signalHealth.score + buys * 2));
      notionalPct = 65;
      const lvls = computeTradeLevels(price, action, stopLossPct, takeProfitPct);
      speech = `HIGH-PROBABILITY CONSENSUS (${buys}B/${sells}S): LONG ${ticker.symbol} @ ${formatPrice(
        price
      )} | Hard SL ${formatPrice(lvls.stopLossPrice)} (-${lvls.stopLossPct}%) | TP ${formatPrice(
        lvls.takeProfitPrice
      )} (1:${lvls.riskRewardRatio} R:R).`;
      thesis = `Multi-desk quorum confirmed (${signalHealth.reason}) with strict capital protection.`;
    } else if (signalHealth.bias === 'SELL' && sells >= 2 && sells > buys) {
      action = 'SELL';
      stance = 'EXECUTE';
      triggerType = cross === 'BEARISH_CROSS' ? 'EMA_CROSSOVER' : 'CONSENSUS';
      confidence = Math.min(94, Math.max(84, signalHealth.score + sells * 2));
      notionalPct = 60;
      const lvls = computeTradeLevels(price, action, stopLossPct, takeProfitPct);
      speech = `HIGH-PROBABILITY CONSENSUS (${buys}B/${sells}S): SHORT ${ticker.symbol} @ ${formatPrice(
        price
      )} | Hard SL ${formatPrice(lvls.stopLossPrice)} (+${lvls.stopLossPct}%) | TP ${formatPrice(
        lvls.takeProfitPrice
      )} (1:${lvls.riskRewardRatio} R:R).`;
      thesis = `Multi-desk quorum confirmed (${signalHealth.reason}) with strict capital protection.`;
    } else {
      action = 'HOLD';
      stance = 'VETO';
      triggerType = 'CONSENSUS';
      confidence = 62;
      speech = `CONSENSUS STAND-DOWN (${buys}B/${sells}S) on ${ticker.symbol}: insufficient high-probability quorum. Holding cash safely.`;
      thesis = `Capital preservation override: requiring >= 2 high-probability peer confirmations before entry.`;
    }
  } else {
    // Macro, Orderflow, Arbitrage, Microstructure, Regime (Only act on confirmed high-probability bias)
    if (signalHealth.bias === 'BUY') {
      action = 'BUY';
      stance = lastPeer?.proposedAction === 'BUY' ? 'AGREE' : 'PROPOSE';
      triggerType = cross === 'BULLISH_CROSS' ? 'EMA_CROSSOVER' : vwapDiffPct > 0 ? 'BREAKOUT' : 'VWAP_DEVIATION';
      confidence = Math.min(93, Math.max(83, signalHealth.score));
      notionalPct = 55;
      const lvls = computeTradeLevels(price, action, stopLossPct, takeProfitPct);
      speech = `HIGH-PROB LONG ${ticker.symbol} @ ${formatPrice(price)} (${signalHealth.reason}). Hard SL ${formatPrice(
        lvls.stopLossPrice
      )} (-${lvls.stopLossPct}%) | TP ${formatPrice(lvls.takeProfitPrice)} (1:${lvls.riskRewardRatio}).`;
      thesis = `${agent.specialty}: High-probability bullish confluence with ${lvls.stopLossPct}% protective stop.`;
    } else if (signalHealth.bias === 'SELL') {
      action = 'SELL';
      stance = lastPeer?.proposedAction === 'BUY' ? 'CHALLENGE' : 'PROPOSE';
      triggerType = cross === 'BEARISH_CROSS' ? 'EMA_CROSSOVER' : 'BREAKOUT';
      confidence = Math.min(92, Math.max(83, signalHealth.score));
      notionalPct = 55;
      const lvls = computeTradeLevels(price, action, stopLossPct, takeProfitPct);
      speech = `HIGH-PROB SHORT ${ticker.symbol} @ ${formatPrice(price)} (${signalHealth.reason}). Hard SL ${formatPrice(
        lvls.stopLossPrice
      )} (+${lvls.stopLossPct}%) | TP ${formatPrice(lvls.takeProfitPrice)} (1:${lvls.riskRewardRatio}).`;
      thesis = `${agent.specialty}: High-probability bearish confluence with ${lvls.stopLossPct}% protective stop.`;
    } else {
      action = 'HOLD';
      stance = 'VETO';
      triggerType = 'CONSENSUS';
      confidence = 58;
      speech = `HOLDING ${ticker.symbol} @ ${formatPrice(price)}: weak directional edge (EMA diff ${emaDiffPct.toFixed(
        2
      )}%). Preserving capital.`;
      thesis = `${agent.specialty}: Standing down until high-probability setup forms.`;
    }
  }

  const finalActionForLevels: 'BUY' | 'SELL' = action === 'SELL' ? 'SELL' : 'BUY';
  const levels = computeTradeLevels(price, finalActionForLevels, stopLossPct, takeProfitPct);

  let calibratedThesis = thesis;
  if (capitalContext && action !== 'HOLD') {
    const sizing = computeEquityOrderSizing({
      startingEquityUsd: capitalContext.startingEquityUsd,
      availableEquityUsd: capitalContext.availableEquityUsd,
      activeExposureUsd: capitalContext.activeExposureUsd,
      maxTradeUsdt: capitalContext.maxTradeUsdt,
      notionalPct,
      stopLossPct: levels.stopLossPct,
      riskScaleMultiplier: safety?.riskScaleMultiplier ?? 1,
      venue: capitalContext.venue,
    });
    if (sizing.canExecute) {
      calibratedThesis = `${thesis} Sized $${sizing.notionalUsdt.toFixed(2)} (${sizing.capitalAllocationPct}% of $${capitalContext.startingEquityUsd.toFixed(2)} equity, ${sizing.capitalRiskPct}% capital risk).`;
    }
  }

  return {
    stance,
    action,
    symbol: ticker.symbol,
    triggerType,
    confidence,
    notionalPct,
    stopLossPct: levels.stopLossPct,
    takeProfitPct: levels.takeProfitPct,
    entryPrice: price,
    stopLossPrice: levels.stopLossPrice,
    takeProfitPrice: levels.takeProfitPrice,
    riskRewardRatio: levels.riskRewardRatio,
    speech,
    thesis: calibratedThesis,
    modelUsed: 'Quant Rule Engine (Capital Shield)',
  };
}
