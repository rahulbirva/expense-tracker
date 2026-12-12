import { useEffect, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Keyboard,
  Lock,
  Moon,
  RotateCcw,
  ShieldCheck,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { useAppLock } from '../context/AppLockContext';
import { useFinance } from '../context/FinanceContext';
import { PinKeypad } from './PinKeypad';
import {
  GROK_MODELS,
  resolveEndpointAndModel,
  resolveGrokApiKey,
} from '../services/grokService';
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

  const {
    appLockEnabled,
    biometricEnabled,
    biometryAvailable,
    biometryLabel,
    setupPin,
    changePin,
    disableAppLock,
    setBiometricEnabled,
  } = useAppLock();

  const [confirmClear, setConfirmClear] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [modelDraft, setModelDraft] = useState('qwen2.5:7b');
  const [showKey, setShowKey] = useState(false);
  const [pinFlowMode, setPinFlowMode] = useState<null | 'setup' | 'change'>(null);
  const [pinStep, setPinStep] = useState<'create' | 'confirm'>('create');
  const [firstPin, setFirstPin] = useState('');
  const [pinDraft, setPinDraft] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinSavedNote, setPinSavedNote] = useState<string | null>(null);

  useEffect(() => {
    if (isSettingsOpen) {
      const savedKey = settings.grokApiKey ?? '';
      const resolved = resolveEndpointAndModel(
        resolveGrokApiKey(savedKey),
        settings.grokModel
      );
      setApiKeyDraft(savedKey);
      setModelDraft(resolved.model || 'qwen2.5:7b');
      setShowKey(false);
      setPinFlowMode(null);
      setPinStep('create');
      setFirstPin('');
      setPinDraft('');
      setPinError(null);
      setPinSavedNote(null);
    }
  }, [isSettingsOpen, settings.grokApiKey, settings.grokModel]);

  if (!isSettingsOpen) return null;

  const startPinFlow = (mode: 'setup' | 'change') => {
    setPinFlowMode(mode);
    setPinStep('create');
    setFirstPin('');
    setPinDraft('');
    setPinError(null);
    setPinSavedNote(null);
  };

  const handlePinComplete = async (enteredPin: string) => {
    if (pinStep === 'create') {
      setFirstPin(enteredPin);
      setPinDraft('');
      setPinError(null);
      setPinStep('confirm');
      return;
    }

    if (enteredPin !== firstPin) {
      setPinError('PINs did not match. Try again.');
      setPinDraft('');
      setFirstPin('');
      setPinStep('create');
      return;
    }

    try {
      if (pinFlowMode === 'change') {
        await changePin(enteredPin);
        setPinSavedNote('4-digit PIN updated.');
      } else {
        await setupPin(enteredPin);
        setPinSavedNote('App Lock enabled.');
      }
      setPinFlowMode(null);
      setPinStep('create');
      setFirstPin('');
      setPinDraft('');
      setPinError(null);
    } catch (err) {
      setPinError(err instanceof Error ? err.message : 'Failed to save PIN');
      setPinDraft('');
    }
  };

  const currencies: CurrencyCode[] = ['INR', 'USD', 'EUR'];
  const effectiveKey = resolveGrokApiKey(apiKeyDraft || settings.grokApiKey);
  const hasRemoteKey = Boolean(effectiveKey);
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
              Currency, appearance, Ollama AI, and ledger data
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

          {/* AI Provider Configuration (Local Ollama by default) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <KeyRound className="h-3.5 w-3.5 text-slate-600 dark:text-zinc-300" />
                <span className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                  AI Assistant (Ollama / Optional API)
                </span>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {hasRemoteKey ? 'Remote API' : 'Local Ollama'}
              </span>
            </div>

            <div className="space-y-2.5">
              <div>
                <label
                  htmlFor="grok-api-key"
                  className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-zinc-400"
                >
                  Optional API Key {hasEnvKey && '(overriding .env key)'}
                </label>
                <div className="relative">
                  <input
                    id="grok-api-key"
                    type={showKey ? 'text' : 'password'}
                    value={apiKeyDraft}
                    onChange={(e) => setApiKeyDraft(e.target.value)}
                    placeholder="Leave empty for local Ollama (no key needed)"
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
                  Uses local Ollama via <code className="font-mono">/api/ai/chat</code> by default.
                </p>
                <button
                  type="button"
                  onClick={() => updateGrokConfig(apiKeyDraft, modelDraft)}
                  className="shrink-0 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-500"
                >
                  Save Settings
                </button>
              </div>
            </div>
          </div>

          {/* App Security / App Lock Card */}
          <section
            aria-label="App Security and App Lock"
            className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-950"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-red-600 dark:text-red-500" />
                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                    App Security / App Lock
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                    {appLockEnabled
                      ? '4-digit PIN active on launch & after 30s idle'
                      : 'Protect your ledger with a 4-digit PIN or biometrics'}
                  </p>
                </div>
              </div>
              {appLockEnabled && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
                  <Lock className="h-2.5 w-2.5" />
                  Active
                </span>
              )}
            </div>

            {pinSavedNote && !pinFlowMode && (
              <p className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                <Check className="h-3.5 w-3.5" />
                {pinSavedNote}
              </p>
            )}

            {pinFlowMode ? (
              <div className="mt-4 rounded-xl border border-[var(--lf-border)] bg-[var(--lf-bg)] p-4">
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-xs font-semibold text-[var(--lf-text)]">
                    {pinStep === 'create'
                      ? pinFlowMode === 'change'
                        ? 'Step 1: Enter New 4-Digit PIN'
                        : 'Step 1: Create 4-Digit PIN'
                      : 'Step 2: Confirm 4-Digit PIN'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setPinFlowMode(null);
                      setPinDraft('');
                      setFirstPin('');
                      setPinError(null);
                    }}
                    className="text-[11px] font-semibold text-[var(--lf-muted)] hover:text-[var(--lf-text)]"
                  >
                    Cancel
                  </button>
                </div>
                <PinKeypad
                  compact
                  value={pinDraft}
                  onChange={(next) => {
                    setPinDraft(next);
                    if (pinError) setPinError(null);
                  }}
                  onComplete={(pin) => void handlePinComplete(pin)}
                  error={pinError}
                  keyboardActive={Boolean(pinFlowMode)}
                />
              </div>
            ) : (
              <div className="mt-3 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  {!appLockEnabled ? (
                    <button
                      type="button"
                      onClick={() => startPinFlow('setup')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700 motion-reduce:transition-none"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      Enable 4-Digit App PIN
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => startPinFlow('change')}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 motion-reduce:transition-none"
                      >
                        Change PIN
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          disableAppLock();
                          setPinSavedNote('App Lock disabled.');
                        }}
                        className="rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-1.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-100/70 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-400 motion-reduce:transition-none"
                      >
                        Disable App Lock
                      </button>
                    </>
                  )}
                </div>

                {biometryAvailable && (
                  <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-900">
                    <div className="flex items-center gap-2">
                      <Fingerprint className="h-4 w-4 text-red-600 dark:text-red-500" />
                      <div>
                        <p className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                          Unlock with {biometryLabel}
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-zinc-400">
                          {appLockEnabled
                            ? 'Prompt automatically on lock screen'
                            : 'Enable a 4-digit PIN above to activate'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      disabled={!appLockEnabled}
                      aria-checked={biometricEnabled}
                      onClick={() => setBiometricEnabled(!biometricEnabled)}
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none ${
                        biometricEnabled
                          ? 'bg-red-600'
                          : 'bg-slate-300 dark:bg-zinc-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition motion-reduce:transition-none ${
                          biometricEnabled ? 'translate-x-4' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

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
