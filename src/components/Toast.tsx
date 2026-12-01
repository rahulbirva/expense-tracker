import { RotateCcw, X } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';

export function Toast() {
  const { toast, dismissToast } = useFinance();

  if (!toast) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 right-4 z-50 flex items-center gap-3 rounded-xl border border-neutral-800 bg-neutral-950 px-4 py-3 text-xs font-medium text-white shadow-xl dark:border-neutral-700 dark:bg-neutral-900 sm:bottom-5 sm:right-5"
    >
      <span>{toast.message}</span>

      {toast.actionLabel && toast.onAction && (
        <button
          type="button"
          onClick={toast.onAction}
          className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-red-500"
        >
          <RotateCcw className="h-3 w-3" />
          {toast.actionLabel}
        </button>
      )}

      <button
        type="button"
        onClick={dismissToast}
        aria-label="Dismiss notification"
        className="rounded-md p-0.5 text-slate-400 transition hover:text-white"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

