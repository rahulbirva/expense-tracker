export type TransactionType = 'expense' | 'income';

export type Category =
  | 'Food'
  | 'Transport'
  | 'Groceries'
  | 'Bills'
  | 'Shopping'
  | 'Transfer'
  | 'Health'
  | 'Investments'
  | 'UPI'
  | 'Salary'
  | 'Freelance'
  | 'Other';

export type PaymentMethod = 'UPI' | 'Card' | 'Cash' | 'Bank Transfer';

export type CurrencyCode = 'INR' | 'USD' | 'EUR';

export type ThemeMode = 'light' | 'dark';

export interface Transaction {
  id: string;
  type: TransactionType;
  amount: number;
  category: Category;
  date: string; // YYYY-MM-DD
  paymentMethod: PaymentMethod;
  note: string;
  merchant?: string;
  source?: string;
  needs_review?: number;
  createdAt: string;
}

export type TransactionInput = Omit<Transaction, 'id' | 'createdAt'>;

export type BudgetMap = Partial<Record<Category, number>>;

export interface AppSettings {
  currency: CurrencyCode;
  theme: ThemeMode;
  grokApiKey?: string;
  grokModel?: string;
}

export type BalanceUpdateMode = 'set' | 'add' | 'subtract';

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  webhookToken: string;
  availableBalance?: number;
  createdAt: string;
}

export interface AssistantActionLog {
  tool:
    | 'set_balance'
    | 'adjust_balance'
    | 'add_transaction'
    | 'update_transaction'
    | 'delete_transaction'
    | 'set_budget'
    | 'query_summary';
  summary: string;
  mutated: boolean;
}

export interface AssistantStatRow {
  label: string;
  value: string;
  tone?: 'positive' | 'negative' | 'neutral';
}

export interface AssistantChatResponse {
  reply: string;
  provider: 'ollama' | 'groq' | 'deterministic' | 'assistant';
  model?: string;
  mutatingActionExecuted: boolean;
  updatedBalance: number;
  actions: AssistantActionLog[];
  loggedTransaction?: Transaction;
  stats?: AssistantStatRow[];
}

export interface ToastNotification {
  id: string;
  message: string;
  variant?: 'default' | 'success' | 'danger';
  actionLabel?: string;
  onAction?: () => void;
}

export const ALL_CATEGORIES: Category[] = [
  'Food',
  'Transport',
  'Groceries',
  'Bills',
  'Shopping',
  'Transfer',
  'Health',
  'Investments',
  'UPI',
  'Salary',
  'Freelance',
  'Other',
];

export const EXPENSE_CATEGORIES: Category[] = [
  'Food',
  'Transport',
  'Groceries',
  'Bills',
  'Shopping',
  'Transfer',
  'Health',
  'Investments',
  'UPI',
  'Other',
];

export const INCOME_CATEGORIES: Category[] = ['Salary', 'Freelance', 'Other'];

export const PAYMENT_METHODS: PaymentMethod[] = ['UPI', 'Card', 'Cash', 'Bank Transfer'];

export const CURRENCY_CONFIG: Record<
  CurrencyCode,
  { symbol: string; locale: string; label: string }
> = {
  INR: { symbol: '₹', locale: 'en-IN', label: 'INR (₹)' },
  USD: { symbol: '$', locale: 'en-US', label: 'USD ($)' },
  EUR: { symbol: '€', locale: 'en-IE', label: 'EUR (€)' },
};

export const CATEGORY_COLORS: Record<Category, string> = {
  Food: '#DC2626',
  Transport: '#171717',
  Groceries: '#16A34A',
  Bills: '#991B1B',
  Shopping: '#EF4444',
  Transfer: '#525252',
  Health: '#525252',
  Investments: '#15803D',
  UPI: '#B91C1C',
  Salary: '#0A0A0A',
  Freelance: '#404040',
  Other: '#A3A3A3',
};

