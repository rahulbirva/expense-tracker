import { Capacitor } from '@capacitor/core';
import type { AuthUser, BudgetMap, Category, Transaction } from '../types';
import { localStorageRepository } from './storageService';

const RAW_VITE_API_URL = (import.meta.env.VITE_API_URL || '')
  .trim()
  .replace(/\/+$/, '');

function isLocalhostUrl(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(url);
}

export function getApiBaseUrl(): string {
  let isNative = false;
  try {
    isNative = Capacitor.isNativePlatform();
  } catch {
    isNative = false;
  }

  if (isNative) {
    if (!RAW_VITE_API_URL || isLocalhostUrl(RAW_VITE_API_URL)) {
      throw new Error(
        'Native Android build is missing a production VITE_API_URL. Set VITE_API_URL=https://your-render-url.onrender.com in .env and run npm run cap:sync.'
      );
    }
    return RAW_VITE_API_URL;
  }

  return RAW_VITE_API_URL || 'http://localhost:3001';
}

export const API_BASE_URL = RAW_VITE_API_URL || 'http://localhost:3001';

export function buildApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${getApiBaseUrl()}${normalizedPath}`;
}

export class ApiHttpError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
  }
}

interface ExpensesPayload {
  transactions: Transaction[];
  budgets: BudgetMap;
}

interface AuthSessionPayload {
  token: string;
  user: AuthUser;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const token = localStorageRepository.getAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string> | undefined) ?? {}),
  };
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(buildApiUrl(path), {
    credentials: 'include',
    ...init,
    headers,
  });

  if (!response.ok) {
    let message = `API ${response.status}: ${response.statusText}`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      // ignore non-JSON error body
    }
    throw new ApiHttpError(response.status, message);
  }

  return (await response.json()) as T;
}

export const authApiService = {
  register(payload: {
    email: string;
    password: string;
    name?: string;
  }): Promise<AuthSessionPayload> {
    return requestJson<AuthSessionPayload>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  login(payload: {
    email: string;
    password: string;
  }): Promise<AuthSessionPayload> {
    return requestJson<AuthSessionPayload>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  logout(): Promise<{ ok: boolean }> {
    return requestJson<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    });
  },

  me(): Promise<{ user: AuthUser }> {
    return requestJson<{ user: AuthUser }>('/api/auth/me');
  },

  regenerateToken(): Promise<{ webhookToken: string; user: AuthUser }> {
    return requestJson<{ webhookToken: string; user: AuthUser }>(
      '/api/auth/regenerate-token',
      { method: 'POST' }
    );
  },
};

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

  testIngestSms(): Promise<{
    status: string;
    expense?: Transaction;
  }> {
    return requestJson<{ status: string; expense?: Transaction }>(
      '/api/expenses/test-ingest',
      {
        method: 'POST',
      }
    );
  },
};
