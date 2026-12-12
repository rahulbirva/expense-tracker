import {
  categorizeUpiMerchant,
  type ParsedUpiExpense,
} from './upiNotificationParser.js';

export const ALLOWED_EXPENSE_CATEGORIES = [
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
] as const;

export type LlmProviderName = 'ollama' | 'groq' | 'deterministic';

export interface LlmConfig {
  ollamaBaseUrl?: string;
  ollamaModel?: string;
  groqApiKey?: string;
  groqModel?: string;
  groqBaseUrl?: string;
  ollamaTimeoutMs?: number;
  groqTimeoutMs?: number;
}

export interface AiGenerationResult {
  text: string | null;
  provider: LlmProviderName;
  model?: string;
}

export interface ChatCompletionMessage {
  role: string;
  content: string;
}

const DEFAULT_OLLAMA_MODEL = 'qwen2.5:7b';
const DEFAULT_GROQ_MODEL = 'llama-3.1-8b-instant';
const DEFAULT_GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_OLLAMA_TIMEOUT_MS = 3000;
const DEFAULT_GROQ_TIMEOUT_MS = 15000;

function resolveLlmConfig(override?: LlmConfig) {
  const ollamaBaseUrl = (
    override?.ollamaBaseUrl !== undefined
      ? override.ollamaBaseUrl
      : (process.env.OLLAMA_BASE_URL ?? '')
  )
    .trim()
    .replace(/\/+$/, '');

  const ollamaModel =
    (override?.ollamaModel ?? process.env.OLLAMA_MODEL)?.trim() ||
    DEFAULT_OLLAMA_MODEL;

  const groqApiKey = (
    override?.groqApiKey !== undefined
      ? override.groqApiKey
      : (process.env.GROQ_API_KEY ?? '')
  ).trim();

  const groqModel =
    (override?.groqModel ?? process.env.GROQ_MODEL)?.trim() ||
    DEFAULT_GROQ_MODEL;

  const groqBaseUrl =
    (override?.groqBaseUrl ?? process.env.GROQ_BASE_URL)?.trim() ||
    DEFAULT_GROQ_CHAT_URL;

  const ollamaTimeoutMs =
    override?.ollamaTimeoutMs ?? DEFAULT_OLLAMA_TIMEOUT_MS;
  const groqTimeoutMs = override?.groqTimeoutMs ?? DEFAULT_GROQ_TIMEOUT_MS;

  return {
    ollamaBaseUrl,
    ollamaModel,
    groqApiKey,
    groqModel,
    groqBaseUrl,
    ollamaTimeoutMs,
    groqTimeoutMs,
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Unified hybrid LLM helper:
 * 1. Primary (Local Dev): ${OLLAMA_BASE_URL}/api/chat with 3s fast-fail timeout
 * 2. Secondary (Cloud Prod): Groq OpenAI-compatible chat completions (temperature: 0.1)
 * 3. Tertiary (Offline/Fallback): Returns { text: null, provider: 'deterministic' } without throwing
 */
export async function generateAIResponse(
  prompt: string,
  systemPrompt?: string,
  config?: LlmConfig
): Promise<AiGenerationResult> {
  const resolved = resolveLlmConfig(config);
  const messages: ChatCompletionMessage[] = [];
  if (systemPrompt && systemPrompt.trim()) {
    messages.push({ role: 'system', content: systemPrompt.trim() });
  }
  messages.push({ role: 'user', content: prompt });

  // 1. Primary: Local Ollama (/api/chat) with short 3s connection/response timeout
  if (resolved.ollamaBaseUrl) {
    try {
      const response = await fetchWithTimeout(
        `${resolved.ollamaBaseUrl}/api/chat`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: resolved.ollamaModel,
            stream: false,
            options: { temperature: 0.1 },
            messages,
          }),
        },
        resolved.ollamaTimeoutMs
      );

      if (response.ok) {
        const data = (await response.json()) as {
          message?: { content?: string };
          response?: string;
        };
        const content = (data.message?.content ?? data.response ?? '').trim();
        if (content) {
          return {
            text: content,
            provider: 'ollama',
            model: resolved.ollamaModel,
          };
        }
      }
    } catch {
      // Fail fast and fall through to Groq
    }
  }

  // 2. Secondary: Cloud Groq (/openai/v1/chat/completions)
  if (resolved.groqApiKey) {
    try {
      const response = await fetchWithTimeout(
        resolved.groqBaseUrl,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${resolved.groqApiKey}`,
          },
          body: JSON.stringify({
            model: resolved.groqModel,
            temperature: 0.1,
            messages,
          }),
        },
        resolved.groqTimeoutMs
      );

      if (response.ok) {
        const data = (await response.json()) as {
          choices?: Array<{ message?: { content?: string | null } }>;
        };
        const content = (data.choices?.[0]?.message?.content ?? '').trim();
        if (content) {
          return {
            text: content,
            provider: 'groq',
            model: resolved.groqModel,
          };
        }
      }
    } catch {
      // Fall through to deterministic fallback
    }
  }

  // 3. Tertiary: Deterministic fallback (no exception thrown)
  return {
    text: null,
    provider: 'deterministic',
  };
}

/**
 * Forward an OpenAI-compatible /v1/chat/completions payload (with optional tool calling)
 * through the same Ollama -> Groq -> Deterministic fallback chain for /api/ai/chat.
 */
export async function forwardHybridChatCompletion(
  payload: Record<string, unknown>,
  config?: LlmConfig
): Promise<{
  status: number;
  provider: LlmProviderName;
  body: Record<string, unknown>;
}> {
  const resolved = resolveLlmConfig(config);

  // 1. Primary: Local Ollama OpenAI-compatible endpoint (3s header timeout)
  if (resolved.ollamaBaseUrl) {
    const controller = new AbortController();
    const headerTimer = setTimeout(
      () => controller.abort(),
      resolved.ollamaTimeoutMs
    );
    try {
      const ollamaBody = {
        ...payload,
        model:
          typeof payload.model === 'string' && payload.model.trim()
            ? payload.model
            : resolved.ollamaModel,
      };
      const upstream = await fetch(
        `${resolved.ollamaBaseUrl}/v1/chat/completions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(ollamaBody),
          signal: controller.signal,
        }
      );
      clearTimeout(headerTimer);

      const text = await upstream.text();
      if (upstream.ok || upstream.status === 400) {
        try {
          return {
            status: upstream.status,
            provider: 'ollama',
            body: JSON.parse(text) as Record<string, unknown>,
          };
        } catch {
          return {
            status: upstream.status,
            provider: 'ollama',
            body: { error: { message: text || `Ollama error (${upstream.status})` } },
          };
        }
      }
    } catch {
      clearTimeout(headerTimer);
      // Fail fast and fall through to Groq
    }
  }

  // 2. Secondary: Cloud Groq OpenAI-compatible endpoint
  if (resolved.groqApiKey) {
    try {
      const groqBody = {
        ...payload,
        model: resolved.groqModel,
        temperature:
          typeof payload.temperature === 'number' ? payload.temperature : 0.1,
      };
      const upstream = await fetchWithTimeout(
        resolved.groqBaseUrl,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${resolved.groqApiKey}`,
          },
          body: JSON.stringify(groqBody),
        },
        resolved.groqTimeoutMs
      );

      const text = await upstream.text();
      try {
        return {
          status: upstream.status,
          provider: 'groq',
          body: JSON.parse(text) as Record<string, unknown>,
        };
      } catch {
        if (upstream.ok) {
          return {
            status: 200,
            provider: 'groq',
            body: { choices: [{ message: { content: text } }] },
          };
        }
      }
    } catch {
      // Fall through to deterministic response
    }
  }

  // 3. Tertiary: Graceful deterministic response (never returns HTTP 500)
  return {
    status: 200,
    provider: 'deterministic',
    body: {
      provider: 'deterministic',
      choices: [
        {
          message: {
            role: 'assistant',
            content:
              'AI models are currently offline; using local rule-based parsing for your ledger.',
          },
        },
      ],
    },
  };
}

/**
 * List available models across Ollama (primary) or Groq (secondary) without crashing offline.
 */
export async function listHybridModels(config?: LlmConfig): Promise<{
  models: string[];
  provider: LlmProviderName;
}> {
  const resolved = resolveLlmConfig(config);

  if (resolved.ollamaBaseUrl) {
    try {
      const upstream = await fetchWithTimeout(
        `${resolved.ollamaBaseUrl}/api/tags`,
        { method: 'GET' },
        resolved.ollamaTimeoutMs
      );
      if (upstream.ok) {
        const data = (await upstream.json()) as {
          models?: Array<{ name?: string }>;
        };
        const models = (data.models ?? [])
          .map((m) => m.name)
          .filter((name): name is string => Boolean(name));
        if (models.length > 0) {
          return { models, provider: 'ollama' };
        }
      }
    } catch {
      // Fall through to Groq
    }
  }

  if (resolved.groqApiKey) {
    return { models: [resolved.groqModel], provider: 'groq' };
  }

  return { models: [], provider: 'deterministic' };
}

function parseClassificationJson(
  raw: string
): { merchant?: string; category?: string } | null {
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;
  try {
    const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
    const category =
      typeof parsed.category === 'string' ? parsed.category.trim() : undefined;
    const merchant =
      typeof parsed.merchant === 'string' ? parsed.merchant.trim() : undefined;
    return { merchant, category };
  } catch {
    return null;
  }
}

/**
 * Enrich generic/ambiguous deterministic SMS parses (e.g., category === 'UPI' or generic merchant)
 * via Ollama -> Groq, always falling back safely to deterministic regex results when offline.
 */
export async function enrichParsedExpenseWithAI(
  parsed: ParsedUpiExpense,
  config?: LlmConfig
): Promise<ParsedUpiExpense & { aiProvider: LlmProviderName }> {
  if (parsed.type === 'income') {
    return { ...parsed, aiProvider: 'deterministic' };
  }

  const needsClassification =
    parsed.category === 'UPI' ||
    parsed.merchant === 'UPI Payment' ||
    parsed.merchant === 'Bank Debit';

  if (!needsClassification) {
    return { ...parsed, aiProvider: 'deterministic' };
  }

  const systemPrompt = `You classify Indian bank and UPI debit SMS alerts into exactly one category from: ${ALLOWED_EXPENSE_CATEGORIES.join(', ')}.
Respond with strict JSON only: {"merchant": "<short merchant or recipient name>", "category": "<one category from the list>"}`;

  const prompt = `Transaction SMS: "${parsed.rawText}"
Extracted amount: ${parsed.amount}
Extracted merchant: "${parsed.merchant}"
Return strict JSON with cleaned merchant name and best category.`;

  const aiRes = await generateAIResponse(prompt, systemPrompt, config);
  if (!aiRes.text) {
    return { ...parsed, aiProvider: 'deterministic' };
  }

  const classified = parseClassificationJson(aiRes.text);
  if (!classified) {
    return { ...parsed, aiProvider: 'deterministic' };
  }

  const validCategory = ALLOWED_EXPENSE_CATEGORIES.find(
    (c) => c.toLowerCase() === (classified.category || '').toLowerCase()
  );
  const refinedMerchant =
    classified.merchant && classified.merchant.length >= 2
      ? classified.merchant.slice(0, 100)
      : parsed.merchant;

  // Deterministic keyword rule still wins if it matches an explicit category on refined merchant
  const deterministicReCheck = categorizeUpiMerchant(
    refinedMerchant,
    parsed.rawText
  );
  const finalCategory =
    deterministicReCheck !== 'UPI'
      ? deterministicReCheck
      : (validCategory ?? parsed.category);

  return {
    ...parsed,
    merchant: refinedMerchant,
    category: finalCategory,
    aiProvider: aiRes.provider,
  };
}

function deterministicInferNoteCategory(text: string): string | null {
  const lower = text.toLowerCase();
  if (
    /\b(grocery|groceries|milk|veg|vegetables|fruits|bread|eggs|curd|kirana|supermarket|provision|ration|blinkit|zepto|dmart|bigbasket)\b/.test(
      lower
    )
  ) {
    return 'Groceries';
  }
  if (
    /\b(auto|cab|uber|ola|rapido|metro|bus|train|ticket|petrol|diesel|fuel|parking|toll|commute|rickshaw|irctc|flight)\b/.test(
      lower
    )
  ) {
    return 'Transport';
  }
  if (
    /\b(food|lunch|dinner|breakfast|coffee|chai|tea|snacks|biryani|pizza|burger|cafe|restaurant|swiggy|zomato|bakery|tiffin|mess|canteen)\b/.test(
      lower
    )
  ) {
    return 'Food';
  }
  if (
    /\b(transfer|sent to|mom|dad|mother|father|brother|sister|friend|family|rent share|split|owed|lent|repay|gift|pocket)\b/.test(
      lower
    )
  ) {
    return 'Transfer';
  }
  if (
    /\b(bill|bills|electricity|water|wifi|broadband|internet|mobile|recharge|gas|rent|maintenance|subscription|netflix|spotify|emi)\b/.test(
      lower
    )
  ) {
    return 'Bills';
  }
  if (
    /\b(shop|shopping|amazon|flipkart|myntra|clothes|shoes|shirt|electronics|stationary|books|notebook|mall)\b/.test(
      lower
    )
  ) {
    return 'Shopping';
  }
  if (
    /\b(medicine|pharmacy|doctor|clinic|hospital|gym|health|chemist|medical|checkup)\b/.test(
      lower
    )
  ) {
    return 'Health';
  }
  if (/\b(sip|mutual fund|invest|shares|stocks|zerodha|groww|folio)\b/.test(lower)) {
    return 'Investments';
  }
  return null;
}

/**
 * Infer category when the user resolves a Quick-Tag item using free text
 * (e.g., "auto to college" -> "Transport").
 */
export async function inferCategoryFromNoteWithAI(
  note: string,
  merchant: string,
  config?: LlmConfig
): Promise<string> {
  const trimmedNote = note.trim();
  const deterministic = deterministicInferNoteCategory(trimmedNote);
  if (deterministic) {
    return deterministic;
  }

  const aiRes = await generateAIResponse(
    `Merchant/Payee: "${merchant}"\nUser note: "${trimmedNote}"\nMap this to one category from: ${ALLOWED_EXPENSE_CATEGORIES.join(', ')}.`,
    `Classify a personal UPI payment note into exactly one category from: ${ALLOWED_EXPENSE_CATEGORIES.join(', ')}. Reply with JSON only: {"category":"<category>"}`,
    config
  );

  if (aiRes.text) {
    const classified = parseClassificationJson(aiRes.text);
    const valid = ALLOWED_EXPENSE_CATEGORIES.find(
      (c) => c.toLowerCase() === (classified?.category || '').toLowerCase()
    );
    if (valid) return valid;
  }

  const fallback = categorizeUpiMerchant(merchant, trimmedNote);
  return fallback || 'Other';
}
