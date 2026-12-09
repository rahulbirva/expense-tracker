import type { BudgetMap, Category, Transaction } from '../types';

interface ExpensesPayload {
  transactions: Transaction[];
  budgets: BudgetMap;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!response.ok) {
    throw new Error(`API ${response.status}: ${response.statusText}`);
  }

  return (await response.json()) as T;
}

export const expenseApiService = {
  fetchAll(): Promise<ExpensesPayload> {
    return requestJson<ExpensesPayload>('/api/expenses');
  },

  createTransaction(transaction: Transaction): Promise<{ transaction: Transaction }> {
    return requestJson<{ transaction: Transaction }>('/api/expenses', {
      method: 'POST',
      body: JSON.stringify(transaction),
    });
  },

  createTransactionsBulk(
    transactions: Transaction[],
    budgets?: BudgetMap
  ): Promise<{ transactions: Transaction[] }> {
    return requestJson<{ transactions: Transaction[] }>('/api/expenses/bulk', {
      method: 'POST',
      body: JSON.stringify({ transactions, budgets }),
    });
  },

  updateTransaction(
    id: string,
    transaction: Partial<Transaction>
  ): Promise<{ transaction: Transaction }> {
    return requestJson<{ transaction: Transaction }>(`/api/expenses/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(transaction),
    });
  },

  deleteTransaction(id: string): Promise<{ deleted: boolean }> {
    return requestJson<{ deleted: boolean }>(`/api/expenses/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  clearAll(): Promise<{ cleared: boolean }> {
    return requestJson<{ cleared: boolean }>('/api/expenses', {
      method: 'DELETE',
    });
  },

  updateBudget(category: Category, limit: number): Promise<void> {
    return requestJson<void>(`/api/budgets/${encodeURIComponent(category)}`, {
      method: 'PUT',
      body: JSON.stringify({ limit }),
    });
  },
};
