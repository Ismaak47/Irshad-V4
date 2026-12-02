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
  return `${sign}$${Math.abs(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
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
  return Number(delta.toFixed(2));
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
  const safeSlPct = Number(Math.max(0.5, Math.min(5.0, stopLossPct)).toFixed(2));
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

/**
 * Deterministic institutional quantitative engine operating over live Binance Spot tickers & klines.
 * Enforces ATR-calibrated dynamic stop-losses and minimum 1:2.5 risk-to-reward targets.
 */
export function runQuantPreviewAnalysis(
  agent: AgentProfile,
  ticker: MarketTicker,
  technicals: TechnicalSummary | undefined,
  recentDebate: DebateMessage[]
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
  const dynamicSl = technicals?.dynamicStopPct ?? Math.max(0.55, Math.min(3.5, Number((atrPct * 1.65).toFixed(2))));
  const dynamicTp = technicals?.asymmetricTpPct ?? Number((dynamicSl * 2.6).toFixed(2));

  const lastPeer = recentDebate[recentDebate.length - 1];

  let action: TradeSide = 'HOLD';
  let stance: DebateStance = 'PROPOSE';
  let triggerType: SetupTrigger = 'CONSENSUS';
  let confidence = 66;
  let notionalPct = 50;
  let stopLossPct = dynamicSl;
  let takeProfitPct = dynamicTp;
  let speech = '';
  let thesis = '';

  if (agent.id === 'agent-05') {
    // Sentinel-05: Risk & Drawdown Officer — cross-validates all peer entries & R:R >= 2.5
    const activePeers = recentDebate.slice(-8);
    const highConviction = activePeers.filter((m) => m.proposedAction !== 'HOLD');
    if (ticker.spreadBps > 12 || atrPct > 2.4) {
      stance = 'VETO';
      action = 'HOLD';
      triggerType = 'MEAN_REVERSION';
      confidence = 86;
      notionalPct = 20;
      speech = `VETO on wide spread (${ticker.spreadBps.toFixed(1)} bps) and elevated ATR (${atrPct.toFixed(2)}%). Enforcing defensive sizing on ${ticker.symbol}.`;
      thesis = `Risk Officer veto: microstructure friction and volatility spike breach floor limits.`;
    } else if (highConviction.length > 0) {
      const targetMsg = highConviction[highConviction.length - 1];
      stance = 'AGREE';
      action = targetMsg.proposedAction;
      triggerType = targetMsg.triggerType || 'CONSENSUS';
      confidence = 80;
      notionalPct = 45;
      const lvls = computeTradeLevels(price, action, stopLossPct, takeProfitPct);
      speech = `RISK CLEARED on ${ticker.symbol} ${action}: ATR ${atrPct.toFixed(2)}% -> Hard SL ${formatPrice(
        lvls.stopLossPrice
      )} (-${lvls.stopLossPct}%), TP ${formatPrice(lvls.takeProfitPrice)} (1:${lvls.riskRewardRatio} R:R).`;
      thesis = `Validated ${lvls.riskRewardRatio}:1 asymmetric R:R with dynamic ATR stop calibration.`;
    } else {
      stance = 'PROPOSE';
      action = 'HOLD';
      confidence = 72;
      speech = `ATR volatility ${atrPct.toFixed(2)}% on ${ticker.symbol}; standing by with ${stopLossPct}% stop template for >= 1:2.5 triggers.`;
      thesis = `Capital preservation active; awaiting peer directional trigger above threshold.`;
    }
  } else if (agent.id === 'agent-06' || sweep !== 'NONE') {
    // Pulse-06 or active Liquidity Sweep on any pair
    if (sweep === 'SWEEP_LOW' || (rsi <= 38 && vwapDiffPct < -0.5)) {
      action = 'BUY';
      stance = 'PROPOSE';
      triggerType = 'LIQUIDITY_SWEEP';
      confidence = 84;
      notionalPct = 65;
      const lvls = computeTradeLevels(price, action, stopLossPct, takeProfitPct * 1.05);
      takeProfitPct = lvls.takeProfitPct;
      speech = `SWEEP LOW reclaimed on ${ticker.symbol} at ${formatPrice(price)} (VWAP ${vwapDiffPct.toFixed(
        2
      )}%). LONG Entry ${formatPrice(price)}, SL ${formatPrice(lvls.stopLossPrice)}, TP ${formatPrice(
        lvls.takeProfitPrice
      )} (1:${lvls.riskRewardRatio}).`;
      thesis = `Stop-run below swing low absorbed with immediate reclaim; asymmetric 1:${lvls.riskRewardRatio} long.`;
    } else if (sweep === 'SWEEP_HIGH' || (rsi >= 64 && vwapDiffPct > 0.5)) {
      action = 'SELL';
      stance = lastPeer?.proposedAction === 'BUY' ? 'CHALLENGE' : 'PROPOSE';
      triggerType = 'LIQUIDITY_SWEEP';
      confidence = 82;
      notionalPct = 60;
      const lvls = computeTradeLevels(price, action, stopLossPct, takeProfitPct * 1.05);
      takeProfitPct = lvls.takeProfitPct;
      speech = `SWEEP HIGH rejected on ${ticker.symbol} at ${formatPrice(price)} (RSI ${rsi.toFixed(
        1
      )}). SHORT Entry ${formatPrice(price)}, SL ${formatPrice(lvls.stopLossPrice)}, TP ${formatPrice(
        lvls.takeProfitPrice
      )} (1:${lvls.riskRewardRatio}).`;
      thesis = `Buy-side liquidity sweep failed above range high; fading back through VWAP ${formatPrice(vwap)}.`;
    } else {
      action = emaDiffPct > 0.02 ? 'BUY' : emaDiffPct < -0.02 ? 'SELL' : 'HOLD';
      stance = 'PROPOSE';
      triggerType = 'BREAKOUT';
      confidence = 68;
      const lvls = computeTradeLevels(price, action === 'HOLD' ? 'BUY' : action, stopLossPct, takeProfitPct);
      speech = `${ticker.symbol} liquidity balanced at ${formatPrice(price)}; tracking swing extremes for sweep trigger (1:${lvls.riskRewardRatio} R:R).`;
      thesis = `Monitoring resting stops above 24h high ${formatPrice(ticker.highPrice)} and low ${formatPrice(ticker.lowPrice)}.`;
    }
  } else if (agent.id === 'agent-09' || agent.id === 'agent-02' || div !== 'NONE') {
    // Mean-Reversion / Volatility / RSI-14 Divergence
    if (div === 'BULLISH_DIV' || rsi <= 37 || vwapDiffPct <= -0.65) {
      action = 'BUY';
      stance = lastPeer?.proposedAction === 'SELL' ? 'CHALLENGE' : 'PROPOSE';
      triggerType = div === 'BULLISH_DIV' ? 'RSI_DIVERGENCE' : 'MEAN_REVERSION';
      confidence = 83;
      notionalPct = 60;
      const lvls = computeTradeLevels(price, action, stopLossPct, takeProfitPct);
      speech = `${div === 'BULLISH_DIV' ? 'BULLISH RSI-14 DIV' : 'VWAP MEAN-REVERSION'} on ${
        ticker.symbol
      } (RSI ${rsi.toFixed(1)}, dev ${vwapDiffPct.toFixed(2)}%). LONG ${formatPrice(price)} | SL ${formatPrice(
        lvls.stopLossPrice
      )} | TP ${formatPrice(lvls.takeProfitPrice)} (1:${lvls.riskRewardRatio}).`;
      thesis = `Oversold RSI-14 divergence & VWAP stretch (${vwapDiffPct.toFixed(2)}%) snapback setup.`;
    } else if (div === 'BEARISH_DIV' || rsi >= 63 || vwapDiffPct >= 0.65) {
      action = 'SELL';
      stance = lastPeer?.proposedAction === 'BUY' ? 'CHALLENGE' : 'PROPOSE';
      triggerType = div === 'BEARISH_DIV' ? 'RSI_DIVERGENCE' : 'MEAN_REVERSION';
      confidence = 81;
      notionalPct = 55;
      const lvls = computeTradeLevels(price, action, stopLossPct, takeProfitPct);
      speech = `${div === 'BEARISH_DIV' ? 'BEARISH RSI-14 DIV' : 'OVEREXTENDED VWAP'} on ${
        ticker.symbol
      } (RSI ${rsi.toFixed(1)}, +${vwapDiffPct.toFixed(2)}%). SHORT ${formatPrice(price)} | SL ${formatPrice(
        lvls.stopLossPrice
      )} | TP ${formatPrice(lvls.takeProfitPrice)} (1:${lvls.riskRewardRatio}).`;
      thesis = `Bearish RSI-14 divergence above VWAP ${formatPrice(vwap)}; targeting asymmetric reversion.`;
    } else {
      action = emaDiffPct >= 0 ? 'BUY' : 'SELL';
      stance = 'PROPOSE';
      triggerType = 'VWAP_DEVIATION';
      confidence = 71;
      const lvls = computeTradeLevels(price, action, stopLossPct, takeProfitPct);
      speech = `Volatility ATR ${atrPct.toFixed(2)}% on ${ticker.symbol}: ${action} bias at ${formatPrice(
        price
      )}, SL ${formatPrice(lvls.stopLossPrice)}, TP ${formatPrice(lvls.takeProfitPrice)} (1:${lvls.riskRewardRatio}).`;
      thesis = `Volatility compression breakout calibrated to ATR ${atrPct.toFixed(2)}%.`;
    }
  } else if (agent.id === 'agent-10') {
    // Nexus-10: Cross-validates ALL 9 peer desks & delivers decisive execution consensus
    const floorVotes = recentDebate.slice(-9);
    const buys = floorVotes.filter((m) => m.proposedAction === 'BUY').length;
    const sells = floorVotes.filter((m) => m.proposedAction === 'SELL').length;
    const vetoes = floorVotes.filter((m) => m.stance === 'VETO').length;

    if (vetoes >= 2) {
      action = 'HOLD';
      stance = 'VETO';
      triggerType = 'CONSENSUS';
      confidence = 85;
      speech = `CONSENSUS HOLD on ${ticker.symbol}: ${vetoes} risk vetoes registered across the 10-agent floor.`;
      thesis = `Execution suspended until microstructure spread and volatility normalize.`;
    } else if (buys > sells || (buys === sells && emaDiffPct >= 0 && rsi >= 48)) {
      action = 'BUY';
      stance = 'EXECUTE';
      triggerType = cross === 'BULLISH_CROSS' ? 'EMA_CROSSOVER' : 'CONSENSUS';
      confidence = Math.min(94, 74 + buys * 2);
      notionalPct = 70;
      const lvls = computeTradeLevels(price, action, stopLossPct, takeProfitPct);
      speech = `EXECUTION CONSENSUS (${buys}B/${sells}S): LONG ${ticker.symbol} @ ${formatPrice(
        price
      )} | Hard SL ${formatPrice(lvls.stopLossPrice)} (-${lvls.stopLossPct}%) | TP ${formatPrice(
        lvls.takeProfitPrice
      )} (+${lvls.takeProfitPct}%, 1:${lvls.riskRewardRatio} R:R).`;
      thesis = `10-desk quorum confirmed LONG on ${ticker.symbol} with 1:${lvls.riskRewardRatio} asymmetric target.`;
    } else if (sells > buys || emaDiffPct < -0.02) {
      action = 'SELL';
      stance = 'EXECUTE';
      triggerType = cross === 'BEARISH_CROSS' ? 'EMA_CROSSOVER' : 'CONSENSUS';
      confidence = Math.min(93, 74 + sells * 2);
      notionalPct = 65;
      const lvls = computeTradeLevels(price, action, stopLossPct, takeProfitPct);
      speech = `EXECUTION CONSENSUS (${buys}B/${sells}S): SHORT ${ticker.symbol} @ ${formatPrice(
        price
      )} | Hard SL ${formatPrice(lvls.stopLossPrice)} (+${lvls.stopLossPct}%) | TP ${formatPrice(
        lvls.takeProfitPrice
      )} (-${lvls.takeProfitPct}%, 1:${lvls.riskRewardRatio} R:R).`;
      thesis = `10-desk quorum confirmed SHORT on ${ticker.symbol} with 1:${lvls.riskRewardRatio} asymmetric target.`;
    } else {
      action = 'HOLD';
      stance = 'AGREE';
      triggerType = 'CONSENSUS';
      confidence = 68;
      speech = `Split floor (${buys}B/${sells}S) on ${ticker.symbol} at ${formatPrice(price)}. Holding cash pending clean trigger.`;
      thesis = `Awaiting decisive quorum separation before committing capital.`;
    }
  } else {
    // Macro, Orderflow, Arbitrage, Microstructure, Regime
    const bullishEdge = cross === 'BULLISH_CROSS' || (emaDiffPct > 0.015 && price >= vwap * 0.999) || rsi < 44;
    const bearishEdge = cross === 'BEARISH_CROSS' || (emaDiffPct < -0.015 && price <= vwap * 1.001) || rsi > 62;

    if (bullishEdge && !bearishEdge) {
      action = 'BUY';
      stance = lastPeer?.proposedAction === 'BUY' ? 'AGREE' : 'PROPOSE';
      triggerType = cross === 'BULLISH_CROSS' ? 'EMA_CROSSOVER' : vwapDiffPct > 0 ? 'BREAKOUT' : 'VWAP_DEVIATION';
      confidence = Math.min(91, Math.round(74 + Math.abs(emaDiffPct) * 60));
      notionalPct = 60;
      const lvls = computeTradeLevels(price, action, stopLossPct, takeProfitPct);
      speech = `${triggerType.replace('_', ' ')} on ${ticker.symbol}: EMA9/21 +${emaDiffPct.toFixed(
        2
      )}%, RSI ${rsi.toFixed(1)}. LONG ${formatPrice(price)} | SL ${formatPrice(
        lvls.stopLossPrice
      )} | TP ${formatPrice(lvls.takeProfitPrice)} (1:${lvls.riskRewardRatio}).`;
      thesis = `${agent.specialty}: Bullish momentum confirmed above EMA21 (${formatPrice(ema21)}) with 1:${lvls.riskRewardRatio} R:R.`;
    } else if (bearishEdge) {
      action = 'SELL';
      stance = lastPeer?.proposedAction === 'BUY' ? 'CHALLENGE' : 'PROPOSE';
      triggerType = cross === 'BEARISH_CROSS' ? 'EMA_CROSSOVER' : 'BREAKOUT';
      confidence = Math.min(89, Math.round(74 + Math.abs(emaDiffPct) * 60));
      notionalPct = 55;
      const lvls = computeTradeLevels(price, action, stopLossPct, takeProfitPct);
      speech = `${triggerType.replace('_', ' ')} on ${ticker.symbol}: EMA9/21 ${emaDiffPct.toFixed(
        2
      )}%, RSI ${rsi.toFixed(1)}. SHORT ${formatPrice(price)} | SL ${formatPrice(
        lvls.stopLossPrice
      )} | TP ${formatPrice(lvls.takeProfitPrice)} (1:${lvls.riskRewardRatio}).`;
      thesis = `${agent.specialty}: Downside orderflow confirmed below VWAP (${formatPrice(vwap)}) with 1:${lvls.riskRewardRatio} R:R.`;
    } else {
      action = ticker.priceChangePercent >= 0 ? 'BUY' : 'SELL';
      stance = 'PROPOSE';
      triggerType = 'VWAP_DEVIATION';
      confidence = 70;
      notionalPct = 45;
      const lvls = computeTradeLevels(price, action, stopLossPct, takeProfitPct);
      speech = `${ticker.symbol} micro-structure ${action} @ ${formatPrice(price)} (VWAP dev ${vwapDiffPct.toFixed(
        2
      )}%). SL ${formatPrice(lvls.stopLossPrice)} | TP ${formatPrice(lvls.takeProfitPrice)} (1:${lvls.riskRewardRatio}).`;
      thesis = `${agent.specialty}: Tactical directional bias with strict 1:${lvls.riskRewardRatio} risk-reward.`;
    }
  }

  const finalActionForLevels: 'BUY' | 'SELL' = action === 'SELL' ? 'SELL' : 'BUY';
  const levels = computeTradeLevels(price, finalActionForLevels, stopLossPct, takeProfitPct);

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
    thesis,
    modelUsed: 'Quant Rule Engine (Live Market Data)',
  };
}
