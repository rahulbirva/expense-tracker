import { useEffect } from 'react';
import { Delete, Fingerprint } from 'lucide-react';

interface PinKeypadProps {
  value: string;
  onChange: (next: string) => void;
  onComplete?: (pin: string) => void;
  disabled?: boolean;
  error?: string | null;
  showBiometricKey?: boolean;
  onBiometricPress?: () => void;
  biometricLabel?: string;
  compact?: boolean;
  keyboardActive?: boolean;
}

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export function PinKeypad({
  value,
  onChange,
  onComplete,
  disabled = false,
  error = null,
  showBiometricKey = false,
  onBiometricPress,
  biometricLabel = 'Unlock with biometrics',
  compact = false,
  keyboardActive = true,
}: PinKeypadProps) {
  const pushDigit = (digit: string) => {
    if (disabled || value.length >= 4) return;
    const next = value + digit;
    onChange(next);
    if (next.length === 4 && onComplete) {
      onComplete(next);
    }
  };

  const handleBackspace = () => {
    if (disabled || value.length === 0) return;
    onChange(value.slice(0, -1));
  };

  useEffect(() => {
    if (!keyboardActive || disabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        pushDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const keySize = compact ? 'h-11 text-sm' : 'h-14 text-lg';

  return (
    <div className="flex flex-col items-center">
      {/* 4-dot PIN indicator */}
      <div
        className="flex items-center justify-center gap-4 py-2"
        aria-label={`${value.length} of 4 digits entered`}
      >
        {[0, 1, 2, 3].map((index) => {
          const filled = index < value.length;
          return (
            <span
              key={index}
              className={`h-3.5 w-3.5 rounded-full border transition motion-reduce:transition-none ${
                filled
                  ? 'border-red-600 bg-red-600'
                  : 'border-[var(--lf-border)] bg-transparent'
              }`}
            />
          );
        })}
      </div>

      {error && (
        <p
          role="alert"
          className="mt-1 min-h-4 text-center text-xs font-medium text-red-600 dark:text-red-400"
        >
          {error}
        </p>
      )}

      {/* Numeric keypad (8px spacing grid) */}
      <div
        className={`mt-4 grid w-full ${
          compact ? 'max-w-[240px] gap-2' : 'max-w-[280px] gap-3'
        } grid-cols-3`}
      >
        {DIGITS.map((digit) => (
          <button
            key={digit}
            type="button"
            disabled={disabled}
            onClick={() => pushDigit(digit)}
            className={`${keySize} flex items-center justify-center rounded-xl border border-[var(--lf-border)] bg-[var(--lf-surface)] font-mono font-semibold text-[var(--lf-text)] transition hover:border-red-600/50 active:scale-95 disabled:opacity-40 motion-reduce:transition-none`}
          >
            {digit}
          </button>
        ))}

        {showBiometricKey && onBiometricPress ? (
          <button
            type="button"
            disabled={disabled}
            onClick={onBiometricPress}
            aria-label={biometricLabel}
            title={biometricLabel}
            className={`${keySize} flex items-center justify-center rounded-xl border border-[var(--lf-border)] bg-[var(--lf-surface)] text-[var(--lf-accent)] transition hover:border-red-600/50 active:scale-95 disabled:opacity-40 motion-reduce:transition-none`}
          >
            <Fingerprint className={compact ? 'h-4 w-4' : 'h-6 w-6'} />
          </button>
        ) : (
          <div aria-hidden="true" />
        )}

        <button
          type="button"
          disabled={disabled}
          onClick={() => pushDigit('0')}
          className={`${keySize} flex items-center justify-center rounded-xl border border-[var(--lf-border)] bg-[var(--lf-surface)] font-mono font-semibold text-[var(--lf-text)] transition hover:border-red-600/50 active:scale-95 disabled:opacity-40 motion-reduce:transition-none`}
        >
          0
        </button>

        <button
          type="button"
          disabled={disabled || value.length === 0}
          onClick={handleBackspace}
          aria-label="Delete last digit"
          className={`${keySize} flex items-center justify-center rounded-xl border border-[var(--lf-border)] bg-[var(--lf-surface)] text-[var(--lf-muted)] transition hover:text-[var(--lf-text)] active:scale-95 disabled:opacity-35 motion-reduce:transition-none`}
        >
          <Delete className={compact ? 'h-4 w-4' : 'h-5 w-5'} />
        </button>
      </div>
    </div>
  );
}
