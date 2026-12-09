import { useMemo, useState } from 'react';
import {
  ArrowDownUp,
  Download,
  Pencil,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { UpiImportModal } from './UpiImportModal';
import {
  ALL_CATEGORIES,
  CATEGORY_COLORS,
  type Category,
  type TransactionType,
} from '../types';
import {
  exportTransactionsToCSV,
  formatCurrency,
  formatDisplayDate,
} from '../utils/formatters';

type SortOption = 'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc';

export function TransactionList() {
  const {
    transactions,
    settings,
    isSyncing,
    refreshTransactions,
    openEditModal,
    openAddModal,
    deleteTransaction,
  } = useFinance();

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | Category>('all');
  const [sortBy, setSortBy] = useState<SortOption>('date-desc');
  const [isImportOpen, setIsImportOpen] = useState(false);

  const hasActiveFilters =
    searchQuery.trim() !== '' || typeFilter !== 'all' || categoryFilter !== 'all';

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return transactions
      .filter((tx) => {
        if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
        if (categoryFilter !== 'all' && tx.category !== categoryFilter) return false;
        if (q) {
          const matchesNote = tx.note.toLowerCase().includes(q);
          const matchesCat = tx.category.toLowerCase().includes(q);
          const matchesMethod = tx.paymentMethod.toLowerCase().includes(q);
          if (!matchesNote && !matchesCat && !matchesMethod) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (sortBy) {
          case 'date-desc':
            return b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt);
          case 'date-asc':
            return a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt);
          case 'amount-desc':
            return b.amount - a.amount;
          case 'amount-asc':
            return a.amount - b.amount;
        }
      });
  }, [transactions, searchQuery, typeFilter, categoryFilter, sortBy]);

  const resetFilters = () => {
    setSearchQuery('');
    setTypeFilter('all');
    setCategoryFilter('all');
  };

  return (
    <section
      aria-label="Transaction History"
      className="flex flex-col rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#111111]"
    >
      {/* Header Row */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            Transaction History
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            Showing{' '}
            <span className="font-mono font-semibold tabular-nums text-slate-700 dark:text-zinc-300">
              {filteredTransactions.length}
            </span>{' '}
            of{' '}
            <span className="font-mono tabular-nums">{transactions.length}</span>{' '}
            records
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void refreshTransactions()}
            disabled={isSyncing}
            aria-label="Refresh transactions"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin motion-reduce:animate-none' : ''}`}
            />
            Refresh
          </button>

          <button
            type="button"
            onClick={() => setIsImportOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <Upload className="h-3.5 w-3.5" />
            Import UPI CSV
          </button>

          <button
            type="button"
            onClick={() =>
              exportTransactionsToCSV(filteredTransactions, settings.currency)
            }
            disabled={filteredTransactions.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="mb-4 grid grid-cols-1 gap-2.5 sm:grid-cols-12">
        {/* Search */}
        <div className="relative sm:col-span-5">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-zinc-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search note, category, method..."
            aria-label="Search transactions"
            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pl-8.5 pr-8 text-xs text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/15 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-600 dark:focus:bg-zinc-900"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-300"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Type Filter */}
        <div className="sm:col-span-2">
          <select
            aria-label="Filter by transaction type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | TransactionType)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-2 text-xs font-medium text-slate-700 outline-none transition focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200"
          >
            <option value="all">All Types</option>
            <option value="expense">Expenses</option>
            <option value="income">Income</option>
          </select>
        </div>

        {/* Category Filter */}
        <div className="sm:col-span-2">
          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | Category)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-2 text-xs font-medium text-slate-700 outline-none transition focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200"
          >
            <option value="all">All Categories</option>
            {ALL_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        {/* Sort */}
        <div className="relative sm:col-span-3">
          <ArrowDownUp className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-zinc-500" />
          <select
            aria-label="Sort transactions"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pl-8 pr-2.5 text-xs font-medium text-slate-700 outline-none transition focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200"
          >
            <option value="date-desc">Date (Newest)</option>
            <option value="date-asc">Date (Oldest)</option>
            <option value="amount-desc">Amount (High–Low)</option>
            <option value="amount-asc">Amount (Low–High)</option>
          </select>
        </div>
      </div>

      {/* Empty State */}
      {filteredTransactions.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 px-4 py-12 text-center dark:border-zinc-800">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-400 dark:bg-zinc-800 dark:text-zinc-500">
            <ReceiptText className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold text-slate-800 dark:text-zinc-200">
            {hasActiveFilters
              ? 'No matching transactions found'
              : 'No transactions yet'}
          </p>
          <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-zinc-400">
            {hasActiveFilters
              ? 'Try clearing or adjusting your search query and filters.'
              : 'Add your first income or expense to start tracking your finances.'}
          </p>
          <div className="mt-4">
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="rounded-xl border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                Clear Filters
              </button>
            ) : (
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Transaction
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:border-zinc-800 dark:text-zinc-500">
                  <th className="pb-2.5 pr-3">Date</th>
                  <th className="pb-2.5 pr-3">Category &amp; Note</th>
                  <th className="pb-2.5 pr-3">Method</th>
                  <th className="pb-2.5 pr-3 text-right">Amount</th>
                  <th className="pb-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                {filteredTransactions.map((tx) => (
                  <tr
                    key={tx.id}
                    className="group transition hover:bg-slate-50/80 dark:hover:bg-zinc-800/40"
                  >
                    <td className="whitespace-nowrap py-3 pr-3 font-mono text-[11px] tabular-nums text-slate-500 dark:text-zinc-400">
                      {formatDisplayDate(tx.date)}
                    </td>
                    <td className="py-3 pr-3">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: CATEGORY_COLORS[tx.category] }}
                        />
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-zinc-100">
                            {tx.category}
                          </p>
                          {tx.note && (
                            <p className="max-w-[260px] truncate text-[11px] text-slate-500 dark:text-zinc-400">
                              {tx.note}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap py-3 pr-3">
                      <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                        {tx.paymentMethod}
                      </span>
                    </td>
                    <td
                      className={`whitespace-nowrap py-3 pr-3 text-right font-mono text-sm font-semibold tabular-nums ${
                        tx.type === 'income'
                          ? 'text-neutral-950 dark:text-white'
                          : 'text-red-600 dark:text-red-500'
                      }`}
                    >
                      {formatCurrency(
                        tx.type === 'expense' ? -tx.amount : tx.amount,
                        settings.currency,
                        { showSign: true }
                      )}
                    </td>
                    <td className="whitespace-nowrap py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(tx)}
                          aria-label={`Edit ${tx.category} transaction`}
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-indigo-500/15 dark:hover:text-indigo-400"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteTransaction(tx.id)}
                          aria-label={`Delete ${tx.category} transaction`}
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Cards */}
          <div className="space-y-2.5 sm:hidden">
            {filteredTransactions.map((tx) => (
              <div
                key={tx.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/50 p-3 dark:border-zinc-800 dark:bg-zinc-950/60"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: CATEGORY_COLORS[tx.category] }}
                    />
                    <span className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                      {tx.category}
                    </span>
                    <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-zinc-800 dark:text-zinc-400">
                      {tx.paymentMethod}
                    </span>
                  </div>
                  {tx.note && (
                    <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-zinc-400">
                      {tx.note}
                    </p>
                  )}
                  <p className="mt-1 font-mono text-[10px] tabular-nums text-slate-400 dark:text-zinc-500">
                    {formatDisplayDate(tx.date)}
                  </p>
                </div>

                <div className="flex flex-col items-end gap-1.5">
                  <span
                    className={`font-mono text-sm font-bold tabular-nums ${
                      tx.type === 'income'
                        ? 'text-neutral-950 dark:text-white'
                        : 'text-red-600 dark:text-red-500'
                    }`}
                  >
                    {formatCurrency(
                      tx.type === 'expense' ? -tx.amount : tx.amount,
                      settings.currency,
                      { showSign: true }
                    )}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(tx)}
                      aria-label={`Edit ${tx.category} transaction`}
                      className="rounded-md p-1 text-slate-400 hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-zinc-800"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteTransaction(tx.id)}
                      aria-label={`Delete ${tx.category} transaction`}
                      className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-zinc-800"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <UpiImportModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
      />
    </section>
  );
}

