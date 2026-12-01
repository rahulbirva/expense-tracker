import { CURRENCY_CONFIG, type CurrencyCode, type Transaction } from '../types';

export function formatCurrency(
  amount: number,
  currency: CurrencyCode,
  options?: { compact?: boolean; showSign?: boolean }
): string {
  const { locale } = CURRENCY_CONFIG[currency];
  const absAmount = Math.abs(amount);

  const formatter = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    notation: options?.compact ? 'compact' : 'standard',
    maximumFractionDigits: options?.compact ? 1 : currency === 'INR' ? 0 : 2,
    minimumFractionDigits: 0,
  });

  const formatted = formatter.format(absAmount);

  if (amount < 0) return `-${formatted}`;
  if (options?.showSign && amount > 0) return `+${formatted}`;
  return formatted;
}

export function getTodayISO(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getMonthKey(dateStr: string): string {
  return dateStr.slice(0, 7); // YYYY-MM
}

export function formatDisplayDate(dateStr: string): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  if (!year || !month || !day) return dateStr;
  const date = new Date(year, month - 1, day);
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatMonthShort(year: number, monthIndex: number): string {
  return new Date(year, monthIndex, 1).toLocaleDateString('en-US', {
    month: 'short',
    year: '2-digit',
  });
}

function escapeCSV(value: string | number): string {
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportTransactionsToCSV(
  transactions: Transaction[],
  currency: CurrencyCode
): void {
  const headers = [
    'Date',
    'Type',
    'Category',
    `Amount (${currency})`,
    'Payment Method',
    'Note',
  ];

  const rows = transactions.map((tx) => [
    escapeCSV(tx.date),
    escapeCSV(tx.type === 'income' ? 'Income' : 'Expense'),
    escapeCSV(tx.category),
    escapeCSV(tx.type === 'expense' ? -tx.amount : tx.amount),
    escapeCSV(tx.paymentMethod),
    escapeCSV(tx.note),
  ]);

  const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `ledgerflow-transactions-${getTodayISO()}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

