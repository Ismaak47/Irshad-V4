import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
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
} from './server/apiCore.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function getRequestReferer(req: Request): string {
  const origin = req.header('origin');
  if (origin) return origin;
  const host = req.header('x-forwarded-host') || req.header('host');
  const proto = req.header('x-forwarded-proto') || 'http';
  if (host) return `${proto}://${host}`;
  return process.env.APP_URL || `http://localhost:${PORT}`;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const out = handleHealth();
    res.status(out.status).json(out.body);
  });

  app.get('/api/settings/env-status', (_req: Request, res: Response) => {
    const out = handleEnvStatus();
    res.status(out.status).json(out.body);
  });

  app.get('/api/market/tickers', async (_req: Request, res: Response) => {
    const out = await handleMarketTickers();
    res.status(out.status).json(out.body);
  });

  app.get('/api/market/klines', async (req: Request, res: Response) => {
    const out = await handleMarketKlines({
      symbol: typeof req.query.symbol === 'string' ? req.query.symbol : null,
      interval: typeof req.query.interval === 'string' ? req.query.interval : null,
      limit: typeof req.query.limit === 'string' ? req.query.limit : null,
    });
    res.status(out.status).json(out.body);
  });

  app.get('/api/openrouter/free-models', async (_req: Request, res: Response) => {
    const out = await handleOpenRouterFreeModels();
    res.status(out.status).json(out.body);
  });

  app.post('/api/openrouter/test', async (req: Request, res: Response) => {
    const out = await handleOpenRouterTest({
      apiKeyHeader: req.header('x-openrouter-key'),
      body: (req.body || {}) as Record<string, unknown>,
      refererUrl: getRequestReferer(req),
    });
    res.status(out.status).json(out.body);
  });

  app.post('/api/agents/analyze', async (req: Request, res: Response) => {
    const out = await handleAgentAnalyze({
      apiKeyHeader: req.header('x-openrouter-key'),
      body: (req.body || {}) as Record<string, unknown>,
      refererUrl: getRequestReferer(req),
    });
    res.status(out.status).json(out.body);
  });

  app.post('/api/binance/test', async (req: Request, res: Response) => {
    const out = await handleBinanceTest({
      apiKeyHeader: req.header('x-binance-key'),
      apiSecretHeader: req.header('x-binance-secret'),
      body: (req.body || {}) as Record<string, unknown>,
    });
    res.status(out.status).json(out.body);
  });

  app.post('/api/binance/order', async (req: Request, res: Response) => {
    const out = await handleBinanceOrder({
      apiKeyHeader: req.header('x-binance-key'),
      apiSecretHeader: req.header('x-binance-secret'),
      body: (req.body || {}) as Record<string, unknown>,
    });
    res.status(out.status).json(out.body);
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Irshad V4 server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
