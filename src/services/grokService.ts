import {
  ALL_CATEGORIES,
  EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
  type BudgetMap,
  type Category,
  type CurrencyCode,
  type PaymentMethod,
  type Transaction,
  type TransactionInput,
} from '../types';
import { buildApiUrl } from './apiService';
import type { ChatActionResult, ChatMessage } from '../utils/chatEngine';
import { formatCurrency, getMonthKey, getTodayISO } from '../utils/formatters';

export const GROK_MODELS = [
  { id: 'qwen2.5:7b', label: 'Qwen 2.5 7B (Local Ollama)', provider: 'ollama' },
  { id: 'llama3.1:latest', label: 'Llama 3.1 (Local Ollama)', provider: 'ollama' },
  { id: 'llama3:latest', label: 'Llama 3 (Local Ollama)', provider: 'ollama' },
  { id: 'mistral:latest', label: 'Mistral (Local Ollama)', provider: 'ollama' },
  { id: 'phi3:latest', label: 'Phi 3 (Local Ollama)', provider: 'ollama' },
  { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B (Groq)', provider: 'groq' },
  { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B (Groq)', provider: 'groq' },
  { id: 'grok-3-mini', label: 'Grok 3 Mini (xAI)', provider: 'xai' },
  { id: 'grok-3', label: 'Grok 3 (xAI)', provider: 'xai' },
] as const;

export type AiProvider = 'ollama' | 'groq' | 'xai';

export function resolveGrokApiKey(savedKey?: string): string {
  return (savedKey?.trim() || import.meta.env.VITE_XAI_API_KEY || '').trim();
}

export function detectProvider(apiKey?: string): AiProvider {
  const key = (apiKey || '').trim();
  if (key.startsWith('gsk_')) return 'groq';
  if (key.length > 0) return 'xai';
  return 'ollama';
}

function isCloudOnlyModel(model: string): boolean {
  return (
    model.startsWith('grok-') ||
    model.startsWith('openai/') ||
    model.startsWith('qwen/qwen3.8')
  );
}

export function resolveEndpointAndModel(
  apiKey?: string,
  preferredModel?: string
): {
  endpoint: string;
  model: string;
  provider: AiProvider;
  providerLabel: string;
} {
  const provider = detectProvider(apiKey);
  const envModel = (import.meta.env.VITE_GROK_MODEL || '').trim();
  const envBase = (import.meta.env.VITE_GROK_BASE_URL || '').trim();
  const rawModel = (preferredModel?.trim() || envModel || '').trim();

  if (provider === 'ollama') {
    let endpoint = buildApiUrl('/api/ai/chat');
    if (
      envBase &&
      !envBase.includes('api.groq.com') &&
      !envBase.includes('api.x.ai')
    ) {
      endpoint = envBase.startsWith('/')
        ? buildApiUrl(envBase)
        : envBase.endsWith('/chat/completions')
          ? envBase
          : `${envBase.replace(/\/+$/, '')}/v1/chat/completions`;
    }

    const fallbackEnvModel =
      envModel && !isCloudOnlyModel(envModel) ? envModel : 'qwen2.5:7b';
    const model =
      !rawModel || isCloudOnlyModel(rawModel) ? fallbackEnvModel : rawModel;

    return { endpoint, model, provider, providerLabel: 'Ollama' };
  }

  if (provider === 'groq') {
    const endpoint =
      envBase &&
      !envBase.includes('api.x.ai') &&
      !envBase.startsWith('/api/ai/') &&
      !envBase.includes('11434')
        ? envBase
        : 'https://api.groq.com/openai/v1/chat/completions';

    const model =
      !rawModel || rawModel.startsWith('grok-') || rawModel.startsWith('llama-')
        ? 'openai/gpt-oss-20b'
        : rawModel;

    return { endpoint, model, provider, providerLabel: 'Groq' };
  }

  const endpoint =
    envBase &&
    !envBase.includes('api.groq.com') &&
    !envBase.startsWith('/api/ai/') &&
    !envBase.includes('11434')
      ? envBase
      : 'https://api.x.ai/v1/chat/completions';

  const model =
    !rawModel || rawModel.startsWith('llama-') ? 'grok-3-mini' : rawModel;

  return { endpoint, model, provider, providerLabel: 'Grok' };
}

function buildFinanceContextSummary(
  transactions: Transaction[],
  budgets: BudgetMap,
  currency: CurrencyCode
): string {
  const now = new Date();
  const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const monthTx = transactions.filter((t) => getMonthKey(t.date) === currentMonthKey);

  const totalBalance = transactions.reduce(
    (sum, tx) => (tx.type === 'income' ? sum + tx.amount : sum - tx.amount),
    0
  );
  const monthIncome = monthTx
    .filter((t) => t.type === 'income')
    .reduce((s, t) => s + t.amount, 0);
  const monthExpenses = monthTx
    .filter((t) => t.type === 'expense')
    .reduce((s, t) => s + t.amount, 0);

  const budgetLines = EXPENSE_CATEGORIES.map((cat) => {
    const spent = monthTx
      .filter((t) => t.type === 'expense' && t.category === cat)
      .reduce((s, t) => s + t.amount, 0);
    const cap = budgets[cat] ?? 0;
    return `- ${cat}: spent ${formatCurrency(spent, currency)} / cap ${formatCurrency(cap, currency)}`;
  }).join('\n');

  const recentLines = transactions
    .slice(0, 15)
    .map(
      (tx) =>
        `${tx.date} | ${tx.type} | ${tx.category} | ${formatCurrency(tx.amount, currency)} | ${tx.paymentMethod} | ${tx.note}`
    )
    .join('\n');

  return [
    `Today's date: ${getTodayISO()}`,
    `Active currency: ${currency}`,
    `Total balance: ${formatCurrency(totalBalance, currency)}`,
    `This month income: ${formatCurrency(monthIncome, currency)}`,
    `This month expenses: ${formatCurrency(monthExpenses, currency)}`,
    `Monthly budgets:\n${budgetLines}`,
    `Recent transactions (newest first):\n${recentLines || 'None'}`,
  ].join('\n\n');
}

const GROK_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'add_transaction',
      description:
        'Add a new expense or income transaction to the user ledger when they ask to log, record, add, or say they spent/paid/received money.',
      parameters: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['expense', 'income'] },
          amount: { type: 'number', description: 'Positive numeric amount' },
          category: { type: 'string', enum: ALL_CATEGORIES },
          date: {
            type: 'string',
            description: 'Date in YYYY-MM-DD format, defaults to today',
          },
          paymentMethod: { type: 'string', enum: PAYMENT_METHODS },
          note: { type: 'string', description: 'Short human-readable note' },
        },
        required: ['type', 'amount', 'category'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_budget',
      description: 'Update the monthly spending cap for an expense category.',
      parameters: {
        type: 'object',
        properties: {
          category: { type: 'string', enum: EXPENSE_CATEGORIES },
          limit: { type: 'number', description: 'Monthly spending cap amount' },
        },
        required: ['category', 'limit'],
      },
    },
  },
];

interface GrokToolCall {
  function?: {
    name?: string;
    arguments?: string;
  };
}

interface GrokChoice {
  message?: {
    content?: string | null;
    tool_calls?: GrokToolCall[];
  };
}

export async function askGrokFinance(params: {
  apiKey?: string;
  model: string;
  history: ChatMessage[];
  userText: string;
  transactions: Transaction[];
  budgets: BudgetMap;
  currency: CurrencyCode;
}): Promise<ChatActionResult> {
  const { apiKey = '', model: preferredModel, history, userText, transactions, budgets, currency } = params;
  const { endpoint, model, provider, providerLabel } = resolveEndpointAndModel(apiKey, preferredModel);

  const systemPrompt = `You are Tally Desk, a concise, practical personal finance assistant embedded inside a personal expense tracker.
Keep replies brief, direct, and grounded in the user's real numbers below. Never use filler phrases, hype, or markdown walls of text.
Use the provided tools whenever the user wants to log a transaction or update a monthly budget cap.

USER LEDGER SNAPSHOT:
${buildFinanceContextSummary(transactions, budgets, currency)}`;

  const recentHistory = history
    .filter(
      (m) =>
        m.text.trim().length > 0 &&
        !m.text.startsWith('Grok API error:') &&
        !m.text.startsWith('Groq API error:') &&
        !m.text.startsWith('Ollama error:')
    )
    .slice(-8)
    .map((m) => ({
      role: m.role,
      content: m.text,
    }));

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }

  const baseMessages = [
    { role: 'system', content: systemPrompt },
    ...recentHistory,
    { role: 'user', content: userText },
  ];

  let response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      temperature: 0.3,
      messages: baseMessages,
      tools: GROK_TOOLS,
      tool_choice: 'auto',
    }),
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    if (
      provider === 'ollama' &&
      response.status === 400 &&
      errBody.toLowerCase().includes('support tools')
    ) {
      response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          temperature: 0.3,
          messages: baseMessages,
        }),
      });
    } else {
      let detail = `${providerLabel} API returned HTTP ${response.status}.`;
      try {
        const parsed = JSON.parse(errBody) as { error?: { message?: string } };
        if (parsed.error?.message) detail = parsed.error.message;
      } catch {
        // ignore non-JSON error body
      }
      throw new Error(detail);
    }
  }

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    let detail = `${providerLabel} API returned HTTP ${response.status}.`;
    try {
      const parsed = JSON.parse(errBody) as { error?: { message?: string } };
      if (parsed.error?.message) detail = parsed.error.message;
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(detail);
  }

  const data = (await response.json()) as { choices?: GrokChoice[] };
  const message = data.choices?.[0]?.message;

  let transactionToAdd: TransactionInput | undefined;
  let budgetToUpdate: { category: Category; limit: number } | undefined;

  if (message?.tool_calls && message.tool_calls.length > 0) {
    for (const call of message.tool_calls) {
      const fnName = call.function?.name;
      const rawArgs = call.function?.arguments;
      if (!fnName || !rawArgs) continue;

      try {
        const args = JSON.parse(rawArgs) as Record<string, unknown>;

        if (fnName === 'add_transaction') {
          const amount = Number(args.amount);
          const type = args.type === 'income' ? 'income' : 'expense';
          const category = ALL_CATEGORIES.includes(args.category as Category)
            ? (args.category as Category)
            : 'Other';
          const paymentMethod = PAYMENT_METHODS.includes(
            args.paymentMethod as PaymentMethod
          )
            ? (args.paymentMethod as PaymentMethod)
            : 'UPI';
          const date =
            typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date)
              ? args.date
              : getTodayISO();
          const note =
            typeof args.note === 'string' && args.note.trim()
              ? args.note.trim()
              : `${category} entry`;

          if (Number.isFinite(amount) && amount > 0) {
            transactionToAdd = {
              type,
              amount,
              category,
              date,
              paymentMethod,
              note,
            };
          }
        } else if (fnName === 'update_budget') {
          const category = EXPENSE_CATEGORIES.includes(args.category as Category)
            ? (args.category as Category)
            : null;
          const limit = Number(args.limit);
          if (category && Number.isFinite(limit) && limit >= 0) {
            budgetToUpdate = { category, limit };
          }
        }
      } catch {
        // ignore malformed tool args
      }
    }
  }

  let replyText = message?.content?.trim() || '';
  if (!replyText && transactionToAdd) {
    replyText = `Logged ${transactionToAdd.type} of ${formatCurrency(transactionToAdd.amount, currency)} under ${transactionToAdd.category}.`;
  } else if (!replyText && budgetToUpdate) {
    replyText = `Updated ${budgetToUpdate.category} monthly cap to ${formatCurrency(budgetToUpdate.limit, currency)}.`;
  } else if (!replyText) {
    replyText = 'Done.';
  }

  return {
    transactionToAdd,
    budgetToUpdate,
    reply: {
      text: replyText,
      loggedTransaction: transactionToAdd,
    },
  };
}
