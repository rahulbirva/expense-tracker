import { PencilLine, Wallet } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { formatCurrency } from '../utils/formatters';
import { AnalyticsCharts } from './AnalyticsCharts';
import { BudgetProgress } from './BudgetProgress';
import { QuickTagBanner } from './QuickTagBanner';
import { TransactionList } from './TransactionList';

interface TrendInlineProps {
  value: number | null;
  suffix?: string;
  invertGood?: boolean;
}

function TrendInline({
  value,
  suffix = '%',
  invertGood = false,
}: TrendInlineProps) {
  if (value === null) {
    return (
      <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
        No prior month
      </span>
    );
  }

  const isPositive = value >= 0;
  const isGood = invertGood ? !isPositive : isPositive;

  return (
    <span
      className={`font-mono text-[11px] font-semibold tabular-nums ${
        isGood
          ? 'text-neutral-900 dark:text-white'
          : 'text-red-600 dark:text-red-500'
      }`}
    >
      {isPositive ? '↑' : '↓'} {Math.abs(value).toFixed(1)}
      {suffix}{' '}
      <span className="font-sans font-normal text-neutral-400 dark:text-neutral-500">
        vs last mo
      </span>
    </span>
  );
}

interface DashboardProps {
  activeTab: 'overview' | 'transactions' | 'budgets';
}

export function Dashboard({ activeTab }: DashboardProps) {
  const { kpi, settings, availableBalance, openBalanceModal } = useFinance();

  const currentMonthLabel = new Date().toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  if (activeTab === 'transactions') {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-lg font-bold tracking-[-0.02em] text-neutral-950 dark:text-white">
            Transactions
          </h1>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Search, edit, import, or export your ledger entries.
          </p>
        </div>
        <TransactionList />
      </div>
    );
  }

  if (activeTab === 'budgets') {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-lg font-bold tracking-[-0.02em] text-neutral-950 dark:text-white">
            Monthly Budgets — {currentMonthLabel}
          </h1>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Set category caps and monitor spending pace.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <BudgetProgress />
          </div>
          <div className="lg:col-span-7">
            <AnalyticsCharts />
          </div>
        </div>
      </div>
    );
  }

  const kpiItems = [
    {
      label: 'Total Balance',
      value: formatCurrency(kpi.totalBalance, settings.currency),
      valueClass:
        kpi.totalBalance >= 0
          ? 'text-neutral-950 dark:text-white'
          : 'text-red-600 dark:text-red-500',
      trend: <TrendInline value={kpi.balanceTrendPct} />,
    },
    {
      label: 'Income',
      value: formatCurrency(kpi.monthlyIncome, settings.currency),
      valueClass: 'text-neutral-950 dark:text-white',
      trend: <TrendInline value={kpi.incomeTrendPct} />,
    },
    {
      label: 'Expenses',
      value: formatCurrency(kpi.monthlyExpenses, settings.currency),
      valueClass: 'text-red-600 dark:text-red-500',
      trend: <TrendInline value={kpi.expenseTrendPct} invertGood />,
    },
    {
      label: 'Savings Rate',
      value: `${kpi.savingsRate.toFixed(1)}%`,
      valueClass: 'text-neutral-950 dark:text-white',
      trend: <TrendInline value={kpi.savingsRateDiff} suffix="pp" />,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Page Heading */}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold tracking-[-0.02em] text-neutral-950 dark:text-white">
            <span className="inline-block h-2 w-2 rounded-full bg-red-600" />
            {currentMonthLabel}
          </h1>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            {kpi.monthlyIncome > 0
              ? `Keeping ${kpi.savingsRate.toFixed(0)}% of this month’s income after expenses.`
              : 'Log your income and expenses to track your monthly pace.'}
          </p>
        </div>
      </div>

      {/* Prominent Available Balance Card */}
      <section
        aria-label="Available balance"
        className="flex flex-col justify-between gap-4 rounded-xl border border-[var(--lf-border)] bg-[var(--lf-surface)] p-4 sm:flex-row sm:items-center sm:p-6"
      >
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-red-600/10 text-[var(--lf-accent)]">
            <Wallet className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--lf-muted)]">
              Available Balance
            </p>
            <p
              className={`mt-1 font-mono text-3xl font-bold tracking-tight tabular-nums ${
                availableBalance >= 0
                  ? 'text-[var(--lf-text)]'
                  : 'text-red-600 dark:text-red-500'
              }`}
            >
              {formatCurrency(availableBalance, settings.currency)}
            </p>
            <p className="mt-1 text-xs text-[var(--lf-muted)]">
              Updates automatically whenever UPI alerts, expenses, or credits are logged.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openBalanceModal}
          className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-lg border border-[var(--lf-border)] bg-[var(--lf-bg)] px-4 py-2 text-xs font-semibold text-[var(--lf-text)] transition hover:border-red-600/50 hover:text-[var(--lf-accent)] sm:self-center motion-reduce:transition-none"
        >
          <PencilLine className="h-3.5 w-3.5" />
          Edit / Top Up
        </button>
      </section>

      {/* Non-blocking Quick-Tag Card for pending personal/VPA transactions */}
      <QuickTagBanner />

      {/* Unified Hairline KPI Strip */}
      <section
        aria-label="Key metrics"
        className="grid grid-cols-1 divide-y divide-neutral-200 overflow-hidden rounded-xl border border-neutral-200 bg-white dark:divide-neutral-800 dark:border-neutral-800 dark:bg-[#111111] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x"
      >
        {kpiItems.map((item, idx) => (
          <div
            key={item.label}
            className={`px-5 py-4 ${
              idx === 2 ? 'sm:border-t sm:border-neutral-200 sm:dark:border-neutral-800 lg:border-t-0' : ''
            } ${
              idx === 3 ? 'sm:border-t sm:border-l sm:border-neutral-200 sm:dark:border-neutral-800 lg:border-t-0' : ''
            } ${
              idx === 1 ? 'sm:border-l sm:border-neutral-200 sm:dark:border-neutral-800' : ''
            }`}
          >
            <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
              {item.label}
            </p>
            <p
              className={`mt-1.5 font-mono text-2xl font-bold tracking-tight tabular-nums ${item.valueClass}`}
            >
              {item.value}
            </p>
            <div className="mt-1.5">{item.trend}</div>
          </div>
        ))}
      </section>

      {/* Interactive Analytics Bento Row */}
      <AnalyticsCharts />

      {/* Budget Progress + Transaction History Bento Row */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <BudgetProgress />
        </div>
        <div className="lg:col-span-8">
          <TransactionList />
        </div>
      </div>
    </div>
  );
}
