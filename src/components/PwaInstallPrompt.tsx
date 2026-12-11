import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import { isNativeApp } from '../services/nativeBridge';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_STORAGE_KEY = 'ledgerflow_pwa_install_dismissed_v1';

export function PwaInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(DISMISS_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (isNativeApp()) return;

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone ===
        true;

    if (isStandalone) return;

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener(
        'beforeinstallprompt',
        handleBeforeInstallPrompt
      );
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  if (!deferredPrompt || dismissed) return null;

  const handleInstallClick = async () => {
    if (installing) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
      }
    } finally {
      setInstalling(false);
    }
  };

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(DISMISS_STORAGE_KEY, 'true');
    } catch {
      // ignore storage failure
    }
  };

  return (
    <aside
      aria-label="Install LedgerFlow app"
      className="fixed bottom-16 left-4 right-4 z-40 mx-auto flex max-w-sm items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-white/95 p-3 shadow-lg backdrop-blur-sm dark:border-zinc-800 dark:bg-zinc-900/95 sm:bottom-6 sm:left-6 sm:right-auto"
    >
      <div className="flex min-w-0 items-center gap-3">
        <img
          src="/icons/icon-192x192.png"
          alt="LedgerFlow icon"
          className="h-9 w-9 shrink-0 rounded-lg border border-zinc-800"
        />
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-neutral-950 dark:text-white">
            Install LedgerFlow
          </p>
          <p className="truncate text-[11px] text-neutral-500 dark:text-zinc-400">
            Launch full-screen from your home screen
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          disabled={installing}
          onClick={() => void handleInstallClick()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition motion-reduce:transition-none hover:bg-red-700 disabled:opacity-60"
        >
          <Download className="h-3.5 w-3.5" />
          Install App
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss install prompt"
          className="rounded-lg p-1.5 text-neutral-400 transition motion-reduce:transition-none hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </aside>
  );
}

