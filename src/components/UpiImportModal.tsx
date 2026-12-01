import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckSquare,
  Download,
  FileSpreadsheet,
  Square,
  Upload,
  X,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { ALL_CATEGORIES, type Category } from '../types';
import { formatCurrency, formatDisplayDate } from '../utils/formatters';
import {
  downloadSampleUpiCsv,
  parseUpiBankCsv,
  type ParsedImportRow,
} from '../utils/upiStatementParser';

interface UpiImportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function UpiImportModal({ isOpen, onClose }: UpiImportModalProps) {
  const { transactions, settings, addTransactionsBulk } = useFinance();
  const [rows, setRows] = useState<ParsedImportRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [detectedFormat, setDetectedFormat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  const handleClose = () => {
    setRows([]);
    setFileName('');
    setDetectedFormat('');
    setError(null);
    setIsDragging(false);
    onClose();
  };

  const handleFile = async (file: File) => {
    setError(null);
    if (!file.name.toLowerCase().endsWith('.csv') && !file.type.includes('csv') && !file.type.includes('text')) {
      setError('Please upload a .csv file exported from your bank or UPI app.');
      return;
    }

    try {
      const text = await file.text();
      const parsed = parseUpiBankCsv(text, transactions);
      if (parsed.rows.length === 0) {
        setError('No valid debit or credit transactions found in this CSV.');
        return;
      }
      setRows(parsed.rows);
      setFileName(file.name);
      setDetectedFormat(parsed.detectedFormat);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse CSV file.');
    }
  };

  const onFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void handleFile(file);
    e.target.value = '';
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  const toggleRow = (tempId: string) => {
    setRows((prev) =>
      prev.map((r) => (r.tempId === tempId ? { ...r, selected: !r.selected } : r))
    );
  };

  const updateRowCategory = (tempId: string, category: Category) => {
    setRows((prev) =>
      prev.map((r) =>
        r.tempId === tempId
          ? { ...r, transaction: { ...r.transaction, category } }
          : r
      )
    );
  };

  const toggleSelectAll = () => {
    const allSelected = rows.every((r) => r.selected);
    setRows((prev) => prev.map((r) => ({ ...r, selected: !allSelected })));
  };

  const summary = useMemo(() => {
    let selectedCount = 0;
    let duplicateCount = 0;
    let totalIn = 0;
    let totalOut = 0;

    for (const r of rows) {
      if (r.isDuplicate) duplicateCount++;
      if (r.selected) {
        selectedCount++;
        if (r.transaction.type === 'income') totalIn += r.transaction.amount;
        else totalOut += r.transaction.amount;
      }
    }
    return { selectedCount, duplicateCount, totalIn, totalOut };
  }, [rows]);

  const handleImport = () => {
    const toImport = rows
      .filter((r) => r.selected)
      .map((r) => r.transaction);
    if (toImport.length === 0) return;
    addTransactionsBulk(toImport);
    handleClose();
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={handleClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="upi-import-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-t-2xl border border-slate-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 sm:rounded-xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-zinc-800">
          <div>
            <h2
              id="upi-import-title"
              className="text-base font-semibold tracking-tight text-slate-900 dark:text-zinc-50"
            >
              Import UPI / Bank Statement
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Supports HDFC, SBI, ICICI, Axis, Kotak, Paytm &amp; Tally CSV exports
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close importer"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {rows.length === 0 ? (
            <div className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={onDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-12 text-center transition ${
                  isDragging
                    ? 'border-red-600 bg-red-50/50 dark:border-red-500 dark:bg-red-500/10'
                    : 'border-neutral-200 bg-neutral-50/50 hover:border-neutral-300 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-950/60 dark:hover:border-neutral-700'
                }`}
              >
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
                  <Upload className="h-5 w-5" />
                </div>
                <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  Drop your bank or UPI CSV statement here
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
                  or click to browse files · processed 100% locally in your browser
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={onFileInputChange}
                  className="hidden"
                />
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950/60">
                <div className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-zinc-400">
                  <FileSpreadsheet className="h-4 w-4 shrink-0 text-slate-400" />
                  <span>Want to test how UPI auto-categorization works?</span>
                </div>
                <button
                  type="button"
                  onClick={downloadSampleUpiCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Sample UPI CSV
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Summary Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs dark:border-zinc-800 dark:bg-zinc-950">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-zinc-100">
                    {fileName}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                    {detectedFormat} · {rows.length} parsed
                    {summary.duplicateCount > 0 &&
                      ` · ${summary.duplicateCount} duplicate${summary.duplicateCount > 1 ? 's' : ''} unchecked`}
                  </p>
                </div>

                <div className="flex items-center gap-4 font-mono tabular-nums">
                  {summary.totalIn > 0 && (
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      +{formatCurrency(summary.totalIn, settings.currency)}
                    </span>
                  )}
                  {summary.totalOut > 0 && (
                    <span className="font-semibold text-rose-600 dark:text-rose-400">
                      -{formatCurrency(summary.totalOut, settings.currency)}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setRows([]);
                      setFileName('');
                      setError(null);
                    }}
                    className="font-sans text-[11px] font-medium text-slate-500 underline hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                  >
                    Change file
                  </button>
                </div>
              </div>

              {/* Preview Table */}
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-zinc-800">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
                      <th className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={toggleSelectAll}
                          aria-label="Toggle select all rows"
                          className="text-slate-600 hover:text-slate-900 dark:text-zinc-300"
                        >
                          {rows.every((r) => r.selected) ? (
                            <CheckSquare className="h-4 w-4" />
                          ) : (
                            <Square className="h-4 w-4" />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-2.5">Date</th>
                      <th className="px-3 py-2.5">Merchant / Note</th>
                      <th className="px-3 py-2.5">Category</th>
                      <th className="px-3 py-2.5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                    {rows.map((row) => (
                      <tr
                        key={row.tempId}
                        className={`transition ${
                          row.selected
                            ? 'bg-white dark:bg-zinc-900'
                            : 'bg-slate-50/50 opacity-60 dark:bg-zinc-950/40'
                        }`}
                      >
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => toggleRow(row.tempId)}
                            aria-label={`Select ${row.transaction.note}`}
                            className="text-slate-600 hover:text-slate-900 dark:text-zinc-300"
                          >
                            {row.selected ? (
                              <CheckSquare className="h-4 w-4 text-zinc-900 dark:text-zinc-100" />
                            ) : (
                              <Square className="h-4 w-4" />
                            )}
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-zinc-400">
                          {formatDisplayDate(row.transaction.date)}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="max-w-[220px] truncate font-medium text-slate-900 dark:text-zinc-100">
                              {row.transaction.note}
                            </span>
                            {row.isDuplicate && (
                              <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-400">
                                Duplicate
                              </span>
                            )}
                          </div>
                          {row.rawDescription &&
                            row.rawDescription !== row.transaction.note && (
                              <p className="max-w-[260px] truncate font-mono text-[10px] text-slate-400 dark:text-zinc-500">
                                {row.rawDescription}
                              </p>
                            )}
                        </td>
                        <td className="px-3 py-2.5">
                          <select
                            aria-label={`Category for ${row.transaction.note}`}
                            value={row.transaction.category}
                            onChange={(e) =>
                              updateRowCategory(
                                row.tempId,
                                e.target.value as Category
                              )
                            }
                            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-800 outline-none focus:border-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                          >
                            {ALL_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td
                          className={`whitespace-nowrap px-3 py-2.5 text-right font-mono font-semibold tabular-nums ${
                            row.transaction.type === 'income'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {formatCurrency(
                            row.transaction.type === 'expense'
                              ? -row.transaction.amount
                              : row.transaction.amount,
                            settings.currency,
                            { showSign: true }
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        {rows.length > 0 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-6 py-4 dark:border-zinc-800">
            <span className="text-xs text-slate-500 dark:text-zinc-400">
              <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-zinc-100">
                {summary.selectedCount}
              </span>{' '}
              selected for import
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClose}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={summary.selectedCount === 0}
                onClick={handleImport}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-40 dark:bg-red-600 dark:hover:bg-red-500"
              >
                Import {summary.selectedCount}{' '}
                {summary.selectedCount === 1 ? 'Transaction' : 'Transactions'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

