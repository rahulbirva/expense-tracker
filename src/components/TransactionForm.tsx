import React, { useEffect, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, X } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import {
  ALL_CATEGORIES,
  CURRENCY_CONFIG,
  PAYMENT_METHODS,
  type Category,
  type PaymentMethod,
  type TransactionType,
} from '../types';
import { getTodayISO } from '../utils/formatters';

interface FormErrors {
  amount?: string;
  category?: string;
  date?: string;
}

export function TransactionForm() {
  const {
    isTransactionModalOpen,
    editingTransaction,
    closeTransactionModal,
    addTransaction,
    updateTransaction,
    settings,
  } = useFinance();

  const [type, setType] = useState<TransactionType>('expense');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<Category>('Food');
  const [date, setDate] = useState(getTodayISO());
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});

  const amountInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isTransactionModalOpen) return;

    if (editingTransaction) {
      setType(editingTransaction.type);
      setAmount(String(editingTransaction.amount));
      setCategory(editingTransaction.category);
      setDate(editingTransaction.date);
      setPaymentMethod(editingTransaction.paymentMethod);
      setNote(editingTransaction.note);
    } else {
      setType('expense');
      setAmount('');
      setCategory('Food');
      setDate(getTodayISO());
      setPaymentMethod('UPI');
      setNote('');
    }
    setErrors({});

    const timer = window.setTimeout(() => {
      amountInputRef.current?.focus();
    }, 50);
    return () => window.clearTimeout(timer);
  }, [isTransactionModalOpen, editingTransaction]);

  if (!isTransactionModalOpen) return null;

  const currencySymbol = CURRENCY_CONFIG[settings.currency].symbol;

  const handleTypeChange = (nextType: TransactionType) => {
    setType(nextType);
    if (!editingTransaction) {
      if (nextType === 'income' && !['Salary', 'Freelance', 'Other'].includes(category)) {
        setCategory('Salary');
      } else if (nextType === 'expense' && ['Salary', 'Freelance'].includes(category)) {
        setCategory('Food');
      }
    }
  };

  const validate = (): boolean => {
    const nextErrors: FormErrors = {};
    const parsedAmount = Number(amount);

    if (!amount.trim() || Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      nextErrors.amount = 'Enter a valid amount greater than zero.';
    }
    if (!category) {
      nextErrors.category = 'Please select a category.';
    }
    if (!date) {
      nextErrors.date = 'Please select a valid date.';
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    const payload = {
      type,
      amount: Number(Number(amount).toFixed(2)),
      category,
      date,
      paymentMethod,
      note: note.trim(),
    };

    if (editingTransaction) {
      updateTransaction(editingTransaction.id, payload);
    } else {
      addTransaction(payload);
    }
    closeTransactionModal();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={closeTransactionModal}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="tx-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 sm:rounded-2xl"
      >
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2
              id="tx-modal-title"
              className="text-lg font-bold tracking-tight text-slate-900 dark:text-zinc-50"
            >
              {editingTransaction ? 'Edit Transaction' : 'New Transaction'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Press <kbd className="rounded border border-slate-200 bg-slate-100 px-1 py-0.5 font-mono text-[10px] dark:border-zinc-700 dark:bg-zinc-800">Esc</kbd> to cancel
            </p>
          </div>
          <button
            type="button"
            onClick={closeTransactionModal}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {/* Type Switcher */}
          <div
            role="radiogroup"
            aria-label="Transaction type"
            className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-zinc-800 dark:bg-zinc-950"
          >
            <button
              type="button"
              role="radio"
              aria-checked={type === 'expense'}
              onClick={() => handleTypeChange('expense')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition ${
                type === 'expense'
                  ? 'bg-red-600 text-white shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white'
              }`}
            >
              <ArrowDownRight className="h-4 w-4" />
              Expense
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={type === 'income'}
              onClick={() => handleTypeChange('income')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition ${
                type === 'income'
                  ? 'bg-neutral-950 text-white shadow-xs dark:bg-white dark:text-neutral-950'
                  : 'text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white'
              }`}
            >
              <ArrowUpRight className="h-4 w-4" />
              Income
            </button>
          </div>

          {/* Amount */}
          <div>
            <label
              htmlFor="tx-amount"
              className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-zinc-300"
            >
              Amount ({settings.currency}) <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-lg font-semibold text-slate-400 dark:text-zinc-500">
                {currencySymbol}
              </span>
              <input
                ref={amountInputRef}
                id="tx-amount"
                type="number"
                inputMode="decimal"
                step="any"
                min="0.01"
                placeholder="0.00"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  if (errors.amount) setErrors((prev) => ({ ...prev, amount: undefined }));
                }}
                aria-invalid={Boolean(errors.amount)}
                className={`w-full rounded-xl border bg-white py-2.5 pl-9 pr-4 font-mono text-xl font-bold tabular-nums text-slate-900 outline-none transition dark:bg-zinc-950 dark:text-zinc-50 ${
                  errors.amount
                    ? 'border-rose-500 ring-2 ring-rose-500/20'
                    : 'border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:focus:border-indigo-400'
                }`}
              />
            </div>
            {errors.amount && (
              <p className="mt-1 text-xs font-medium text-rose-500">{errors.amount}</p>
            )}
          </div>

          {/* Category & Date */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="tx-category"
                className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-zinc-300"
              >
                Category <span className="text-rose-500">*</span>
              </label>
              <select
                id="tx-category"
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value as Category);
                  if (errors.category) setErrors((prev) => ({ ...prev, category: undefined }));
                }}
                aria-invalid={Boolean(errors.category)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
              >
                {ALL_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              {errors.category && (
                <p className="mt-1 text-xs font-medium text-rose-500">
                  {errors.category}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="tx-date"
                className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-zinc-300"
              >
                Date <span className="text-rose-500">*</span>
              </label>
              <input
                id="tx-date"
                type="date"
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  if (errors.date) setErrors((prev) => ({ ...prev, date: undefined }));
                }}
                aria-invalid={Boolean(errors.date)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
              />
              {errors.date && (
                <p className="mt-1 text-xs font-medium text-rose-500">{errors.date}</p>
              )}
            </div>
          </div>

          {/* Payment Method */}
          <div>
            <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-zinc-300">
              Payment Method
            </span>
            <div className="grid grid-cols-3 gap-2">
              {PAYMENT_METHODS.map((method) => (
                <button
                  key={method}
                  type="button"
                  onClick={() => setPaymentMethod(method)}
                  className={`rounded-xl border py-2 text-xs font-semibold transition ${
                    paymentMethod === method
                      ? 'border-red-600 bg-red-50 text-red-700 dark:border-red-500 dark:bg-red-500/15 dark:text-red-300'
                      : 'border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-800'
                  }`}
                >
                  {method}
                </button>
              ))}
            </div>
          </div>

          {/* Optional Note */}
          <div>
            <label
              htmlFor="tx-note"
              className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-zinc-300"
            >
              Note <span className="font-normal text-slate-400">(Optional)</span>
            </label>
            <input
              id="tx-note"
              type="text"
              maxLength={120}
              placeholder="e.g., Dinner with friends, Monthly rent..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-600"
            />
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={closeTransactionModal}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 focus:ring-2 focus:ring-red-600/30 focus:outline-none dark:bg-red-600 dark:hover:bg-red-500"
            >
              {editingTransaction ? 'Save Changes' : 'Add Transaction'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

