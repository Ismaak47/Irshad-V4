import { useCallback, useEffect, useRef, useState } from 'react';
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
  computeTradeLevels,
  computeUnrealizedPnl,
  formatPrice,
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
  maxTradeUsdt: 250,
  autoCycleSeconds: 0,
  paperStartingBalance: 25000,
};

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
  const [cycleNotice, setCycleNotice] = useState<string | null>(null);
  const [freeModels, setFreeModels] = useState<OpenRouterModelOption[]>(FREE_OPENROUTER_MODELS);

  const roundIndexRef = useRef(0);
  const tickersRef = useRef(tickers);
  tickersRef.current = tickers;
  const debateRef = useRef(debateMessages);
  debateRef.current = debateMessages;
  const agentStatesRef = useRef(agentStates);
  agentStatesRef.current = agentStates;

  const hasOpenRouterKey = Boolean(
    settings.openRouterKey.trim() || envStatus.hasServerOpenRouterKey
  );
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

  const executeAgentTrade = useCallback(
    async (
      agent: AgentProfile,
      symbol: TradingSymbol,
      side: 'BUY' | 'SELL',
      notionalPct: number,
      stopLossPct: number,
      takeProfitPct: number,
      thesis: string,
      modelUsed: string
    ) => {
      const ticker = tickersRef.current[symbol];
      if (!ticker || ticker.lastPrice <= 0) return;

      const requestedUsdt = Number(
        Math.max(15, (settings.maxTradeUsdt * notionalPct) / 100).toFixed(2)
      );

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
          });
          const data = (await res.json()) as {
            ok?: boolean;
            orderId?: string;
            executedQty?: number;
            cummulativeQuoteQty?: number;
            avgFillPrice?: number;
            error?: string;
          };

          if (!res.ok || !data.ok) {
            setCycleNotice(`Binance order error (${symbol}): ${data.error || 'Rejected by exchange'}`);
            return;
          }

          const fillPrice = data.avgFillPrice || ticker.lastPrice;
          const qty = data.executedQty || requestedUsdt / fillPrice;
          const slPrice =
            side === 'BUY'
              ? fillPrice * (1 - stopLossPct / 100)
              : fillPrice * (1 + stopLossPct / 100);
          const tpPrice =
            side === 'BUY'
              ? fillPrice * (1 + takeProfitPct / 100)
              : fillPrice * (1 - takeProfitPct / 100);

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
            notionalUsdt: data.cummulativeQuoteQty || requestedUsdt,
            stopLossPrice: slPrice,
            takeProfitPrice: tpPrice,
            venue: settings.venue,
            status: 'FILLED_LIVE',
            realizedPnl: 0,
            thesis,
            modelUsed,
          };

          setTrades((prev) => [...prev, trade]);
          setAgentStates((prev) => ({
            ...prev,
            [agent.id]: {
              ...prev[agent.id],
              tradesCount: prev[agent.id].tradesCount + 1,
            },
          }));
          return;
        } catch {
          setCycleNotice(`Network error routing ${symbol} order to Binance.`);
          return;
        }
      }

      // Paper Desk Execution at live market price
      const fillPrice = ticker.lastPrice;
      const qty = requestedUsdt / fillPrice;
      const slPrice =
        side === 'BUY'
          ? fillPrice * (1 - stopLossPct / 100)
          : fillPrice * (1 + stopLossPct / 100);
      const tpPrice =
        side === 'BUY'
          ? fillPrice * (1 + takeProfitPct / 100)
          : fillPrice * (1 - takeProfitPct / 100);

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
        venue: 'paper',
        status: 'OPEN',
        realizedPnl: 0,
        thesis,
        modelUsed,
      };

      setTrades((prev) => [...prev, paperTrade]);
      setAgentStates((prev) => ({
        ...prev,
        [agent.id]: {
          ...prev[agent.id],
          tradesCount: prev[agent.id].tradesCount + 1,
        },
      }));
    },
    [settings.maxTradeUsdt, settings.venue, settings.binanceApiKey, settings.binanceApiSecret, hasBinanceKeys]
  );

  const runAgentTurn = useCallback(
    async (
      agent: AgentProfile,
      mode: 'openrouter' | 'quant',
      customPrompt?: string
    ): Promise<DebateMessage | null> => {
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
      const model = agentStatesRef.current[agent.id]?.model || agent.defaultModel;

      let result;
      if (mode === 'openrouter' && hasOpenRouterKey) {
        const marketSummary = [
          `Symbol: ${ticker.symbol}`,
          `Last Price: ${formatPrice(ticker.lastPrice)}`,
          `24h Change: ${ticker.priceChangePercent.toFixed(2)}%`,
          `24h High/Low: ${formatPrice(ticker.highPrice)} / ${formatPrice(ticker.lowPrice)}`,
          `Spread: ${ticker.spreadBps.toFixed(2)} bps`,
          technicals
            ? [
                `RSI(14): ${technicals.rsi14} (${technicals.rsiDivergence})`,
                `EMA9: ${formatPrice(technicals.ema9)}, EMA21: ${formatPrice(technicals.ema21)} (${technicals.emaCrossover})`,
                `VWAP: ${formatPrice(technicals.vwap)} (Dev: ${technicals.vwapDeviationPct.toFixed(2)}%)`,
                `Liquidity Sweep: ${technicals.liquiditySweep}`,
                `ATR Volatility: ${technicals.atrPct.toFixed(2)}% -> Dynamic SL: ${technicals.dynamicStopPct}%, Min 1:2.5+ TP: ${technicals.asymmetricTpPct}%`,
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
              ...(settings.openRouterKey.trim()
                ? { 'x-openrouter-key': settings.openRouterKey.trim() }
                : {}),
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
          });
          const data = (await res.json()) as Record<string, unknown>;
          if (!res.ok) {
            setCycleNotice(`OpenRouter (${agent.name}): ${String(data.error || 'Request failed')}`);
            setAgentStates((prev) => ({
              ...prev,
              [agent.id]: { ...prev[agent.id], status: 'idle' },
            }));
            return null;
          }
          const actionVal = String(data.action) as DebateMessage['proposedAction'];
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
            stance: String(data.stance) as DebateMessage['stance'],
            action: actionVal,
            symbol: (String(data.symbol) as TradingSymbol) || ticker.symbol,
            triggerType: (String(data.triggerType || 'CONSENSUS') as SetupTrigger),
            confidence: Number(data.confidence) || 72,
            notionalPct: Number(data.notionalPct) || 50,
            stopLossPct: lvls.stopLossPct,
            takeProfitPct: lvls.takeProfitPct,
            entryPrice: ticker.lastPrice,
            stopLossPrice: lvls.stopLossPrice,
            takeProfitPrice: lvls.takeProfitPrice,
            riskRewardRatio: lvls.riskRewardRatio,
            speech: String(data.speech || ''),
            thesis: String(data.thesis || ''),
            modelUsed: resolvedModel,
          };
        } catch {
          setCycleNotice(`Network error calling OpenRouter for ${agent.name}.`);
          setAgentStates((prev) => ({
            ...prev,
            [agent.id]: { ...prev[agent.id], status: 'idle' },
          }));
          return null;
        }
      } else {
        await new Promise((r) => setTimeout(r, 180));
        result = runQuantPreviewAnalysis(agent, ticker, technicals, debateRef.current);
      }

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

      // Execute trade if agent executes or proposes with high conviction and not vetoed
      if (
        (result.action === 'BUY' || result.action === 'SELL') &&
        (result.stance === 'EXECUTE' || result.confidence >= 76)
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
          result.modelUsed
        );
      }

      return debateMsg;
    },
    [
      technicalsMap,
      fetchKlinesForSymbol,
      hasOpenRouterKey,
      settings.openRouterKey,
      executeAgentTrade,
    ]
  );

  const handleRunDebateRound = useCallback(
    async (mode: 'openrouter' | 'quant', customPrompt?: string) => {
      if (isRunningCycle || Object.keys(tickersRef.current).length === 0) return;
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
          await runAgentTurn(agent, mode, customPrompt);
        }
      } finally {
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
    if (settings.autoCycleSeconds <= 0) return;
    const timer = window.setInterval(() => {
      if (!isRunningCycle && Object.keys(tickersRef.current).length > 0) {
        handleRunDebateRound(hasOpenRouterKey ? 'openrouter' : 'quant');
      }
    }, settings.autoCycleSeconds * 1000);
    return () => window.clearInterval(timer);
  }, [settings.autoCycleSeconds, isRunningCycle, hasOpenRouterKey, handleRunDebateRound]);

  const handleRunSingleAgent = async (agentId: string) => {
    if (isRunningCycle) return;
    const agent = TRADING_AGENTS.find((a) => a.id === agentId);
    if (!agent) return;
    setIsRunningCycle(true);
    setCycleNotice(null);
    try {
      await runAgentTurn(agent, hasOpenRouterKey ? 'openrouter' : 'quant');
    } finally {
      setActiveSpeakerIds([]);
      setAgentStates((prev) => ({
        ...prev,
        [agent.id]: { ...prev[agent.id], status: 'idle' },
      }));
      setIsRunningCycle(false);
    }
  };

  const handleClosePosition = (tradeId: string) => {
    setTrades((prev) =>
      prev.map((t) => {
        if (t.id !== tradeId || t.status !== 'OPEN') return t;
        const exitPrice = tickers[t.symbol]?.lastPrice || t.entryPrice;
        const realizedPnl = computeUnrealizedPnl(t, tickers);
        setAgentStates((prevStates) => ({
          ...prevStates,
          [t.agentId]: {
            ...prevStates[t.agentId],
            winCount: prevStates[t.agentId].winCount + (realizedPnl > 0 ? 1 : 0),
            realizedPnl: Number((prevStates[t.agentId].realizedPnl + realizedPnl).toFixed(2)),
          },
        }));
        return {
          ...t,
          status: 'CLOSED',
          exitPrice,
          closedAt: Date.now(),
          realizedPnl,
        };
      })
    );
  };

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

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />

      <main className="mx-auto max-w-[1440px] space-y-6 px-6 py-6">
        {/* Global Feedback / Notice */}
        {cycleNotice && (
          <div className="flex items-center justify-between gap-4 rounded-xl border border-amber-800/60 bg-amber-950/30 px-4 py-3 text-xs text-amber-200">
            <span>{cycleNotice}</span>
            <button
              type="button"
              onClick={() => setCycleNotice(null)}
              className="text-amber-300 hover:text-amber-100 underline shrink-0"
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
              hasOpenRouterKey={hasOpenRouterKey}
              autoCycleSeconds={settings.autoCycleSeconds}
              venue={settings.venue}
              onSelectAgent={setSelectedAgentId}
              onRunCycle={(mode) => handleRunDebateRound(mode)}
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
