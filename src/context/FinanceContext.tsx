import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createDemoTransactions, DEFAULT_BUDGETS } from '../data/demoData';
import { localStorageRepository } from '../services/storageService';
import type {
  AppSettings,
  BudgetMap,
  Category,
  CurrencyCode,
  ToastNotification,
  Transaction,
  TransactionInput,
} from '../types';
import { getMonthKey } from '../utils/formatters';

interface KpiSummary {
  totalBalance: number;
  monthlyIncome: number;
  monthlyExpenses: number;
  savingsRate: number;
  incomeTrendPct: number | null;
  expenseTrendPct: number | null;
  savingsRateDiff: number | null;
  balanceTrendPct: number | null;
}

interface FinanceContextValue {
  transactions: Transaction[];
  budgets: BudgetMap;
  settings: AppSettings;
  kpi: KpiSummary;
  toast: ToastNotification | null;
  isTransactionModalOpen: boolean;
  editingTransaction: Transaction | null;
  isSettingsOpen: boolean;
  addTransaction: (input: TransactionInput) => void;
  addTransactionsBulk: (inputs: TransactionInput[]) => void;
  updateTransaction: (id: string, input: TransactionInput) => void;
  deleteTransaction: (id: string) => void;
  updateBudget: (category: Category, limit: number) => void;
  setCurrency: (currency: CurrencyCode) => void;
  toggleTheme: () => void;
  updateGrokConfig: (apiKey: string, model: string) => void;
  resetDemoData: () => void;
  clearAllData: () => void;
  openAddModal: () => void;
  openEditModal: (tx: Transaction) => void;
  closeTransactionModal: () => void;
  openSettingsModal: () => void;
  closeSettingsModal: () => void;
  dismissToast: () => void;
}

const FinanceContext = createContext<FinanceContextValue | null>(null);

function computePercentageChange(current: number, previous: number): number | null {
  if (previous === 0) return current > 0 ? 100 : null;
  return ((current - previous) / previous) * 100;
}

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const [transactions, setTransactions] = useState<Transaction[]>(() => {
    if (!localStorageRepository.isInitialized()) {
      const demo = createDemoTransactions();
      localStorageRepository.saveTransactions(demo);
      localStorageRepository.saveBudgets(DEFAULT_BUDGETS);
      localStorageRepository.markInitialized();
      return demo;
    }
    return localStorageRepository.getTransactions();
  });

  const [budgets, setBudgets] = useState<BudgetMap>(() => {
    const stored = localStorageRepository.getBudgets();
    return Object.keys(stored).length > 0 ? stored : DEFAULT_BUDGETS;
  });

  const [settings, setSettings] = useState<AppSettings>(() =>
    localStorageRepository.getSettings()
  );

  const [toast, setToast] = useState<ToastNotification | null>(null);
  const [isTransactionModalOpen, setIsTransactionModalOpen] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((notification: Omit<ToastNotification, 'id'>) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ ...notification, id: crypto.randomUUID() });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 5500);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast(null);
  }, []);

  // Persist changes
  useEffect(() => {
    localStorageRepository.saveTransactions(transactions);
  }, [transactions]);

  useEffect(() => {
    localStorageRepository.saveBudgets(budgets);
  }, [budgets]);

  useEffect(() => {
    localStorageRepository.saveSettings(settings);
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings]);

  // Global keyboard shortcuts: N for new transaction, Esc to close modals
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isTransactionModalOpen) {
          setIsTransactionModalOpen(false);
          setEditingTransaction(null);
        } else if (isSettingsOpen) {
          setIsSettingsOpen(false);
        }
        return;
      }

      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (
        !isEditable &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        (e.key === 'n' || e.key === 'N') &&
        !isTransactionModalOpen &&
        !isSettingsOpen
      ) {
        e.preventDefault();
        setEditingTransaction(null);
        setIsTransactionModalOpen(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isTransactionModalOpen, isSettingsOpen]);

  const addTransaction = useCallback(
    (input: TransactionInput) => {
      const newTx: Transaction = {
        ...input,
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
      };
      setTransactions((prev) => [newTx, ...prev]);
      showToast({
        message: `${input.type === 'income' ? 'Income' : 'Expense'} added successfully`,
        variant: 'success',
      });
    },
    [showToast]
  );

  const addTransactionsBulk = useCallback(
    (inputs: TransactionInput[]) => {
      if (inputs.length === 0) return;
      const nowISO = new Date().toISOString();
      const created: Transaction[] = inputs.map((input) => ({
        ...input,
        id: crypto.randomUUID(),
        createdAt: nowISO,
      }));
      setTransactions((prev) => [...created, ...prev]);
      showToast({
        message: `Imported ${created.length} UPI/bank ${created.length === 1 ? 'transaction' : 'transactions'}`,
        variant: 'success',
      });
    },
    [showToast]
  );

  const updateTransaction = useCallback(
    (id: string, input: TransactionInput) => {
      setTransactions((prev) =>
        prev.map((tx) => (tx.id === id ? { ...tx, ...input } : tx))
      );
      showToast({
        message: 'Transaction updated',
        variant: 'success',
      });
    },
    [showToast]
  );

  const deleteTransaction = useCallback(
    (id: string) => {
      const target = transactions.find((tx) => tx.id === id);
      if (!target) return;

      setTransactions((prev) => prev.filter((tx) => tx.id !== id));

      showToast({
        message: `Deleted "${target.note || target.category}"`,
        variant: 'danger',
        actionLabel: 'Undo',
        onAction: () => {
          setTransactions((prev) => {
            if (prev.some((tx) => tx.id === target.id)) return prev;
            return [target, ...prev];
          });
          dismissToast();
        },
      });
    },
    [transactions, showToast, dismissToast]
  );

  const updateBudget = useCallback(
    (category: Category, limit: number) => {
      setBudgets((prev) => ({ ...prev, [category]: limit }));
      showToast({
        message: `Updated ${category} monthly budget`,
        variant: 'success',
      });
    },
    [showToast]
  );

  const setCurrency = useCallback((currency: CurrencyCode) => {
    setSettings((prev) => ({ ...prev, currency }));
  }, []);

  const toggleTheme = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      theme: prev.theme === 'light' ? 'dark' : 'light',
    }));
  }, []);

  const updateGrokConfig = useCallback(
    (grokApiKey: string, grokModel: string) => {
      setSettings((prev) => ({
        ...prev,
        grokApiKey: grokApiKey.trim(),
        grokModel,
      }));
      showToast({
        message: grokApiKey.trim()
          ? `Grok API connected (${grokModel})`
          : 'Grok API key cleared (using local mode)',
        variant: 'success',
      });
    },
    [showToast]
  );

  const resetDemoData = useCallback(() => {
    const demo = createDemoTransactions();
    setTransactions(demo);
    setBudgets(DEFAULT_BUDGETS);
    showToast({
      message: 'Restored 12 realistic demo transactions & budgets',
      variant: 'success',
    });
  }, [showToast]);

  const clearAllData = useCallback(() => {
    setTransactions([]);
    localStorageRepository.clearAll();
    showToast({
      message: 'All transactions cleared',
      variant: 'default',
    });
  }, [showToast]);

  const openAddModal = useCallback(() => {
    setEditingTransaction(null);
    setIsTransactionModalOpen(true);
  }, []);

  const openEditModal = useCallback((tx: Transaction) => {
    setEditingTransaction(tx);
    setIsTransactionModalOpen(true);
  }, []);

  const closeTransactionModal = useCallback(() => {
    setIsTransactionModalOpen(false);
    setEditingTransaction(null);
  }, []);

  const openSettingsModal = useCallback(() => setIsSettingsOpen(true), []);
  const closeSettingsModal = useCallback(() => setIsSettingsOpen(false), []);

  const kpi = useMemo<KpiSummary>(() => {
    const now = new Date();
    const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevMonthKey = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

    let totalIncomeAll = 0;
    let totalExpenseAll = 0;
    let currentIncome = 0;
    let currentExpense = 0;
    let prevIncome = 0;
    let prevExpense = 0;
    let balanceBeforeCurrentMonth = 0;

    for (const tx of transactions) {
      const mKey = getMonthKey(tx.date);
      if (tx.type === 'income') {
        totalIncomeAll += tx.amount;
        if (mKey === currentMonthKey) currentIncome += tx.amount;
        if (mKey === prevMonthKey) prevIncome += tx.amount;
        if (mKey < currentMonthKey) balanceBeforeCurrentMonth += tx.amount;
      } else {
        totalExpenseAll += tx.amount;
        if (mKey === currentMonthKey) currentExpense += tx.amount;
        if (mKey === prevMonthKey) prevExpense += tx.amount;
        if (mKey < currentMonthKey) balanceBeforeCurrentMonth -= tx.amount;
      }
    }

    const totalBalance = totalIncomeAll - totalExpenseAll;
    const savingsRate =
      currentIncome > 0
        ? Math.max(-100, ((currentIncome - currentExpense) / currentIncome) * 100)
        : 0;
    const prevSavingsRate =
      prevIncome > 0 ? ((prevIncome - prevExpense) / prevIncome) * 100 : null;

    return {
      totalBalance,
      monthlyIncome: currentIncome,
      monthlyExpenses: currentExpense,
      savingsRate,
      incomeTrendPct: computePercentageChange(currentIncome, prevIncome),
      expenseTrendPct: computePercentageChange(currentExpense, prevExpense),
      savingsRateDiff:
        prevSavingsRate !== null ? savingsRate - prevSavingsRate : null,
      balanceTrendPct: computePercentageChange(
        totalBalance,
        Math.abs(balanceBeforeCurrentMonth)
      ),
    };
  }, [transactions]);

  const value = useMemo<FinanceContextValue>(
    () => ({
      transactions,
      budgets,
      settings,
      kpi,
      toast,
      isTransactionModalOpen,
      editingTransaction,
      isSettingsOpen,
      addTransaction,
      addTransactionsBulk,
      updateTransaction,
      deleteTransaction,
      updateBudget,
      setCurrency,
      toggleTheme,
      updateGrokConfig,
      resetDemoData,
      clearAllData,
      openAddModal,
      openEditModal,
      closeTransactionModal,
      openSettingsModal,
      closeSettingsModal,
      dismissToast,
    }),
    [
      transactions,
      budgets,
      settings,
      kpi,
      toast,
      isTransactionModalOpen,
      editingTransaction,
      isSettingsOpen,
      addTransaction,
      addTransactionsBulk,
      updateTransaction,
      deleteTransaction,
      updateBudget,
      setCurrency,
      toggleTheme,
      updateGrokConfig,
      resetDemoData,
      clearAllData,
      openAddModal,
      openEditModal,
      closeTransactionModal,
      openSettingsModal,
      closeSettingsModal,
      dismissToast,
    ]
  );

  return (
    <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>
  );
}

export function useFinance(): FinanceContextValue {
  const ctx = useContext(FinanceContext);
  if (!ctx) {
    throw new Error('useFinance must be used within a FinanceProvider');
  }
  return ctx;
}

