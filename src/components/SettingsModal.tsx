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

  const handleTestOpenRouter = async () => {
    setOrTestStatus({ state: 'testing', message: 'Verifying OpenRouter key...' });
    try {
      const res = await fetch('/api/openrouter/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(draft.openRouterKey.trim()
            ? { 'x-openrouter-key': draft.openRouterKey.trim() }
            : {}),
        },
        body: JSON.stringify({ model: 'google/gemma-4-31b-it:free' }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        model?: string;
        fallbackFrom?: string;
        latencyMs?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setOrTestStatus({
          state: 'error',
          message: data.error || 'Could not authenticate with OpenRouter.',
        });
      } else {
        setOrTestStatus({
          state: 'ok',
          message: `Connected via ${data.model || 'free model'} (${data.latencyMs}ms).`,
        });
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
      const data = (await res.json()) as {
        ok?: boolean;
        canTrade?: boolean;
        balances?: Array<{ asset: string; free: string }>;
        error?: string;
      };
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
    onSaveSettings({
      ...draft,
      openRouterKey: draft.openRouterKey.trim(),
      binanceApiKey: draft.binanceApiKey.trim(),
      binanceApiSecret: draft.binanceApiSecret.trim(),
      maxTradeUsdt: Math.min(25000, Math.max(10, Number(draft.maxTradeUsdt) || 250)),
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-[#111827] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div>
            <h2 id="settings-modal-title" className="font-display text-lg font-semibold text-slate-50">
              API Keys &amp; Execution Settings
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Keys stay in session memory and are proxied securely through the backend server—never stored in plain browser storage.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSave} className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* Section 1: OpenRouter Free-Tier API */}
          <div className="space-y-4 border-b border-slate-800 pb-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-slate-100">
                1. OpenRouter AI Key (Free-Tier Models Supported)
              </h3>
              <a
                href="https://openrouter.ai/keys"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300 hover:underline"
              >
                Get Free OpenRouter Key
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-3.5 text-xs leading-relaxed text-slate-300">
              <p className="font-medium text-slate-100">How to get a free OpenRouter API key:</p>
              <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-slate-400">
                <li>
                  Create a free account at{' '}
                  <a
                    href="https://openrouter.ai"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sky-400 hover:underline"
                  >
                    openrouter.ai
                  </a>{' '}
                  (no credit card required for <code className="font-mono text-slate-200">:free</code> models).
                </li>
                <li>
                  Open <strong className="text-slate-200">Keys</strong> and click{' '}
                  <strong className="text-slate-200">Create Key</strong> (starts with{' '}
                  <code className="font-mono text-slate-200">sk-or-v1-...</code>).
                </li>
                <li>
                  All 10 agents default to active free-tier models such as Gemma 4 31B Free, Nemotron 3 Ultra Free, ERNIE 5.5 Flash Free, and OpenRouter Free Router—with automatic failover if a model hits rate limits.
                </li>
              </ol>
            </div>

            <div>
              <label htmlFor="openrouter-key-input" className="block text-xs font-medium text-slate-300">
                OpenRouter API Key{' '}
                {envStatus.hasServerOpenRouterKey && !draft.openRouterKey && (
                  <span className="text-emerald-400">(Server environment key detected)</span>
                )}
              </label>
              <div className="mt-1.5 flex items-center gap-2">
                <div className="relative flex-1">
                  <input
                    id="openrouter-key-input"
                    type={showOpenRouter ? 'text' : 'password'}
                    value={draft.openRouterKey}
                    onChange={(e) => setDraft({ ...draft, openRouterKey: e.target.value })}
                    placeholder="sk-or-v1-..."
                    autoComplete="off"
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] py-2 pl-3 pr-10 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowOpenRouter((v) => !v)}
                    aria-label={showOpenRouter ? 'Hide OpenRouter key' : 'Show OpenRouter key'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                  >
                    {showOpenRouter ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleTestOpenRouter}
                  disabled={orTestStatus.state === 'testing'}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-700 whitespace-nowrap shrink-0"
                >
                  {orTestStatus.state === 'testing' ? 'Testing...' : 'Test Connection'}
                </button>
              </div>
              {orTestStatus.state !== 'idle' && (
                <div
                  className={`mt-2 flex items-center gap-1.5 text-xs ${
                    orTestStatus.state === 'ok'
                      ? 'text-emerald-400'
                      : orTestStatus.state === 'error'
                      ? 'text-rose-400'
                      : 'text-slate-400'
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
          <div className="space-y-4 border-b border-slate-800 pb-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-slate-100">
                2. Exchange Execution &amp; Binance API Keys
              </h3>
              <div className="flex items-center gap-4">
                <a
                  href="https://testnet.binance.vision/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300 hover:underline"
                >
                  Free Binance Testnet Keys
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href="https://www.binance.com/en/my/settings/api-management"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-slate-200 hover:underline"
                >
                  Binance Live API
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-3.5 text-xs leading-relaxed text-slate-300">
              <p className="font-medium text-slate-100">Where to obtain free exchange API keys:</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-400">
                <li>
                  <strong className="text-slate-200">Free Spot Testnet (Recommended):</strong> Visit{' '}
                  <a
                    href="https://testnet.binance.vision/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sky-400 hover:underline"
                  >
                    testnet.binance.vision
                  </a>
                  , sign in with GitHub, and click{' '}
                  <strong className="text-slate-200">Generate HMAC_SHA256 Key</strong> to get virtual USDT &amp; BTC balances for real API order routing at zero cost.
                </li>
                <li>
                  <strong className="text-slate-200">Paper Desk (No Keys Needed):</strong> Tracks real live Binance market prices with simulated instant fills.
                </li>
                <li>
                  <strong className="text-slate-200">Binance Live Spot:</strong> Create an API key in Binance API Management with{' '}
                  <em>Enable Reading</em> and <em>Enable Spot &amp; Margin Trading</em> (leave withdrawals disabled).
                </li>
              </ul>
            </div>

            {/* Venue Segmented Selector */}
            <div>
              <span className="block text-xs font-medium text-slate-300">Execution Venue</span>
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
                        ? 'border-sky-500 bg-sky-500/10 text-slate-50'
                        : 'border-slate-800 bg-[#0B0F17] text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-semibold">{v.label}</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">{v.sub}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="binance-key-input" className="block text-xs font-medium text-slate-300">
                  Binance API Key
                </label>
                <input
                  id="binance-key-input"
                  type="text"
                  value={draft.binanceApiKey}
                  onChange={(e) => setDraft({ ...draft, binanceApiKey: e.target.value })}
                  placeholder="Enter Binance API Key..."
                  autoComplete="off"
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="binance-secret-input" className="block text-xs font-medium text-slate-300">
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
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] py-2 pl-3 pr-10 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowBinanceSecret((v) => !v)}
                    aria-label={showBinanceSecret ? 'Hide Binance secret' : 'Show Binance secret'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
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
                className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                {bnTestStatus.state === 'testing'
                  ? 'Testing...'
                  : `Test Binance ${draft.venue === 'live' ? 'Live' : 'Testnet'} Connection`}
              </button>

              {bnTestStatus.state !== 'idle' && (
                <div
                  className={`flex items-center gap-1.5 text-xs ${
                    bnTestStatus.state === 'ok'
                      ? 'text-emerald-400'
                      : bnTestStatus.state === 'error'
                      ? 'text-rose-400'
                      : 'text-slate-400'
                  }`}
                >
                  {bnTestStatus.state === 'ok' && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
                  {bnTestStatus.state === 'error' && <AlertCircle className="h-3.5 w-3.5 shrink-0" />}
                  <span>{bnTestStatus.message}</span>
                </div>
              )}
            </div>

            {bnTestStatus.balances && bnTestStatus.balances.length > 0 && (
              <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-3">
                <div className="text-[11px] font-medium text-slate-400">Account Balances</div>
                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs text-slate-200 tabular-nums">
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
              <label htmlFor="max-trade-usdt" className="block text-xs font-medium text-slate-300">
                Max Order Size (USDT per Trade)
              </label>
              <input
                id="max-trade-usdt"
                type="number"
                min={10}
                max={25000}
                step={10}
                value={draft.maxTradeUsdt}
                onChange={(e) => setDraft({ ...draft, maxTradeUsdt: Number(e.target.value) })}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="paper-equity" className="block text-xs font-medium text-slate-300">
                Paper Desk Starting Equity (USDT)
              </label>
              <input
                id="paper-equity"
                type="number"
                min={500}
                max={1000000}
                step={500}
                value={draft.paperStartingBalance}
                onChange={(e) =>
                  setDraft({ ...draft, paperStartingBalance: Math.max(500, Number(e.target.value) || 25000) })
                }
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-3 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 bg-transparent px-4 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-sky-500 px-5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400"
            >
              Save Settings
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
