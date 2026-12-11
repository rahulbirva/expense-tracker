import type { ExpenseDatabase, ExpenseRecord, PaymentMethod } from './db.js';
import {
  forwardHybridChatCompletion,
  type LlmConfig,
  type LlmProviderName,
} from './llm.js';

const ALL_CATEGORIES = [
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
] as const;

const PAYMENT_METHODS: PaymentMethod[] = [
  'UPI',
  'Card',
  'Cash',
  'Bank Transfer',
];

export type SupportedCurrency = 'INR' | 'USD' | 'EUR';

export type AssistantToolName =
  | 'set_balance'
  | 'adjust_balance'
  | 'add_transaction'
  | 'update_transaction'
  | 'delete_transaction'
  | 'set_budget'
  | 'query_summary';

export interface AssistantActionLog {
  tool: AssistantToolName;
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
  provider: LlmProviderName | 'assistant';
  model?: string;
  mutatingActionExecuted: boolean;
  updatedBalance: number;
  actions: AssistantActionLog[];
  loggedTransaction?: ExpenseRecord;
  stats?: AssistantStatRow[];
}

export interface AssistantChatInput {
  db: ExpenseDatabase;
  userId: string;
  message: string;
  history?: Array<{ role: string; text?: string; content?: string }>;
  currency?: SupportedCurrency;
  llmConfig?: LlmConfig;
}

interface ParsedToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

const VALID_TOOL_NAMES = new Set<string>([
  'set_balance',
  'adjust_balance',
  'add_transaction',
  'update_transaction',
  'delete_transaction',
  'set_budget',
  'query_summary',
]);

export const ASSISTANT_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'set_balance',
      description:
        'Set the user available balance to an exact amount (e.g. "set my balance to 12500").',
      parameters: {
        type: 'object',
        properties: {
          amount: { type: 'number', description: 'Exact balance amount to set' },
          note: { type: 'string', description: 'Optional reason/note' },
        },
        required: ['amount'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'adjust_balance',
      description:
        'Add or subtract funds from available balance (positive delta adds funds, negative delta subtracts funds).',
      parameters: {
        type: 'object',
        properties: {
          delta: {
            type: 'number',
            description: 'Positive amount to add or negative amount to subtract',
          },
          reason: { type: 'string', description: 'Optional reason (e.g. pocket money, salary)' },
        },
        required: ['delta'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'add_transaction',
      description:
        'Log a new expense or income transaction and update available_balance automatically.',
      parameters: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['expense', 'income'] },
          amount: { type: 'number', description: 'Positive transaction amount' },
          merchant: { type: 'string', description: 'Merchant, payee, or source name' },
          category: { type: 'string', enum: ALL_CATEGORIES },
          date: { type: 'string', description: 'YYYY-MM-DD date, defaults to today' },
          paymentMethod: { type: 'string', enum: PAYMENT_METHODS },
          notes: { type: 'string', description: 'Optional transaction notes' },
        },
        required: ['type', 'amount'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_transaction',
      description:
        'Update an existing transaction by id (from recent transactions) or by matching merchant/note if id is unknown.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Transaction ID from snapshot' },
          match_merchant: {
            type: 'string',
            description: 'Fallback merchant/note substring when exact id is uncertain',
          },
          amount: { type: 'number' },
          merchant: { type: 'string' },
          category: { type: 'string', enum: ALL_CATEGORIES },
          notes: { type: 'string' },
          type: { type: 'string', enum: ['expense', 'income'] },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_transaction',
      description:
        'Delete an existing transaction by id (or latest match by merchant/note) and refund/revert its impact on available_balance.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Transaction ID from snapshot' },
          match_merchant: {
            type: 'string',
            description: 'Fallback merchant/note substring when deleting latest matching entry',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'set_budget',
      description: 'Create or update a monthly spending budget limit for a category.',
      parameters: {
        type: 'object',
        properties: {
          category: { type: 'string', enum: ALL_CATEGORIES },
          limit: { type: 'number', description: 'Monthly budget limit (>= 0)' },
        },
        required: ['category', 'limit'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'query_summary',
      description:
        'Query actual spending, remaining available_balance, and category breakdown before answering financial summary questions.',
      parameters: {
        type: 'object',
        properties: {
          timeframe: {
            type: 'string',
            enum: ['today', 'week', 'month', 'all'],
          },
          category: { type: 'string' },
        },
      },
    },
  },
];

function formatMoney(amount: number, currency: SupportedCurrency = 'INR'): string {
  const sym = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : '₹';
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  return `${sign}${sym}${abs.toLocaleString(locale, {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function getTodayISO(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizeCategory(raw: unknown, fallback = 'Other'): string {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  const cleaned = raw.trim().toLowerCase();
  const exact = ALL_CATEGORIES.find((c) => c.toLowerCase() === cleaned);
  if (exact) return exact;
  if (cleaned.includes('grocer') || cleaned.includes('kirana')) {
    return 'Groceries';
  }
  if (cleaned.includes('transfer') || cleaned.includes('friend') || cleaned.includes('family')) {
    return 'Transfer';
  }
  if (cleaned.includes('food') || cleaned.includes('dining')) {
    return 'Food';
  }
  if (cleaned.includes('travel') || cleaned.includes('cab') || cleaned.includes('fuel')) {
    return 'Transport';
  }
  if (cleaned.includes('bill') || cleaned.includes('util') || cleaned.includes('rent')) {
    return 'Bills';
  }
  if (cleaned.includes('shop') || cleaned.includes('cloth')) {
    return 'Shopping';
  }
  if (cleaned.includes('health') || cleaned.includes('med')) {
    return 'Health';
  }
  if (cleaned.includes('invest') || cleaned.includes('sip') || cleaned.includes('fund')) {
    return 'Investments';
  }
  if (cleaned.includes('upi')) return 'UPI';
  if (cleaned.includes('salary')) return 'Salary';
  if (cleaned.includes('freelance')) return 'Freelance';
  return fallback;
}

function normalizePaymentMethod(raw: unknown): PaymentMethod {
  if (typeof raw !== 'string') return 'UPI';
  const lower = raw.trim().toLowerCase();
  if (lower.includes('card')) return 'Card';
  if (lower.includes('cash')) return 'Cash';
  if (lower.includes('bank') || lower.includes('neft') || lower.includes('imps')) {
    return 'Bank Transfer';
  }
  return 'UPI';
}

function resolveTargetTransaction(
  transactions: ExpenseRecord[],
  idOrQuery?: unknown,
  matchMerchant?: unknown
): ExpenseRecord | null {
  if (typeof idOrQuery === 'string' && idOrQuery.trim()) {
    const cleanId = idOrQuery.trim();
    const byId = transactions.find((t) => t.id === cleanId);
    if (byId) return byId;
  }

  const query =
    typeof matchMerchant === 'string' && matchMerchant.trim()
      ? matchMerchant.trim().toLowerCase()
      : typeof idOrQuery === 'string' && idOrQuery.trim()
        ? idOrQuery.trim().toLowerCase()
        : '';

  if (!query) return null;

  return (
    transactions.find((t) => {
      const haystack = `${t.merchant} ${t.note} ${t.description} ${t.category}`.toLowerCase();
      return haystack.includes(query);
    }) ?? null
  );
}

function buildCompactSnapshot(
  availableBalance: number,
  budgets: Record<string, number>,
  transactions: ExpenseRecord[],
  currency: SupportedCurrency
): string {
  const today = getTodayISO();
  const currentMonth = today.slice(0, 7);
  const monthTx = transactions.filter((t) => t.date.startsWith(currentMonth));
  const monthIncome = monthTx
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + t.amount, 0);
  const monthExpenses = monthTx
    .filter((t) => t.type === 'expense')
    .reduce((sum, t) => sum + t.amount, 0);

  const budgetEntries = Object.entries(budgets);
  const budgetSummary =
    budgetEntries.length > 0
      ? budgetEntries
          .map(([cat, cap]) => {
            const spent = monthTx
              .filter((t) => t.type === 'expense' && t.category === cat)
              .reduce((s, t) => s + t.amount, 0);
            return `- ${cat}: cap ${formatMoney(cap, currency)}, spent this month ${formatMoney(spent, currency)}`;
          })
          .join('\n')
      : 'No active category budgets configured.';

  const recentLines = transactions
    .slice(0, 15)
    .map(
      (t) =>
        `id=${t.id} | ${t.date} | ${t.type} | ${formatMoney(t.amount, currency)} | ${t.category} | ${t.paymentMethod} | ${t.merchant || t.note || 'Untitled'}`
    )
    .join('\n');

  return [
    `Today: ${today}`,
    `Currency: ${currency}`,
    `Current available_balance: ${formatMoney(availableBalance, currency)} (${availableBalance})`,
    `This month income: ${formatMoney(monthIncome, currency)}, expenses: ${formatMoney(monthExpenses, currency)}`,
    `Active budgets:\n${budgetSummary}`,
    `Last ${Math.min(15, transactions.length)} transactions (newest first):\n${recentLines || 'None'}`,
  ].join('\n\n');
}

function extractJsonActionFallback(content: string): {
  calls: ParsedToolCall[];
  inlineReply?: string;
} {
  const trimmed = content.trim();
  if (!trimmed) return { calls: [] };

  const candidates: string[] = [];
  const fencedRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let fencedMatch: RegExpExecArray | null;
  while ((fencedMatch = fencedRegex.exec(trimmed)) !== null) {
    if (fencedMatch[1]) candidates.push(fencedMatch[1].trim());
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  const firstBracket = trimmed.indexOf('[');
  const lastBracket = trimmed.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    candidates.push(trimmed.slice(firstBracket, lastBracket + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      const calls: ParsedToolCall[] = [];
      let inlineReply: string | undefined;

      const pushEntry = (entry: unknown, idx: number) => {
        if (!entry || typeof entry !== 'object') return;
        const obj = entry as Record<string, unknown>;
        const rawName =
          typeof obj.tool === 'string'
            ? obj.tool
            : typeof obj.action === 'string'
              ? obj.action
              : typeof obj.name === 'string'
                ? obj.name
                : '';
        if (!VALID_TOOL_NAMES.has(rawName)) return;

        const rawArgs =
          (obj.arguments as Record<string, unknown> | undefined) ??
          (obj.args as Record<string, unknown> | undefined) ??
          (obj.parameters as Record<string, unknown> | undefined) ??
          (obj.params as Record<string, unknown> | undefined);

        const args: Record<string, unknown> =
          rawArgs && typeof rawArgs === 'object' ? { ...rawArgs } : { ...obj };
        delete args.tool;
        delete args.action;
        delete args.name;
        delete args.reply;
        delete args.message;

        calls.push({
          id: `json_call_${idx}`,
          name: rawName,
          args,
        });
      };

      if (Array.isArray(parsed)) {
        parsed.forEach((item, i) => pushEntry(item, i));
      } else if (parsed && typeof parsed === 'object') {
        const root = parsed as Record<string, unknown>;
        if (typeof root.reply === 'string' && root.reply.trim()) {
          inlineReply = root.reply.trim();
        }
        if (Array.isArray(root.actions)) {
          root.actions.forEach((item, i) => pushEntry(item, i));
        } else if (Array.isArray(root.tool_calls)) {
          root.tool_calls.forEach((item, i) => {
            if (item && typeof item === 'object') {
              const tc = item as Record<string, unknown>;
              if (tc.function && typeof tc.function === 'object') {
                const fn = tc.function as Record<string, unknown>;
                const parsedArgs =
                  typeof fn.arguments === 'string'
                    ? (JSON.parse(fn.arguments) as Record<string, unknown>)
                    : (fn.arguments as Record<string, unknown> | undefined);
                if (typeof fn.name === 'string' && parsedArgs) {
                  pushEntry({ tool: fn.name, arguments: parsedArgs }, i);
                  return;
                }
              }
            }
            pushEntry(item, i);
          });
        } else {
          pushEntry(root, 0);
        }
      }

      if (calls.length > 0) {
        return { calls, inlineReply };
      }
    } catch {
      // Try next JSON candidate
    }
  }

  return { calls: [] };
}

function deterministicOfflineFallback(message: string): ParsedToolCall[] {
  const lower = message.trim().toLowerCase();
  const amountMatch = message.replace(/,/g, '').match(/(\d+(?:\.\d{1,2})?)/);
  const amount = amountMatch ? Number(amountMatch[1]) : NaN;

  if (
    /\bset\b.*\bbalance\b|\bbalance\s+to\b/.test(lower) &&
    Number.isFinite(amount) &&
    amount >= 0
  ) {
    return [{ id: 'offline_1', name: 'set_balance', args: { amount } }];
  }

  if (
    /\b(add|top\s*up|got|deposit)\b.*\b(balance|funds?|wallet)\b|\b(add|subtract|deduct)\s+(?:₹|rs\.?|inr)?\s*\d+/.test(
      lower
    ) &&
    Number.isFinite(amount) &&
    amount > 0
  ) {
    const isSubtract = /\b(subtract|deduct|remove|minus)\b/.test(lower);
    return [
      {
        id: 'offline_2',
        name: 'adjust_balance',
        args: { delta: isSubtract ? -amount : amount, reason: message.trim() },
      },
    ];
  }

  if (
    /\b(balance|summary|spent|spending|how much|budget)\b/.test(lower) &&
    !/\b(set|change|update|delete|remove|log|add)\b/.test(lower)
  ) {
    return [
      {
        id: 'offline_3',
        name: 'query_summary',
        args: { timeframe: 'month' },
      },
    ];
  }

  return [];
}

async function executeAssistantCalls(params: {
  db: ExpenseDatabase;
  userId: string;
  calls: ParsedToolCall[];
  currency: SupportedCurrency;
}): Promise<{
  mutatingActionExecuted: boolean;
  actions: AssistantActionLog[];
  toolOutputs: Array<{ id: string; name: string; output: Record<string, unknown> }>;
  loggedTransaction?: ExpenseRecord;
  stats: AssistantStatRow[];
}> {
  const { db, userId, calls, currency } = params;
  let mutatingActionExecuted = false;
  const actions: AssistantActionLog[] = [];
  const toolOutputs: Array<{
    id: string;
    name: string;
    output: Record<string, unknown>;
  }> = [];
  let loggedTransaction: ExpenseRecord | undefined;
  const stats: AssistantStatRow[] = [];

  for (const call of calls) {
    const { name, args } = call;
    try {
      if (name === 'set_balance') {
        const amount = Number(args.amount);
        if (!Number.isFinite(amount)) {
          throw new Error('Invalid balance amount');
        }
        const note =
          typeof args.note === 'string' && args.note.trim()
            ? args.note.trim()
            : 'Updated via AI assistant';
        const updated = await db.updateAvailableBalance(userId, {
          mode: 'set',
          amount,
          note,
        });
        mutatingActionExecuted = true;
        const summary = `Set available balance to ${formatMoney(updated.available_balance, currency)}`;
        actions.push({ tool: 'set_balance', summary, mutated: true });
        toolOutputs.push({ id: call.id, name, output: { ok: true, ...updated } });
      } else if (name === 'adjust_balance') {
        const delta = Number(args.delta);
        if (!Number.isFinite(delta) || Math.abs(delta) < 0.005) {
          throw new Error('Non-zero delta is required');
        }
        const reason =
          typeof args.reason === 'string' && args.reason.trim()
            ? args.reason.trim()
            : typeof args.note === 'string' && args.note.trim()
              ? args.note.trim()
              : 'Balance adjustment via AI assistant';
        const updated = await db.updateAvailableBalance(userId, {
          mode: delta >= 0 ? 'add' : 'subtract',
          amount: Math.abs(delta),
          note: reason,
        });
        mutatingActionExecuted = true;
        const summary = `${delta >= 0 ? 'Added' : 'Subtracted'} ${formatMoney(Math.abs(delta), currency)} (${reason}); new balance ${formatMoney(updated.available_balance, currency)}`;
        actions.push({ tool: 'adjust_balance', summary, mutated: true });
        toolOutputs.push({ id: call.id, name, output: { ok: true, ...updated, reason } });
      } else if (name === 'add_transaction') {
        const amount = Number(args.amount);
        if (!Number.isFinite(amount) || amount <= 0) {
          throw new Error('Positive amount is required');
        }
        const type = args.type === 'income' ? 'income' : 'expense';
        const category = normalizeCategory(
          args.category,
          type === 'income' ? 'Salary' : 'Other'
        );
        const rawNotes =
          typeof args.notes === 'string'
            ? args.notes.trim()
            : typeof args.note === 'string'
              ? args.note.trim()
              : '';
        const merchant =
          typeof args.merchant === 'string' && args.merchant.trim()
            ? args.merchant.trim()
            : rawNotes || category;
        const notes = rawNotes || merchant;
        const date =
          typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date)
            ? args.date
            : getTodayISO();
        const paymentMethod = normalizePaymentMethod(args.paymentMethod);

        const saved = await db.insertExpense({
          userId,
          type,
          amount,
          merchant,
          description: notes,
          note: notes,
          category,
          date,
          paymentMethod,
          source: 'AI Assistant',
        });
        const updatedBalance = await db.getAvailableBalance(userId);
        mutatingActionExecuted = true;
        loggedTransaction = saved;
        const summary = `Logged ${type} ${formatMoney(saved.amount, currency)} (${saved.merchant}) under ${saved.category}`;
        actions.push({ tool: 'add_transaction', summary, mutated: true });
        toolOutputs.push({
          id: call.id,
          name,
          output: { ok: true, transaction: saved, updatedBalance },
        });
      } else if (name === 'update_transaction') {
        const transactions = await db.listExpenses(userId);
        const target = resolveTargetTransaction(
          transactions,
          args.id,
          args.match_merchant ?? args.merchant ?? args.notes ?? args.note
        );
        if (!target) {
          throw new Error('Matching transaction not found');
        }
        const amount =
          args.amount !== undefined && Number.isFinite(Number(args.amount)) && Number(args.amount) > 0
            ? Number(args.amount)
            : undefined;
        const merchant =
          typeof args.merchant === 'string' && args.merchant.trim()
            ? args.merchant.trim()
            : undefined;
        const rawNotes =
          typeof args.notes === 'string'
            ? args.notes.trim()
            : typeof args.note === 'string'
              ? args.note.trim()
              : undefined;
        const category =
          typeof args.category === 'string' && args.category.trim()
            ? normalizeCategory(args.category, target.category)
            : undefined;
        const type =
          args.type === 'income'
            ? 'income'
            : args.type === 'expense'
              ? 'expense'
              : undefined;

        const updated = await db.updateExpense(
          target.id,
          {
            type,
            amount,
            merchant,
            note: rawNotes ?? merchant,
            description: rawNotes ?? merchant,
            category,
          },
          userId
        );
        if (!updated) {
          throw new Error('Failed to update transaction');
        }
        const updatedBalance = await db.getAvailableBalance(userId);
        mutatingActionExecuted = true;
        loggedTransaction = updated;
        const summary = `Updated "${updated.merchant || updated.note}" to ${formatMoney(updated.amount, currency)} (${updated.category})`;
        actions.push({ tool: 'update_transaction', summary, mutated: true });
        toolOutputs.push({
          id: call.id,
          name,
          output: { ok: true, transaction: updated, updatedBalance },
        });
      } else if (name === 'delete_transaction') {
        const transactions = await db.listExpenses(userId);
        const target = resolveTargetTransaction(
          transactions,
          args.id,
          args.match_merchant ?? args.merchant ?? args.query
        );
        if (!target) {
          throw new Error('Matching transaction not found');
        }
        const deleted = await db.deleteExpense(target.id, userId);
        if (!deleted) {
          throw new Error('Transaction could not be deleted');
        }
        const updatedBalance = await db.getAvailableBalance(userId);
        mutatingActionExecuted = true;
        const summary = `Deleted "${target.merchant || target.note || target.category}" (${formatMoney(target.amount, currency)}); updated balance ${formatMoney(updatedBalance, currency)}`;
        actions.push({ tool: 'delete_transaction', summary, mutated: true });
        toolOutputs.push({
          id: call.id,
          name,
          output: { ok: true, deletedId: target.id, deleted: target, updatedBalance },
        });
      } else if (name === 'set_budget') {
        const category = normalizeCategory(args.category, 'Other');
        const limit = Number(args.limit);
        if (!Number.isFinite(limit) || limit < 0) {
          throw new Error('Non-negative budget limit is required');
        }
        await db.setBudget(category, limit, userId);
        mutatingActionExecuted = true;
        const summary = `Set ${category} monthly budget to ${formatMoney(limit, currency)}`;
        actions.push({ tool: 'set_budget', summary, mutated: true });
        toolOutputs.push({
          id: call.id,
          name,
          output: { ok: true, category, limit },
        });
      } else if (name === 'query_summary') {
        const timeframeRaw =
          typeof args.timeframe === 'string'
            ? args.timeframe.trim().toLowerCase()
            : 'month';
        const timeframe: 'today' | 'week' | 'month' | 'all' =
          timeframeRaw === 'today' ||
          timeframeRaw === 'week' ||
          timeframeRaw === 'all'
            ? timeframeRaw
            : 'month';
        const categoryFilter =
          typeof args.category === 'string' && args.category.trim()
            ? normalizeCategory(args.category, '')
            : '';

        const [balance, budgets, allTx] = await Promise.all([
          db.getAvailableBalance(userId),
          db.getBudgets(userId),
          db.listExpenses(userId),
        ]);

        const now = new Date();
        const todayIso = getTodayISO(now);
        const monthPrefix = todayIso.slice(0, 7);
        const weekCutoff = new Date(now.getTime() - 7 * 86_400_000)
          .toISOString()
          .slice(0, 10);

        const filtered = allTx.filter((tx) => {
          if (timeframe === 'today' && tx.date !== todayIso) return false;
          if (timeframe === 'week' && tx.date < weekCutoff) return false;
          if (timeframe === 'month' && !tx.date.startsWith(monthPrefix)) return false;
          if (
            categoryFilter &&
            tx.category.toLowerCase() !== categoryFilter.toLowerCase()
          ) {
            return false;
          }
          return true;
        });

        let totalIncome = 0;
        let totalExpenses = 0;
        const byCategory: Record<string, number> = {};
        for (const tx of filtered) {
          if (tx.type === 'income') {
            totalIncome += tx.amount;
          } else {
            totalExpenses += tx.amount;
            byCategory[tx.category] = Number(
              ((byCategory[tx.category] ?? 0) + tx.amount).toFixed(2)
            );
          }
        }

        stats.push(
          {
            label: 'Available Balance',
            value: formatMoney(balance, currency),
            tone: balance >= 0 ? 'positive' : 'negative',
          },
          {
            label: `${timeframe === 'all' ? 'Total' : timeframe[0].toUpperCase() + timeframe.slice(1)} Expenses`,
            value: formatMoney(totalExpenses, currency),
            tone: 'negative',
          },
          {
            label: `${timeframe === 'all' ? 'Total' : timeframe[0].toUpperCase() + timeframe.slice(1)} Income`,
            value: formatMoney(totalIncome, currency),
            tone: 'positive',
          }
        );

        const summary = `Queried ${timeframe}${categoryFilter ? ` (${categoryFilter})` : ''} summary`;
        actions.push({ tool: 'query_summary', summary, mutated: false });
        toolOutputs.push({
          id: call.id,
          name,
          output: {
            ok: true,
            timeframe,
            category: categoryFilter || null,
            available_balance: balance,
            totalIncome: Number(totalIncome.toFixed(2)),
            totalExpenses: Number(totalExpenses.toFixed(2)),
            transactionCount: filtered.length,
            byCategory,
            budgets,
          },
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Tool execution error';
      toolOutputs.push({
        id: call.id,
        name,
        output: { ok: false, error: msg },
      });
    }
  }

  return {
    mutatingActionExecuted,
    actions,
    toolOutputs,
    loggedTransaction,
    stats,
  };
}

export async function runFinanceAssistant(
  input: AssistantChatInput
): Promise<AssistantChatResponse> {
  const {
    db,
    userId,
    message,
    history = [],
    currency = 'INR',
    llmConfig,
  } = input;

  const [initialBalance, budgets, transactions] = await Promise.all([
    db.getAvailableBalance(userId),
    db.getBudgets(userId),
    db.listExpenses(userId),
  ]);

  const snapshot = buildCompactSnapshot(
    initialBalance,
    budgets,
    transactions,
    currency
  );

  const systemPrompt = `You are LedgerFlow AI, a concise personal finance assistant with full control over the user's ledger, budgets, and available_balance.
Use the provided tools whenever the user asks to check balances/spending or modify balances, transactions, or budgets.
When resolving "last <merchant>" for update_transaction or delete_transaction, match the newest entry from the snapshot and pass its id (or match_merchant if unsure).
If a model cannot invoke native tools, respond with strict JSON ONLY: {"tool":"<tool_name>","arguments":{...},"reply":"<short confirmation>"} (or {"actions":[...],"reply":"..."}).
Keep natural-language answers brief, exact, and grounded in the real numbers below.

USER ACCOUNT SNAPSHOT:
${snapshot}`;

  const cleanHistory = history
    .map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: (m.content ?? m.text ?? '').trim(),
    }))
    .filter((m) => m.content.length > 0)
    .slice(-8);

  const baseMessages: Array<Record<string, unknown>> = [
    { role: 'system', content: systemPrompt },
    ...cleanHistory,
    { role: 'user', content: message.trim() },
  ];

  // Attempt native tool-calling first
  let llmRes = await forwardHybridChatCompletion(
    {
      temperature: 0.1,
      messages: baseMessages,
      tools: ASSISTANT_TOOLS,
      tool_choice: 'auto',
    },
    llmConfig
  );

  // Fallback for smaller Ollama models returning 400 when `tools` is unsupported
  const errMsg = JSON.stringify(llmRes.body?.error ?? '').toLowerCase();
  if (llmRes.status === 400 && (errMsg.includes('tool') || errMsg.includes('function'))) {
    llmRes = await forwardHybridChatCompletion(
      {
        temperature: 0.1,
        messages: baseMessages,
      },
      llmConfig
    );
  }

  const choices = Array.isArray(llmRes.body?.choices)
    ? (llmRes.body.choices as Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{
            id?: string;
            function?: { name?: string; arguments?: string | Record<string, unknown> };
          }>;
        };
      }>)
    : [];

  const firstMessage = choices[0]?.message;
  const rawContent =
    typeof firstMessage?.content === 'string' ? firstMessage.content.trim() : '';

  const parsedCalls: ParsedToolCall[] = [];
  let inlineJsonReply: string | undefined;

  if (Array.isArray(firstMessage?.tool_calls) && firstMessage.tool_calls.length > 0) {
    firstMessage.tool_calls.forEach((tc, idx) => {
      const fnName = tc.function?.name;
      if (!fnName || !VALID_TOOL_NAMES.has(fnName)) return;
      const rawArgs = tc.function?.arguments;
      let argsObj: Record<string, unknown> = {};
      if (typeof rawArgs === 'string') {
        try {
          argsObj = JSON.parse(rawArgs) as Record<string, unknown>;
        } catch {
          argsObj = {};
        }
      } else if (rawArgs && typeof rawArgs === 'object') {
        argsObj = rawArgs;
      }
      parsedCalls.push({
        id: tc.id || `call_${idx}`,
        name: fnName,
        args: argsObj,
      });
    });
  } else if (rawContent && llmRes.provider !== 'deterministic') {
    const extracted = extractJsonActionFallback(rawContent);
    parsedCalls.push(...extracted.calls);
    inlineJsonReply = extracted.inlineReply;
  } else if (llmRes.provider === 'deterministic') {
    parsedCalls.push(...deterministicOfflineFallback(message));
  }

  let mutatingActionExecuted = false;
  let actions: AssistantActionLog[] = [];
  let loggedTransaction: ExpenseRecord | undefined;
  let stats: AssistantStatRow[] = [];
  let finalReply = rawContent;

  if (parsedCalls.length > 0) {
    const execResult = await executeAssistantCalls({
      db,
      userId,
      calls: parsedCalls,
      currency,
    });
    mutatingActionExecuted = execResult.mutatingActionExecuted;
    actions = execResult.actions;
    loggedTransaction = execResult.loggedTransaction;
    stats = execResult.stats;

    if (inlineJsonReply) {
      finalReply = inlineJsonReply;
    } else if (
      Array.isArray(firstMessage?.tool_calls) &&
      firstMessage.tool_calls.length > 0 &&
      execResult.toolOutputs.length > 0
    ) {
      // Complete tool-calling turn so the model writes a grounded confirmation
      const followUpMessages: Array<Record<string, unknown>> = [
        ...baseMessages,
        {
          role: 'assistant',
          content: rawContent || null,
          tool_calls: firstMessage.tool_calls,
        },
        ...execResult.toolOutputs.map((out) => ({
          role: 'tool',
          tool_call_id: out.id,
          name: out.name,
          content: JSON.stringify(out.output),
        })),
      ];

      const followUp = await forwardHybridChatCompletion(
        {
          temperature: 0.1,
          messages: followUpMessages,
        },
        llmConfig
      );
      const followUpChoices = Array.isArray(followUp.body?.choices)
        ? (followUp.body.choices as Array<{ message?: { content?: string | null } }>)
        : [];
      const followUpText = followUpChoices[0]?.message?.content?.trim();
      if (followUpText && followUp.provider !== 'deterministic') {
        finalReply = followUpText;
      } else {
        finalReply = '';
      }
    } else if (rawContent.startsWith('{') || rawContent.startsWith('[') || rawContent.includes('```')) {
      // Avoid dumping raw JSON back to user if JSON action fallback ran cleanly
      finalReply = '';
    }
  }

  const updatedBalance = await db.getAvailableBalance(userId);

  if (!finalReply || llmRes.provider === 'deterministic') {
    if (actions.length > 0) {
      finalReply = actions.map((a) => a.summary).join(' · ');
    } else if (llmRes.provider === 'deterministic') {
      finalReply = `Your current available balance is ${formatMoney(updatedBalance, currency)}. Configure Ollama or Groq to chat with natural language queries.`;
    } else {
      finalReply = 'Done.';
    }
  }

  return {
    reply: finalReply,
    provider: llmRes.provider,
    model:
      typeof llmRes.body?.model === 'string' ? llmRes.body.model : undefined,
    mutatingActionExecuted,
    updatedBalance,
    actions,
    loggedTransaction,
    ...(stats.length > 0 ? { stats } : {}),
  };
}
