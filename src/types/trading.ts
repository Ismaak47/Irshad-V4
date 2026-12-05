export type TradingSymbol =
  | 'BTCUSDT'
  | 'ETHUSDT'
  | 'SOLUSDT'
  | 'BNBUSDT'
  | 'XRPUSDT'
  | 'ADAUSDT'
  | 'AVAXUSDT'
  | 'DOGEUSDT';

export type AgentActivityState =
  | 'idle'
  | 'analyzing'
  | 'debating'
  | 'proposing'
  | 'executing'
  | 'vetoing';

export type DebateStance = 'PROPOSE' | 'AGREE' | 'CHALLENGE' | 'VETO' | 'EXECUTE';

export type TradeSide = 'BUY' | 'SELL' | 'HOLD';

export type ExecutionVenue = 'paper' | 'testnet' | 'live';

export interface OpenRouterModelOption {
  id: string;
  label: string;
  provider: string;
  isFree: boolean;
}

export interface AgentProfile {
  id: string;
  seatNumber: number;
  name: string;
  role: string;
  specialty: string;
  primarySymbol: TradingSymbol;
  strategyStyle: string;
  systemDirective: string;
  defaultModel: string;
  accentHex: string;
  visorShape: 'bar' | 'dual' | 'cyclops' | 'chevron' | 'grid';
  antennaType: 'dish' | 'twin' | 'spire' | 'loop' | 'fin';
  // Coordinates in a 1000x480 architectural SVG floor plan
  seatX: number;
  seatY: number;
  tier: 'front' | 'back';
}

export interface AgentRuntimeState {
  agentId: string;
  model: string;
  status: AgentActivityState;
  lastSignal: TradeSide;
  targetSymbol: TradingSymbol;
  confidence: number;
  currentSpeech: string;
  speechUpdatedAt: number;
  tradesCount: number;
  winCount: number;
  realizedPnl: number;
  lastEngine: 'openrouter' | 'quant-preview' | 'standby';
}

export interface MarketTicker {
  symbol: TradingSymbol;
  baseAsset: string;
  lastPrice: number;
  priceChangePercent: number;
  highPrice: number;
  lowPrice: number;
  quoteVolume: number;
  bidPrice: number;
  askPrice: number;
  spreadBps: number;
  source: 'binance-vision' | 'coingecko-live';
  updatedAt: number;
}

export interface KlinePoint {
  openTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface TechnicalSummary {
  symbol: TradingSymbol;
  rsi14: number;
  ema9: number;
  ema21: number;
  vwap: number;
  volatilityPct: number;
  atrPct: number;
  vwapDeviationPct: number;
  emaCrossover: 'BULLISH_CROSS' | 'BEARISH_CROSS' | 'NONE';
  rsiDivergence: 'BULLISH_DIV' | 'BEARISH_DIV' | 'NONE';
  liquiditySweep: 'SWEEP_LOW' | 'SWEEP_HIGH' | 'NONE';
  dynamicStopPct: number;
  asymmetricTpPct: number;
  trendBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
}

export type SetupTrigger =
  | 'LIQUIDITY_SWEEP'
  | 'EMA_CROSSOVER'
  | 'VWAP_DEVIATION'
  | 'RSI_DIVERGENCE'
  | 'BREAKOUT'
  | 'MEAN_REVERSION'
  | 'CONSENSUS';

export interface DebateMessage {
  id: string;
  agentId: string;
  agentName: string;
  agentRole: string;
  accentHex: string;
  stance: DebateStance;
  symbol: TradingSymbol;
  message: string;
  proposedAction: TradeSide;
  confidence: number;
  engine: string;
  timestamp: number;
  replyToAgentId?: string;
  triggerType?: SetupTrigger;
  entryPrice?: number;
  stopLossPrice?: number;
  takeProfitPrice?: number;
  riskRewardRatio?: number;
}

export interface TradeRecord {
  id: string;
  orderId: string;
  timestamp: number;
  closedAt?: number;
  agentId: string;
  agentName: string;
  symbol: TradingSymbol;
  side: 'BUY' | 'SELL';
  quantity: number;
  entryPrice: number;
  exitPrice?: number;
  notionalUsdt: number;
  stopLossPrice: number;
  takeProfitPrice: number;
  riskUsdt?: number;
  capitalRiskPct?: number;
  venue: ExecutionVenue;
  status: 'OPEN' | 'CLOSED' | 'FILLED_LIVE';
  realizedPnl: number;
  thesis: string;
  modelUsed: string;
}

export interface ApiSettings {
  openRouterKey: string;
  binanceApiKey: string;
  binanceApiSecret: string;
  venue: ExecutionVenue;
  maxTradeUsdt: number;
  autoCycleSeconds: number;
  paperStartingBalance: number;
}

export interface EnvKeyStatus {
  hasServerOpenRouterKey: boolean;
  hasServerBinanceKey: boolean;
}
