import React, { useState } from 'react';
import { X, Eye, EyeOff, ExternalLink, CheckCircle2, AlertCircle } from 'lucide-react';
import type { ApiSettings, EnvKeyStatus, ExecutionVenue } from '../types/trading';

interface SettingsModalProps {
  isOpen: boolean;
  settings: ApiSettings;
  envStatus: EnvKeyStatus;
  onClose: () => void;
  onSaveSettings: (next: ApiSettings) => void;
}

function stripQuotes(val: string): string {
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

function cleanOpenRouterKeyInput(val: string): string {
  let out = stripQuotes(val);
  out = out.replace(/^OPENROUTER_API_KEY\s*=\s*/i, '');
  out = stripQuotes(out);
  out = out.replace(/^Authorization:\s*/i, '');
  while (/^Bearer\s+/i.test(out)) {
    out = out.replace(/^Bearer\s+/i, '').trim();
  }
  return stripQuotes(out).replace(/\s+/g, '');
}

function cleanSecretInput(val: string): string {
  let out = stripQuotes(val);
  out = out.replace(/^(BINANCE_API_KEY|BINANCE_API_SECRET)\s*=\s*/i, '');
  return stripQuotes(out).replace(/\s+/g, '');
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  settings,
  envStatus,
  onClose,
  onSaveSettings,
}) => {
  const [draft, setDraft] = useState<ApiSettings>(settings);
  const [showOpenRouter, setShowOpenRouter] = useState(false);
  const [showBinanceSecret, setShowBinanceSecret] = useState(false);

  const [orTestStatus, setOrTestStatus] = useState<{
    state: 'idle' | 'testing' | 'ok' | 'error';
    message: string;
  }>({ state: 'idle', message: '' });

  const [bnTestStatus, setBnTestStatus] = useState<{
    state: 'idle' | 'testing' | 'ok' | 'error';
    message: string;
    balances?: Array<{ asset: string; free: string }>;
  }>({ state: 'idle', message: '' });

  if (!isOpen) return null;

  const parseJsonSafe = async <T extends Record<string, unknown>>(
    res: Response
  ): Promise<{ json: T | null; isHtml: boolean }> => {
    const rawText = await res.text();
    const trimmed = rawText.trim();
    if (!trimmed) return { json: null, isHtml: false };
    try {
      return { json: JSON.parse(trimmed) as T, isHtml: false };
    } catch {
      return {
        json: null,
        isHtml: trimmed.startsWith('<!doctype') || trimmed.startsWith('<html') || trimmed.startsWith('<'),
      };
    }
  };

  const handleTestOpenRouter = async () => {
    const cleanedKey = cleanOpenRouterKeyInput(draft.openRouterKey);
    if (cleanedKey !== draft.openRouterKey) {
      setDraft((prev) => ({ ...prev, openRouterKey: cleanedKey }));
    }

    if (cleanedKey && (!cleanedKey.startsWith('sk-or-') || cleanedKey.length < 20)) {
      setOrTestStatus({
        state: 'error',
        message: 'Invalid OpenRouter key format. Keys must start with sk-or-v1-... without quotes or "Bearer ".',
      });
      return;
    }

    if (!cleanedKey && !envStatus.hasServerOpenRouterKey) {
      setOrTestStatus({
        state: 'error',
        message: 'Paste your sk-or-v1-... OpenRouter key above first (or configure OPENROUTER_API_KEY on the server).',
      });
      return;
    }

    setOrTestStatus({ state: 'testing', message: 'Verifying OpenRouter key...' });
    try {
      const res = await fetch('/api/openrouter/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(cleanedKey ? { 'x-openrouter-key': cleanedKey } : {}),
        },
        body: JSON.stringify({ model: 'openrouter/free' }),
      });
      const { json: data, isHtml } = await parseJsonSafe<{
        ok?: boolean;
        keyVerifiedOnly?: boolean;
        model?: string;
        fallbackFrom?: string;
        warning?: string;
        latencyMs?: number;
        error?: string;
      }>(res);
      if (isHtml || !data) {
        setOrTestStatus({
          state: 'error',
          message: `Backend proxy unavailable (HTTP ${res.status}). Deploy with vercel.json + api/router.ts (Vercel), netlify.toml + netlify/functions/api.mts (Netlify), or run the Node server.`,
        });
        return;
      }
      if (!res.ok || !data.ok) {
        setOrTestStatus({
          state: 'error',
          message: data.error || 'Could not authenticate with OpenRouter.',
        });
      } else {
        if (cleanedKey) {
          onSaveSettings({ ...settings, openRouterKey: cleanedKey });
        }
        if (data.keyVerifiedOnly && data.warning) {
          setOrTestStatus({
            state: 'ok',
            message: `${data.warning}${cleanedKey ? ' Key applied to this session.' : ''}`,
          });
        } else {
          setOrTestStatus({
            state: 'ok',
            message: `Connected via ${data.model || 'free model'} (${data.latencyMs}ms)${
              cleanedKey ? ' — applied to this session.' : '.'
            }`,
          });
        }
      }
    } catch {
      setOrTestStatus({
        state: 'error',
        message: 'Network error contacting backend proxy.',
      });
    }
  };

  const handleTestBinance = async () => {
    const venueToTest = draft.venue === 'live' ? 'live' : 'testnet';
    setBnTestStatus({
      state: 'testing',
      message: `Verifying Binance ${venueToTest === 'live' ? 'Live' : 'Testnet'} credentials...`,
    });
    try {
      const res = await fetch('/api/binance/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(draft.binanceApiKey.trim() ? { 'x-binance-key': draft.binanceApiKey.trim() } : {}),
          ...(draft.binanceApiSecret.trim()
            ? { 'x-binance-secret': draft.binanceApiSecret.trim() }
            : {}),
        },
        body: JSON.stringify({ venue: venueToTest }),
      });
      const { json: data, isHtml } = await parseJsonSafe<{
        ok?: boolean;
        canTrade?: boolean;
        balances?: Array<{ asset: string; free: string }>;
        error?: string;
      }>(res);
      if (isHtml || !data) {
        setBnTestStatus({
          state: 'error',
          message: `Backend proxy unavailable (HTTP ${res.status}). Deploy with vercel.json + api/router.ts (Vercel), netlify.toml + netlify/functions/api.mts (Netlify), or run the Node server.`,
        });
        return;
      }
      if (!res.ok || !data.ok) {
        setBnTestStatus({
          state: 'error',
          message: data.error || 'Binance authentication failed.',
        });
      } else {
        setBnTestStatus({
          state: 'ok',
          message: `Authenticated (${venueToTest === 'live' ? 'Live Spot' : 'Spot Testnet'}). Spot trading ${
            data.canTrade ? 'enabled' : 'read-only'
          }.`,
          balances: data.balances || [],
        });
      }
    } catch {
      setBnTestStatus({
        state: 'error',
        message: 'Network error testing Binance connection.',
      });
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const safeStartingBalance = Math.min(1000000, Math.max(5, Number(draft.paperStartingBalance) || 20));
    const safeMaxOrder = Math.min(25000, Math.max(0.5, Number(draft.maxTradeUsdt) || 4));
    onSaveSettings({
      ...draft,
      openRouterKey: cleanOpenRouterKeyInput(draft.openRouterKey),
      binanceApiKey: cleanSecretInput(draft.binanceApiKey),
      binanceApiSecret: cleanSecretInput(draft.binanceApiSecret),
      maxTradeUsdt: safeMaxOrder,
      paperStartingBalance: safeStartingBalance,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="settings-modal-title" className="font-display text-lg font-semibold text-slate-900">
              API Keys &amp; Execution Settings
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Keys stay in session memory and are proxied securely through the backend server—never stored in plain browser storage.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSave} className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* Section 1: OpenRouter Free-Tier API */}
          <div className="space-y-4 border-b border-slate-200 pb-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                1. OpenRouter AI Key (Free-Tier Models Supported)
              </h3>
              <a
                href="https://openrouter.ai/keys"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 hover:text-sky-700 hover:underline"
              >
                Get Free OpenRouter Key
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600">
              <p className="font-medium text-slate-900">How to get a free OpenRouter API key:</p>
              <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-slate-600">
                <li>
                  Create a free account at{' '}
                  <a
                    href="https://openrouter.ai"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-sky-600 hover:underline"
                  >
                    openrouter.ai
                  </a>{' '}
                  (no credit card required for <code className="font-mono text-slate-800">:free</code> models).
                </li>
                <li>
                  Open <strong className="text-slate-900">Keys</strong> and click{' '}
                  <strong className="text-slate-900">Create Key</strong> (starts with{' '}
                  <code className="font-mono text-slate-800">sk-or-v1-...</code>).
                </li>
                <li>
                  All 10 agents use active free-tier models (OpenRouter Free Router, Nemotron 3.5 Lightning Free, Gemma 4 31B Free, Meta Muse Ember Free, and Recursive Flint v1.1 Free) with automatic multi-provider failover. If free endpoints show a privacy policy error, enable free model endpoints at{' '}
                  <a
                    href="https://openrouter.ai/settings/privacy"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-sky-600 hover:underline"
                  >
                    openrouter.ai/settings/privacy
                  </a>
                  .
                </li>
                <li>
                  <strong className="text-slate-900">Vercel / Netlify Hosting Tip:</strong> To launch with OpenRouter already active on load, add <code className="font-mono text-slate-800">OPENROUTER_API_KEY</code> (raw <code className="font-mono text-slate-800">sk-or-v1-...</code> without quotes or <code className="font-mono text-slate-800">Bearer</code>) in your host&apos;s <strong className="text-slate-900">Environment Variables</strong> and redeploy.
                </li>
              </ol>
            </div>

            <div>
              <label htmlFor="openrouter-key-input" className="block text-xs font-medium text-slate-700">
                OpenRouter API Key{' '}
                {envStatus.hasServerOpenRouterKey && !draft.openRouterKey && (
                  <span className="text-emerald-600">(Server environment key detected)</span>
                )}
              </label>
              <div className="mt-1.5 flex items-center gap-2">
                <div className="relative flex-1">
                  <input
                    id="openrouter-key-input"
                    type={showOpenRouter ? 'text' : 'password'}
                    value={draft.openRouterKey}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const normalized =
                        /["'`]|bearer\s|openrouter_api_key\s*=/i.test(raw)
                          ? cleanOpenRouterKeyInput(raw)
                          : raw;
                      setDraft({ ...draft, openRouterKey: normalized });
                    }}
                    placeholder="sk-or-v1-..."
                    autoComplete="off"
                    className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-3 pr-10 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowOpenRouter((v) => !v)}
                    aria-label={showOpenRouter ? 'Hide OpenRouter key' : 'Show OpenRouter key'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
                  >
                    {showOpenRouter ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleTestOpenRouter}
                  disabled={orTestStatus.state === 'testing'}
                  className="rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
                >
                  {orTestStatus.state === 'testing' ? 'Testing...' : 'Test Connection'}
                </button>
              </div>
              {orTestStatus.state !== 'idle' && (
                <div
                  className={`mt-2 flex items-center gap-1.5 text-xs ${
                    orTestStatus.state === 'ok'
                      ? 'text-emerald-600'
                      : orTestStatus.state === 'error'
                      ? 'text-rose-600'
                      : 'text-slate-500'
                  }`}
                >
                  {orTestStatus.state === 'ok' && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
                  {orTestStatus.state === 'error' && <AlertCircle className="h-3.5 w-3.5 shrink-0" />}
                  <span>{orTestStatus.message}</span>
                </div>
              )}
            </div>
          </div>

          {/* Section 2: Binance Exchange API */}
          <div className="space-y-4 border-b border-slate-200 pb-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                2. Exchange Execution &amp; Binance API Keys
              </h3>
              <div className="flex items-center gap-4">
                <a
                  href="https://testnet.binance.vision/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 hover:text-sky-700 hover:underline"
                >
                  Free Binance Testnet Keys
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href="https://www.binance.com/en/my/settings/api-management"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline"
                >
                  Binance Live API
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600">
              <p className="font-medium text-slate-900">Where to obtain free exchange API keys:</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-600">
                <li>
                  <strong className="text-slate-900">Free Spot Testnet (Recommended):</strong> Visit{' '}
                  <a
                    href="https://testnet.binance.vision/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-sky-600 hover:underline"
                  >
                    testnet.binance.vision
                  </a>
                  , sign in with GitHub, and click{' '}
                  <strong className="text-slate-900">Generate HMAC_SHA256 Key</strong> to get virtual USDT &amp; BTC balances for real API order routing at zero cost.
                </li>
                <li>
                  <strong className="text-slate-900">Paper Desk (No Keys Needed):</strong> Tracks real live Binance market prices with simulated instant fills.
                </li>
                <li>
                  <strong className="text-slate-900">Binance Live Spot:</strong> Create an API key in Binance API Management with{' '}
                  <em>Enable Reading</em> and <em>Enable Spot &amp; Margin Trading</em> (leave withdrawals disabled).
                </li>
              </ul>
            </div>

            {/* Venue Segmented Selector */}
            <div>
              <span className="block text-xs font-medium text-slate-700">Execution Venue</span>
              <div className="mt-1.5 grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'paper', label: 'Paper Desk', sub: 'Live prices, no exchange key' },
                    { id: 'testnet', label: 'Binance Testnet', sub: 'Free virtual Spot API' },
                    { id: 'live', label: 'Binance Live', sub: 'Real Spot orders' },
                  ] as Array<{ id: ExecutionVenue; label: string; sub: string }>
                ).map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setDraft({ ...draft, venue: v.id })}
                    className={`rounded-lg border px-3 py-2.5 text-left transition-colors ${
                      draft.venue === v.id
                        ? 'border-sky-600 bg-sky-50 text-sky-950'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <div className="text-xs font-semibold">{v.label}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">{v.sub}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="binance-key-input" className="block text-xs font-medium text-slate-700">
                  Binance API Key
                </label>
                <input
                  id="binance-key-input"
                  type="text"
                  value={draft.binanceApiKey}
                  onChange={(e) => setDraft({ ...draft, binanceApiKey: e.target.value })}
                  placeholder="Enter Binance API Key..."
                  autoComplete="off"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="binance-secret-input" className="block text-xs font-medium text-slate-700">
                  Binance Secret Key
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="binance-secret-input"
                    type={showBinanceSecret ? 'text' : 'password'}
                    value={draft.binanceApiSecret}
                    onChange={(e) => setDraft({ ...draft, binanceApiSecret: e.target.value })}
                    placeholder="Enter Binance Secret..."
                    autoComplete="off"
                    className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-3 pr-10 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowBinanceSecret((v) => !v)}
                    aria-label={showBinanceSecret ? 'Hide Binance secret' : 'Show Binance secret'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
                  >
                    {showBinanceSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleTestBinance}
                disabled={bnTestStatus.state === 'testing'}
                className="rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                {bnTestStatus.state === 'testing'
                  ? 'Testing...'
                  : `Test Binance ${draft.venue === 'live' ? 'Live' : 'Testnet'} Connection`}
              </button>

              {bnTestStatus.state !== 'idle' && (
                <div
                  className={`flex items-center gap-1.5 text-xs ${
                    bnTestStatus.state === 'ok'
                      ? 'text-emerald-600'
                      : bnTestStatus.state === 'error'
                      ? 'text-rose-600'
                      : 'text-slate-500'
                  }`}
                >
                  {bnTestStatus.state === 'ok' && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
                  {bnTestStatus.state === 'error' && <AlertCircle className="h-3.5 w-3.5 shrink-0" />}
                  <span>{bnTestStatus.message}</span>
                </div>
              )}
            </div>

            {bnTestStatus.balances && bnTestStatus.balances.length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] font-medium text-slate-500">Account Balances</div>
                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs text-slate-800 tabular-nums">
                  {bnTestStatus.balances.map((b) => (
                    <span key={b.asset}>
                      {b.asset}: {Number(b.free).toFixed(4)}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Section 3: Risk & Order Sizing */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="max-trade-usdt" className="block text-xs font-medium text-slate-700">
                Max Order Size (USDT per Trade)
              </label>
              <input
                id="max-trade-usdt"
                type="number"
                min={0.5}
                max={25000}
                step={0.5}
                value={draft.maxTradeUsdt}
                onChange={(e) => setDraft({ ...draft, maxTradeUsdt: Number(e.target.value) })}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                {draft.paperStartingBalance > 0
                  ? `${((Math.min(draft.maxTradeUsdt, draft.paperStartingBalance * 0.5) / draft.paperStartingBalance) * 100).toFixed(1)}% max allocation of $${draft.paperStartingBalance.toFixed(2)} capital (1.5% max risk/trade)`
                  : 'Proportional to starting equity'}
              </p>
            </div>

            <div>
              <label htmlFor="paper-equity" className="block text-xs font-medium text-slate-700">
                Paper Desk Starting Equity (USDT)
              </label>
              <input
                id="paper-equity"
                type="number"
                min={5}
                max={1000000}
                step={1}
                value={draft.paperStartingBalance}
                onChange={(e) => {
                  const nextBal = Math.max(5, Number(e.target.value) || 20);
                  const suggestedMax = Number(Math.max(1, nextBal * 0.2).toFixed(2));
                  setDraft({
                    ...draft,
                    paperStartingBalance: nextBal,
                    maxTradeUsdt:
                      draft.maxTradeUsdt > nextBal * 0.5 ? suggestedMax : draft.maxTradeUsdt,
                  });
                }}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Base capital for Paper Desk Net Equity, sizing, and risk ratios
              </p>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-sky-600 px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-700"
            >
              Save Settings
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
