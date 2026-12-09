import crypto from 'node:crypto';

export const ALLOWED_SYMBOLS = new Set([
  'BTCUSDT',
  'ETHUSDT',
  'SOLUSDT',
  'BNBUSDT',
  'XRPUSDT',
  'ADAUSDT',
  'AVAXUSDT',
  'DOGEUSDT',
]);

const COINGECKO_ID_MAP: Record<string, { id: string; symbol: string; base: string }> = {
  bitcoin: { id: 'bitcoin', symbol: 'BTCUSDT', base: 'BTC' },
  ethereum: { id: 'ethereum', symbol: 'ETHUSDT', base: 'ETH' },
  solana: { id: 'solana', symbol: 'SOLUSDT', base: 'SOL' },
  binancecoin: { id: 'binancecoin', symbol: 'BNBUSDT', base: 'BNB' },
  ripple: { id: 'ripple', symbol: 'XRPUSDT', base: 'XRP' },
  cardano: { id: 'cardano', symbol: 'ADAUSDT', base: 'ADA' },
  'avalanche-2': { id: 'avalanche-2', symbol: 'AVAXUSDT', base: 'AVAX' },
  dogecoin: { id: 'dogecoin', symbol: 'DOGEUSDT', base: 'DOGE' },
};

const SYMBOL_TO_COINGECKO: Record<string, string> = {
  BTCUSDT: 'bitcoin',
  ETHUSDT: 'ethereum',
  SOLUSDT: 'solana',
  BNBUSDT: 'binancecoin',
  XRPUSDT: 'ripple',
  ADAUSDT: 'cardano',
  AVAXUSDT: 'avalanche-2',
  DOGEUSDT: 'dogecoin',
};

export interface ApiResult {
  status: number;
  body: Record<string, unknown>;
}

interface CachedTickers {
  data: unknown[];
  expiresAt: number;
}

let tickerCache: CachedTickers | null = null;
const klineCache = new Map<string, { data: Record<string, unknown>; expiresAt: number }>();

export const VERIFIED_FREE_OPENROUTER_MODELS = [
  { id: 'openrouter/free', label: 'OpenRouter Free Router (Auto)', provider: 'OpenRouter', isFree: true },
  { id: 'nvidia/nemotron-3.5-lightning:free', label: 'Nemotron 3.5 Lightning (Free)', provider: 'NVIDIA', isFree: true },
  { id: 'google/gemma-4-31b-it:free', label: 'Gemma 4 31B (Free)', provider: 'Google', isFree: true },
  { id: 'meta/muse-ember-1.1:free', label: 'Meta Muse Ember 1.1 (Free)', provider: 'Meta', isFree: true },
  { id: 'recursive/flint-v1.1:free', label: 'Recursive Flint v1.1 (Free)', provider: 'Recursive', isFree: true },
  { id: 'liquid/lfm-3-1.7b:free', label: 'LiquidAI LFM3 1.7B (Free)', provider: 'LiquidAI', isFree: true },
  { id: 'particle-ai/particle-1:free', label: 'Particle-1 (Free)', provider: 'Particle-AI', isFree: true },
  { id: 'nvidia/nemotron-3-ultra-550b-a55b:free', label: 'Nemotron 3 Ultra 550B (Free)', provider: 'NVIDIA', isFree: true },
  { id: 'nvidia/nemotron-3.5-super-vl:free', label: 'Nemotron 3.5 Super VL (Free)', provider: 'NVIDIA', isFree: true },
  { id: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free', label: 'Nemotron 3 Nano Omni 30B (Free)', provider: 'NVIDIA', isFree: true },
  { id: 'google/gemma-4-26b-a4b-it:free', label: 'Gemma 4 26B A4B (Free)', provider: 'Google', isFree: true },
  { id: 'scaledown/toolcall:free', label: 'ScaleDown Toolcall (Free)', provider: 'ScaleDown', isFree: true },
];

let freeModelsCache: {
  models: typeof VERIFIED_FREE_OPENROUTER_MODELS;
  expiresAt: number;
} | null = null;

function sanitizeSecret(val: string | null | undefined): string {
  return typeof val === 'string' ? val.trim() : '';
}

function stripWrappingQuotesAndWhitespace(val: string): string {
  let out = val.trim().replace(/[\r\n\t]+/g, '');
  while (
    out.length >= 2 &&
    ((out.startsWith('"') && out.endsWith('"')) ||
      (out.startsWith("'") && out.endsWith("'")) ||
      (out.startsWith('`') && out.endsWith('`')) ||
      (out.startsWith('\u201c') && out.endsWith('\u201d')) ||
      (out.startsWith('\u2018') && out.endsWith('\u2019')))
  ) {
    out = out.slice(1, -1).trim();
  }
  return out;
}

export function normalizeOpenRouterKey(val: string | null | undefined): string {
  if (typeof val !== 'string') return '';
  let out = stripWrappingQuotesAndWhitespace(val);
  out = out.replace(/^OPENROUTER_API_KEY\s*=\s*/i, '');
  out = stripWrappingQuotesAndWhitespace(out);
  out = out.replace(/^Authorization:\s*/i, '');
  while (/^Bearer\s+/i.test(out)) {
    out = out.replace(/^Bearer\s+/i, '').trim();
  }
  out = stripWrappingQuotesAndWhitespace(out).replace(/\s+/g, '');
  if (
    !out ||
    /^(MY_|YOUR_|REPLACE|EXAMPLE|TEST_KEY|sk-or-v1-\.\.\.)/i.test(out) ||
    out.includes('...')
  ) {
    return '';
  }
  return out;
}

function isValidOpenRouterKeyFormat(key: string): boolean {
  return key.startsWith('sk-or-') && key.length >= 20;
}

function normalizeGenericSecret(val: string | null | undefined): string {
  if (typeof val !== 'string') return '';
  let out = stripWrappingQuotesAndWhitespace(val);
  out = out.replace(/^(BINANCE_API_KEY|BINANCE_API_SECRET)\s*=\s*/i, '');
  out = stripWrappingQuotesAndWhitespace(out).replace(/\s+/g, '');
  if (!out || /^(MY_|YOUR_|REPLACE|EXAMPLE)/i.test(out)) return '';
  return out;
}

function getSafeReferer(refererUrl?: string): string {
  if (refererUrl && /^https?:\/\//i.test(refererUrl)) {
    return refererUrl;
  }
  const vercelUrl = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '';
  return (
    process.env.URL ||
    process.env.DEPLOY_PRIME_URL ||
    vercelUrl ||
    process.env.APP_URL ||
    'http://localhost:3000'
  );
}

function signBinanceQuery(queryString: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(queryString).digest('hex');
}

function getBinanceBaseUrl(venue: unknown): string {
  return venue === 'live' ? 'https://api.binance.com' : 'https://testnet.binance.vision';
}

export async function fetchActiveFreeOpenRouterModels() {
  const now = Date.now();
  if (freeModelsCache && freeModelsCache.expiresAt > now) {
    return freeModelsCache.models;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch('https://openrouter.ai/api/v1/models', { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const payload = (await res.json()) as { data?: Array<{ id?: string; name?: string }> };
      const liveList = (payload.data || [])
        .filter((m) => typeof m.id === 'string' && (m.id.endsWith(':free') || m.id === 'openrouter/free'))
        .map((m) => {
          const id = m.id!;
          const rawProvider = id.split('/')[0] || 'OpenRouter';
          const provider = rawProvider.charAt(0).toUpperCase() + rawProvider.slice(1);
          const label = id === 'openrouter/free' ? 'OpenRouter Free Router (Auto)' : (m.name || id);
          return { id, label, provider, isFree: true };
        });
      if (liveList.length > 0) {
        const preferredOrder = [
          'openrouter/free',
          'nvidia/nemotron-3.5-lightning:free',
          'google/gemma-4-31b-it:free',
          'meta/muse-ember-1.1:free',
          'recursive/flint-v1.1:free',
          'liquid/lfm-3-1.7b:free',
          'particle-ai/particle-1:free',
          'nvidia/nemotron-3-ultra-550b-a55b:free',
          'nvidia/nemotron-3.5-super-vl:free',
          'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
          'google/gemma-4-26b-a4b-it:free',
          'scaledown/toolcall:free',
        ];
        liveList.sort((a, b) => {
          const ia = preferredOrder.indexOf(a.id);
          const ib = preferredOrder.indexOf(b.id);
          if (ia === -1 && ib === -1) return a.id.localeCompare(b.id);
          if (ia === -1) return 1;
          if (ib === -1) return -1;
          return ia - ib;
        });
        freeModelsCache = { models: liveList, expiresAt: now + 300000 };
        return liveList;
      }
    }
  } catch {
    // Fallback to verified active free models list
  }
  return VERIFIED_FREE_OPENROUTER_MODELS;
}

function buildDiversifiedCandidates(requestedModel: string, activeIds: string[]): string[] {
  const pool: string[] = [];
  for (const id of [requestedModel, 'openrouter/free', ...activeIds]) {
    if (id && !pool.includes(id)) pool.push(id);
  }

  // Always start with requestedModel, then openrouter/free, then one model per distinct provider
  const ordered: string[] = [requestedModel];
  if (requestedModel !== 'openrouter/free') {
    ordered.push('openrouter/free');
  }

  const seenProviders = new Set<string>([requestedModel.split('/')[0] || '']);
  for (const id of pool) {
    if (ordered.includes(id)) continue;
    const provider = id.split('/')[0] || '';
    if (!seenProviders.has(provider)) {
      seenProviders.add(provider);
      ordered.push(id);
    }
  }
  for (const id of pool) {
    if (!ordered.includes(id)) ordered.push(id);
  }
  return ordered;
}

function extractOpenRouterErrorDetail(data: Record<string, unknown>, httpStatus: number): {
  message: string;
  isDataPolicy: boolean;
  isSystemRoleUnsupported: boolean;
} {
  const errObj = (data.error as Record<string, unknown> | undefined) || {};
  const baseMsg = typeof errObj.message === 'string' ? errObj.message : `OpenRouter HTTP ${httpStatus}`;
  const meta = (errObj.metadata as Record<string, unknown> | undefined) || {};
  const providerName = typeof meta.provider_name === 'string' ? meta.provider_name : '';
  let rawDetail = '';

  if (typeof meta.raw === 'string' && meta.raw.trim()) {
    try {
      const parsedRaw = JSON.parse(meta.raw) as Record<string, unknown>;
      const nestedErr = (parsedRaw.error as Record<string, unknown> | undefined) || parsedRaw;
      if (typeof nestedErr.message === 'string') {
        rawDetail = nestedErr.message;
      } else {
        rawDetail = meta.raw.slice(0, 140);
      }
    } catch {
      rawDetail = meta.raw.slice(0, 140);
    }
  }

  const combined = `${baseMsg} ${rawDetail}`.toLowerCase();
  const isDataPolicy =
    combined.includes('data policy') || combined.includes('free model publication') || combined.includes('privacy');
  const isSystemRoleUnsupported =
    combined.includes('developer instruction') ||
    (combined.includes('system') && (combined.includes('role') || combined.includes('instruction')));

  if (isDataPolicy) {
    return {
      message:
        'OpenRouter Privacy Policy blocked free models. Open openrouter.ai/settings/privacy and allow free endpoints.',
      isDataPolicy: true,
      isSystemRoleUnsupported: false,
    };
  }

  const prefix = providerName ? `${providerName}: ` : '';
  const message = rawDetail && rawDetail !== baseMsg ? `${prefix}${rawDetail}` : `${prefix}${baseMsg}`;
  return {
    message: message.slice(0, 220),
    isDataPolicy: false,
    isSystemRoleUnsupported,
  };
}

function mergeSystemIntoUserMessages(messages: Array<{ role: string; content: string }>) {
  const systemParts = messages.filter((m) => m.role === 'system').map((m) => m.content);
  const nonSystem = messages.filter((m) => m.role !== 'system');
  if (systemParts.length === 0 || nonSystem.length === 0) return messages;
  const merged = [...nonSystem];
  merged[0] = {
    role: 'user',
    content: `${systemParts.join('\n')}\n\n${merged[0].content}`,
  };
  return merged;
}

async function verifyOpenRouterKey(apiKey: string): Promise<{
  checked: boolean;
  valid: boolean;
  status: number;
  isFreeTier?: boolean;
  error?: string;
}> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch('https://openrouter.ai/api/v1/key', {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.status === 401 || res.status === 403) {
      return {
        checked: true,
        valid: false,
        status: res.status,
        error: 'Invalid or unauthorized OpenRouter API key.',
      };
    }
    if (res.ok) {
      const payload = (await res.json()) as { data?: { is_free_tier?: boolean } };
      return {
        checked: true,
        valid: true,
        status: 200,
        isFreeTier: Boolean(payload.data?.is_free_tier),
      };
    }
    return { checked: true, valid: false, status: res.status };
  } catch {
    return { checked: false, valid: false, status: 502 };
  }
}

async function callOpenRouterWithFallback(args: {
  apiKey: string;
  requestedModel: string;
  messages: Array<{ role: string; content: string }>;
  maxTokens: number;
  temperature: number;
  timeoutMs: number;
  maxBudgetMs?: number;
  refererUrl?: string;
}): Promise<{
  ok: boolean;
  status: number;
  data: Record<string, unknown>;
  modelUsed: string;
  fallbackFrom?: string;
  error?: string;
  isDataPolicy?: boolean;
}> {
  const startedAt = Date.now();
  const totalBudgetMs = args.maxBudgetMs ?? 25000;
  // Use warm cache immediately so cold serverless calls don't stall on model list fetch
  const activeModels =
    freeModelsCache && freeModelsCache.expiresAt > Date.now()
      ? freeModelsCache.models
      : VERIFIED_FREE_OPENROUTER_MODELS;
  const candidates = buildDiversifiedCandidates(
    args.requestedModel,
    activeModels.map((m) => m.id)
  );

  const maxAttempts = Math.min(totalBudgetMs <= 10000 ? 4 : 6, candidates.length);
  let lastStatus = 502;
  let lastError = 'OpenRouter request failed';
  let lastData: Record<string, unknown> = {};
  let lastIsDataPolicy = false;

  const invokeOnce = async (
    modelId: string,
    messagesToSend: Array<{ role: string; content: string }>,
    timeoutMs: number
  ) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${args.apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': getSafeReferer(args.refererUrl),
        'X-Title': 'Irshad V4',
      },
      body: JSON.stringify({
        model: modelId,
        messages: messagesToSend,
        max_tokens: args.maxTokens,
        temperature: args.temperature,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const rawBody = await response.text();
    let data: Record<string, unknown> = {};
    if (rawBody.trim()) {
      try {
        const parsed = JSON.parse(rawBody) as unknown;
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
          data = parsed as Record<string, unknown>;
        }
      } catch {
        data = {
          error: {
            message: `OpenRouter returned non-JSON response (HTTP ${response.status})`,
          },
        };
      }
    }
    return { response, data };
  };

  for (let i = 0; i < maxAttempts; i++) {
    const elapsed = Date.now() - startedAt;
    const remaining = totalBudgetMs - elapsed;
    if (remaining < 1100) break;

    const candidateModel = candidates[i];
    const perAttemptTimeout = Math.min(args.timeoutMs, Math.max(1100, remaining - 200));
    try {
      let { response, data } = await invokeOnce(candidateModel, args.messages, perAttemptTimeout);

      // Some free models reject `role: "system"` with 400; retry immediately with merged user prompt
      if (!response.ok && response.status === 400 && args.messages.some((m) => m.role === 'system')) {
        const detail = extractOpenRouterErrorDetail(data, response.status);
        if (detail.isSystemRoleUnsupported) {
          const retryRemaining = totalBudgetMs - (Date.now() - startedAt);
          if (retryRemaining > 1200) {
            ({ response, data } = await invokeOnce(
              candidateModel,
              mergeSystemIntoUserMessages(args.messages),
              Math.min(args.timeoutMs, retryRemaining - 150)
            ));
          }
        }
      }

      const choices = Array.isArray(data.choices) ? data.choices : [];
      // OpenRouter can return HTTP 200 with an embedded `error` object or empty choices
      if (response.ok && !data.error && choices.length > 0) {
        return {
          ok: true,
          status: response.status,
          data,
          modelUsed: candidateModel,
          fallbackFrom: candidateModel !== args.requestedModel ? args.requestedModel : undefined,
        };
      }

      lastStatus = response.ok ? 502 : response.status;
      lastData = data;
      const detail = extractOpenRouterErrorDetail(data, lastStatus);
      lastError = detail.message;
      lastIsDataPolicy = detail.isDataPolicy;

      // Stop immediately on invalid API key, missing credits, or OpenRouter privacy policy block
      if (response.status === 401 || response.status === 402 || response.status === 403 || detail.isDataPolicy) {
        return {
          ok: false,
          status: lastStatus,
          data,
          modelUsed: candidateModel,
          error: lastError,
          isDataPolicy: detail.isDataPolicy,
        };
      }
    } catch (err) {
      lastStatus = 502;
      lastError = err instanceof Error ? err.message : 'Network error connecting to OpenRouter';
    }
  }

  return {
    ok: false,
    status: lastStatus,
    data: lastData,
    modelUsed: args.requestedModel,
    error: lastError,
    isDataPolicy: lastIsDataPolicy,
  };
}

function computeTechnicals(
  symbol: string,
  klines: Array<{ openTime: number; open: number; high: number; low: number; close: number; volume: number }>
) {
  if (klines.length === 0) {
    return {
      symbol,
      rsi14: 50,
      ema9: 0,
      ema21: 0,
      vwap: 0,
      volatilityPct: 0,
      atrPct: 0.8,
      vwapDeviationPct: 0,
      emaCrossover: 'NONE' as const,
      rsiDivergence: 'NONE' as const,
      liquiditySweep: 'NONE' as const,
      dynamicStopPct: 1.32,
      asymmetricTpPct: 3.43,
      trendBias: 'NEUTRAL' as const,
    };
  }

  const closes = klines.map((k) => k.close);
  const lastClose = closes[closes.length - 1];

  const calcEmaSeries = (values: number[], period: number): number[] => {
    const k = 2 / (period + 1);
    const out: number[] = [values[0]];
    for (let i = 1; i < values.length; i++) {
      out.push(values[i] * k + out[i - 1] * (1 - k));
    }
    return out;
  };

  const ema9Series = calcEmaSeries(closes, 9);
  const ema21Series = calcEmaSeries(closes, 21);
  const ema9 = ema9Series[ema9Series.length - 1];
  const ema21 = ema21Series[ema21Series.length - 1];
  const prevEma9 = ema9Series[Math.max(0, ema9Series.length - 3)];
  const prevEma21 = ema21Series[Math.max(0, ema21Series.length - 3)];

  let emaCrossover: 'BULLISH_CROSS' | 'BEARISH_CROSS' | 'NONE' = 'NONE';
  if (prevEma9 <= prevEma21 && ema9 > ema21) emaCrossover = 'BULLISH_CROSS';
  else if (prevEma9 >= prevEma21 && ema9 < ema21) emaCrossover = 'BEARISH_CROSS';

  const calcRsiAt = (slice: number[]): number => {
    let gains = 0;
    let losses = 0;
    const lookback = Math.min(14, slice.length - 1);
    const startIdx = Math.max(1, slice.length - lookback);
    for (let i = startIdx; i < slice.length; i++) {
      const diff = slice[i] - slice[i - 1];
      if (diff >= 0) gains += diff;
      else losses += Math.abs(diff);
    }
    const avgGain = lookback > 0 ? gains / lookback : 0;
    const avgLoss = lookback > 0 ? losses / lookback : 0;
    return avgLoss === 0 ? (avgGain > 0 ? 78 : 50) : 100 - 100 / (1 + avgGain / avgLoss);
  };

  const rsi14 = calcRsiAt(closes);
  const prevRsi14 = closes.length > 10 ? calcRsiAt(closes.slice(0, -6)) : rsi14;

  let rsiDivergence: 'BULLISH_DIV' | 'BEARISH_DIV' | 'NONE' = 'NONE';
  if (closes.length >= 16) {
    const recentLow = Math.min(...closes.slice(-6));
    const priorLow = Math.min(...closes.slice(-14, -6));
    const recentHigh = Math.max(...closes.slice(-6));
    const priorHigh = Math.max(...closes.slice(-14, -6));
    if (recentLow <= priorLow * 1.001 && rsi14 > prevRsi14 + 3) {
      rsiDivergence = 'BULLISH_DIV';
    } else if (recentHigh >= priorHigh * 0.999 && rsi14 < prevRsi14 - 3) {
      rsiDivergence = 'BEARISH_DIV';
    }
  }

  let liquiditySweep: 'SWEEP_LOW' | 'SWEEP_HIGH' | 'NONE' = 'NONE';
  if (klines.length >= 12) {
    const swingWindow = klines.slice(-14, -2);
    const swingLow = Math.min(...swingWindow.map((k) => k.low));
    const swingHigh = Math.max(...swingWindow.map((k) => k.high));
    const latest = klines[klines.length - 1];
    if (latest.low < swingLow && latest.close > swingLow) {
      liquiditySweep = 'SWEEP_LOW';
    } else if (latest.high > swingHigh && latest.close < swingHigh) {
      liquiditySweep = 'SWEEP_HIGH';
    }
  }

  let pvSum = 0;
  let vSum = 0;
  let rangePctSum = 0;
  let trPctSum = 0;
  const atrStart = Math.max(1, klines.length - 14);
  for (let i = 0; i < klines.length; i++) {
    const k = klines[i];
    const typical = (k.high + k.low + k.close) / 3;
    const vol = k.volume > 0 ? k.volume : 1;
    pvSum += typical * vol;
    vSum += vol;
    if (k.low > 0) {
      rangePctSum += ((k.high - k.low) / k.low) * 100;
    }
    if (i >= atrStart && k.close > 0) {
      const prevClose = klines[i - 1].close;
      const tr = Math.max(k.high - k.low, Math.abs(k.high - prevClose), Math.abs(k.low - prevClose));
      trPctSum += (tr / k.close) * 100;
    }
  }
  const vwap = vSum > 0 ? pvSum / vSum : lastClose;
  const volatilityPct = klines.length > 0 ? rangePctSum / klines.length : 0;
  const atrCount = Math.max(1, klines.length - atrStart);
  const atrPct = Math.max(0.25, trPctSum / atrCount);
  const vwapDeviationPct = vwap > 0 ? ((lastClose - vwap) / vwap) * 100 : 0;

  const dynamicStopPct = Number(Math.min(3.8, Math.max(0.55, atrPct * 1.65)).toFixed(2));
  const asymmetricTpPct = Number((dynamicStopPct * 2.6).toFixed(2));

  let trendBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';
  if (ema9 > ema21 * 1.001 && rsi14 > 52) trendBias = 'BULLISH';
  else if (ema9 < ema21 * 0.999 && rsi14 < 48) trendBias = 'BEARISH';

  return {
    symbol,
    rsi14: Number(rsi14.toFixed(2)),
    ema9: Number(ema9.toFixed(6)),
    ema21: Number(ema21.toFixed(6)),
    vwap: Number(vwap.toFixed(6)),
    volatilityPct: Number(volatilityPct.toFixed(3)),
    atrPct: Number(atrPct.toFixed(3)),
    vwapDeviationPct: Number(vwapDeviationPct.toFixed(3)),
    emaCrossover,
    rsiDivergence,
    liquiditySweep,
    dynamicStopPct,
    asymmetricTpPct,
    trendBias,
  };
}

export async function fetchLiveTickers() {
  const now = Date.now();
  if (tickerCache && tickerCache.expiresAt > now) {
    return tickerCache.data;
  }

  const symbolsParam = encodeURIComponent(JSON.stringify(Array.from(ALLOWED_SYMBOLS)));

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${symbolsParam}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const raw = (await res.json()) as Array<Record<string, string>>;
      if (Array.isArray(raw) && raw.length > 0) {
        const formatted = raw.map((item) => {
          const lastPrice = Number(item.lastPrice) || 0;
          const bidPrice = Number(item.bidPrice) || lastPrice;
          const askPrice = Number(item.askPrice) || lastPrice;
          const spreadBps =
            lastPrice > 0 ? Number((((askPrice - bidPrice) / lastPrice) * 10000).toFixed(2)) : 0;
          return {
            symbol: item.symbol,
            baseAsset: item.symbol.replace('USDT', ''),
            lastPrice,
            priceChangePercent: Number(item.priceChangePercent) || 0,
            highPrice: Number(item.highPrice) || lastPrice,
            lowPrice: Number(item.lowPrice) || lastPrice,
            quoteVolume: Number(item.quoteVolume) || 0,
            bidPrice,
            askPrice,
            spreadBps: Math.max(0, spreadBps),
            source: 'binance-vision',
            updatedAt: now,
          };
        });
        tickerCache = { data: formatted, expiresAt: now + 4000 };
        return formatted;
      }
    }
  } catch {
    // Fall through to CoinGecko live fallback
  }

  const ids = Object.keys(COINGECKO_ID_MAP).join(',');
  const cgController = new AbortController();
  const cgTimer = setTimeout(() => cgController.abort(), 6000);
  const cgRes = await fetch(
    `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${ids}&price_change_percentage=24h`,
    { signal: cgController.signal }
  );
  clearTimeout(cgTimer);

  if (!cgRes.ok) {
    throw new Error(`Upstream market API returned HTTP ${cgRes.status}`);
  }

  const cgData = (await cgRes.json()) as Array<Record<string, unknown>>;
  const formatted = cgData
    .map((coin) => {
      const mapping = COINGECKO_ID_MAP[String(coin.id)];
      if (!mapping) return null;
      const lastPrice = Number(coin.current_price) || 0;
      return {
        symbol: mapping.symbol,
        baseAsset: mapping.base,
        lastPrice,
        priceChangePercent: Number(coin.price_change_percentage_24h) || 0,
        highPrice: Number(coin.high_24h) || lastPrice,
        lowPrice: Number(coin.low_24h) || lastPrice,
        quoteVolume: Number(coin.total_volume) || 0,
        bidPrice: lastPrice * 0.9998,
        askPrice: lastPrice * 1.0002,
        spreadBps: 4.0,
        source: 'coingecko-live',
        updatedAt: now,
      };
    })
    .filter(Boolean);

  tickerCache = { data: formatted, expiresAt: now + 8000 };
  return formatted;
}

export async function fetchLiveKlines(symbol: string, interval: string, limit: number) {
  const cacheKey = `${symbol}:${interval}:${limit}`;
  const now = Date.now();
  const cached = klineCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const url = `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(
      symbol
    )}&interval=${encodeURIComponent(interval)}&limit=${limit}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (res.ok) {
      const raw = (await res.json()) as Array<Array<string | number>>;
      if (Array.isArray(raw) && raw.length > 0) {
        const klines = raw.map((row) => ({
          openTime: Number(row[0]),
          open: Number(row[1]),
          high: Number(row[2]),
          low: Number(row[3]),
          close: Number(row[4]),
          volume: Number(row[5]),
        }));
        const result = {
          symbol,
          interval,
          klines,
          technicals: computeTechnicals(symbol, klines),
          source: 'binance-vision',
        };
        klineCache.set(cacheKey, {
          data: result,
          expiresAt: now + (interval === '1m' ? 4000 : 10000),
        });
        return result;
      }
    }
  } catch {
    // Fall through to CoinGecko OHLC fallback
  }

  const cgId = SYMBOL_TO_COINGECKO[symbol] || 'bitcoin';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  const res = await fetch(`https://api.coingecko.com/api/v3/coins/${cgId}/ohlc?vs_currency=usd&days=1`, {
    signal: controller.signal,
  });
  clearTimeout(timer);

  if (!res.ok) {
    throw new Error(`Upstream klines API returned HTTP ${res.status}`);
  }
  const raw = (await res.json()) as Array<[number, number, number, number, number]>;
  const klines = raw.slice(-limit).map((row) => ({
    openTime: row[0],
    open: row[1],
    high: row[2],
    low: row[3],
    close: row[4],
    volume: 100,
  }));
  const result = {
    symbol,
    interval,
    klines,
    technicals: computeTechnicals(symbol, klines),
    source: 'coingecko-live',
  };
  klineCache.set(cacheKey, { data: result, expiresAt: now + 15000 });
  return result;
}

function parseJsonPayloadFromText(content: string): Record<string, unknown> | null {
  const trimmed = content.trim();
  const withoutThink = trimmed.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fencedMatch = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : withoutThink;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }
  try {
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function handleHealth(): ApiResult {
  return {
    status: 200,
    body: { status: 'ok', timestamp: Date.now() },
  };
}

export function handleEnvStatus(): ApiResult {
  const serverOrKey = normalizeOpenRouterKey(process.env.OPENROUTER_API_KEY);
  const serverBnKey = normalizeGenericSecret(process.env.BINANCE_API_KEY);
  const serverBnSecret = normalizeGenericSecret(process.env.BINANCE_API_SECRET);
  return {
    status: 200,
    body: {
      hasServerOpenRouterKey: isValidOpenRouterKeyFormat(serverOrKey),
      hasServerBinanceKey: Boolean(serverBnKey && serverBnSecret),
    },
  };
}

export async function handleMarketTickers(): Promise<ApiResult> {
  try {
    const tickers = await fetchLiveTickers();
    return { status: 200, body: { tickers } };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to fetch market tickers';
    return { status: 502, body: { error: msg } };
  }
}

export async function handleMarketKlines(params: {
  symbol?: string | null;
  interval?: string | null;
  limit?: string | number | null;
}): Promise<ApiResult> {
  const symbol = String(params.symbol || 'BTCUSDT').toUpperCase();
  const interval = String(params.interval || '15m');
  const rawLimit = Number(params.limit || 48);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.round(rawLimit), 12), 120) : 48;

  if (!ALLOWED_SYMBOLS.has(symbol)) {
    return { status: 400, body: { error: 'Unsupported trading symbol' } };
  }
  const allowedIntervals = new Set(['1m', '5m', '15m', '1h', '4h']);
  if (!allowedIntervals.has(interval)) {
    return { status: 400, body: { error: 'Unsupported interval' } };
  }

  try {
    const payload = await fetchLiveKlines(symbol, interval, limit);
    return { status: 200, body: payload };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to fetch klines';
    return { status: 502, body: { error: msg } };
  }
}

export async function handleOpenRouterFreeModels(): Promise<ApiResult> {
  const models = await fetchActiveFreeOpenRouterModels();
  return { status: 200, body: { models } };
}

export async function handleOpenRouterTest(params: {
  apiKeyHeader?: string | null;
  body: Record<string, unknown>;
  refererUrl?: string;
  maxBudgetMs?: number;
}): Promise<ApiResult> {
  const rawHeaderKey = sanitizeSecret(params.apiKeyHeader);
  const cleanedHeaderKey = normalizeOpenRouterKey(rawHeaderKey);
  const cleanedEnvKey = normalizeOpenRouterKey(process.env.OPENROUTER_API_KEY);
  const apiKey = cleanedHeaderKey || cleanedEnvKey;
  const requestedModel =
    typeof params.body?.model === 'string' && /^[a-zA-Z0-9/:._-]{3,120}$/.test(params.body.model)
      ? params.body.model
      : 'openrouter/free';

  if (rawHeaderKey && !isValidOpenRouterKeyFormat(cleanedHeaderKey)) {
    return {
      status: 401,
      body: {
        ok: false,
        error:
          'Invalid OpenRouter API key format. Paste only the raw sk-or-v1-... key without quotes or "Bearer ".',
      },
    };
  }

  if (!apiKey) {
    return { status: 400, body: { ok: false, error: 'Please provide an OpenRouter API key.' } };
  }

  if (!isValidOpenRouterKeyFormat(apiKey)) {
    return {
      status: 401,
      body: {
        ok: false,
        error:
          'Server OpenRouter API key has an invalid format. Check OPENROUTER_API_KEY in environment variables (must start with sk-or-v1-... without quotes).',
      },
    };
  }

  const startedAt = Date.now();
  const totalBudgetMs = params.maxBudgetMs ?? 12000;

  // Step 1: Verify the API key directly against OpenRouter /api/v1/key first
  const keyCheck = await verifyOpenRouterKey(apiKey);
  if (keyCheck.checked && !keyCheck.valid && (keyCheck.status === 401 || keyCheck.status === 403)) {
    return {
      status: keyCheck.status,
      body: { ok: false, error: keyCheck.error || 'Invalid OpenRouter API key.' },
    };
  }

  // Step 2: Probe live inference starting with openrouter/free + provider-diversified fallbacks
  const remainingBudget = Math.max(3000, totalBudgetMs - (Date.now() - startedAt));
  const result = await callOpenRouterWithFallback({
    apiKey,
    requestedModel,
    messages: [{ role: 'user', content: 'Reply with OK in one word.' }],
    maxTokens: 32,
    temperature: 0.2,
    timeoutMs: 3200,
    maxBudgetMs: remainingBudget,
    refererUrl: params.refererUrl,
  });

  if (!result.ok) {
    if (keyCheck.valid && !result.isDataPolicy && result.status !== 401 && result.status !== 402 && result.status !== 403) {
      return {
        status: 200,
        body: {
          ok: true,
          keyVerifiedOnly: true,
          model: 'openrouter/free',
          warning: `Key authenticated with OpenRouter, though free chat providers are temporarily busy (${result.error}). Ready to save.`,
          latencyMs: Date.now() - startedAt,
        },
      };
    }
    return { status: result.status, body: { ok: false, error: result.error } };
  }

  return {
    status: 200,
    body: {
      ok: true,
      model: result.modelUsed,
      fallbackFrom: result.fallbackFrom,
      latencyMs: Date.now() - startedAt,
    },
  };
}

export async function handleAgentAnalyze(params: {
  apiKeyHeader?: string | null;
  body: Record<string, unknown>;
  refererUrl?: string;
  maxBudgetMs?: number;
}): Promise<ApiResult> {
  const rawHeaderKey = sanitizeSecret(params.apiKeyHeader);
  const cleanedHeaderKey = normalizeOpenRouterKey(rawHeaderKey);
  const cleanedEnvKey = normalizeOpenRouterKey(process.env.OPENROUTER_API_KEY);
  const apiKey = cleanedHeaderKey || cleanedEnvKey;

  if (rawHeaderKey && !isValidOpenRouterKeyFormat(cleanedHeaderKey)) {
    return {
      status: 401,
      body: {
        code: 'INVALID_OPENROUTER_KEY',
        error:
          'Invalid OpenRouter API key format. Paste only the raw sk-or-v1-... key without quotes or "Bearer ".',
      },
    };
  }

  if (!apiKey || !isValidOpenRouterKeyFormat(apiKey)) {
    return {
      status: 401,
      body: {
        code: 'MISSING_OPENROUTER_KEY',
        error: 'OpenRouter API key is required for LLM agent reasoning.',
      },
    };
  }

  const body = params.body;
  const agentName = typeof body.agentName === 'string' ? body.agentName.slice(0, 48) : 'Agent';
  const agentRole = typeof body.agentRole === 'string' ? body.agentRole.slice(0, 64) : 'Strategist';
  const systemDirective =
    typeof body.systemDirective === 'string' ? body.systemDirective.slice(0, 500) : 'Analyze market data.';
  const requestedModel =
    typeof body.model === 'string' && /^[a-zA-Z0-9/:._-]{3,120}$/.test(body.model)
      ? body.model
      : 'google/gemma-4-31b-it:free';
  const symbol = String(body.symbol || 'BTCUSDT').toUpperCase();
  if (!ALLOWED_SYMBOLS.has(symbol)) {
    return { status: 400, body: { error: 'Unsupported trading symbol' } };
  }

  const marketSummary = typeof body.marketSummary === 'string' ? body.marketSummary.slice(0, 1800) : '';
  const recentDebate = typeof body.recentDebate === 'string' ? body.recentDebate.slice(0, 1500) : '';
  const userPrompt = typeof body.userPrompt === 'string' ? body.userPrompt.slice(0, 300) : '';

  const systemPrompt = `${systemDirective}
Act as an elite, risk-first institutional quantitative trading floor. You are ${agentName} (${agentRole}) on the Irshad V4 10-agent desk.
CAPITAL PRESERVATION PROTOCOL (MANDATORY):
1. Capital preservation overrides trade frequency. Never force a trade on weak, flat, choppy, wide-spread (> 8 bps), or conflicting market signals.
2. Trade ONLY high-probability setups with strong multi-indicator confluence (confirmed EMA9/EMA21 crossover, liquidity sweep, RSI-14 divergence, or aligned trend + VWAP momentum with confidence >= 82).
3. If market signals are weak, neutral, erratic (ATR < 0.08% or > 2.2%), or if capital safety telemetry indicates drawdown, open risk near 4%, or floating losses: IMMEDIATELY stand down by setting "stance": "VETO", "action": "HOLD", and "confidence": <= 64.
4. Only add/scale positions when account capital is completely safe (healthy equity buffer, no excess open risk).
5. Every trade must carry a tight protective hard stop-loss (stopLossPct between 0.5 and 2.5) and minimum 1:2.5 asymmetric reward-to-risk (takeProfitPct >= stopLossPct * 2.5).
Respond ONLY with a single valid JSON object:
{
  "stance": "PROPOSE" | "AGREE" | "CHALLENGE" | "VETO" | "EXECUTE",
  "action": "BUY" | "SELL" | "HOLD",
  "symbol": "${symbol}",
  "triggerType": "LIQUIDITY_SWEEP" | "EMA_CROSSOVER" | "VWAP_DEVIATION" | "RSI_DIVERGENCE" | "BREAKOUT" | "MEAN_REVERSION" | "CONSENSUS",
  "confidence": <integer 45 to 96>,
  "notionalPct": <integer 0 to 100>,
  "stopLossPct": <number 0.5 to 2.5>,
  "takeProfitPct": <number >= stopLossPct * 2.5>,
  "speech": "<1-2 crisp institutional statements citing capital safety, exact Entry/SL/TP (1:2.5+ R:R), or explicit weak-signal stand-down reason>",
  "thesis": "<concise 2-sentence capital-preservation and setup rationale>"
}`;

  const userContent = `Live Market & Capital Safety Snapshot:\n${marketSummary}\n\nRecent Trading Room Debate:\n${
    recentDebate || 'No prior messages in this round.'
  }${userPrompt ? `\n\nDesk Operator Prompt: ${userPrompt}` : ''}`;

  const orResult = await callOpenRouterWithFallback({
    apiKey,
    requestedModel,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent },
    ],
    maxTokens: 450,
    temperature: 0.3,
    timeoutMs: params.maxBudgetMs && params.maxBudgetMs <= 10000 ? 4000 : 22000,
    maxBudgetMs: params.maxBudgetMs ?? 25000,
    refererUrl: params.refererUrl,
  });

  if (!orResult.ok) {
    return {
      status: orResult.status,
      body: { error: orResult.error || 'OpenRouter analysis failed' },
    };
  }

  const data = orResult.data;
  const model = orResult.modelUsed;
  const fallbackFrom = orResult.fallbackFrom;
  try {
    const choices = Array.isArray(data.choices) ? (data.choices as Array<Record<string, unknown>>) : [];
    const firstMessage = choices[0]?.message as Record<string, unknown> | undefined;
    const content = typeof firstMessage?.content === 'string' ? firstMessage.content : '';
    const parsed = parseJsonPayloadFromText(content);

    const validStances = new Set(['PROPOSE', 'AGREE', 'CHALLENGE', 'VETO', 'EXECUTE']);
    const validActions = new Set(['BUY', 'SELL', 'HOLD']);

    if (!parsed) {
      return {
        status: 200,
        body: {
          stance: 'VETO',
          action: 'HOLD',
          symbol,
          confidence: 55,
          notionalPct: 0,
          stopLossPct: 1.2,
          takeProfitPct: 3.0,
          speech:
            content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim().slice(0, 220) ||
            'Standing down: awaiting structured high-probability confirmation.',
          thesis: 'Model returned unstructured output; capital preservation defaults to HOLD.',
          modelUsed: model,
          fallbackFrom,
        },
      };
    }

    const validTriggers = new Set([
      'LIQUIDITY_SWEEP',
      'EMA_CROSSOVER',
      'VWAP_DEVIATION',
      'RSI_DIVERGENCE',
      'BREAKOUT',
      'MEAN_REVERSION',
      'CONSENSUS',
    ]);
    let stance = validStances.has(String(parsed.stance)) ? String(parsed.stance) : 'PROPOSE';
    let action = validActions.has(String(parsed.action)) ? String(parsed.action) : 'HOLD';
    const triggerType = validTriggers.has(String(parsed.triggerType))
      ? String(parsed.triggerType)
      : 'CONSENSUS';
    const outSymbol = ALLOWED_SYMBOLS.has(String(parsed.symbol)) ? String(parsed.symbol) : symbol;
    const confidence = Math.min(98, Math.max(30, Math.round(Number(parsed.confidence) || 60)));

    if (stance === 'VETO') {
      action = 'HOLD';
    }
    if (stance === 'EXECUTE' && confidence < 82) {
      stance = 'PROPOSE';
    }
    if (action !== 'HOLD' && confidence < 80) {
      action = 'HOLD';
      stance = 'VETO';
    }

    const notionalPct =
      action === 'HOLD' ? 0 : Math.min(100, Math.max(15, Math.round(Number(parsed.notionalPct) || 45)));
    const stopLossPct = Number(Math.min(2.5, Math.max(0.5, Number(parsed.stopLossPct) || 1.2)).toFixed(2));
    const minAsymmetricTp = Number((stopLossPct * 2.5).toFixed(2));
    const takeProfitPct = Number(
      Math.min(12, Math.max(minAsymmetricTp, Number(parsed.takeProfitPct) || minAsymmetricTp)).toFixed(2)
    );

    return {
      status: 200,
      body: {
        stance,
        action,
        symbol: outSymbol,
        triggerType,
        confidence,
        notionalPct,
        stopLossPct,
        takeProfitPct,
        speech: String(parsed.speech || 'Evaluating capital safety and signal quality.').slice(0, 280),
        thesis: String(parsed.thesis || 'Institutional capital preservation evaluation via OpenRouter.').slice(
          0,
          380
        ),
        modelUsed: model,
        fallbackFrom,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to parse OpenRouter response';
    return { status: 502, body: { error: msg } };
  }
}

export async function handleBinanceTest(params: {
  apiKeyHeader?: string | null;
  apiSecretHeader?: string | null;
  body: Record<string, unknown>;
}): Promise<ApiResult> {
  const apiKey =
    normalizeGenericSecret(params.apiKeyHeader) || normalizeGenericSecret(process.env.BINANCE_API_KEY);
  const apiSecret =
    normalizeGenericSecret(params.apiSecretHeader) ||
    normalizeGenericSecret(process.env.BINANCE_API_SECRET);
  const venue = params.body?.venue === 'live' ? 'live' : 'testnet';

  if (!apiKey || !apiSecret) {
    return {
      status: 400,
      body: { ok: false, error: 'Both Binance API Key and Secret Key are required.' },
    };
  }

  const baseUrl = getBinanceBaseUrl(venue);
  const timestamp = Date.now();
  const queryString = `timestamp=${timestamp}&recvWindow=5000`;
  const signature = signBinanceQuery(queryString, apiSecret);

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    const response = await fetch(`${baseUrl}/api/v3/account?${queryString}&signature=${signature}`, {
      headers: { 'X-MBX-APIKEY': apiKey },
      signal: controller.signal,
    });
    clearTimeout(timer);

    const data = (await response.json()) as Record<string, unknown>;
    if (!response.ok) {
      if (response.status === 451) {
        return {
          status: 451,
          body: {
            ok: false,
            error:
              'Binance Live API blocked this server region (HTTP 451). Use Binance Spot Testnet, Paper Desk, or host outside US regions.',
          },
        };
      }
      const msg = typeof data.msg === 'string' ? data.msg : `Binance HTTP ${response.status}`;
      return { status: response.status, body: { ok: false, error: msg } };
    }

    const balances = Array.isArray(data.balances)
      ? (data.balances as Array<{ asset: string; free: string; locked: string }>)
          .filter((b) => Number(b.free) > 0 || Number(b.locked) > 0)
          .slice(0, 12)
      : [];

    return {
      status: 200,
      body: {
        ok: true,
        venue,
        canTrade: Boolean(data.canTrade),
        balances,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error connecting to Binance';
    return { status: 502, body: { ok: false, error: msg } };
  }
}

export async function handleBinanceOrder(params: {
  apiKeyHeader?: string | null;
  apiSecretHeader?: string | null;
  body: Record<string, unknown>;
}): Promise<ApiResult> {
  const apiKey =
    normalizeGenericSecret(params.apiKeyHeader) || normalizeGenericSecret(process.env.BINANCE_API_KEY);
  const apiSecret =
    normalizeGenericSecret(params.apiSecretHeader) ||
    normalizeGenericSecret(process.env.BINANCE_API_SECRET);

  const body = params.body;
  const venue = body.venue === 'live' ? 'live' : 'testnet';
  const symbol = String(body.symbol || '').toUpperCase();
  const side = String(body.side || '').toUpperCase();
  const quoteOrderQty = Number(body.quoteOrderQty);

  if (!apiKey || !apiSecret) {
    return {
      status: 401,
      body: { error: 'Binance API credentials are required for exchange execution.' },
    };
  }
  if (!ALLOWED_SYMBOLS.has(symbol)) {
    return { status: 400, body: { error: 'Unsupported symbol for order execution.' } };
  }
  if (side !== 'BUY' && side !== 'SELL') {
    return { status: 400, body: { error: 'Order side must be BUY or SELL.' } };
  }
  if (!Number.isFinite(quoteOrderQty) || quoteOrderQty < 10 || quoteOrderQty > 25000) {
    return { status: 400, body: { error: 'quoteOrderQty must be between 10 and 25,000 USDT.' } };
  }

  const baseUrl = getBinanceBaseUrl(venue);
  const timestamp = Date.now();
  const queryParams = new URLSearchParams({
    symbol,
    side,
    type: 'MARKET',
    quoteOrderQty: quoteOrderQty.toFixed(2),
    recvWindow: '5000',
    timestamp: String(timestamp),
  });
  const queryString = queryParams.toString();
  const signature = signBinanceQuery(queryString, apiSecret);

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const response = await fetch(`${baseUrl}/api/v3/order?${queryString}&signature=${signature}`, {
      method: 'POST',
      headers: { 'X-MBX-APIKEY': apiKey },
      signal: controller.signal,
    });
    clearTimeout(timer);

    const data = (await response.json()) as Record<string, unknown>;
    if (!response.ok) {
      if (response.status === 451) {
        return {
          status: 451,
          body: {
            error:
              'Binance Live API blocked this server region (HTTP 451). Switch to Binance Spot Testnet or Paper Desk.',
          },
        };
      }
      const msg = typeof data.msg === 'string' ? data.msg : `Binance order rejected (${response.status})`;
      return { status: response.status, body: { error: msg } };
    }

    const executedQty = Number(data.executedQty) || 0;
    const cummulativeQuoteQty = Number(data.cummulativeQuoteQty) || quoteOrderQty;
    const avgFillPrice = executedQty > 0 ? cummulativeQuoteQty / executedQty : 0;

    return {
      status: 200,
      body: {
        ok: true,
        orderId: String(data.orderId || `BN-${Date.now()}`),
        symbol: String(data.symbol || symbol),
        side: String(data.side || side),
        executedQty,
        cummulativeQuoteQty,
        avgFillPrice,
        status: String(data.status || 'FILLED'),
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to execute Binance order';
    return { status: 502, body: { error: msg } };
  }
}
