import {
  handleAgentAnalyze,
  handleBinanceOrder,
  handleBinanceTest,
  handleEnvStatus,
  handleHealth,
  handleMarketKlines,
  handleMarketTickers,
  handleOpenRouterFreeModels,
  handleOpenRouterTest,
} from '../../server/apiCore.ts';

export const config = {
  path: '/api/*',
};

const MAX_BODY_BYTES = 262144;

async function readJsonBody(req: Request): Promise<Record<string, unknown>> {
  const raw = await req.text();
  if (!raw) return {};
  if (raw.length > MAX_BODY_BYTES) {
    throw new Error('Request payload too large.');
  }
  const parsed = JSON.parse(raw) as unknown;
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const rawPath = url.pathname.replace(/^\/\.netlify\/functions\/api/, '/api');
  const routePath = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath;
  const method = req.method.toUpperCase();
  const refererUrl = req.headers.get('origin') || `${url.protocol}//${url.host}`;

  try {
    if (method === 'GET' && routePath === '/api/health') {
      const out = handleHealth();
      return Response.json(out.body, { status: out.status });
    }

    if (method === 'GET' && routePath === '/api/settings/env-status') {
      const out = handleEnvStatus();
      return Response.json(out.body, { status: out.status });
    }

    if (method === 'GET' && routePath === '/api/market/tickers') {
      const out = await handleMarketTickers();
      return Response.json(out.body, { status: out.status });
    }

    if (method === 'GET' && routePath === '/api/market/klines') {
      const out = await handleMarketKlines({
        symbol: url.searchParams.get('symbol'),
        interval: url.searchParams.get('interval'),
        limit: url.searchParams.get('limit'),
      });
      return Response.json(out.body, { status: out.status });
    }

    if (method === 'GET' && routePath === '/api/openrouter/free-models') {
      const out = await handleOpenRouterFreeModels();
      return Response.json(out.body, { status: out.status });
    }

    if (method === 'POST' && routePath === '/api/openrouter/test') {
      const body = await readJsonBody(req);
      const out = await handleOpenRouterTest({
        apiKeyHeader: req.headers.get('x-openrouter-key'),
        body,
        refererUrl,
        maxBudgetMs: 8500,
      });
      return Response.json(out.body, { status: out.status });
    }

    if (method === 'POST' && routePath === '/api/agents/analyze') {
      const body = await readJsonBody(req);
      const out = await handleAgentAnalyze({
        apiKeyHeader: req.headers.get('x-openrouter-key'),
        body,
        refererUrl,
        maxBudgetMs: 8500,
      });
      return Response.json(out.body, { status: out.status });
    }

    if (method === 'POST' && routePath === '/api/binance/test') {
      const body = await readJsonBody(req);
      const out = await handleBinanceTest({
        apiKeyHeader: req.headers.get('x-binance-key'),
        apiSecretHeader: req.headers.get('x-binance-secret'),
        body,
      });
      return Response.json(out.body, { status: out.status });
    }

    if (method === 'POST' && routePath === '/api/binance/order') {
      const body = await readJsonBody(req);
      const out = await handleBinanceOrder({
        apiKeyHeader: req.headers.get('x-binance-key'),
        apiSecretHeader: req.headers.get('x-binance-secret'),
        body,
      });
      return Response.json(out.body, { status: out.status });
    }

    return Response.json({ error: `API route not found: ${method} ${routePath}` }, { status: 404 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid API request';
    return Response.json({ error: message }, { status: 400 });
  }
}
