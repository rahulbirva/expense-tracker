import { useEffect, useRef, useState } from 'react';
import { Fingerprint, Lock, LogOut } from 'lucide-react';
import { useAppLock } from '../context/AppLockContext';
import { useFinance } from '../context/FinanceContext';
import { PinKeypad } from './PinKeypad';

export function AppLockScreen() {
  const { user } = useFinance();
  const {
    isLocked,
    biometricEnabled,
    biometryAvailable,
    biometryLabel,
    isAuthenticatingBiometric,
    verifyPin,
    triggerBiometricUnlock,
    forgotPinLogout,
  } = useAppLock();

  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const autoTriggeredRef = useRef(false);

  useEffect(() => {
    if (!isLocked) {
      autoTriggeredRef.current = false;
      setPin('');
      setError(null);
      setIsVerifying(false);
      return;
    }

    if (biometricEnabled && biometryAvailable && !autoTriggeredRef.current) {
      autoTriggeredRef.current = true;
      void triggerBiometricUnlock();
    }
  }, [isLocked, biometricEnabled, biometryAvailable, triggerBiometricUnlock]);

  if (!user || !isLocked) return null;

  const canUseBiometric = biometricEnabled && biometryAvailable;

  const handlePinComplete = async (enteredPin: string) => {
    if (isVerifying) return;
    setIsVerifying(true);
    setError(null);
    try {
      const ok = await verifyPin(enteredPin);
      if (!ok) {
        setPin('');
        setError('Incorrect PIN. Please try again.');
      }
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <main
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-lock-title"
      className="fixed inset-0 z-[100] flex min-h-screen flex-col items-center justify-between bg-[var(--lf-bg)] px-6 py-8 text-[var(--lf-text)] motion-reduce:transition-none"
    >
      <div className="w-full max-w-sm pt-4 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--lf-border)] bg-[var(--lf-surface)] text-[var(--lf-accent)] shadow-sm">
          <Lock className="h-6 w-6" />
        </div>
        <h1
          id="app-lock-title"
          className="mt-4 text-xl font-bold tracking-tight text-[var(--lf-text)]"
        >
          LedgerFlow Locked
        </h1>
        <p className="mt-1 text-xs text-[var(--lf-muted)]">
          Enter your 4-digit PIN{canUseBiometric ? ` or use ${biometryLabel}` : ''}
        </p>
        <p className="mt-1 truncate font-mono text-[11px] text-[var(--lf-muted)]">
          {user.email}
        </p>
      </div>

      <section
        aria-label="PIN entry"
        className="flex w-full max-w-sm flex-col items-center py-4"
      >
        <PinKeypad
          value={pin}
          onChange={(next) => {
            setPin(next);
            if (error) setError(null);
          }}
          onComplete={(entered) => void handlePinComplete(entered)}
          disabled={isVerifying}
          error={error}
          showBiometricKey={canUseBiometric}
          onBiometricPress={() => void triggerBiometricUnlock()}
          biometricLabel={`Unlock with ${biometryLabel}`}
          keyboardActive={isLocked}
        />

        {canUseBiometric && (
          <button
            type="button"
            disabled={isAuthenticatingBiometric}
            onClick={() => void triggerBiometricUnlock()}
            className="mt-6 inline-flex items-center gap-2 rounded-lg border border-[var(--lf-border)] bg-[var(--lf-surface)] px-4 py-2 text-xs font-semibold text-[var(--lf-text)] transition hover:border-red-600/50 hover:text-[var(--lf-accent)] disabled:opacity-50 motion-reduce:transition-none"
          >
            <Fingerprint className="h-4 w-4 text-[var(--lf-accent)]" />
            {isAuthenticatingBiometric
              ? `Waiting for ${biometryLabel}...`
              : `Tap to unlock with ${biometryLabel}`}
          </button>
        )}
      </section>

      <footer className="pb-4 text-center">
        <button
          type="button"
          onClick={() => void forgotPinLogout()}
          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-[var(--lf-muted)] transition hover:text-red-600 dark:hover:text-red-400 motion-reduce:transition-none"
        >
          <LogOut className="h-3.5 w-3.5" />
          Forgot PIN? Log out
        </button>
      </footer>
    </main>
  );
}
