import type { AppSettings, BudgetMap, Transaction } from '../types';

const STORAGE_KEYS = {
  TRANSACTIONS: 'ledgerflow_transactions_v1',
  BUDGETS: 'ledgerflow_budgets_v1',
  SETTINGS: 'ledgerflow_settings_v1',
  INITIALIZED: 'ledgerflow_initialized_v1',
  AUTH_TOKEN: 'ledgerflow_auth_token_v1',
} as const;

/**
 * Repository interface designed so localStorage can be cleanly swapped
 * for a REST API / MongoDB backend without changing UI components.
 */
export interface FinanceRepository {
  getTransactions(): Transaction[];
  saveTransactions(transactions: Transaction[]): void;
  getBudgets(): BudgetMap;
  saveBudgets(budgets: BudgetMap): void;
  getSettings(): AppSettings;
  saveSettings(settings: AppSettings): void;
  isInitialized(): boolean;
  markInitialized(): void;
  getAuthToken(): string | null;
  saveAuthToken(token: string): void;
  clearAuthToken(): void;
  clearAll(): void;
}

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export const localStorageRepository: FinanceRepository = {
  getTransactions(): Transaction[] {
    return safeParse<Transaction[]>(
      localStorage.getItem(STORAGE_KEYS.TRANSACTIONS),
      []
    );
  },

  saveTransactions(transactions: Transaction[]): void {
    localStorage.setItem(STORAGE_KEYS.TRANSACTIONS, JSON.stringify(transactions));
  },

  getBudgets(): BudgetMap {
    return safeParse<BudgetMap>(localStorage.getItem(STORAGE_KEYS.BUDGETS), {});
  },

  saveBudgets(budgets: BudgetMap): void {
    localStorage.setItem(STORAGE_KEYS.BUDGETS, JSON.stringify(budgets));
  },

  getSettings(): AppSettings {
    return safeParse<AppSettings>(localStorage.getItem(STORAGE_KEYS.SETTINGS), {
      currency: 'INR',
      theme: 'light',
      grokApiKey: '',
      grokModel: 'qwen2.5:7b',
    });
  },

  saveSettings(settings: AppSettings): void {
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
  },

  isInitialized(): boolean {
    return localStorage.getItem(STORAGE_KEYS.INITIALIZED) === 'true';
  },

  markInitialized(): void {
    localStorage.setItem(STORAGE_KEYS.INITIALIZED, 'true');
  },

  getAuthToken(): string | null {
    return localStorage.getItem(STORAGE_KEYS.AUTH_TOKEN);
  },

  saveAuthToken(token: string): void {
    localStorage.setItem(STORAGE_KEYS.AUTH_TOKEN, token);
  },

  clearAuthToken(): void {
    localStorage.removeItem(STORAGE_KEYS.AUTH_TOKEN);
  },

  clearAll(): void {
    localStorage.removeItem(STORAGE_KEYS.TRANSACTIONS);
    localStorage.removeItem(STORAGE_KEYS.BUDGETS);
  },
};

