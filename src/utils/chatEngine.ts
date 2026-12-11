import {
  ALL_CATEGORIES,
  EXPENSE_CATEGORIES,
  type AssistantActionLog,
  type BudgetMap,
  type Category,
  type CurrencyCode,
  type PaymentMethod,
  type Transaction,
  type TransactionInput,
} from '../types';
import { formatCurrency, getMonthKey, getTodayISO } from './formatters';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  loggedTransaction?: TransactionInput;
  actionLogs?: AssistantActionLog[];
  stats?: { label: string; value: string; tone?: 'positive' | 'negative' | 'neutral' }[];
}

export interface ChatActionResult {
  reply: Omit<ChatMessage, 'id' | 'role' | 'timestamp'>;
  transactionToAdd?: TransactionInput;
  budgetToUpdate?: { category: Category; limit: number };
}

const CATEGORY_KEYWORDS: Record<Category, string[]> = {
  Food: [
    'food',
    'coffee',
    'chai',
    'tea',
    'lunch',
    'dinner',
    'breakfast',
    'swiggy',
    'zomato',
    'grocery',
    'groceries',
    'dmart',
    'blinkit',
    'zepto',
    'restaurant',
    'cafe',
    'biryani',
    'pizza',
    'snacks',
    'burger',
  ],
  Transport: [
    'transport',
    'uber',
    'ola',
    'rapido',
    'cab',
    'auto',
    'metro',
    'bus',
    'train',
    'flight',
    'fuel',
    'petrol',
    'diesel',
    'parking',
    'commute',
  ],
  Bills: [
    'bill',
    'bills',
    'rent',
    'electricity',
    'wifi',
    'broadband',
    'internet',
    'mobile',
    'recharge',
    'water',
    'gas',
    'subscription',
    'netflix',
    'spotify',
    'bescom',
    'utility',
    'utilities',
  ],
  Shopping: [
    'shopping',
    'shop',
    'amazon',
    'flipkart',
    'myntra',
    'zara',
    'clothes',
    'shoes',
    'shirt',
    'jacket',
    'electronics',
    'headphones',
    'gadget',
    'order',
  ],
  Health: [
    'health',
    'medicine',
    'pharmacy',
    'apollo',
    'doctor',
    'clinic',
    'hospital',
    'gym',
    'fitness',
    'dentist',
    'checkup',
  ],
  Investments: [
    'investment',
    'investments',
    'sip',
    'nach',
    'mutual fund',
    'folio',
    'cdsl',
    'nsdl',
    'shares',
    'units',
    'zerodha',
    'groww',
    'etf',
  ],
  UPI: ['upi', 'phonepe', 'gpay', 'paytm', 'bhim'],
  Groceries: ['grocery', 'groceries', 'milk', 'vegetables', 'fruits', 'kirana', 'blinkit', 'zepto', 'dmart'],
  Transfer: ['transfer', 'family', 'friend', 'split', 'owed', 'lent', 'mom', 'dad'],
  Salary: ['salary', 'payroll', 'paycheck', 'stipend', 'bonus'],
  Freelance: ['freelance', 'client', 'invoice', 'consulting', 'gig', 'project'],
  Other: ['other', 'misc', 'gift', 'donation'],
};

function detectCategory(text: string, isIncome: boolean): Category {
  const lower = text.toLowerCase();
  for (const [cat, keywords] of Object.entries(CATEGORY_KEYWORDS) as [
    Category,
    string[],
  ][]) {
    if (keywords.some((kw) => new RegExp(`\\b${kw}\\b`, 'i').test(lower))) {
      return cat;
    }
  }
  return isIncome ? 'Salary' : 'Other';
}

function detectPaymentMethod(text: string): PaymentMethod {
  const lower = text.toLowerCase();
  if (/\b(card|credit|debit|visa|mastercard)\b/.test(lower)) return 'Card';
  if (/\b(cash|wallet)\b/.test(lower)) return 'Cash';
  if (/\b(bank\s*transfer|neft|imps|rtgs|nach)\b/.test(lower)) return 'Bank Transfer';
  return 'UPI';
}

function extractAmount(text: string): number | null {
  const cleaned = text.replace(/,/g, '');
  const match = cleaned.match(/(?:₹|\$|€|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)/i);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function cleanNoteFromInput(raw: string, amount: number): string {
  const withoutVerb = raw
    .replace(
      /^(spent|paid|bought|add|log|record|received|got|earned|income|expense)\s+/i,
      ''
    )
    .replace(new RegExp(`(?:₹|\\$|€|rs\\.?|inr)?\\s*${amount}(?:\\.\\d+)?`, 'i'), '')
    .replace(/\b(on|for|via|by|using|with|from|to|in|upi|card|cash)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!withoutVerb) return '';
  return withoutVerb.charAt(0).toUpperCase() + withoutVerb.slice(1);
}

export function processFinanceMessage(
  input: string,
  context: {
    transactions: Transaction[];
    budgets: BudgetMap;
    currency: CurrencyCode;
  }
): ChatActionResult {
  const text = input.trim();
  const lower = text.toLowerCase();
  const { transactions, budgets, currency } = context;

  const now = new Date();
  const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const currentMonthTx = transactions.filter(
    (tx) => getMonthKey(tx.date) === currentMonthKey
  );

  const monthIncome = currentMonthTx
    .filter((tx) => tx.type === 'income')
    .reduce((sum, tx) => sum + tx.amount, 0);
  const monthExpenses = currentMonthTx
    .filter((tx) => tx.type === 'expense')
    .reduce((sum, tx) => sum + tx.amount, 0);
  const totalBalance = transactions.reduce(
    (sum, tx) => (tx.type === 'income' ? sum + tx.amount : sum - tx.amount),
    0
  );

  // 1. Update budget intent: "set food budget to 12000" / "budget bills 18000"
  const budgetSetMatch = lower.match(
    /(?:set|update|change)\s+([a-z]+)\s+budget\s+(?:to\s+)?(?:₹|\$|€|rs\.?)?\s*(\d[\d,]*)/i
  );
  if (budgetSetMatch) {
    const rawCat = budgetSetMatch[1];
    const limit = Number(budgetSetMatch[2].replace(/,/g, ''));
    const matchedCategory = EXPENSE_CATEGORIES.find(
      (c) => c.toLowerCase() === rawCat.toLowerCase()
    );

    if (matchedCategory && limit >= 0) {
      return {
        budgetToUpdate: { category: matchedCategory, limit },
        reply: {
          text: `Updated your ${matchedCategory} monthly cap to ${formatCurrency(limit, currency)}.`,
        },
      };
    }
  }

  // 2. Log transaction intent (contains an amount + spending/earning verb or quick shorthand like "450 coffee")
  const isQuestion =
    /^(how|what|which|where|show|check|tell|list|summary|total|balance|budget|save|savings|top|biggest)/i.test(
      lower
    ) || lower.endsWith('?');

  const amount = extractAmount(text);
  const hasActionVerb =
    /\b(spent|paid|bought|add|log|record|received|got|earned|credited)\b/i.test(lower);

  if (!isQuestion && amount !== null && (hasActionVerb || text.split(/\s+/).length <= 6)) {
    const isIncome =
      /\b(received|got|earned|credited|income|salary|freelance|invoice|bonus)\b/i.test(
        lower
      ) && !/\b(spent|paid|bought)\b/i.test(lower);

    const category = detectCategory(text, isIncome);
    const paymentMethod = detectPaymentMethod(text);
    const note = cleanNoteFromInput(text, amount) || `${category} entry`;

    const txInput: TransactionInput = {
      type: isIncome ? 'income' : 'expense',
      amount,
      category,
      date: getTodayISO(),
      paymentMethod,
      note,
    };

    return {
      transactionToAdd: txInput,
      reply: {
        text: `Logged ${isIncome ? 'income' : 'expense'} under ${category}.`,
        loggedTransaction: txInput,
      },
    };
  }

  // 3. Category-specific spending query: "how much did I spend on food?"
  const mentionedCategory = ALL_CATEGORIES.find((cat) =>
    new RegExp(`\\b${cat.toLowerCase()}\\b`, 'i').test(lower)
  );
  if (mentionedCategory && /(spend|spent|cost|total|much|expense|income)/i.test(lower)) {
    const catTx = currentMonthTx.filter((tx) => tx.category === mentionedCategory);
    const catTotal = catTx.reduce((sum, tx) => sum + tx.amount, 0);
    const cap = budgets[mentionedCategory];

    const stats: ChatMessage['stats'] = [
      {
        label: `${mentionedCategory} (this month)`,
        value: formatCurrency(catTotal, currency),
        tone: mentionedCategory === 'Salary' || mentionedCategory === 'Freelance' ? 'positive' : 'negative',
      },
      { label: 'Entries', value: String(catTx.length), tone: 'neutral' },
    ];

    if (cap && cap > 0) {
      const remaining = cap - catTotal;
      stats.push({
        label: remaining >= 0 ? 'Remaining cap' : 'Over budget',
        value: formatCurrency(Math.abs(remaining), currency),
        tone: remaining >= 0 ? 'positive' : 'negative',
      });
    }

    return {
      reply: {
        text:
          catTx.length > 0
            ? `Here is your ${mentionedCategory} activity for this month.`
            : `No ${mentionedCategory} entries logged so far this month.`,
        stats,
      },
    };
  }

  // 4. Budget status query
  if (/\b(budget|budgets|limit|cap|overspend|overspending)\b/i.test(lower)) {
    const rows = EXPENSE_CATEGORIES.map((cat) => {
      const spent = currentMonthTx
        .filter((tx) => tx.type === 'expense' && tx.category === cat)
        .reduce((s, tx) => s + tx.amount, 0);
      const cap = budgets[cat] ?? 0;
      const pct = cap > 0 ? (spent / cap) * 100 : 0;
      return { cat, spent, cap, pct };
    }).sort((a, b) => b.pct - a.pct);

    const over = rows.filter((r) => r.pct > 95);
    const near = rows.filter((r) => r.pct >= 75 && r.pct <= 95);

    const summaryText =
      over.length > 0
        ? `${over.map((r) => r.cat).join(', ')} ${over.length === 1 ? 'is' : 'are'} past 95% of the monthly cap.`
        : near.length > 0
          ? `${near.map((r) => r.cat).join(', ')} ${near.length === 1 ? 'is' : 'are'} getting close to the limit.`
          : 'All categories are well within your monthly caps.';

    return {
      reply: {
        text: summaryText,
        stats: rows.slice(0, 4).map((r) => ({
          label: `${r.cat} (${Math.round(r.pct)}%)`,
          value: `${formatCurrency(r.spent, currency)} / ${formatCurrency(r.cap, currency)}`,
          tone: r.pct > 95 ? 'negative' : r.pct >= 75 ? 'neutral' : 'positive',
        })),
      },
    };
  }

  // 5. Top / biggest spending query
  if (/\b(top|biggest|largest|highest|most)\b/i.test(lower)) {
    const expenses = currentMonthTx
      .filter((tx) => tx.type === 'expense')
      .sort((a, b) => b.amount - a.amount);

    if (expenses.length === 0) {
      return {
        reply: { text: 'No expenses logged yet this month.' },
      };
    }

    const top3 = expenses.slice(0, 3);
    return {
      reply: {
        text: `Your largest expense this month is ${top3[0].note || top3[0].category}.`,
        stats: top3.map((tx) => ({
          label: `${tx.category} · ${tx.note || tx.paymentMethod}`,
          value: formatCurrency(tx.amount, currency),
          tone: 'negative' as const,
        })),
      },
    };
  }

  // 6. Balance / summary / savings query
  if (/\b(balance|summary|overview|save|savings|net|month|status|report)\b/i.test(lower)) {
    const savings = monthIncome - monthExpenses;
    const rate = monthIncome > 0 ? (savings / monthIncome) * 100 : 0;

    return {
      reply: {
        text: `Here’s where your numbers stand right now.`,
        stats: [
          {
            label: 'Total balance',
            value: formatCurrency(totalBalance, currency),
            tone: totalBalance >= 0 ? 'positive' : 'negative',
          },
          {
            label: 'This month in',
            value: formatCurrency(monthIncome, currency),
            tone: 'positive',
          },
          {
            label: 'This month out',
            value: formatCurrency(monthExpenses, currency),
            tone: 'negative',
          },
          {
            label: 'Savings rate',
            value: `${rate.toFixed(1)}%`,
            tone: rate >= 20 ? 'positive' : 'neutral',
          },
        ],
      },
    };
  }

  // Fallback helpful guide
  return {
    reply: {
      text: 'Try typing an expense directly like "spent 320 on coffee via UPI", updating a cap like "set food budget to 12000", or asking about your balance, budgets, or top spending.',
    },
  };
}

