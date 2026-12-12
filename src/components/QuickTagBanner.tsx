import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Sparkles, Tag, X } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import type { Category } from '../types';
import { formatCurrency } from '../utils/formatters';

const QUICK_TAG_CHIPS: Category[] = [
  'Food',
  'Transport',
  'Groceries',
  'Shopping',
  'Transfer',
  'Bills',
];

function formatRelativeTime(isoString?: string): string {
  if (!isoString) return 'just now';
  const ts = new Date(isoString).getTime();
  if (!Number.isFinite(ts)) return 'just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

export function QuickTagBanner() {
  const { transactions, settings, resolveTransactionTag } = useFinance();

  const pending = useMemo(
    () => transactions.filter((tx) => tx.needs_review === 1),
    [transactions]
  );

  const current = pending[0] ?? null;
  const [customText, setCustomText] = useState('');
  const [rememberMerchant, setRememberMerchant] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    setCustomText('');
    setRememberMerchant(true);
    setIsSubmitting(false);
  }, [current?.id]);

  if (!current) return null;

  const recipient = current.merchant || current.note || 'Recipient';
  const timeAgo = formatRelativeTime(current.createdAt);

  const handleChipClick = async (category: Category) => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      await resolveTransactionTag(current.id, {
        category,
        note: customText.trim() || undefined,
        rememberMerchant,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCustomSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customText.trim();
    if (!trimmed || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await resolveTransactionTag(current.id, {
        note: trimmed,
        rememberMerchant,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDismiss = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      await resolveTransactionTag(current.id, { dismiss: true });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section
      aria-label="Quick-tag pending transactions"
      className="rounded-xl border border-[var(--lf-border)] bg-[var(--lf-surface)] p-4 shadow-sm motion-reduce:transition-none"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-600/10 text-[var(--lf-accent)]">
            <Tag className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--lf-muted)]">
                Quick-Tag Transaction
              </h2>
              {pending.length > 1 && (
                <span className="rounded-full bg-red-600/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--lf-accent)]">
                  1 of {pending.length} to review
                </span>
              )}
            </div>
            <p className="mt-1 text-sm font-semibold text-[var(--lf-text)]">
              <span className="font-mono tabular-nums">
                {formatCurrency(current.amount, settings.currency)}
              </span>{' '}
              {current.type === 'income' ? 'received from' : 'paid to'}{' '}
              <span className="text-[var(--lf-accent)]">{recipient}</span>
              <span className="mx-1.5 text-[var(--lf-muted)]">•</span>
              <span className="text-xs font-normal text-[var(--lf-muted)]">
                {timeAgo}
              </span>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleDismiss()}
          disabled={isSubmitting}
          aria-label="Dismiss quick-tag prompt"
          title="Dismiss"
          className="rounded-lg p-1.5 text-[var(--lf-muted)] transition hover:bg-neutral-100 hover:text-[var(--lf-text)] disabled:opacity-50 dark:hover:bg-neutral-800 motion-reduce:transition-none"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* One-tap category chips */}
      <div className="mt-3 flex flex-wrap gap-2">
        {QUICK_TAG_CHIPS.map((chip) => (
          <button
            key={chip}
            type="button"
            disabled={isSubmitting}
            onClick={() => void handleChipClick(chip)}
            className="rounded-lg border border-[var(--lf-border)] bg-[var(--lf-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--lf-text)] transition hover:border-red-600/50 hover:text-[var(--lf-accent)] disabled:opacity-50 motion-reduce:transition-none"
          >
            {chip}
          </button>
        ))}
      </div>

      {/* Inline free-text note input + Save */}
      <form
        onSubmit={(e) => void handleCustomSave(e)}
        className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center"
      >
        <div className="relative flex-1">
          <Sparkles className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--lf-muted)]" />
          <input
            type="text"
            value={customText}
            disabled={isSubmitting}
            maxLength={100}
            onChange={(e) => setCustomText(e.target.value)}
            placeholder="Or type what this was for... (e.g., auto to college)"
            aria-label="Describe what this transaction was for"
            className="w-full rounded-lg border border-[var(--lf-border)] bg-[var(--lf-bg)] py-2 pl-8 pr-3 text-xs text-[var(--lf-text)] placeholder:text-[var(--lf-muted)] outline-none transition focus:border-red-600 disabled:opacity-60 motion-reduce:transition-none"
          />
        </div>
        <button
          type="submit"
          disabled={!customText.trim() || isSubmitting}
          className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3.5 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-40 motion-reduce:transition-none"
        >
          {isSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Save
        </button>
      </form>

      {/* Merchant rule memory toggle */}
      <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--lf-muted)] select-none">
        <input
          type="checkbox"
          checked={rememberMerchant}
          disabled={isSubmitting}
          onChange={(e) => setRememberMerchant(e.target.checked)}
          className="h-3.5 w-3.5 rounded border-[var(--lf-border)] accent-red-600"
        />
        <span>
          Always categorize{' '}
          <strong className="font-semibold text-[var(--lf-text)]">
            {recipient}
          </strong>{' '}
          like this
        </span>
      </label>
    </section>
  );
}
