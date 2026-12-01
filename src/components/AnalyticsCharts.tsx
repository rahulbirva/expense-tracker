import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, PieChart as PieChartIcon } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { CATEGORY_COLORS, type Category } from '../types';
import {
  formatCurrency,
  formatMonthShort,
  getMonthKey,
} from '../utils/formatters';

interface CategorySlice {
  name: Category;
  value: number;
  percentage: number;
  color: string;
}

interface CashFlowPoint {
  label: string;
  income: number;
  expense: number;
}

export function AnalyticsCharts() {
  const { transactions, settings } = useFinance();
  const [trendMode, setTrendMode] = useState<'6m' | 'daily'>('6m');
  const [donutScope, setDonutScope] = useState<'month' | 'all'>('month');

  const isDark = settings.theme === 'dark';

  // Spending by category data
  const categoryData = useMemo<CategorySlice[]>(() => {
    const now = new Date();
    const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    const totals = new Map<Category, number>();
    let grandTotal = 0;

    for (const tx of transactions) {
      if (tx.type !== 'expense') continue;
      if (donutScope === 'month' && getMonthKey(tx.date) !== currentMonthKey) {
        continue;
      }
      totals.set(tx.category, (totals.get(tx.category) ?? 0) + tx.amount);
      grandTotal += tx.amount;
    }

    if (grandTotal === 0) return [];

    return Array.from(totals.entries())
      .map(([name, value]) => ({
        name,
        value,
        percentage: (value / grandTotal) * 100,
        color: CATEGORY_COLORS[name],
      }))
      .sort((a, b) => b.value - a.value);
  }, [transactions, donutScope]);

  const totalCategorySpending = useMemo(
    () => categoryData.reduce((acc, item) => acc + item.value, 0),
    [categoryData]
  );

  // Cash flow trend data (Last 6 months OR Daily for current month)
  const cashFlowData = useMemo<CashFlowPoint[]>(() => {
    const now = new Date();

    if (trendMode === '6m') {
      const points: CashFlowPoint[] = [];
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        let income = 0;
        let expense = 0;
        for (const tx of transactions) {
          if (getMonthKey(tx.date) === key) {
            if (tx.type === 'income') income += tx.amount;
            else expense += tx.amount;
          }
        }
        points.push({
          label: formatMonthShort(d.getFullYear(), d.getMonth()),
          income,
          expense,
        });
      }
      return points;
    }

    // Daily for current month
    const year = now.getFullYear();
    const month = now.getMonth();
    const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;
    const todayDate = now.getDate();
    const daysMap = new Map<number, { income: number; expense: number }>();

    for (let day = 1; day <= todayDate; day++) {
      daysMap.set(day, { income: 0, expense: 0 });
    }

    for (const tx of transactions) {
      if (getMonthKey(tx.date) !== monthKey) continue;
      const dayNum = Number(tx.date.slice(8, 10));
      const entry = daysMap.get(dayNum);
      if (entry) {
        if (tx.type === 'income') entry.income += tx.amount;
        else entry.expense += tx.amount;
      }
    }

    return Array.from(daysMap.entries()).map(([day, val]) => ({
      label: `${day}`,
      income: val.income,
      expense: val.expense,
    }));
  }, [transactions, trendMode]);

  const axisTickColor = isDark ? '#A3A3A3' : '#737373';
  const gridStroke = isDark ? '#262626' : '#E5E5E5';
  const incomeStroke = isDark ? '#FFFFFF' : '#0A0A0A';
  const expenseStroke = isDark ? '#EF4444' : '#DC2626';

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Cash Flow Trend Card */}
      <section
        aria-label="Cash Flow Trend"
        className="flex flex-col rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#111111] lg:col-span-7"
      >
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
              Cash Flow Trend
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Income vs. expenses comparison
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Cash flow timeframe"
            className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-medium dark:border-zinc-800 dark:bg-zinc-950"
          >
            <button
              type="button"
              role="tab"
              aria-selected={trendMode === '6m'}
              onClick={() => setTrendMode('6m')}
              className={`rounded-md px-2.5 py-1 transition ${
                trendMode === '6m'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                  : 'text-slate-500 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              6 Months
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={trendMode === 'daily'}
              onClick={() => setTrendMode('daily')}
              className={`rounded-md px-2.5 py-1 transition ${
                trendMode === 'daily'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                  : 'text-slate-500 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              Daily (This Month)
            </button>
          </div>
        </div>

        <div className="mb-3 flex items-center gap-4 text-xs font-medium text-neutral-600 dark:text-neutral-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-neutral-950 dark:bg-white" />
            Income
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-red-600 dark:bg-red-500" />
            Expenses
          </span>
        </div>

        {transactions.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 text-center dark:border-zinc-800">
            <BarChart3 className="mb-2 h-8 w-8 text-slate-300 dark:text-zinc-700" />
            <p className="text-sm font-medium text-slate-600 dark:text-zinc-400">
              No cash flow data yet
            </p>
            <p className="mt-0.5 text-xs text-slate-400 dark:text-zinc-500">
              Add income or expenses to visualize your trend.
            </p>
          </div>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={cashFlowData}
                margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="incomeGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={incomeStroke} stopOpacity={0.18} />
                    <stop offset="95%" stopColor={incomeStroke} stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="expenseGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={expenseStroke} stopOpacity={0.28} />
                    <stop offset="95%" stopColor={expenseStroke} stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={gridStroke}
                />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: axisTickColor, fontSize: 11 }}
                  dy={6}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: axisTickColor, fontSize: 11 }}
                  tickFormatter={(v: number) =>
                    formatCurrency(v, settings.currency, { compact: true })
                  }
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload?.length) return null;
                    return (
                      <div className="rounded-xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur-xs dark:border-zinc-700 dark:bg-zinc-900/95">
                        <p className="mb-1.5 text-xs font-semibold text-slate-700 dark:text-zinc-200">
                          {trendMode === 'daily' ? `Day ${label}` : label}
                        </p>
                        <div className="space-y-1 text-xs">
                          {payload.map((entry) => (
                            <div
                              key={entry.dataKey as string}
                              className="flex items-center justify-between gap-4"
                            >
                              <span className="flex items-center gap-1.5 text-slate-600 dark:text-zinc-400">
                                <span
                                  className="h-2 w-2 rounded-full"
                                  style={{ backgroundColor: entry.color }}
                                />
                                {entry.name}
                              </span>
                              <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-zinc-100">
                                {formatCurrency(
                                  Number(entry.value ?? 0),
                                  settings.currency
                                )}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="income"
                  name="Income"
                  stroke={incomeStroke}
                  strokeWidth={2.2}
                  fill="url(#incomeGrad)"
                  activeDot={{ r: 4, strokeWidth: 0, fill: incomeStroke }}
                />
                <Area
                  type="monotone"
                  dataKey="expense"
                  name="Expenses"
                  stroke={expenseStroke}
                  strokeWidth={2.2}
                  fill="url(#expenseGrad)"
                  activeDot={{ r: 4, strokeWidth: 0, fill: expenseStroke }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Spending by Category Donut Card */}
      <section
        aria-label="Spending by Category"
        className="flex flex-col rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#111111] lg:col-span-5"
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
              Spending by Category
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Breakdown of outgoing expenses
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Category spending scope"
            className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-medium dark:border-zinc-800 dark:bg-zinc-950"
          >
            <button
              type="button"
              role="tab"
              aria-selected={donutScope === 'month'}
              onClick={() => setDonutScope('month')}
              className={`rounded-md px-2.5 py-1 transition ${
                donutScope === 'month'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                  : 'text-slate-500 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              This Month
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={donutScope === 'all'}
              onClick={() => setDonutScope('all')}
              className={`rounded-md px-2.5 py-1 transition ${
                donutScope === 'all'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                  : 'text-slate-500 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              All Time
            </button>
          </div>
        </div>

        {categoryData.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 py-12 text-center dark:border-zinc-800">
            <PieChartIcon className="mb-2 h-8 w-8 text-slate-300 dark:text-zinc-700" />
            <p className="text-sm font-medium text-slate-600 dark:text-zinc-400">
              No expenses recorded
            </p>
            <p className="mt-0.5 text-xs text-slate-400 dark:text-zinc-500">
              Expenses will appear here grouped by category.
            </p>
          </div>
        ) : (
          <div className="flex flex-1 flex-col justify-between gap-4 sm:flex-row sm:items-center lg:flex-col xl:flex-row">
            <div className="relative mx-auto h-48 w-48 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={categoryData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={58}
                    outerRadius={82}
                    paddingAngle={3}
                    cornerRadius={5}
                    stroke="none"
                  >
                    {categoryData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const item = payload[0].payload as CategorySlice;
                      return (
                        <div className="rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-lg dark:border-zinc-700 dark:bg-zinc-900/95">
                          <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-zinc-100">
                            <span
                              className="h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: item.color }}
                            />
                            {item.name}
                          </div>
                          <div className="mt-1 font-mono font-semibold tabular-nums text-slate-900 dark:text-zinc-100">
                            {formatCurrency(item.value, settings.currency)}{' '}
                            <span className="font-sans font-normal text-slate-500 dark:text-zinc-400">
                              ({item.percentage.toFixed(1)}%)
                            </span>
                          </div>
                        </div>
                      );
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[11px] font-medium text-slate-400 dark:text-zinc-500">
                  Total
                </span>
                <span className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-zinc-100">
                  {formatCurrency(totalCategorySpending, settings.currency, {
                    compact: totalCategorySpending >= 100000,
                  })}
                </span>
              </div>
            </div>

            <ul className="flex-1 space-y-2.5">
              {categoryData.map((item) => (
                <li
                  key={item.name}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="truncate font-medium text-slate-700 dark:text-zinc-300">
                      {item.name}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 font-mono tabular-nums">
                    <span className="font-semibold text-slate-900 dark:text-zinc-100">
                      {formatCurrency(item.value, settings.currency)}
                    </span>
                    <span className="w-11 text-right text-slate-400 dark:text-zinc-500">
                      {item.percentage.toFixed(1)}%
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}

