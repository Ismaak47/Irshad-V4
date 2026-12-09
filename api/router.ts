import type { IncomingMessage, ServerResponse } from 'node:http';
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
} from '../server/apiCore';

const MAX_BODY_BYTES = 262144;

type VercelRequest = IncomingMessage & {
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
};

function getHeaderValue(req: IncomingMessage, name: string): string | null {
  const raw = req.headers[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0] ?? null;
  return typeof raw === 'string' ? raw : null;
}

function getRequestReferer(req: IncomingMessage): string {
  const origin = getHeaderValue(req, 'origin');
  if (origin) return origin;
  const host = getHeaderValue(req, 'x-forwarded-host') || getHeaderValue(req, 'host');
  const proto = getHeaderValue(req, 'x-forwarded-proto') || 'https';
  if (host) return `${proto}://${host}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return 'http://localhost:3000';
}

async function readJsonBody(req: VercelRequest): Promise<Record<string, unknown>> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Array.isArray(req.body)) {
      return req.body as Record<string, unknown>;
    }
    if (typeof req.body === 'string') {
      if (!req.body.trim()) return {};
      if (req.body.length > MAX_BODY_BYTES) {
        throw new Error('Request payload too large.');
      }
      const parsed = JSON.parse(req.body) as unknown;
      return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    }
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new Error('Request payload too large.');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  const parsed = JSON.parse(raw) as unknown;
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

function sendJson(res: ServerResponse, status: number, body: Record<string, unknown>): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

export default async function handler(req: VercelRequest, res: ServerResponse): Promise<void> {
  const host = getHeaderValue(req, 'host') || 'localhost';
  const url = new URL(req.url || '/api/health', `https://${host}`);

  const rewriteRoute = url.searchParams.get('__route');
  const rawPath = rewriteRoute ? `/api/${rewriteRoute.replace(/^\/+/, '')}` : url.pathname;
  const routePath = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath;
  const method = (req.method || 'GET').toUpperCase();
  const refererUrl = getRequestReferer(req);

  try {
    if (method === 'GET' && routePath === '/api/health') {
      const out = handleHealth();
      return sendJson(res, out.status, out.body);
    }

    if (method === 'GET' && routePath === '/api/settings/env-status') {
      const out = handleEnvStatus();
      return sendJson(res, out.status, out.body);
    }

    if (method === 'GET' && routePath === '/api/market/tickers') {
      const out = await handleMarketTickers();
      return sendJson(res, out.status, out.body);
    }

    if (method === 'GET' && routePath === '/api/market/klines') {
      const out = await handleMarketKlines({
        symbol: url.searchParams.get('symbol'),
        interval: url.searchParams.get('interval'),
        limit: url.searchParams.get('limit'),
      });
      return sendJson(res, out.status, out.body);
    }

    if (method === 'GET' && routePath === '/api/openrouter/free-models') {
      const out = await handleOpenRouterFreeModels();
      return sendJson(res, out.status, out.body);
    }

    if (method === 'POST' && routePath === '/api/openrouter/test') {
      const body = await readJsonBody(req);
      const out = await handleOpenRouterTest({
        apiKeyHeader: getHeaderValue(req, 'x-openrouter-key'),
        body,
        refererUrl,
        maxBudgetMs: 8500,
      });
      return sendJson(res, out.status, out.body);
    }

    if (method === 'POST' && routePath === '/api/agents/analyze') {
      const body = await readJsonBody(req);
      const out = await handleAgentAnalyze({
        apiKeyHeader: getHeaderValue(req, 'x-openrouter-key'),
        body,
        refererUrl,
        maxBudgetMs: 8500,
      });
      return sendJson(res, out.status, out.body);
    }

    if (method === 'POST' && routePath === '/api/binance/test') {
      const body = await readJsonBody(req);
      const out = await handleBinanceTest({
        apiKeyHeader: getHeaderValue(req, 'x-binance-key'),
        apiSecretHeader: getHeaderValue(req, 'x-binance-secret'),
        body,
      });
      return sendJson(res, out.status, out.body);
    }

    if (method === 'POST' && routePath === '/api/binance/order') {
      const body = await readJsonBody(req);
      const out = await handleBinanceOrder({
        apiKeyHeader: getHeaderValue(req, 'x-binance-key'),
        apiSecretHeader: getHeaderValue(req, 'x-binance-secret'),
        body,
      });
      return sendJson(res, out.status, out.body);
    }

    return sendJson(res, 404, { error: `API route not found: ${method} ${routePath}` });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid API request';
    return sendJson(res, 400, { error: message });
  }
}
