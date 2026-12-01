import { useMemo, useState } from 'react';
import { Check, Pencil, X } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { EXPENSE_CATEGORIES, type Category } from '../types';
import { formatCurrency, getMonthKey } from '../utils/formatters';

export function BudgetProgress() {
  const { transactions, budgets, settings, updateBudget } = useFinance();
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [draftValue, setDraftValue] = useState('');

  const currentMonthSpending = useMemo(() => {
    const now = new Date();
    const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const map: Partial<Record<Category, number>> = {};

    for (const tx of transactions) {
      if (tx.type !== 'expense') continue;
      if (getMonthKey(tx.date) !== currentMonthKey) continue;
      map[tx.category] = (map[tx.category] ?? 0) + tx.amount;
    }
    return map;
  }, [transactions]);

  const summary = useMemo(() => {
    let totalBudget = 0;
    let totalSpent = 0;
    for (const cat of EXPENSE_CATEGORIES) {
      totalBudget += budgets[cat] ?? 0;
      totalSpent += currentMonthSpending[cat] ?? 0;
    }
    return { totalBudget, totalSpent };
  }, [budgets, currentMonthSpending]);

  const startEditing = (cat: Category) => {
    setEditingCategory(cat);
    setDraftValue(String(budgets[cat] ?? 0));
  };

  const commitEdit = (cat: Category) => {
    const parsed = Number(draftValue);
    if (!Number.isNaN(parsed) && parsed >= 0) {
      updateBudget(cat, parsed);
    }
    setEditingCategory(null);
  };

  return (
    <section
      aria-label="Monthly Budget Tracker"
      className="flex flex-col rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#111111]"
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            Monthly Budgets
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
            Click edit on any category to adjust its cap
          </p>
        </div>

        <div className="text-right font-mono text-xs tabular-nums">
          <p className="font-semibold text-slate-900 dark:text-zinc-100">
            {formatCurrency(summary.totalSpent, settings.currency)}
          </p>
          <p className="text-slate-400 dark:text-zinc-500">
            of {formatCurrency(summary.totalBudget, settings.currency)}
          </p>
        </div>
      </div>

      <div className="space-y-4">
        {EXPENSE_CATEGORIES.map((category) => {
          const spent = currentMonthSpending[category] ?? 0;
          const limit = budgets[category] ?? 0;
          const rawPct = limit > 0 ? (spent / limit) * 100 : spent > 0 ? 100 : 0;
          const clampedPct = Math.min(rawPct, 100);

          let barColor = 'bg-neutral-900 dark:bg-white';
          let badgeClass =
            'bg-neutral-100 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200';

          if (rawPct > 95) {
            barColor = 'bg-red-600 dark:bg-red-500';
            badgeClass =
              'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-400';
          } else if (rawPct >= 75) {
            barColor = 'bg-red-400 dark:bg-red-400';
            badgeClass =
              'bg-red-50/70 text-red-600 dark:bg-red-500/10 dark:text-red-300';
          }

          const isEditing = editingCategory === category;

          return (
            <div key={category} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-800 dark:text-zinc-200">
                    {category}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${badgeClass}`}
                  >
                    {rawPct.toFixed(0)}%
                  </span>
                </div>

                {isEditing ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min="0"
                      step="100"
                      autoFocus
                      value={draftValue}
                      onChange={(e) => setDraftValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitEdit(category);
                        if (e.key === 'Escape') setEditingCategory(null);
                      }}
                      aria-label={`Monthly budget cap for ${category}`}
                      className="w-24 rounded-md border border-indigo-400 bg-white px-2 py-0.5 font-mono text-xs tabular-nums text-slate-900 outline-none ring-2 ring-indigo-500/20 dark:bg-zinc-950 dark:text-zinc-100"
                    />
                    <button
                      type="button"
                      onClick={() => commitEdit(category)}
                      aria-label={`Save ${category} budget`}
                      className="rounded-md p-1 text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-500/10"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingCategory(null)}
                      aria-label={`Cancel editing ${category} budget`}
                      className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 font-mono tabular-nums">
                    <span className="font-semibold text-slate-900 dark:text-zinc-100">
                      {formatCurrency(spent, settings.currency)}
                    </span>
                    <span className="text-slate-400 dark:text-zinc-500">
                      / {formatCurrency(limit, settings.currency)}
                    </span>
                    <button
                      type="button"
                      onClick={() => startEditing(category)}
                      aria-label={`Edit ${category} monthly budget`}
                      className="ml-0.5 rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-zinc-800 dark:hover:text-indigo-400"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-zinc-800">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                  style={{ width: `${clampedPct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Legend */}
      <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-neutral-100 pt-3 text-[11px] text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-neutral-900 dark:bg-white" />
          &lt; 75% On track
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-red-400" />
          75–95% Near limit
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-red-600 dark:bg-red-500" />
          &gt; 95% Over / Critical
        </span>
      </div>
    </section>
  );
}

