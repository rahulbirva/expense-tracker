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
import {
  ApiHttpError,
  authApiService,
  buildApiUrl,
  expenseApiService,
} from '../services/apiService';
import { localStorageRepository } from '../services/storageService';
import {
  clearNativeNotificationConfig,
  syncNativeNotificationConfig,
} from '../services/nativeBridge';
import type {
  AppSettings,
  AuthUser,
  BalanceUpdateMode,
  BudgetMap,
  Category,
  CurrencyCode,
  ToastNotification,
  Transaction,
  TransactionInput,
} from '../types';
import { formatCurrency, getMonthKey } from '../utils/formatters';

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
  user: AuthUser | null;
  authLoading: boolean;
  transactions: Transaction[];
  budgets: BudgetMap;
  availableBalance: number;
  settings: AppSettings;
  kpi: KpiSummary;
  toast: ToastNotification | null;
  isTransactionModalOpen: boolean;
  editingTransaction: Transaction | null;
  isSettingsOpen: boolean;
  isConnectPhoneOpen: boolean;
  isBalanceModalOpen: boolean;
  isSyncing: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name?: string) => Promise<void>;
  logout: () => Promise<void>;
  regenerateWebhookToken: () => Promise<string | null>;
  testIngestSms: () => Promise<Transaction | null>;
  refreshTransactions: () => Promise<void>;
  syncAfterAiAction: (updatedBalance?: number) => Promise<void>;
  updateAvailableBalance: (
    mode: BalanceUpdateMode,
    amount: number,
    note?: string
  ) => Promise<number>;
  addTransaction: (input: TransactionInput) => void;
  addTransactionsBulk: (inputs: TransactionInput[]) => void;
  updateTransaction: (id: string, input: TransactionInput) => void;
  deleteTransaction: (id: string) => void;
  resolveTransactionTag: (
    id: string,
    payload: {
      category?: string;
      note?: string;
      rememberMerchant?: boolean;
      dismiss?: boolean;
    }
  ) => Promise<void>;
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
  openConnectPhoneModal: () => void;
  closeConnectPhoneModal: () => void;
  openBalanceModal: () => void;
  closeBalanceModal: () => void;
  dismissToast: () => void;
}

const FinanceContext = createContext<FinanceContextValue | null>(null);

function computePercentageChange(current: number, previous: number): number | null {
  if (previous === 0) return current > 0 ? 100 : null;
  return ((current - previous) / previous) * 100;
}

function transactionsDiffer(a: Transaction[], b: Transaction[]): boolean {
  if (a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.amount !== y.amount ||
      x.category !== y.category ||
      x.date !== y.date ||
      x.note !== y.note ||
      x.type !== y.type ||
      x.paymentMethod !== y.paymentMethod ||
      (x.needs_review ?? 0) !== (y.needs_review ?? 0)
    ) {
      return true;
    }
  }
  return false;
}

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [availableBalance, setAvailableBalance] = useState<number>(0);
  const [isSyncing, setIsSyncing] = useState(false);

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
  const [isConnectPhoneOpen, setIsConnectPhoneOpen] = useState(false);
  const [isBalanceModalOpen, setIsBalanceModalOpen] = useState(false);

  const toastTimerRef = useRef<number | null>(null);
  const transactionsRef = useRef<Transaction[]>(transactions);
  transactionsRef.current = transactions;
  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;
  const knownIdsRef = useRef<Set<string>>(new Set());
  const lastLocalMutationRef = useRef<number>(0);
  const initialSyncDoneRef = useRef<boolean>(false);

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

  // Restore active JWT/cookie session on mount
  useEffect(() => {
    let active = true;
    const bootstrapAuth = async () => {
      const token = localStorageRepository.getAuthToken();
      if (!token) {
        // Also check HTTP-only cookie session in case user logged in via cookie
        try {
          const res = await authApiService.me();
          if (active) {
            setUser(res.user);
            if (typeof res.user.availableBalance === 'number') {
              setAvailableBalance(res.user.availableBalance);
            }
            void syncNativeNotificationConfig(res.user.webhookToken);
          }
        } catch {
          if (active) setUser(null);
        } finally {
          if (active) setAuthLoading(false);
        }
        return;
      }

      try {
        const res = await authApiService.me();
        if (active) {
          setUser(res.user);
          if (typeof res.user.availableBalance === 'number') {
            setAvailableBalance(res.user.availableBalance);
          }
          void syncNativeNotificationConfig(res.user.webhookToken);
        }
      } catch {
        localStorageRepository.clearAuthToken();
        if (active) setUser(null);
      } finally {
        if (active) setAuthLoading(false);
      }
    };

    void bootstrapAuth();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await authApiService.login({ email, password });
      localStorageRepository.saveAuthToken(res.token);
      initialSyncDoneRef.current = false;
      knownIdsRef.current.clear();
      setUser(res.user);
      setAvailableBalance(res.user.availableBalance ?? 0);
      void syncNativeNotificationConfig(res.user.webhookToken);
      showToast({
        message: `Welcome back, ${res.user.name || res.user.email}`,
        variant: 'success',
      });
    },
    [showToast]
  );

  const register = useCallback(
    async (email: string, password: string, name?: string) => {
      const res = await authApiService.register({ email, password, name });
      localStorageRepository.saveAuthToken(res.token);
      initialSyncDoneRef.current = false;
      knownIdsRef.current.clear();
      setUser(res.user);
      setAvailableBalance(res.user.availableBalance ?? 0);
      void syncNativeNotificationConfig(res.user.webhookToken);
      showToast({
        message: `Account created for ${res.user.email}`,
        variant: 'success',
      });
    },
    [showToast]
  );

  const logout = useCallback(async () => {
    try {
      await authApiService.logout();
    } catch {
      // ignore network error during logout
    }
    void clearNativeNotificationConfig();
    localStorageRepository.clearAuthToken();
    localStorageRepository.clearAll();
    initialSyncDoneRef.current = false;
    knownIdsRef.current.clear();
    setUser(null);
    setTransactions([]);
    setAvailableBalance(0);
    setBudgets(DEFAULT_BUDGETS);
    setIsSettingsOpen(false);
    setIsConnectPhoneOpen(false);
    setIsBalanceModalOpen(false);
    setIsTransactionModalOpen(false);
  }, []);

  const regenerateWebhookToken = useCallback(async (): Promise<string | null> => {
    const res = await authApiService.regenerateToken();
    setUser(res.user);
    void syncNativeNotificationConfig(res.webhookToken);
    showToast({
      message: 'Generated new phone webhook token',
      variant: 'success',
    });
    return res.webhookToken;
  }, [showToast]);

  const testIngestSms = useCallback(async (): Promise<Transaction | null> => {
    const res = await expenseApiService.testIngestSms();
    const expense = res.expense ?? null;
    if (typeof res.available_balance === 'number') {
      setAvailableBalance(res.available_balance);
    }
    if (expense && !knownIdsRef.current.has(expense.id)) {
      knownIdsRef.current.add(expense.id);
      setTransactions((prev) =>
        prev.some((t) => t.id === expense.id) ? prev : [expense, ...prev]
      );
      if (typeof res.available_balance !== 'number') {
        setAvailableBalance((b) =>
          Number((b + (expense.type === 'income' ? expense.amount : -expense.amount)).toFixed(2))
        );
      }
      const label = expense.merchant || expense.note || expense.category;
      showToast({
        message: `${expense.source || 'SMS'} logged: ${formatCurrency(expense.amount, settingsRef.current.currency)} • ${label}`,
        variant: 'success',
      });
    }
    return expense;
  }, [showToast]);

  // Persist changes to localStorage cache (after initial server sync)
  useEffect(() => {
    if (!user || !initialSyncDoneRef.current) return;
    localStorageRepository.saveTransactions(transactions);
    knownIdsRef.current = new Set(transactions.map((tx) => tx.id));
  }, [user, transactions]);

  const syncFromServer = useCallback(
    async (isInitial: boolean, showSpinner = false, force = false) => {
      if (!user) return;
      if (
        !isInitial &&
        !force &&
        Date.now() - lastLocalMutationRef.current < 1500
      ) {
        return;
      }

      if (showSpinner) setIsSyncing(true);
      try {
        const remote = await expenseApiService.fetchAll();

        if (
          !isInitial &&
          !force &&
          Date.now() - lastLocalMutationRef.current < 1500
        ) {
          return;
        }

        const newWebhookItems = !isInitial
          ? remote.transactions.filter((tx) => !knownIdsRef.current.has(tx.id))
          : [];

        if (
          isInitial ||
          transactionsDiffer(remote.transactions, transactionsRef.current)
        ) {
          knownIdsRef.current = new Set(remote.transactions.map((t) => t.id));
          setTransactions(remote.transactions);
        }

        if (typeof remote.available_balance === 'number') {
          setAvailableBalance(remote.available_balance);
        }

        if (isInitial || force) {
          setBudgets(
            Object.keys(remote.budgets).length > 0
              ? { ...DEFAULT_BUDGETS, ...remote.budgets }
              : DEFAULT_BUDGETS
          );
        }

        if (newWebhookItems.length > 0) {
          const latest = newWebhookItems[0];
          const label = latest.merchant || latest.note || latest.category;
          showToast({
            message:
              newWebhookItems.length === 1
                ? `${latest.source || 'UPI'} ${latest.type === 'income' ? 'credited' : 'logged'}: ${formatCurrency(latest.amount, settingsRef.current.currency)} • ${label}`
                : `${newWebhookItems.length} new UPI transactions synced`,
            variant: 'success',
          });
        }

        initialSyncDoneRef.current = true;
      } catch (err) {
        if (err instanceof ApiHttpError && err.status === 401) {
          localStorageRepository.clearAuthToken();
          initialSyncDoneRef.current = false;
          setUser(null);
          setTransactions([]);
          return;
        }
        // Backend unreachable; fall back to localStorage on initial load
        if (isInitial && !initialSyncDoneRef.current) {
          const fallback = localStorageRepository.getTransactions();
          knownIdsRef.current = new Set(fallback.map((t) => t.id));
          setTransactions(fallback);
          initialSyncDoneRef.current = true;
        }
      } finally {
        if (showSpinner) setIsSyncing(false);
      }
    },
    [user, showToast]
  );

  const refreshTransactions = useCallback(async () => {
    await syncFromServer(false, true);
  }, [syncFromServer]);

  const syncAfterAiAction = useCallback(
    async (updatedBalance?: number) => {
      if (typeof updatedBalance === 'number') {
        setAvailableBalance(updatedBalance);
      }
      await syncFromServer(false, false, true);
    },
    [syncFromServer]
  );

  const updateAvailableBalance = useCallback(
    async (
      mode: BalanceUpdateMode,
      amount: number,
      note?: string
    ): Promise<number> => {
      lastLocalMutationRef.current = Date.now();
      const res = await expenseApiService.updateBalance({ mode, amount, note });
      setAvailableBalance(res.available_balance);
      const verb =
        mode === 'set'
          ? `Available balance set to ${formatCurrency(res.available_balance, settingsRef.current.currency)}`
          : mode === 'add'
            ? `Added ${formatCurrency(amount, settingsRef.current.currency)} to balance`
            : `Subtracted ${formatCurrency(amount, settingsRef.current.currency)} from balance`;
      showToast({
        message: verb,
        variant: 'success',
      });
      return res.available_balance;
    },
    [showToast]
  );

  // Initial load + SSE real-time stream + 3.5s fallback polling + focus/visibility sync
  useEffect(() => {
    if (!user) return;
    void syncFromServer(true);

    let eventSource: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      const token = localStorageRepository.getAuthToken();
      const streamPath = token
        ? `/api/expenses/stream?token=${encodeURIComponent(token)}`
        : '/api/expenses/stream';
      eventSource = new EventSource(buildApiUrl(streamPath), {
        withCredentials: true,
      });
      eventSource.addEventListener('expense', (event) => {
        if (!initialSyncDoneRef.current) return;
        try {
          const payload = JSON.parse((event as MessageEvent).data) as {
            action?: string;
            expense?: Transaction;
            available_balance?: number;
          };
          if (typeof payload.available_balance === 'number') {
            setAvailableBalance(payload.available_balance);
          }
          if (
            payload.action === 'ingested' &&
            payload.expense &&
            !knownIdsRef.current.has(payload.expense.id)
          ) {
            const incoming = payload.expense;
            knownIdsRef.current.add(incoming.id);
            setTransactions((prev) =>
              prev.some((t) => t.id === incoming.id) ? prev : [incoming, ...prev]
            );
            const label =
              incoming.merchant || incoming.note || incoming.category;
            showToast({
              message: `${incoming.source || 'SMS'} ${incoming.type === 'income' ? 'credited' : 'logged'}: ${formatCurrency(incoming.amount, settingsRef.current.currency)} • ${label}`,
              variant: 'success',
            });
            return;
          }
          if (payload.action === 'balance_updated') {
            return;
          }
        } catch {
          // Fall through to full server sync
        }
        void syncFromServer(false, false, true);
      });
    }

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible' && initialSyncDoneRef.current) {
        void syncFromServer(false);
      }
    }, 3500);

    const onFocusOrVisible = () => {
      if (
        initialSyncDoneRef.current &&
        document.visibilityState === 'visible'
      ) {
        void syncFromServer(false);
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    return () => {
      eventSource?.close();
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [user, syncFromServer, showToast]);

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
        } else if (isBalanceModalOpen) {
          setIsBalanceModalOpen(false);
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
      lastLocalMutationRef.current = Date.now();
      const newTx: Transaction = {
        ...input,
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
      };
      knownIdsRef.current.add(newTx.id);
      setTransactions((prev) => [newTx, ...prev]);
      const delta = input.type === 'income' ? input.amount : -input.amount;
      setAvailableBalance((b) => Number((b + delta).toFixed(2)));
      void expenseApiService
        .createTransaction(newTx)
        .then((res) => {
          if (typeof res.available_balance === 'number') {
            setAvailableBalance(res.available_balance);
          }
        })
        .catch(() => {});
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
      lastLocalMutationRef.current = Date.now();
      const nowISO = new Date().toISOString();
      const created: Transaction[] = inputs.map((input) => ({
        ...input,
        id: crypto.randomUUID(),
        createdAt: nowISO,
      }));
      for (const tx of created) {
        knownIdsRef.current.add(tx.id);
      }
      setTransactions((prev) => [...created, ...prev]);
      const bulkDelta = created.reduce(
        (sum, tx) => sum + (tx.type === 'income' ? tx.amount : -tx.amount),
        0
      );
      setAvailableBalance((b) => Number((b + bulkDelta).toFixed(2)));
      void expenseApiService
        .createTransactionsBulk(created)
        .then((res) => {
          if (typeof res.available_balance === 'number') {
            setAvailableBalance(res.available_balance);
          }
        })
        .catch(() => {});
      showToast({
        message: `Imported ${created.length} UPI/bank ${created.length === 1 ? 'transaction' : 'transactions'}`,
        variant: 'success',
      });
    },
    [showToast]
  );

  const updateTransaction = useCallback(
    (id: string, input: TransactionInput) => {
      lastLocalMutationRef.current = Date.now();
      const existing = transactionsRef.current.find((tx) => tx.id === id);
      if (existing) {
        const oldSigned =
          existing.type === 'income' ? existing.amount : -existing.amount;
        const newSigned =
          input.type === 'income' ? input.amount : -input.amount;
        const delta = newSigned - oldSigned;
        setAvailableBalance((b) => Number((b + delta).toFixed(2)));
      }
      setTransactions((prev) =>
        prev.map((tx) => (tx.id === id ? { ...tx, ...input } : tx))
      );
      void expenseApiService
        .updateTransaction(id, input)
        .then((res) => {
          if (typeof res.available_balance === 'number') {
            setAvailableBalance(res.available_balance);
          }
        })
        .catch(() => {});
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

      lastLocalMutationRef.current = Date.now();
      knownIdsRef.current.delete(id);
      setTransactions((prev) => prev.filter((tx) => tx.id !== id));
      const reverseDelta = target.type === 'income' ? -target.amount : target.amount;
      setAvailableBalance((b) => Number((b + reverseDelta).toFixed(2)));
      void expenseApiService
        .deleteTransaction(id)
        .then((res) => {
          if (typeof res.available_balance === 'number') {
            setAvailableBalance(res.available_balance);
          }
        })
        .catch(() => {});

      showToast({
        message: `Deleted "${target.note || target.category}"`,
        variant: 'danger',
        actionLabel: 'Undo',
        onAction: () => {
          lastLocalMutationRef.current = Date.now();
          knownIdsRef.current.add(target.id);
          setTransactions((prev) => {
            if (prev.some((tx) => tx.id === target.id)) return prev;
            return [target, ...prev];
          });
          setAvailableBalance((b) => Number((b - reverseDelta).toFixed(2)));
          void expenseApiService
            .createTransaction(target)
            .then((res) => {
              if (typeof res.available_balance === 'number') {
                setAvailableBalance(res.available_balance);
              }
            })
            .catch(() => {});
          dismissToast();
        },
      });
    },
    [transactions, showToast, dismissToast]
  );

  const updateBudget = useCallback(
    (category: Category, limit: number) => {
      lastLocalMutationRef.current = Date.now();
      setBudgets((prev) => ({ ...prev, [category]: limit }));
      void expenseApiService.updateBudget(category, limit).catch(() => {});
      showToast({
        message: `Updated ${category} monthly budget`,
        variant: 'success',
      });
    },
    [showToast]
  );

  const resolveTransactionTag = useCallback(
    async (
      id: string,
      payload: {
        category?: string;
        note?: string;
        rememberMerchant?: boolean;
        dismiss?: boolean;
      }
    ) => {
      lastLocalMutationRef.current = Date.now();
      const res = await expenseApiService.resolveTag(id, payload);
      setTransactions((prev) =>
        prev.map((tx) => (tx.id === id ? res.transaction : tx))
      );
      if (!payload.dismiss) {
        showToast({
          message: res.ruleSaved
            ? `Saved under ${res.transaction.category} & remembered for future payments`
            : `Categorized under ${res.transaction.category}`,
          variant: 'success',
        });
      }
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
          ? `Remote API connected (${grokModel})`
          : `Using local Ollama (${grokModel})`,
        variant: 'success',
      });
    },
    [showToast]
  );

  const resetDemoData = useCallback(() => {
    lastLocalMutationRef.current = Date.now();
    const demo = createDemoTransactions();
    knownIdsRef.current = new Set(demo.map((t) => t.id));
    setTransactions(demo);
    setBudgets(DEFAULT_BUDGETS);
    void expenseApiService
      .clearAll()
      .then(() => expenseApiService.createTransactionsBulk(demo, DEFAULT_BUDGETS))
      .catch(() => {});
    showToast({
      message: 'Restored 12 realistic demo transactions & budgets',
      variant: 'success',
    });
  }, [showToast]);

  const clearAllData = useCallback(() => {
    lastLocalMutationRef.current = Date.now();
    knownIdsRef.current.clear();
    setTransactions([]);
    localStorageRepository.clearAll();
    void expenseApiService.clearAll().catch(() => {});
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
  const openConnectPhoneModal = useCallback(() => setIsConnectPhoneOpen(true), []);
  const closeConnectPhoneModal = useCallback(() => setIsConnectPhoneOpen(false), []);
  const openBalanceModal = useCallback(() => setIsBalanceModalOpen(true), []);
  const closeBalanceModal = useCallback(() => setIsBalanceModalOpen(false), []);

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
      user,
      authLoading,
      transactions,
      budgets,
      availableBalance,
      settings,
      kpi,
      toast,
      isTransactionModalOpen,
      editingTransaction,
      isSettingsOpen,
      isConnectPhoneOpen,
      isBalanceModalOpen,
      isSyncing,
      login,
      register,
      logout,
      regenerateWebhookToken,
      testIngestSms,
      refreshTransactions,
      syncAfterAiAction,
      updateAvailableBalance,
      addTransaction,
      addTransactionsBulk,
      updateTransaction,
      deleteTransaction,
      resolveTransactionTag,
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
      openConnectPhoneModal,
      closeConnectPhoneModal,
      openBalanceModal,
      closeBalanceModal,
      dismissToast,
    }),
    [
      user,
      authLoading,
      transactions,
      budgets,
      availableBalance,
      settings,
      kpi,
      toast,
      isTransactionModalOpen,
      editingTransaction,
      isSettingsOpen,
      isConnectPhoneOpen,
      isBalanceModalOpen,
      isSyncing,
      login,
      register,
      logout,
      regenerateWebhookToken,
      testIngestSms,
      refreshTransactions,
      syncAfterAiAction,
      updateAvailableBalance,
      addTransaction,
      addTransactionsBulk,
      updateTransaction,
      deleteTransaction,
      resolveTransactionTag,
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
      openConnectPhoneModal,
      closeConnectPhoneModal,
      openBalanceModal,
      closeBalanceModal,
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

