import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BatteryCharging,
  BellRing,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { buildApiUrl } from '../services/apiService';
import {
  getNativeNotificationAccessEnabled,
  isNativeApp,
  openNativeNotificationAccessSettings,
  syncNativeNotificationConfig,
} from '../services/nativeBridge';
import { formatCurrency } from '../utils/formatters';

const MACRODROID_PLAY_STORE_URL =
  'https://play.google.com/store/apps/details?id=com.arlosoft.macrodroid';

const NON_SMS_SOURCES = new Set(['manual', 'csv', 'demo', 'ai']);

function formatRelativeSyncTime(isoDate: string, nowMs: number): string {
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return 'recently';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} ${diffMin === 1 ? 'min' : 'mins'} ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} ${diffHr === 1 ? 'hr' : 'hrs'} ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay} ${diffDay === 1 ? 'day' : 'days'} ago`;
}

export function ConnectPhoneModal() {
  const {
    user,
    transactions,
    settings,
    isConnectPhoneOpen,
    closeConnectPhoneModal,
    regenerateWebhookToken,
    testIngestSms,
  } = useFinance();

  const [showToken, setShowToken] = useState(false);
  const [copiedField, setCopiedField] = useState<'url' | 'token' | 'json' | null>(
    null
  );
  const [regenerating, setRegenerating] = useState(false);
  const [confirmRegen, setConfirmRegen] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [lastSimulatedNote, setLastSimulatedNote] = useState<string | null>(null);
  const [notifAccessChecked, setNotifAccessChecked] = useState(false);
  const [batteryUnrestrictedChecked, setBatteryUnrestrictedChecked] =
    useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const nativeAndroid = isNativeApp();
  const [nativeAccessEnabled, setNativeAccessEnabled] = useState(false);
  const [checkingNativeAccess, setCheckingNativeAccess] = useState(false);

  const refreshNativeAccess = useCallback(async () => {
    if (!nativeAndroid) return;
    setCheckingNativeAccess(true);
    try {
      const enabled = await getNativeNotificationAccessEnabled();
      setNativeAccessEnabled(enabled);
    } finally {
      setCheckingNativeAccess(false);
    }
  }, [nativeAndroid]);

  useEffect(() => {
    if (isConnectPhoneOpen) {
      setShowToken(false);
      setCopiedField(null);
      setConfirmRegen(false);
      setLastSimulatedNote(null);
      setNowMs(Date.now());
      setError(null);
      if (nativeAndroid && user) {
        void syncNativeNotificationConfig(user.webhookToken);
        void refreshNativeAccess();
      }
    }
  }, [isConnectPhoneOpen, nativeAndroid, user, refreshNativeAccess]);

  useEffect(() => {
    if (!isConnectPhoneOpen) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    const onFocus = () => {
      if (nativeAndroid) {
        void refreshNativeAccess();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeConnectPhoneModal();
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('keydown', onKey);
    };
  }, [isConnectPhoneOpen, nativeAndroid, refreshNativeAccess, closeConnectPhoneModal]);

  const latestSmsTransaction = useMemo(() => {
    const smsRows = transactions.filter((tx) => {
      const src = (tx.source || '').trim().toLowerCase();
      return src.length > 0 && !NON_SMS_SOURCES.has(src);
    });
    if (smsRows.length === 0) return null;
    return smsRows.reduce((latest, curr) =>
      Date.parse(curr.createdAt) > Date.parse(latest.createdAt) ? curr : latest
    );
  }, [transactions]);

  if (!isConnectPhoneOpen || !user) return null;

  const webhookUrl = buildApiUrl('/api/expenses/ingest');
  const macroDroidPayload =
    '{"title":"[not_title]","body":"[notification]","source":"[not_app_name]"}';

  const copyValue = async (
    field: 'url' | 'token' | 'json',
    value: string
  ) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 2000);
    } catch {
      setError('Clipboard permission denied. Please copy the value manually.');
    }
  };

  const handleRegenerate = async () => {
    if (regenerating) return;
    setError(null);
    setRegenerating(true);
    try {
      await regenerateWebhookToken();
      setConfirmRegen(false);
      setShowToken(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to regenerate webhook token.'
      );
    } finally {
      setRegenerating(false);
    }
  };

  const handleSimulateSms = async () => {
    if (simulating) return;
    setError(null);
    setSimulating(true);
    try {
      const created = await testIngestSms();
      setNowMs(Date.now());
      if (created) {
        setLastSimulatedNote(
          `Synced ${formatCurrency(created.amount, settings.currency)} at ${created.merchant || created.note} (${created.paymentMethod})`
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to simulate bank SMS.'
      );
    } finally {
      setSimulating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={closeConnectPhoneModal}
      role="presentation"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="connect-phone-title"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 sm:rounded-xl"
      >
        {/* Header + Live Sync Status Badge */}
        <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-200 bg-red-50 text-red-600 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-400">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="connect-phone-title"
                className="text-base font-semibold tracking-tight text-slate-900 dark:text-zinc-50"
              >
                Connect Phone — 60-Second Setup
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Signed in as{' '}
                <span className="font-medium text-slate-700 dark:text-zinc-200">
                  {user.email}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold ${
                latestSmsTransaction
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400'
                  : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  latestSmsTransaction
                    ? 'bg-emerald-500'
                    : 'bg-amber-500 animate-pulse motion-reduce:animate-none'
                }`}
              />
              {latestSmsTransaction
                ? `Connected — Last synced ${formatRelativeSyncTime(latestSmsTransaction.createdAt, nowMs)}`
                : 'Waiting for first SMS...'}
            </span>

            <button
              type="button"
              onClick={closeConnectPhoneModal}
              aria-label="Close Connect Phone dialog"
              className="rounded-lg p-1.5 text-slate-400 transition motion-reduce:transition-none hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="space-y-4">
          {nativeAndroid ? (
            /* Native Android Built-In Notification Listener Flow */
            <article className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-950">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                      nativeAccessEnabled
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400'
                        : 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                    }`}
                  >
                    {nativeAccessEnabled ? (
                      <ShieldCheck className="h-4 w-4" />
                    ) : (
                      <ShieldAlert className="h-4 w-4" />
                    )}
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                      Built-In Android Notification Listener
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-zinc-400">
                      Status:{' '}
                      <span
                        className={`font-semibold ${
                          nativeAccessEnabled
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {nativeAccessEnabled
                          ? 'Enabled'
                          : 'Permission Required'}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={checkingNativeAccess}
                    onClick={() => void refreshNativeAccess()}
                    aria-label="Refresh notification permission status"
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition motion-reduce:transition-none hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${checkingNativeAccess ? 'animate-spin' : ''}`}
                    />
                    Refresh
                  </button>

                  <button
                    type="button"
                    onClick={() => void openNativeNotificationAccessSettings()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white transition motion-reduce:transition-none hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-500"
                  >
                    <BellRing className="h-3.5 w-3.5" />
                    Grant Notification Access
                  </button>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-slate-600 dark:text-zinc-300">
                LedgerFlow captures bank debit SMS and UPI notifications directly in the background without MacroDroid. Your endpoint and <code className="font-mono">x-api-key</code> are synced automatically while signed in.
              </p>

              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/80 p-3 text-[11px] leading-relaxed text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                <strong className="font-semibold">Android 13+ sideloaded APK tip:</strong>{' '}
                If the <em>LedgerFlow</em> toggle inside Notification Access is greyed out, open Android{' '}
                <strong>Settings → Apps → LedgerFlow → ⋮ (top right) → Allow restricted settings</strong>, then return here and tap <strong>Grant Notification Access</strong>.
              </div>
            </article>
          ) : (
            <>
              {/* STEP 1: Install MacroDroid */}
              <article className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-neutral-950 font-mono text-xs font-bold text-white dark:bg-white dark:text-neutral-950">
                  1
                </span>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  Install MacroDroid on Android
                </h3>
              </div>

              <a
                href={MACRODROID_PLAY_STORE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition motion-reduce:transition-none hover:border-red-500/40 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
              >
                Open Play Store
                <ExternalLink className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
              </a>
            </div>

            <p className="mb-3 text-xs text-slate-500 dark:text-zinc-400">
              Create a macro triggered on <strong className="font-semibold text-slate-700 dark:text-zinc-200">Notification Received</strong> (SMS / UPI apps) and make sure these permissions are enabled:
            </p>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                <input
                  type="checkbox"
                  checked={notifAccessChecked}
                  onChange={(e) => setNotifAccessChecked(e.target.checked)}
                  className="h-4 w-4 accent-red-600"
                />
                <BellRing className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-zinc-400" />
                <span>Enable Notification Access</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                <input
                  type="checkbox"
                  checked={batteryUnrestrictedChecked}
                  onChange={(e) =>
                    setBatteryUnrestrictedChecked(e.target.checked)
                  }
                  className="h-4 w-4 accent-red-600"
                />
                <BatteryCharging className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-zinc-400" />
                <span>Set Unrestricted Battery</span>
              </label>
            </div>
          </article>

          {/* STEP 2: Copy Personal Endpoint, Key & JSON Payload */}
          <article className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="mb-3 flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-neutral-950 font-mono text-xs font-bold text-white dark:bg-white dark:text-neutral-950">
                2
              </span>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Copy Your Personal Endpoint &amp; Key
              </h3>
            </div>

            <div className="space-y-3">
              {/* Webhook Endpoint URL */}
              <div>
                <label
                  htmlFor="webhook-url-input"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-zinc-300"
                >
                  HTTP POST URL
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="webhook-url-input"
                    type="text"
                    readOnly
                    value={webhookUrl}
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                  <button
                    type="button"
                    onClick={() => void copyValue('url', webhookUrl)}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition motion-reduce:transition-none hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                  >
                    {copiedField === 'url' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                        Copied!
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Personal x-api-key */}
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label
                    htmlFor="webhook-token-input"
                    className="text-xs font-semibold text-slate-700 dark:text-zinc-300"
                  >
                    Header <code className="font-mono">x-api-key</code>
                  </label>
                  {!confirmRegen && (
                    <button
                      type="button"
                      onClick={() => setConfirmRegen(true)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 transition hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Regenerate Token
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <input
                      id="webhook-token-input"
                      type={showToken ? 'text' : 'password'}
                      readOnly
                      value={user.webhookToken}
                      className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-3 pr-9 font-mono text-xs text-slate-900 outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                    />
                    <button
                      type="button"
                      onClick={() => setShowToken((prev) => !prev)}
                      aria-label={
                        showToken ? 'Hide webhook token' : 'Show webhook token'
                      }
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200"
                    >
                      {showToken ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyValue('token', user.webhookToken)}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition motion-reduce:transition-none hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                  >
                    {copiedField === 'token' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                        Copied!
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>

                {confirmRegen && (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 dark:border-rose-500/30 dark:bg-rose-500/10">
                    <span className="text-[11px] font-medium text-rose-700 dark:text-rose-300">
                      Old token will stop working immediately. Rotate now?
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmRegen(false)}
                        disabled={regenerating}
                        className="rounded px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-white/60 dark:text-zinc-300 dark:hover:bg-zinc-800"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={regenerating}
                        onClick={() => void handleRegenerate()}
                        className="inline-flex items-center gap-1 rounded bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                      >
                        {regenerating && (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        )}
                        Confirm
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Ready-to-copy JSON Body */}
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                    HTTP Request Body (<code className="font-mono">application/json</code>)
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyValue('json', macroDroidPayload)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 dark:text-zinc-300 dark:hover:text-white"
                  >
                    {copiedField === 'json' ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-500" />
                        Copied!
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Copy JSON
                      </>
                    )}
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-lg border border-slate-200 bg-white px-3 py-2.5 font-mono text-[11px] text-slate-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
                  {macroDroidPayload}
                </pre>
              </div>
            </div>
          </article>
            </>
          )}

          {/* STEP 3: Verify Live Sync */}
          <article className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-950 font-mono text-xs font-bold text-white dark:bg-white dark:text-neutral-950">
                  3
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                    Verify Live Sync
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    Trigger a simulated HDFC UPI debit SMS to watch it appear on your dashboard immediately.
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={simulating}
                onClick={() => void handleSimulateSms()}
                className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white transition motion-reduce:transition-none hover:bg-red-700 disabled:opacity-60 dark:bg-red-600 dark:hover:bg-red-500"
              >
                {simulating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                Simulate Bank SMS (₹149)
              </button>
            </div>

            {lastSimulatedNote && (
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                <Check className="h-4 w-4 shrink-0" />
                <span>{lastSimulatedNote}</span>
              </div>
            )}
          </article>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-400"
            >
              {error}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
