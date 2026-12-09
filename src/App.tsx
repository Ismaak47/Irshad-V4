import { useCallback, useEffect, useRef, useState } from 'react';
import { OctagonAlert, RotateCcw } from 'lucide-react';
import { FREE_OPENROUTER_MODELS, TRADING_AGENTS } from './data/agents';
import type {
  AgentProfile,
  AgentRuntimeState,
  ApiSettings,
  DebateMessage,
  EnvKeyStatus,
  KlinePoint,
  MarketTicker,
  OpenRouterModelOption,
  SetupTrigger,
  TechnicalSummary,
  TradeRecord,
  TradingSymbol,
} from './types/trading';
import {
  assessCapitalSafety,
  assessMarketSignalStrength,
  computeEquityOrderSizing,
  computeTradeLevels,
  computeUnrealizedPnl,
  formatPrice,
  formatUsdSigned,
  runQuantPreviewAnalysis,
} from './utils/quantEngine';
import { TopBar, type ActiveTab } from './components/TopBar';
import { PerformanceMetricsStrip } from './components/PerformanceMetricsStrip';
import { TradingRoomStage } from './components/TradingRoomStage';
import { DebateFeed } from './components/DebateFeed';
import { AgentInspectorPanel, type ChartTimeframe } from './components/AgentInspectorPanel';
import { TradeExecutionLog } from './components/TradeExecutionLog';
import { MarketOverviewPanel } from './components/MarketOverviewPanel';
import { AgentRosterPanel } from './components/AgentRosterPanel';
import { SettingsModal } from './components/SettingsModal';

function createInitialAgentStates(): Record<string, AgentRuntimeState> {
  const map: Record<string, AgentRuntimeState> = {};
  for (const agent of TRADING_AGENTS) {
    map[agent.id] = {
      agentId: agent.id,
      model: agent.defaultModel,
      status: 'idle',
      lastSignal: 'HOLD',
      targetSymbol: agent.primarySymbol,
      confidence: 65,
      currentSpeech: `Monitoring ${agent.primarySymbol} live orderflow.`,
      speechUpdatedAt: Date.now(),
      tradesCount: 0,
      winCount: 0,
      realizedPnl: 0,
      lastEngine: 'standby',
    };
  }
  return map;
}

const DEFAULT_SETTINGS: ApiSettings = {
  openRouterKey: '',
  binanceApiKey: '',
  binanceApiSecret: '',
  venue: 'paper',
  maxTradeUsdt: 4,
  autoCycleSeconds: 0,
  paperStartingBalance: 20,
};

function cleanHeaderSecret(val: string): string {
  let out = val.trim().replace(/[\r\n\t]+/g, '');
  out = out.replace(/^['"`\u201c\u2018]+|['"`\u201d\u2019]+$/g, '');
  out = out.replace(/^OPENROUTER_API_KEY\s*=\s*/i, '');
  out = out.replace(/^['"`\u201c\u2018]+|['"`\u201d\u2019]+$/g, '');
  out = out.replace(/^Authorization:\s*/i, '');
  while (/^Bearer\s+/i.test(out)) {
    out = out.replace(/^Bearer\s+/i, '').trim();
  }
  return out.replace(/^['"`\u201c\u2018]+|['"`\u201d\u2019]+$/g, '').replace(/\s+/g, '');
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown> | null> {
  const text = await res.text();
  if (!text.trim()) return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('room');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<ApiSettings>(DEFAULT_SETTINGS);
  const [envStatus, setEnvStatus] = useState<EnvKeyStatus>({
    hasServerOpenRouterKey: false,
    hasServerBinanceKey: false,
  });

  const [tickers, setTickers] = useState<Record<string, MarketTicker>>({});
  const [selectedSymbol, setSelectedSymbol] = useState<TradingSymbol>('BTCUSDT');
  const [chartInterval, setChartInterval] = useState<string>('15m');
  const [klines, setKlines] = useState<KlinePoint[]>([]);
  const [technicalsMap, setTechnicalsMap] = useState<Record<string, TechnicalSummary>>({});
  const [isLoadingMarket, setIsLoadingMarket] = useState<boolean>(false);
  const [marketError, setMarketError] = useState<string | null>(null);

  const [agentStates, setAgentStates] = useState<Record<string, AgentRuntimeState>>(
    createInitialAgentStates
  );
  const [selectedAgentId, setSelectedAgentId] = useState<string>(TRADING_AGENTS[0].id);
  const [inspectorTimeframe, setInspectorTimeframe] = useState<ChartTimeframe>('15m');
  const [inspectorKlines, setInspectorKlines] = useState<KlinePoint[]>([]);
  const [inspectorTechnicals, setInspectorTechnicals] = useState<TechnicalSummary | undefined>(
    undefined
  );
  const [isLoadingInspectorChart, setIsLoadingInspectorChart] = useState<boolean>(false);
  const [activeSpeakerIds, setActiveSpeakerIds] = useState<string[]>([]);
  const [debateMessages, setDebateMessages] = useState<DebateMessage[]>([]);
  const [trades, setTrades] = useState<TradeRecord[]>([]);
  const [isRunningCycle, setIsRunningCycle] = useState<boolean>(false);
  const [isTradingHalted, setIsTradingHalted] = useState<boolean>(false);
  const [cycleNotice, setCycleNotice] = useState<string | null>(null);
  const [freeModels, setFreeModels] = useState<OpenRouterModelOption[]>(FREE_OPENROUTER_MODELS);

  const roundIndexRef = useRef(0);
  const tickersRef = useRef(tickers);
  tickersRef.current = tickers;
  const technicalsRef = useRef(technicalsMap);
  technicalsRef.current = technicalsMap;
  const debateRef = useRef(debateMessages);
  debateRef.current = debateMessages;
  const agentStatesRef = useRef(agentStates);
  agentStatesRef.current = agentStates;
  const tradesRef = useRef(trades);
  tradesRef.current = trades;
  const isTradingHaltedRef = useRef(false);
  const cycleAbortRef = useRef<AbortController | null>(null);


  const cleanUserOrKey = cleanHeaderSecret(settings.openRouterKey);
  const hasOpenRouterKey = Boolean(cleanUserOrKey || envStatus.hasServerOpenRouterKey);
  const hasBinanceKeys = Boolean(
    (settings.binanceApiKey.trim() && settings.binanceApiSecret.trim()) ||
      envStatus.hasServerBinanceKey
  );

  // Check server-side env defaults & live active OpenRouter :free models once on mount
  useEffect(() => {
    fetch('/api/settings/env-status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: EnvKeyStatus | null) => {
        if (data) setEnvStatus(data);
      })
      .catch(() => {});

    fetch('/api/openrouter/free-models')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { models?: OpenRouterModelOption[] } | null) => {
        if (data && Array.isArray(data.models) && data.models.length > 0) {
          setFreeModels(data.models);
        }
      })
      .catch(() => {});
  }, []);

  // Poll live tickers every 6 seconds
  const fetchTickers = useCallback(async () => {
    setIsLoadingMarket(true);
    try {
      const res = await fetch('/api/market/tickers');
      const data = (await res.json()) as { tickers?: MarketTicker[]; error?: string };
      if (!res.ok || !Array.isArray(data.tickers)) {
        setMarketError(data.error || 'Unable to fetch live market feed.');
        return;
      }
      const nextMap: Record<string, MarketTicker> = {};
      for (const t of data.tickers) {
        nextMap[t.symbol] = t;
      }
      setTickers(nextMap);
      setMarketError(null);
    } catch {
      setMarketError('Market feed temporarily unavailable.');
    } finally {
      setIsLoadingMarket(false);
    }
  }, []);

  useEffect(() => {
    fetchTickers();
    const timer = window.setInterval(fetchTickers, 6000);
    return () => window.clearInterval(timer);
  }, [fetchTickers]);

  // Fetch klines & technicals for active chart symbol
  const fetchKlinesForSymbol = useCallback(
    async (symbol: TradingSymbol, interval = '15m'): Promise<TechnicalSummary | undefined> => {
      try {
        const res = await fetch(
          `/api/market/klines?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(
            interval
          )}&limit=48`
        );
        if (!res.ok) return undefined;
        const data = (await res.json()) as {
          klines?: KlinePoint[];
          technicals?: TechnicalSummary;
        };
        if (symbol === selectedSymbol && interval === chartInterval && Array.isArray(data.klines)) {
          setKlines(data.klines);
        }
        if (data.technicals) {
          setTechnicalsMap((prev) => ({ ...prev, [symbol]: data.technicals! }));
          return data.technicals;
        }
      } catch {
        // Ignore transient kline error
      }
      return undefined;
    },
    [selectedSymbol, chartInterval]
  );

  useEffect(() => {
    fetchKlinesForSymbol(selectedSymbol, chartInterval);
  }, [selectedSymbol, chartInterval, fetchKlinesForSymbol]);

  const activeInspectorAgent =
    TRADING_AGENTS.find((a) => a.id === selectedAgentId) || TRADING_AGENTS[0];
  const inspectorSymbol =
    agentStates[activeInspectorAgent.id]?.targetSymbol || activeInspectorAgent.primarySymbol;

  const fetchInspectorChart = useCallback(async () => {
    setIsLoadingInspectorChart(true);
    try {
      const res = await fetch(
        `/api/market/klines?symbol=${encodeURIComponent(
          inspectorSymbol
        )}&interval=${encodeURIComponent(inspectorTimeframe)}&limit=40`
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        klines?: KlinePoint[];
        technicals?: TechnicalSummary;
      };
      if (Array.isArray(data.klines)) {
        setInspectorKlines(data.klines);
      }
      if (data.technicals) {
        setInspectorTechnicals(data.technicals);
      }
    } catch {
      // Keep previous candles on transient network hiccup
    } finally {
      setIsLoadingInspectorChart(false);
    }
  }, [inspectorSymbol, inspectorTimeframe]);

  useEffect(() => {
    fetchInspectorChart();
    const timer = window.setInterval(fetchInspectorChart, 6000);
    return () => window.clearInterval(timer);
  }, [fetchInspectorChart]);

  // Auto-evaluate Stop-Loss / Take-Profit on open Paper positions as live prices tick
  useEffect(() => {
    if (Object.keys(tickers).length === 0) return;
    setTrades((prevTrades) => {
      let changed = false;
      const closedDeltas: Record<string, { pnl: number; isWin: boolean }> = {};

      const nextTrades = prevTrades.map((t) => {
        if (t.status !== 'OPEN' || t.venue !== 'paper') return t;
        const live = tickers[t.symbol];
        if (!live || live.lastPrice <= 0) return t;

        const hitSl =
          t.side === 'BUY' ? live.lastPrice <= t.stopLossPrice : live.lastPrice >= t.stopLossPrice;
        const hitTp =
          t.side === 'BUY' ? live.lastPrice >= t.takeProfitPrice : live.lastPrice <= t.takeProfitPrice;

        if (!hitSl && !hitTp) return t;
        changed = true;
        const realizedPnl = computeUnrealizedPnl(t, tickers);
        closedDeltas[t.agentId] = {
          pnl: (closedDeltas[t.agentId]?.pnl || 0) + realizedPnl,
          isWin: realizedPnl > 0,
        };
        return {
          ...t,
          status: 'CLOSED' as const,
          exitPrice: live.lastPrice,
          closedAt: Date.now(),
          realizedPnl,
        };
      });

      if (!changed) return prevTrades;

      setAgentStates((prevStates) => {
        const copy = { ...prevStates };
        for (const [agentId, delta] of Object.entries(closedDeltas)) {
          if (copy[agentId]) {
            copy[agentId] = {
              ...copy[agentId],
              winCount: copy[agentId].winCount + (delta.isWin ? 1 : 0),
              realizedPnl: Number((copy[agentId].realizedPnl + delta.pnl).toFixed(2)),
            };
          }
        }
        return copy;
      });

      return nextTrades;
    });
  }, [tickers]);

  // Automatic Capital Preservation Circuit Breaker: disable auto-cycle if drawdown >= 5%
  useEffect(() => {
    if (settings.autoCycleSeconds <= 0 || settings.paperStartingBalance <= 0) return;
    const realizedPnl = trades
      .filter((t) => t.status === 'CLOSED')
      .reduce((acc, t) => acc + t.realizedPnl, 0);
    const unrealizedPnl = trades
      .filter((t) => t.status === 'OPEN')
      .reduce((acc, t) => acc + computeUnrealizedPnl(t, tickers), 0);
    const currentEquity = settings.paperStartingBalance + realizedPnl + unrealizedPnl;
    const drawdownPct = ((settings.paperStartingBalance - currentEquity) / settings.paperStartingBalance) * 100;
    if (drawdownPct >= 5.0) {
      setSettings((prev) => ({ ...prev, autoCycleSeconds: 0 }));
      setCycleNotice(
        `Capital Preservation Circuit Breaker: equity drawdown reached ${drawdownPct.toFixed(
          2
        )}%. Auto-cycle paused to protect remaining capital.`
      );
    }
  }, [trades, tickers, settings.autoCycleSeconds, settings.paperStartingBalance]);

  const getDeskCapitalMetrics = useCallback(() => {
    const currentTrades = tradesRef.current;
    const liveTickers = tickersRef.current;
    const closedTrades = currentTrades.filter((t) => t.status === 'CLOSED');
    const realizedPnl = closedTrades.reduce((acc, t) => acc + t.realizedPnl, 0);
    const openTrades = currentTrades.filter((t) => t.status === 'OPEN');
    const unrealizedPnl = openTrades.reduce(
      (acc, t) => acc + computeUnrealizedPnl(t, liveTickers),
      0
    );
    const activeExposure = openTrades.reduce((acc, t) => acc + t.notionalUsdt, 0);
    const openRiskUsdt = openTrades.reduce((acc, t) => {
      if (typeof t.riskUsdt === 'number') return acc + t.riskUsdt;
      const slDistPct = t.entryPrice > 0 ? Math.abs(t.entryPrice - t.stopLossPrice) / t.entryPrice : 0.015;
      return acc + t.notionalUsdt * slDistPct;
    }, 0);

    let consecutiveLosses = 0;
    for (let i = closedTrades.length - 1; i >= 0; i -= 1) {
      if (closedTrades[i].realizedPnl < 0) {
        consecutiveLosses += 1;
      } else {
        break;
      }
    }

    const currentEquity = settings.paperStartingBalance + realizedPnl + unrealizedPnl;
    const availableEquity = Math.max(0, currentEquity - activeExposure);
    const drawdownPct =
      settings.paperStartingBalance > 0
        ? Math.max(0, ((settings.paperStartingBalance - currentEquity) / settings.paperStartingBalance) * 100)
        : 0;

    return {
      startingEquityUsd: settings.paperStartingBalance,
      currentEquityUsd: currentEquity,
      availableEquityUsd: availableEquity,
      activeExposureUsd: activeExposure,
      openRiskUsdt,
      unrealizedPnlUsd: unrealizedPnl,
      openPositionsCount: openTrades.length,
      openSymbols: openTrades.map((t) => t.symbol),
      consecutiveLosses,
      drawdownPct,
    };
  }, [settings.paperStartingBalance]);

  const executeAgentTrade = useCallback(
    async (
      agent: AgentProfile,
      symbol: TradingSymbol,
      side: 'BUY' | 'SELL',
      notionalPct: number,
      stopLossPct: number,
      takeProfitPct: number,
      thesis: string,
      modelUsed: string,
      signal?: AbortSignal
    ) => {
      if (isTradingHaltedRef.current || signal?.aborted) return;
      const ticker = tickersRef.current[symbol];
      if (!ticker || ticker.lastPrice <= 0) return;

      // 1. High-Probability Signal Gate — never open on weak/choppy/wide-spread tape
      const signalHealth = assessMarketSignalStrength(ticker, technicalsRef.current[symbol]);
      if (!signalHealth.isHighProbability || signalHealth.bias !== side) {
        setCycleNotice(
          `${agent.name} stood down on ${symbol} ${side}: ${signalHealth.reason}`
        );
        return;
      }

      // 2. Capital Preservation Safety Gate — block scaling unless capital is completely safe
      const capital = getDeskCapitalMetrics();
      const preSafety = assessCapitalSafety({
        startingEquityUsd: capital.startingEquityUsd,
        currentEquityUsd: capital.currentEquityUsd,
        availableEquityUsd: capital.availableEquityUsd,
        activeExposureUsd: capital.activeExposureUsd,
        openRiskUsdt: capital.openRiskUsdt,
        unrealizedPnlUsd: capital.unrealizedPnlUsd,
        openPositionsCount: capital.openPositionsCount,
        openSymbols: capital.openSymbols,
        targetSymbol: symbol,
        consecutiveLosses: capital.consecutiveLosses,
      });

      if (!preSafety.canOpenNewPosition) {
        if (preSafety.drawdownHalt) {
          setSettings((prev) => (prev.autoCycleSeconds > 0 ? { ...prev, autoCycleSeconds: 0 } : prev));
        }
        setCycleNotice(`Capital Shield blocked ${agent.name} (${symbol} ${side}): ${preSafety.reason}`);
        return;
      }

      const protectedLevels = computeTradeLevels(ticker.lastPrice, side, stopLossPct, takeProfitPct);
      const sizing = computeEquityOrderSizing({
        startingEquityUsd: capital.startingEquityUsd,
        availableEquityUsd: capital.availableEquityUsd,
        activeExposureUsd: capital.activeExposureUsd,
        maxTradeUsdt: settings.maxTradeUsdt,
        notionalPct,
        stopLossPct: protectedLevels.stopLossPct,
        riskScaleMultiplier: preSafety.riskScaleMultiplier,
        venue: settings.venue,
      });

      if (!sizing.canExecute || sizing.notionalUsdt <= 0) {
        if (sizing.reason) {
          setCycleNotice(`${agent.name} skipped ${symbol} ${side}: ${sizing.reason}`);
        }
        return;
      }

      // 3. Final Risk-Budget Post-Sizing Check (Portfolio open risk <= 4.0% & cash reserve >= 40%)
      const postSafety = assessCapitalSafety({
        startingEquityUsd: capital.startingEquityUsd,
        currentEquityUsd: capital.currentEquityUsd,
        availableEquityUsd: capital.availableEquityUsd,
        activeExposureUsd: capital.activeExposureUsd,
        openRiskUsdt: capital.openRiskUsdt,
        unrealizedPnlUsd: capital.unrealizedPnlUsd,
        openPositionsCount: capital.openPositionsCount,
        openSymbols: capital.openSymbols,
        targetSymbol: symbol,
        proposedRiskUsdt: sizing.riskUsdt,
        proposedNotionalUsdt: sizing.notionalUsdt,
        consecutiveLosses: capital.consecutiveLosses,
      });

      if (!postSafety.canOpenNewPosition) {
        setCycleNotice(`Capital Shield blocked ${agent.name} (${symbol} ${side}): ${postSafety.reason}`);
        return;
      }

      const requestedUsdt = sizing.notionalUsdt;

      // Route to Binance Spot Testnet or Live if configured & keys present
      if ((settings.venue === 'testnet' || settings.venue === 'live') && hasBinanceKeys) {
        try {
          const res = await fetch('/api/binance/order', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(settings.binanceApiKey.trim()
                ? { 'x-binance-key': settings.binanceApiKey.trim() }
                : {}),
              ...(settings.binanceApiSecret.trim()
                ? { 'x-binance-secret': settings.binanceApiSecret.trim() }
                : {}),
            },
            body: JSON.stringify({
              venue: settings.venue,
              symbol,
              side,
              quoteOrderQty: requestedUsdt,
            }),
            signal,
          });
          if (isTradingHaltedRef.current || signal?.aborted) return;
          const data = (await parseJsonSafe(res)) as {
            ok?: boolean;
            orderId?: string;
            executedQty?: number;
            cummulativeQuoteQty?: number;
            avgFillPrice?: number;
            error?: string;
          } | null;

          if (!res.ok || !data?.ok) {
            setCycleNotice(
              `Binance order error (${symbol}): ${data?.error || `HTTP ${res.status} rejected by exchange`}`
            );
            return;
          }

          const fillPrice = data.avgFillPrice || ticker.lastPrice;
          const qty = data.executedQty || requestedUsdt / fillPrice;
          const executedNotional = data.cummulativeQuoteQty || requestedUsdt;
          const riskUsdt = Number((executedNotional * (protectedLevels.stopLossPct / 100)).toFixed(4));
          const capitalRiskPct =
            capital.startingEquityUsd > 0
              ? Number(((riskUsdt / capital.startingEquityUsd) * 100).toFixed(2))
              : sizing.capitalRiskPct;
          const slPrice =
            side === 'BUY'
              ? fillPrice * (1 - protectedLevels.stopLossPct / 100)
              : fillPrice * (1 + protectedLevels.stopLossPct / 100);
          const tpPrice =
            side === 'BUY'
              ? fillPrice * (1 + protectedLevels.takeProfitPct / 100)
              : fillPrice * (1 - protectedLevels.takeProfitPct / 100);

          const trade: TradeRecord = {
            id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            orderId: data.orderId || `BN-${Date.now()}`,
            timestamp: Date.now(),
            agentId: agent.id,
            agentName: agent.name,
            symbol,
            side,
            quantity: qty,
            entryPrice: fillPrice,
            notionalUsdt: executedNotional,
            stopLossPrice: slPrice,
            takeProfitPrice: tpPrice,
            riskUsdt,
            capitalRiskPct,
            venue: settings.venue,
            status: 'FILLED_LIVE',
            realizedPnl: 0,
            thesis,
            modelUsed,
          };

          tradesRef.current = [...tradesRef.current, trade];
          setTrades((prev) => [...prev, trade]);
          setAgentStates((prev) => ({
            ...prev,
            [agent.id]: {
              ...prev[agent.id],
              tradesCount: prev[agent.id].tradesCount + 1,
            },
          }));
          return;
        } catch (err) {
          if (
            isTradingHaltedRef.current ||
            signal?.aborted ||
            (err instanceof DOMException && err.name === 'AbortError')
          ) {
            return;
          }
          setCycleNotice(`Network error routing ${symbol} order to Binance.`);
          return;
        }
      }

      if (isTradingHaltedRef.current || signal?.aborted) return;
      // Paper Desk Execution at live market price sized against starting capital
      const fillPrice = ticker.lastPrice;
      const qty = requestedUsdt / fillPrice;
      const slPrice =
        side === 'BUY'
          ? fillPrice * (1 - protectedLevels.stopLossPct / 100)
          : fillPrice * (1 + protectedLevels.stopLossPct / 100);
      const tpPrice =
        side === 'BUY'
          ? fillPrice * (1 + protectedLevels.takeProfitPct / 100)
          : fillPrice * (1 - protectedLevels.takeProfitPct / 100);

      const paperTrade: TradeRecord = {
        id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        orderId: `PPR-${String(Date.now()).slice(-6)}`,
        timestamp: Date.now(),
        agentId: agent.id,
        agentName: agent.name,
        symbol,
        side,
        quantity: qty,
        entryPrice: fillPrice,
        notionalUsdt: requestedUsdt,
        stopLossPrice: slPrice,
        takeProfitPrice: tpPrice,
        riskUsdt: sizing.riskUsdt,
        capitalRiskPct: sizing.capitalRiskPct,
        venue: 'paper',
        status: 'OPEN',
        realizedPnl: 0,
        thesis,
        modelUsed,
      };

      tradesRef.current = [...tradesRef.current, paperTrade];
      setTrades((prev) => [...prev, paperTrade]);
      setAgentStates((prev) => ({
        ...prev,
        [agent.id]: {
          ...prev[agent.id],
          tradesCount: prev[agent.id].tradesCount + 1,
        },
      }));
    },
    [
      getDeskCapitalMetrics,
      settings.maxTradeUsdt,
      settings.venue,
      settings.binanceApiKey,
      settings.binanceApiSecret,
      hasBinanceKeys,
    ]
  );

  const runAgentTurn = useCallback(
    async (
      agent: AgentProfile,
      mode: 'openrouter' | 'quant',
      customPrompt?: string,
      signal?: AbortSignal
    ): Promise<DebateMessage | null> => {
      if (isTradingHaltedRef.current || signal?.aborted) return null;
      const symbol = agent.primarySymbol;
      const ticker = tickersRef.current[symbol] || Object.values(tickersRef.current)[0];
      if (!ticker) return null;

      setActiveSpeakerIds([agent.id]);
      setAgentStates((prev) => ({
        ...prev,
        [agent.id]: { ...prev[agent.id], status: 'analyzing' },
      }));

      const technicals =
        technicalsMap[ticker.symbol] || (await fetchKlinesForSymbol(ticker.symbol, '15m'));
      if (isTradingHaltedRef.current || signal?.aborted) return null;
      const model = agentStatesRef.current[agent.id]?.model || agent.defaultModel;
      const capital = getDeskCapitalMetrics();
      const effectiveMaxOrderUsd = Math.min(settings.maxTradeUsdt, capital.startingEquityUsd * 0.5);
      const signalHealth = assessMarketSignalStrength(ticker, technicals);
      const safety = assessCapitalSafety({
        startingEquityUsd: capital.startingEquityUsd,
        currentEquityUsd: capital.currentEquityUsd,
        availableEquityUsd: capital.availableEquityUsd,
        activeExposureUsd: capital.activeExposureUsd,
        openRiskUsdt: capital.openRiskUsdt,
        unrealizedPnlUsd: capital.unrealizedPnlUsd,
        openPositionsCount: capital.openPositionsCount,
        openSymbols: capital.openSymbols,
        targetSymbol: ticker.symbol,
        consecutiveLosses: capital.consecutiveLosses,
      });

      if (safety.drawdownHalt) {
        setSettings((prev) => (prev.autoCycleSeconds > 0 ? { ...prev, autoCycleSeconds: 0 } : prev));
      }

      let result: ReturnType<typeof runQuantPreviewAnalysis> | undefined;
      if (mode === 'openrouter' && hasOpenRouterKey) {
        const marketSummary = [
          `Symbol: ${ticker.symbol}`,
          `Last Price: ${formatPrice(ticker.lastPrice)}`,
          `24h Change: ${ticker.priceChangePercent.toFixed(2)}%`,
          `24h High/Low: ${formatPrice(ticker.highPrice)} / ${formatPrice(ticker.lowPrice)}`,
          `Spread: ${ticker.spreadBps.toFixed(2)} bps`,
          `Signal Quality Gate: ${signalHealth.isHighProbability ? `HIGH_PROB (${signalHealth.bias} — ${signalHealth.reason})` : `WEAK_STAND_DOWN (${signalHealth.reason})`}`,
          `Capital Shield: ${safety.statusLabel} | Equity $${capital.currentEquityUsd.toFixed(2)} / $${capital.startingEquityUsd.toFixed(2)} (Drawdown ${safety.drawdownPct.toFixed(2)}%) | Open Risk ${safety.openRiskPct.toFixed(2)}% (Max 4.0%) | Reserve ${safety.reserveBufferPct.toFixed(1)}% (Min 40%) | Can Add: ${safety.canOpenNewPosition ? 'YES' : `NO — ${safety.reason}`}`,
          `Sizing Cap: $${effectiveMaxOrderUsd.toFixed(2)} max order | Max Risk/Trade: ${(1.5 * safety.riskScaleMultiplier).toFixed(2)}%`,
          technicals
            ? [
                `RSI(14): ${technicals.rsi14} (${technicals.rsiDivergence})`,
                `EMA9: ${formatPrice(technicals.ema9)}, EMA21: ${formatPrice(technicals.ema21)} (${technicals.emaCrossover})`,
                `VWAP: ${formatPrice(technicals.vwap)} (Dev: ${technicals.vwapDeviationPct.toFixed(2)}%)`,
                `Liquidity Sweep: ${technicals.liquiditySweep}`,
                `ATR Volatility: ${technicals.atrPct.toFixed(2)}% -> Protective SL: ${Math.min(2.5, technicals.dynamicStopPct)}%, Min 1:2.5+ TP: ${technicals.asymmetricTpPct}%`,
                `Trend Bias: ${technicals.trendBias}`,
              ].join('\n')
            : '',
        ]
          .filter(Boolean)
          .join('\n');

        const recentText = debateRef.current
          .slice(-9)
          .map((m) => `${m.agentName} (${m.stance} ${m.proposedAction} ${m.symbol}): ${m.message}`)
          .join('\n');

        try {
          const res = await fetch('/api/agents/analyze', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(cleanUserOrKey ? { 'x-openrouter-key': cleanUserOrKey } : {}),
            },
            body: JSON.stringify({
              agentName: agent.name,
              agentRole: agent.role,
              systemDirective: agent.systemDirective,
              model,
              symbol: ticker.symbol,
              marketSummary,
              recentDebate: recentText,
              userPrompt: customPrompt || '',
            }),
            signal,
          });
          if (isTradingHaltedRef.current || signal?.aborted) {
            setAgentStates((prev) => ({
              ...prev,
              [agent.id]: { ...prev[agent.id], status: 'idle' },
            }));
            return null;
          }
          const data = await parseJsonSafe(res);
          if (!res.ok || !data) {
            const errMsg = String(data?.error || `HTTP ${res.status} request failed`);
            if (res.status === 401) {
              if (!cleanUserOrKey) {
                // Server env OpenRouter key is missing or unauthorized on this host; fall back seamlessly to Quant Engine on Paper Desk
                setEnvStatus((prev) => ({ ...prev, hasServerOpenRouterKey: false }));
                setCycleNotice(
                  'Server OpenRouter key is missing or unauthorized on this host — running Paper Desk with Quant Debate Engine. Add your free sk-or-v1-... key in API Keys & Setup for LLM reasoning.'
                );
                result = runQuantPreviewAnalysis(agent, ticker, technicals, debateRef.current, {
                  startingEquityUsd: capital.startingEquityUsd,
                  currentEquityUsd: capital.currentEquityUsd,
                  availableEquityUsd: capital.availableEquityUsd,
                  activeExposureUsd: capital.activeExposureUsd,
                  openRiskUsdt: capital.openRiskUsdt,
                  unrealizedPnlUsd: capital.unrealizedPnlUsd,
                  openPositionsCount: capital.openPositionsCount,
                  openSymbols: capital.openSymbols,
                  consecutiveLosses: capital.consecutiveLosses,
                  maxTradeUsdt: settings.maxTradeUsdt,
                  venue: settings.venue,
                });
              } else {
                setCycleNotice(
                  `OpenRouter authentication failed (${errMsg}). Check your sk-or-v1-... key in API Keys & Setup.`
                );
                cycleAbortRef.current?.abort();
                setAgentStates((prev) => ({
                  ...prev,
                  [agent.id]: { ...prev[agent.id], status: 'idle' },
                }));
                return null;
              }
            } else {
              setCycleNotice(`OpenRouter (${agent.name}): ${errMsg}`);
              setAgentStates((prev) => ({
                ...prev,
                [agent.id]: { ...prev[agent.id], status: 'idle' },
              }));
              return null;
            }
          }

          if (!result && data) {
            let actionVal = String(data.action) as DebateMessage['proposedAction'];
            let stanceVal = String(data.stance) as DebateMessage['stance'];
            let confidenceVal = Number(data.confidence) || 60;
            let speechVal = String(data.speech || '');
            let thesisVal = String(data.thesis || '');

            // Enforce local Capital Shield & High-Probability gate even over LLM outputs
            if (actionVal !== 'HOLD' && (!safety.canOpenNewPosition || !signalHealth.isHighProbability || signalHealth.bias !== actionVal)) {
              const vetoReason = !safety.canOpenNewPosition ? safety.reason : signalHealth.reason;
              actionVal = 'HOLD';
              stanceVal = 'VETO';
              confidenceVal = Math.min(confidenceVal, 62);
              speechVal = `CAPITAL SHIELD STAND-DOWN on ${ticker.symbol}: ${vetoReason}`;
              thesisVal = `Overrode entry to HOLD: ${vetoReason}`;
            }

            const lvls = computeTradeLevels(
              ticker.lastPrice,
              actionVal === 'SELL' ? 'SELL' : 'BUY',
              Number(data.stopLossPct) || technicals?.dynamicStopPct || 1.2,
              Number(data.takeProfitPct) || technicals?.asymmetricTpPct || 3.0
            );
            const fallbackFrom = typeof data.fallbackFrom === 'string' ? data.fallbackFrom : undefined;
            const resolvedModel = String(data.modelUsed || model);
            if (fallbackFrom && resolvedModel !== model) {
              setCycleNotice(
                `${agent.name} auto-switched from ${fallbackFrom} to active model ${resolvedModel}.`
              );
            }

            result = {
              stance: stanceVal,
              action: actionVal,
              symbol: (String(data.symbol) as TradingSymbol) || ticker.symbol,
              triggerType: (String(data.triggerType || 'CONSENSUS') as SetupTrigger),
              confidence: confidenceVal,
              notionalPct: actionVal === 'HOLD' ? 0 : Number(data.notionalPct) || 45,
              stopLossPct: lvls.stopLossPct,
              takeProfitPct: lvls.takeProfitPct,
              entryPrice: ticker.lastPrice,
              stopLossPrice: lvls.stopLossPrice,
              takeProfitPrice: lvls.takeProfitPrice,
              riskRewardRatio: lvls.riskRewardRatio,
              speech: speechVal,
              thesis: thesisVal,
              modelUsed: resolvedModel,
            };
          }
        } catch (err) {
          setAgentStates((prev) => ({
            ...prev,
            [agent.id]: { ...prev[agent.id], status: 'idle' },
          }));
          if (
            isTradingHaltedRef.current ||
            signal?.aborted ||
            (err instanceof DOMException && err.name === 'AbortError')
          ) {
            return null;
          }
          setCycleNotice(`Network error calling OpenRouter for ${agent.name}.`);
          return null;
        }
      } else {
        await new Promise((r) => setTimeout(r, 180));
        if (isTradingHaltedRef.current || signal?.aborted) {
          setAgentStates((prev) => ({
            ...prev,
            [agent.id]: { ...prev[agent.id], status: 'idle' },
          }));
          return null;
        }
        result = runQuantPreviewAnalysis(agent, ticker, technicals, debateRef.current, {
          startingEquityUsd: capital.startingEquityUsd,
          currentEquityUsd: capital.currentEquityUsd,
          availableEquityUsd: capital.availableEquityUsd,
          activeExposureUsd: capital.activeExposureUsd,
          openRiskUsdt: capital.openRiskUsdt,
          unrealizedPnlUsd: capital.unrealizedPnlUsd,
          openPositionsCount: capital.openPositionsCount,
          openSymbols: capital.openSymbols,
          consecutiveLosses: capital.consecutiveLosses,
          maxTradeUsdt: settings.maxTradeUsdt,
          venue: settings.venue,
        });
      }

      if (isTradingHaltedRef.current || signal?.aborted || !result) return null;

      const nextStatus =
        result.stance === 'VETO'
          ? 'vetoing'
          : result.stance === 'EXECUTE'
          ? 'executing'
          : 'debating';

      setAgentStates((prev) => ({
        ...prev,
        [agent.id]: {
          ...prev[agent.id],
          model:
            mode === 'openrouter' && hasOpenRouterKey && result.modelUsed.includes('/')
              ? result.modelUsed
              : prev[agent.id].model,
          status: nextStatus,
          lastSignal: result.action,
          targetSymbol: result.symbol,
          confidence: result.confidence,
          currentSpeech: result.speech,
          speechUpdatedAt: Date.now(),
          lastEngine: mode === 'openrouter' && hasOpenRouterKey ? 'openrouter' : 'quant-preview',
        },
      }));

      const debateMsg: DebateMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        agentId: agent.id,
        agentName: agent.name,
        agentRole: agent.role,
        accentHex: agent.accentHex,
        stance: result.stance,
        symbol: result.symbol,
        message: result.speech,
        proposedAction: result.action,
        confidence: result.confidence,
        engine: result.modelUsed,
        timestamp: Date.now(),
        replyToAgentId: debateRef.current[debateRef.current.length - 1]?.agentId,
        triggerType: result.triggerType,
        entryPrice: result.entryPrice,
        stopLossPrice: result.stopLossPrice,
        takeProfitPrice: result.takeProfitPrice,
        riskRewardRatio: result.riskRewardRatio,
      };

      debateRef.current = [...debateRef.current.slice(-49), debateMsg];
      setDebateMessages((prev) => [...prev.slice(-49), debateMsg]);

      // Execute ONLY high-probability setups (>= 82% confidence, >= 1:2.5 R:R) when capital is completely safe
      if (
        agent.id !== 'agent-05' &&
        result.stance !== 'VETO' &&
        (result.action === 'BUY' || result.action === 'SELL') &&
        (result.stance === 'EXECUTE' || result.confidence >= 82) &&
        result.riskRewardRatio >= 2.5 &&
        signalHealth.isHighProbability &&
        safety.canOpenNewPosition
      ) {
        setAgentStates((prev) => ({
          ...prev,
          [agent.id]: { ...prev[agent.id], status: 'executing' },
        }));
        await executeAgentTrade(
          agent,
          result.symbol,
          result.action,
          result.notionalPct,
          result.stopLossPct,
          result.takeProfitPct,
          result.thesis,
          result.modelUsed,
          signal
        );
      }

      return debateMsg;
    },
    [
      technicalsMap,
      fetchKlinesForSymbol,
      getDeskCapitalMetrics,
      settings.maxTradeUsdt,
      settings.venue,
      hasOpenRouterKey,
      cleanUserOrKey,
      executeAgentTrade,
    ]
  );

  const handleRunDebateRound = useCallback(
    async (mode: 'openrouter' | 'quant', customPrompt?: string) => {
      if (isRunningCycle || isTradingHaltedRef.current || Object.keys(tickersRef.current).length === 0) {
        return;
      }
      const controller = new AbortController();
      cycleAbortRef.current = controller;
      setIsRunningCycle(true);
      setCycleNotice(null);

      // Cross-validate signals across ALL 10 specialized agent roles:
      // 8 domain desks -> Sentinel-05 (Risk Audit) -> Nexus-10 (Final Consensus & Execution)
      const domainSpecialists = TRADING_AGENTS.filter(
        (a) => a.id !== 'agent-05' && a.id !== 'agent-10'
      );
      const offset = roundIndexRef.current % domainSpecialists.length;
      const orderedSpecialists = [
        ...domainSpecialists.slice(offset),
        ...domainSpecialists.slice(0, offset),
      ];
      const riskOfficer = TRADING_AGENTS.find((a) => a.id === 'agent-05')!;
      const executionLead = TRADING_AGENTS.find((a) => a.id === 'agent-10')!;
      roundIndexRef.current += 1;

      const fullFloorSquad = [...orderedSpecialists, riskOfficer, executionLead];

      try {
        for (const agent of fullFloorSquad) {
          if (isTradingHaltedRef.current || controller.signal.aborted) break;
          await runAgentTurn(agent, mode, customPrompt, controller.signal);
        }
      } finally {
        if (cycleAbortRef.current === controller) {
          cycleAbortRef.current = null;
        }
        setActiveSpeakerIds([]);
        setAgentStates((prev) => {
          const reset: Record<string, AgentRuntimeState> = {};
          for (const [id, st] of Object.entries(prev)) {
            reset[id] = { ...st, status: 'idle' };
          }
          return reset;
        });
        setIsRunningCycle(false);
      }
    },
    [isRunningCycle, runAgentTurn]
  );

  // Auto-cycle timer
  useEffect(() => {
    if (settings.autoCycleSeconds <= 0 || isTradingHalted) return;
    const timer = window.setInterval(() => {
      if (!isRunningCycle && !isTradingHaltedRef.current && Object.keys(tickersRef.current).length > 0) {
        handleRunDebateRound(hasOpenRouterKey ? 'openrouter' : 'quant');
      }
    }, settings.autoCycleSeconds * 1000);
    return () => window.clearInterval(timer);
  }, [settings.autoCycleSeconds, isTradingHalted, isRunningCycle, hasOpenRouterKey, handleRunDebateRound]);

  const handleRunSingleAgent = async (agentId: string) => {
    if (isRunningCycle || isTradingHaltedRef.current) return;
    const agent = TRADING_AGENTS.find((a) => a.id === agentId);
    if (!agent) return;
    const controller = new AbortController();
    cycleAbortRef.current = controller;
    setIsRunningCycle(true);
    setCycleNotice(null);
    try {
      await runAgentTurn(agent, hasOpenRouterKey ? 'openrouter' : 'quant', undefined, controller.signal);
    } finally {
      if (cycleAbortRef.current === controller) {
        cycleAbortRef.current = null;
      }
      setActiveSpeakerIds([]);
      setAgentStates((prev) => ({
        ...prev,
        [agent.id]: { ...prev[agent.id], status: 'idle' },
      }));
      setIsRunningCycle(false);
    }
  };

  const handleClosePosition = (tradeId: string) => {
    const target = tradesRef.current.find((t) => t.id === tradeId && t.status === 'OPEN');
    if (!target) return;

    const liveTickers = tickersRef.current;
    const exitPrice = liveTickers[target.symbol]?.lastPrice || target.entryPrice;
    const realizedPnl = computeUnrealizedPnl(target, liveTickers);

    setTrades((prev) =>
      prev.map((t) =>
        t.id === tradeId && t.status === 'OPEN'
          ? {
              ...t,
              status: 'CLOSED',
              exitPrice,
              closedAt: Date.now(),
              realizedPnl,
            }
          : t
      )
    );

    setAgentStates((prevStates) => ({
      ...prevStates,
      [target.agentId]: {
        ...prevStates[target.agentId],
        winCount: prevStates[target.agentId].winCount + (realizedPnl > 0 ? 1 : 0),
        realizedPnl: Number((prevStates[target.agentId].realizedPnl + realizedPnl).toFixed(2)),
      },
    }));
  };

  const handleKillSwitch = useCallback(async () => {
    // 1. Halt trading & abort all active requests immediately
    isTradingHaltedRef.current = true;
    setIsTradingHalted(true);
    if (cycleAbortRef.current) {
      cycleAbortRef.current.abort();
      cycleAbortRef.current = null;
    }
    setSettings((prev) => ({ ...prev, autoCycleSeconds: 0 }));
    setIsRunningCycle(false);
    setActiveSpeakerIds([]);

    // 2. Close every OPEN position immediately at live price
    const liveTickers = tickersRef.current;
    const now = Date.now();
    const currentTrades = tradesRef.current;
    let closedCount = 0;
    let settledPnl = 0;
    const closedDeltas: Record<string, { pnl: number; wins: number }> = {};

    const nextTrades = currentTrades.map((t) => {
      if (t.status !== 'OPEN') return t;
      closedCount += 1;
      const exitPrice = liveTickers[t.symbol]?.lastPrice || t.entryPrice;
      const realizedPnl = computeUnrealizedPnl(t, liveTickers);
      settledPnl += realizedPnl;
      const prevDelta = closedDeltas[t.agentId] || { pnl: 0, wins: 0 };
      closedDeltas[t.agentId] = {
        pnl: prevDelta.pnl + realizedPnl,
        wins: prevDelta.wins + (realizedPnl > 0 ? 1 : 0),
      };
      return {
        ...t,
        status: 'CLOSED' as const,
        exitPrice,
        closedAt: now,
        realizedPnl,
      };
    });

    if (closedCount > 0) {
      tradesRef.current = nextTrades;
      setTrades(nextTrades);
    }

    // 3. Reset all 10 agents to idle and record closed P&L
    setAgentStates((prevStates) => {
      const nextStates: Record<string, AgentRuntimeState> = {};
      for (const [id, st] of Object.entries(prevStates)) {
        const delta = closedDeltas[id];
        nextStates[id] = {
          ...st,
          status: 'idle',
          currentSpeech: 'Halted via Emergency Kill Switch.',
          speechUpdatedAt: now,
          winCount: st.winCount + (delta?.wins || 0),
          realizedPnl: delta ? Number((st.realizedPnl + delta.pnl).toFixed(2)) : st.realizedPnl,
        };
      }
      return nextStates;
    });

    // 4. Attempt emergency Spot flatten on Binance Testnet/Live if live BUY exposure exists
    let flattenedLiveCount = 0;
    let liveFlattenErrors = 0;
    if ((settings.venue === 'testnet' || settings.venue === 'live') && hasBinanceKeys) {
      const netOpenBuyUsdt: Record<string, number> = {};
      for (const t of currentTrades) {
        if (t.status === 'FILLED_LIVE' && t.venue !== 'paper') {
          netOpenBuyUsdt[t.symbol] =
            (netOpenBuyUsdt[t.symbol] || 0) + (t.side === 'BUY' ? t.notionalUsdt : -t.notionalUsdt);
        }
      }
      for (const [sym, netUsdt] of Object.entries(netOpenBuyUsdt)) {
        if (netUsdt >= 10) {
          try {
            const res = await fetch('/api/binance/order', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(settings.binanceApiKey.trim()
                  ? { 'x-binance-key': settings.binanceApiKey.trim() }
                  : {}),
                ...(settings.binanceApiSecret.trim()
                  ? { 'x-binance-secret': settings.binanceApiSecret.trim() }
                  : {}),
              },
              body: JSON.stringify({
                venue: settings.venue,
                symbol: sym,
                side: 'SELL',
                quoteOrderQty: Math.min(25000, Number(netUsdt.toFixed(2))),
              }),
            });
            if (res.ok) {
              flattenedLiveCount += 1;
            } else {
              liveFlattenErrors += 1;
            }
          } catch {
            liveFlattenErrors += 1;
          }
        }
      }
    }

    const summary = ['Emergency Kill Switch triggered: all trading halted and auto-cycle disabled.'];
    if (closedCount > 0) {
      summary.push(
        `Closed ${closedCount} open position${closedCount === 1 ? '' : 's'} (${formatUsdSigned(
          settledPnl
        )} realized).`
      );
    } else {
      summary.push('No open positions remained.');
    }
    if (flattenedLiveCount > 0) {
      summary.push(`Submitted ${flattenedLiveCount} emergency Spot flatten order(s).`);
    }
    if (liveFlattenErrors > 0) {
      summary.push(`${liveFlattenErrors} exchange flatten order(s) rejected (verify Spot asset balance).`);
    }
    setCycleNotice(summary.join(' '));
  }, [hasBinanceKeys, settings.binanceApiKey, settings.binanceApiSecret, settings.venue]);

  const handleResumeTrading = useCallback(() => {
    isTradingHaltedRef.current = false;
    setIsTradingHalted(false);
    setCycleNotice(null);
    setAgentStates((prev) => {
      const next: Record<string, AgentRuntimeState> = {};
      for (const [id, st] of Object.entries(prev)) {
        next[id] = {
          ...st,
          status: 'idle',
          currentSpeech: `Resumed monitoring ${st.targetSymbol} live orderflow.`,
          speechUpdatedAt: Date.now(),
        };
      }
      return next;
    });
  }, []);

  const handleChangeModel = (agentId: string, model: string) => {
    setAgentStates((prev) => ({
      ...prev,
      [agentId]: { ...prev[agentId], model },
    }));
  };

  const handleAssignAllFreeModel = (modelId: string) => {
    setAgentStates((prev) => {
      const next: Record<string, AgentRuntimeState> = {};
      for (const [id, st] of Object.entries(prev)) {
        next[id] = { ...st, model: modelId };
      }
      return next;
    });
  };

  const selectedAgent =
    TRADING_AGENTS.find((a) => a.id === selectedAgentId) || TRADING_AGENTS[0];
  const openPositionsCount = trades.filter((t) => t.status === 'OPEN').length;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />

      <main className="mx-auto max-w-[1440px] space-y-6 px-6 py-6">
        {/* Emergency Kill Switch Halt Banner */}
        {isTradingHalted && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900"
          >
            <div className="flex items-center gap-2.5">
              <OctagonAlert className="h-4 w-4 text-rose-600 shrink-0" />
              <span>
                <strong>Emergency Kill Switch Active:</strong> Autonomous trading, debate rounds, and auto-cycles are halted.
              </span>
            </div>
            <button
              type="button"
              onClick={handleResumeTrading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Resume Trading
            </button>
          </div>
        )}

        {/* Global Feedback / Notice */}
        {cycleNotice && (
          <div className="flex items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            <span>{cycleNotice}</span>
            <button
              type="button"
              onClick={() => setCycleNotice(null)}
              className="font-medium text-amber-800 hover:text-amber-950 underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Top Performance Summary Strip */}
        <PerformanceMetricsStrip
          trades={trades}
          tickers={tickers}
          startingBalance={settings.paperStartingBalance}
          venue={settings.venue}
        />

        {activeTab === 'room' && (
          <>
            <TradingRoomStage
              agents={TRADING_AGENTS}
              agentStates={agentStates}
              tickers={tickers}
              selectedAgentId={selectedAgentId}
              activeSpeakerIds={activeSpeakerIds}
              latestDebate={debateMessages}
              isRunningCycle={isRunningCycle}
              isTradingHalted={isTradingHalted}
              openPositionsCount={openPositionsCount}
              hasOpenRouterKey={hasOpenRouterKey}
              autoCycleSeconds={settings.autoCycleSeconds}
              venue={settings.venue}
              onSelectAgent={setSelectedAgentId}
              onRunCycle={(mode) => handleRunDebateRound(mode)}
              onKillSwitch={handleKillSwitch}
              onResumeTrading={handleResumeTrading}
              onChangeAutoCycle={(secs) =>
                setSettings((prev) => ({ ...prev, autoCycleSeconds: secs }))
              }
              onOpenSettings={() => setIsSettingsOpen(true)}
            />

            <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
              <div className="lg:col-span-6">
                <DebateFeed
                  messages={debateMessages}
                  isRunningCycle={isRunningCycle}
                  isTradingHalted={isTradingHalted}
                  onSendDeskPrompt={(prompt) =>
                    handleRunDebateRound(hasOpenRouterKey ? 'openrouter' : 'quant', prompt)
                  }
                  onSelectAgent={setSelectedAgentId}
                />
              </div>
              <div className="lg:col-span-6">
                <AgentInspectorPanel
                  agent={selectedAgent}
                  runtime={agentStates[selectedAgent.id]}
                  isBusy={isRunningCycle}
                  isTradingHalted={isTradingHalted}
                  hasOpenRouterKey={hasOpenRouterKey}
                  freeModels={freeModels}
                  ticker={tickers[inspectorSymbol]}
                  klines={inspectorKlines}
                  technicals={inspectorTechnicals}
                  timeframe={inspectorTimeframe}
                  isLoadingChart={isLoadingInspectorChart}
                  onChangeTimeframe={setInspectorTimeframe}
                  onChangeModel={handleChangeModel}
                  onRunSingleAgent={handleRunSingleAgent}
                />
              </div>
            </div>

            <TradeExecutionLog
              trades={trades}
              tickers={tickers}
              onClosePosition={handleClosePosition}
            />
          </>
        )}

        {activeTab === 'markets' && (
          <>
            <MarketOverviewPanel
              tickers={tickers}
              selectedSymbol={selectedSymbol}
              interval={chartInterval}
              klines={klines}
              technicals={technicalsMap[selectedSymbol]}
              isLoadingMarket={isLoadingMarket}
              marketError={marketError}
              onSelectSymbol={setSelectedSymbol}
              onChangeInterval={setChartInterval}
              onRefreshMarket={() => {
                fetchTickers();
                fetchKlinesForSymbol(selectedSymbol, chartInterval);
              }}
            />
            <TradeExecutionLog
              trades={trades}
              tickers={tickers}
              onClosePosition={handleClosePosition}
            />
          </>
        )}

        {activeTab === 'ledger' && (
          <TradeExecutionLog
            trades={trades}
            tickers={tickers}
            onClosePosition={handleClosePosition}
          />
        )}

        {activeTab === 'roster' && (
          <AgentRosterPanel
            agents={TRADING_AGENTS}
            agentStates={agentStates}
            isRunningCycle={isRunningCycle}
            isTradingHalted={isTradingHalted}
            freeModels={freeModels}
            onChangeModel={handleChangeModel}
            onRunSingleAgent={handleRunSingleAgent}
            onAssignAllFreeModel={handleAssignAllFreeModel}
          />
        )}
      </main>

      {isSettingsOpen && (
        <SettingsModal
          isOpen={isSettingsOpen}
          settings={settings}
          envStatus={envStatus}
          onClose={() => setIsSettingsOpen(false)}
          onSaveSettings={setSettings}
        />
      )}
    </div>
  );
}
