import { useEffect, useState } from 'react';
import {
  Eye,
  EyeOff,
  KeyRound,
  Keyboard,
  Moon,
  RotateCcw,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { GROK_MODELS, resolveGrokApiKey } from '../services/grokService';
import { CURRENCY_CONFIG, type CurrencyCode } from '../types';

export function SettingsModal() {
  const {
    isSettingsOpen,
    closeSettingsModal,
    settings,
    setCurrency,
    toggleTheme,
    updateGrokConfig,
    resetDemoData,
    clearAllData,
  } = useFinance();

  const [confirmClear, setConfirmClear] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [modelDraft, setModelDraft] = useState('grok-3-mini');
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    if (isSettingsOpen) {
      setApiKeyDraft(settings.grokApiKey ?? '');
      setModelDraft(settings.grokModel || 'grok-3-mini');
      setShowKey(false);
    }
  }, [isSettingsOpen, settings.grokApiKey, settings.grokModel]);

  if (!isSettingsOpen) return null;

  const currencies: CurrencyCode[] = ['INR', 'USD', 'EUR'];
  const hasActiveGrok = Boolean(resolveGrokApiKey(settings.grokApiKey));
  const hasEnvKey = Boolean(import.meta.env.VITE_XAI_API_KEY);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={() => {
        setConfirmClear(false);
        closeSettingsModal();
      }}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 sm:rounded-xl"
      >
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2
              id="settings-modal-title"
              className="text-base font-semibold tracking-tight text-slate-900 dark:text-zinc-50"
            >
              Preferences &amp; Data
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Currency, appearance, Grok API, and ledger data
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setConfirmClear(false);
              closeSettingsModal();
            }}
            aria-label="Close settings"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5">
          {/* Currency Selector */}
          <div>
            <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
              Display Currency
            </span>
            <div className="grid grid-cols-3 gap-2">
              {currencies.map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setCurrency(code)}
                  className={`rounded-lg border py-2 text-xs font-semibold transition ${
                    settings.currency === code
                      ? 'border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800'
                  }`}
                >
                  {CURRENCY_CONFIG[code].label}
                </button>
              ))}
            </div>
          </div>

          {/* Grok API Configuration */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <KeyRound className="h-3.5 w-3.5 text-slate-600 dark:text-zinc-300" />
                <span className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                  Groq / Grok API
                </span>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  hasActiveGrok
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400'
                    : 'bg-slate-200/80 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    hasActiveGrok ? 'bg-emerald-500' : 'bg-slate-400'
                  }`}
                />
                {hasActiveGrok ? 'Connected' : 'Local fallback'}
              </span>
            </div>

            <div className="space-y-2.5">
              <div>
                <label
                  htmlFor="grok-api-key"
                  className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-zinc-400"
                >
                  API Key {hasEnvKey && '(overriding .env key)'}
                </label>
                <div className="relative">
                  <input
                    id="grok-api-key"
                    type={showKey ? 'text' : 'password'}
                    value={apiKeyDraft}
                    onChange={(e) => setApiKeyDraft(e.target.value)}
                    placeholder="gsk_... or xai-..."
                    autoComplete="off"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-3 pr-9 font-mono text-xs text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-400"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((prev) => !prev)}
                    aria-label={showKey ? 'Hide API key' : 'Show API key'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200"
                  >
                    {showKey ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="grok-model"
                  className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-zinc-400"
                >
                  Model
                </label>
                <select
                  id="grok-model"
                  value={modelDraft}
                  onChange={(e) => setModelDraft(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 outline-none focus:border-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                >
                  {GROK_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <p className="text-[10px] leading-snug text-slate-400 dark:text-zinc-500">
                  Stored locally in your browser. Or set{' '}
                  <code className="font-mono">VITE_XAI_API_KEY</code> in{' '}
                  <code className="font-mono">.env</code>.
                </p>
                <button
                  type="button"
                  onClick={() => updateGrokConfig(apiKeyDraft, modelDraft)}
                  className="shrink-0 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-500"
                >
                  Save Key
                </button>
              </div>
            </div>
          </div>

          {/* Theme Toggle */}
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950">
            <div>
              <p className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                Appearance
              </p>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                Using {settings.theme === 'dark' ? 'Dark' : 'Light'} mode
              </p>
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              {settings.theme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5" />
                  Light
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5" />
                  Dark
                </>
              )}
            </button>
          </div>

          {/* Demo Data Management */}
          <div>
            <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
              Data Management
            </span>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  resetDemoData();
                  setConfirmClear(false);
                  closeSettingsModal();
                }}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Demo Data (12 Sample Transactions)
              </button>

              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-rose-200 bg-rose-50/60 px-4 py-2.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-100/70 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-400 dark:hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear All Transactions
                </button>
              ) : (
                <div className="rounded-lg border border-rose-300 bg-rose-50 p-3 dark:border-rose-500/40 dark:bg-rose-500/10">
                  <p className="text-xs font-medium text-rose-700 dark:text-rose-300">
                    Remove all saved transactions from local storage?
                  </p>
                  <div className="mt-2.5 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="rounded-md px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-white/70 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        clearAllData();
                        setConfirmClear(false);
                        closeSettingsModal();
                      }}
                      className="rounded-md bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-700"
                    >
                      Yes, Clear All
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Keyboard Shortcuts */}
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/60">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-zinc-300">
              <Keyboard className="h-3.5 w-3.5" />
              Keyboard Shortcuts
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs text-slate-500 dark:text-zinc-400">
              <div className="flex items-center justify-between gap-1">
                <span>New entry</span>
                <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                  N
                </kbd>
              </div>
              <div className="flex items-center justify-between gap-1">
                <span>Quick chat</span>
                <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                  /
                </kbd>
              </div>
              <div className="flex items-center justify-between gap-1">
                <span>Close</span>
                <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                  Esc
                </kbd>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
