import React, { useEffect, useState } from 'react';
import { Loader2, Minus, PencilLine, Plus, Wallet, X } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import type { BalanceUpdateMode } from '../types';
import { CURRENCY_CONFIG } from '../types';
import { formatCurrency } from '../utils/formatters';

const QUICK_ADD_AMOUNTS = [500, 1000, 2000, 5000];

export function BalanceModal() {
  const {
    availableBalance,
    settings,
    isBalanceModalOpen,
    closeBalanceModal,
    updateAvailableBalance,
  } = useFinance();

  const [mode, setMode] = useState<BalanceUpdateMode>('set');
  const [amountInput, setAmountInput] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const currencySymbol = CURRENCY_CONFIG[settings.currency].symbol;

  useEffect(() => {
    if (!isBalanceModalOpen) return;
    setMode('set');
    setAmountInput(String(availableBalance));
    setNote('');
    setError(null);
    setIsSaving(false);
  }, [isBalanceModalOpen, availableBalance]);

  if (!isBalanceModalOpen) return null;

  const parsedAmount = Number(amountInput);
  const hasValidAmount =
    amountInput.trim() !== '' &&
    Number.isFinite(parsedAmount) &&
    (mode === 'set' ? parsedAmount >= 0 : parsedAmount > 0);

  const previewBalance = (() => {
    if (!hasValidAmount) return availableBalance;
    if (mode === 'set') return Number(parsedAmount.toFixed(2));
    if (mode === 'add') return Number((availableBalance + parsedAmount).toFixed(2));
    return Number((availableBalance - parsedAmount).toFixed(2));
  })();

  const handleModeChange = (nextMode: BalanceUpdateMode) => {
    setMode(nextMode);
    setError(null);
    if (nextMode === 'set') {
      setAmountInput(String(availableBalance));
    } else {
      setAmountInput('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasValidAmount) {
      setError(
        mode === 'set'
          ? 'Enter a valid non-negative balance amount.'
          : 'Enter a positive amount to adjust funds.'
      );
      return;
    }

    setError(null);
    setIsSaving(true);
    try {
      await updateAvailableBalance(mode, parsedAmount, note.trim() || undefined);
      closeBalanceModal();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update balance');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px] motion-reduce:transition-none"
      onClick={closeBalanceModal}
      role="presentation"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="balance-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-[var(--lf-border)] bg-[var(--lf-surface)] p-6 text-[var(--lf-text)] shadow-2xl motion-reduce:transition-none"
      >
        <header className="flex items-start justify-between gap-4 border-b border-[var(--lf-border)] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600/10 text-[var(--lf-accent)]">
              <Wallet className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="balance-modal-title"
                className="text-base font-bold tracking-tight text-[var(--lf-text)]"
              >
                Manage Available Balance
              </h2>
              <p className="text-xs text-[var(--lf-muted)]">
                Current: {formatCurrency(availableBalance, settings.currency)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeBalanceModal}
            aria-label="Close balance modal"
            className="rounded-lg p-2 text-[var(--lf-muted)] transition hover:bg-neutral-100 hover:text-[var(--lf-text)] dark:hover:bg-neutral-800 motion-reduce:transition-none"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
          {/* Segmented Mode Selector */}
          <div
            role="tablist"
            aria-label="Balance update mode"
            className="grid grid-cols-3 gap-2 rounded-xl border border-[var(--lf-border)] bg-[var(--lf-bg)] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'set'}
              onClick={() => handleModeChange('set')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition motion-reduce:transition-none ${
                mode === 'set'
                  ? 'bg-[var(--lf-surface)] text-[var(--lf-text)] shadow-sm'
                  : 'text-[var(--lf-muted)] hover:text-[var(--lf-text)]'
              }`}
            >
              <PencilLine className="h-3.5 w-3.5" />
              Set Exact
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'add'}
              onClick={() => handleModeChange('add')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition motion-reduce:transition-none ${
                mode === 'add'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-[var(--lf-muted)] hover:text-[var(--lf-text)]'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              Add Funds
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'subtract'}
              onClick={() => handleModeChange('subtract')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition motion-reduce:transition-none ${
                mode === 'subtract'
                  ? 'bg-red-600 text-white shadow-sm'
                  : 'text-[var(--lf-muted)] hover:text-[var(--lf-text)]'
              }`}
            >
              <Minus className="h-3.5 w-3.5" />
              Subtract
            </button>
          </div>

          {/* Amount Input */}
          <div>
            <label
              htmlFor="balance-amount-input"
              className="block text-xs font-semibold text-[var(--lf-muted)]"
            >
              {mode === 'set'
                ? 'Exact Wallet / Bank Balance'
                : mode === 'add'
                  ? 'Amount to Add'
                  : 'Amount to Subtract'}
            </label>
            <div className="relative mt-2">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm font-semibold text-[var(--lf-muted)]">
                {currencySymbol}
              </span>
              <input
                id="balance-amount-input"
                type="number"
                step="0.01"
                min="0"
                autoFocus
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={mode === 'set' ? '12500' : '2000'}
                className="w-full rounded-xl border border-[var(--lf-border)] bg-[var(--lf-bg)] py-2.5 pl-9 pr-4 font-mono text-base font-bold text-[var(--lf-text)] outline-none transition focus:border-red-600 motion-reduce:transition-none"
              />
            </div>

            {mode === 'add' && (
              <div className="mt-2 flex flex-wrap gap-2">
                {QUICK_ADD_AMOUNTS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmountInput(String(preset))}
                    className="rounded-lg border border-[var(--lf-border)] bg-[var(--lf-bg)] px-2.5 py-1 font-mono text-[11px] font-semibold text-[var(--lf-text)] transition hover:border-emerald-600/50 motion-reduce:transition-none"
                  >
                    + {currencySymbol}
                    {preset.toLocaleString('en-IN')}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Optional Note */}
          <div>
            <label
              htmlFor="balance-note-input"
              className="block text-xs font-semibold text-[var(--lf-muted)]"
            >
              Note (optional)
            </label>
            <input
              id="balance-note-input"
              type="text"
              maxLength={140}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                mode === 'add'
                  ? 'e.g., Pocket money, salary top-up'
                  : mode === 'subtract'
                    ? 'e.g., Cash withdrawal'
                    : 'e.g., Bank balance sync'
              }
              className="mt-2 w-full rounded-xl border border-[var(--lf-border)] bg-[var(--lf-bg)] px-3.5 py-2 text-xs text-[var(--lf-text)] placeholder:text-[var(--lf-muted)] outline-none transition focus:border-red-600 motion-reduce:transition-none"
            />
          </div>

          {/* Live Preview Strip */}
          <div className="flex items-center justify-between rounded-xl border border-[var(--lf-border)] bg-[var(--lf-bg)] px-4 py-3 text-xs">
            <span className="text-[var(--lf-muted)]">Updated balance preview</span>
            <span
              className={`font-mono text-sm font-bold tabular-nums ${
                previewBalance >= 0
                  ? 'text-[var(--lf-text)]'
                  : 'text-red-600 dark:text-red-500'
              }`}
            >
              {formatCurrency(previewBalance, settings.currency)}
            </span>
          </div>

          {error && (
            <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={closeBalanceModal}
              disabled={isSaving}
              className="rounded-lg border border-[var(--lf-border)] px-4 py-2 text-xs font-semibold text-[var(--lf-text)] transition hover:bg-neutral-100 dark:hover:bg-neutral-800 motion-reduce:transition-none"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-50 motion-reduce:transition-none"
            >
              {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Balance
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
