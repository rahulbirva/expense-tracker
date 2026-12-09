export type TransactionType = 'expense' | 'income';

export type Category =
  | 'Food'
  | 'Transport'
  | 'Bills'
  | 'Shopping'
  | 'Health'
  | 'UPI'
  | 'Salary'
  | 'Freelance'
  | 'Other';

export type PaymentMethod = 'UPI' | 'Card' | 'Cash';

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
  'Bills',
  'Shopping',
  'Health',
  'UPI',
  'Salary',
  'Freelance',
  'Other',
];

export const EXPENSE_CATEGORIES: Category[] = [
  'Food',
  'Transport',
  'Bills',
  'Shopping',
  'Health',
  'UPI',
  'Other',
];

export const INCOME_CATEGORIES: Category[] = ['Salary', 'Freelance', 'Other'];

export const PAYMENT_METHODS: PaymentMethod[] = ['UPI', 'Card', 'Cash'];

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
  Bills: '#991B1B',
  Shopping: '#EF4444',
  Health: '#525252',
  UPI: '#B91C1C',
  Salary: '#0A0A0A',
  Freelance: '#404040',
  Other: '#A3A3A3',
};

