import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import {
  createAuthMiddleware,
  createAuthRouter,
  type AuthenticatedRequest,
} from './auth.js';
import {
  normalizeMerchantKey,
  type ExpenseDatabase,
  type UserRecord,
} from './db.js';
import {
  ALLOWED_EXPENSE_CATEGORIES,
  enrichParsedExpenseWithAI,
  forwardHybridChatCompletion,
  generateAIResponse,
  inferCategoryFromNoteWithAI,
  listHybridModels,
  type LlmConfig,
} from './llm.js';
import {
  extractUpiVpa,
  isPersonalOrGenericRecipient,
  parseUpiNotification,
} from './upiNotificationParser.js';
import {
  runFinanceAssistant,
  type SupportedCurrency,
} from './aiAgent.js';

export interface AppOptions {
  db: ExpenseDatabase;
  ingestApiKey?: string;
  ollamaBaseUrl?: string;
  llmConfig?: LlmConfig;
  jwtSecret?: string;
}

function isValidApiKey(provided: string | undefined, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sanitizeControlCharsInJsonStrings(raw: string): string {
  let out = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        out += ch;
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = false;
        out += ch;
        continue;
      }
      if (ch === '\r') {
        out += '\\r';
        continue;
      }
      if (ch === '\n') {
        out += '\\n';
        continue;
      }
      if (ch === '\t') {
        out += '\\t';
        continue;
      }
      if (ch.charCodeAt(0) < 0x20) {
        out += ' ';
        continue;
      }
      out += ch;
    } else {
      if (ch === '"') {
        inString = true;
      }
      out += ch;
    }
  }
  return out;
}

function parsePaymentMethod(
  raw: unknown,
  fallback: 'UPI' | 'Card' | 'Cash' | 'Bank Transfer' = 'UPI'
): 'UPI' | 'Card' | 'Cash' | 'Bank Transfer' {
  if (
    raw === 'UPI' ||
    raw === 'Card' ||
    raw === 'Cash' ||
    raw === 'Bank Transfer'
  ) {
    return raw;
  }
  return fallback;
}

export function createApp({
  db,
  ingestApiKey = '',
  ollamaBaseUrl,
  llmConfig,
  jwtSecret,
}: AppOptions) {
  const app = express();
  const resolvedLlmConfig: LlmConfig = {
    ...llmConfig,
    ...(ollamaBaseUrl !== undefined ? { ollamaBaseUrl } : {}),
  };

  const requireAuth = createAuthMiddleware(db, jwtSecret);
  const sseClients = new Map<Response, string>();
  const broadcastExpenseEvent = (
    userId: string,
    eventName: string,
    data: Record<string, unknown>
  ) => {
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const [client, clientUserId] of sseClients.entries()) {
      if (clientUserId !== userId) continue;
      try {
        client.write(frame);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  // CORS support for hosted frontends (CORS_ORIGIN) and Capacitor Android WebView origins
  const capacitorOrigins = new Set([
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
  ]);
  app.use((req: Request, res: Response, next) => {
    const reqOrigin = req.header('origin')?.trim();
    const configuredOrigins = (process.env.CORS_ORIGIN || '*')
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean);

    const isCapacitorOrigin = Boolean(
      reqOrigin && capacitorOrigins.has(reqOrigin)
    );
    const isConfiguredOrigin = Boolean(
      reqOrigin && configuredOrigins.includes(reqOrigin)
    );

    if (isCapacitorOrigin || isConfiguredOrigin) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin!);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
    } else if (configuredOrigins.includes('*')) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin || '*');
      if (reqOrigin) {
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Vary', 'Origin');
      }
    } else if (configuredOrigins[0]) {
      res.setHeader('Access-Control-Allow-Origin', configuredOrigins[0]);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }

    res.setHeader(
      'Access-Control-Allow-Methods',
      'GET, POST, PUT, PATCH, DELETE, OPTIONS'
    );
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, x-api-key'
    );
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Safe body parsing: handles standard JSON, multi-line SMS JSON with raw newlines, form, and plain text
  app.use((req: Request, res: Response, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') {
      next();
      return;
    }

    const contentType = (req.header('content-type') || '').toLowerCase();
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    req.on('end', () => {
      const rawText = Buffer.concat(chunks).toString('utf8');
      if (!rawText.trim()) {
        req.body = {};
        next();
        return;
      }

      if (contentType.includes('application/x-www-form-urlencoded')) {
        const params = new URLSearchParams(rawText);
        const obj: Record<string, string> = {};
        for (const [k, v] of params.entries()) {
          obj[k] = v;
        }
        req.body = obj;
        next();
        return;
      }

      if (contentType.startsWith('text/')) {
        try {
          req.body = JSON.parse(sanitizeControlCharsInJsonStrings(rawText));
        } catch {
          req.body = { body: rawText };
        }
        next();
        return;
      }

      try {
        req.body = JSON.parse(rawText);
      } catch {
        try {
          req.body = JSON.parse(sanitizeControlCharsInJsonStrings(rawText));
        } catch {
          res.status(400).json({ error: 'Invalid JSON payload' });
          return;
        }
      }
      next();
    });
    req.on('error', () => {
      res.status(400).json({ error: 'Failed to read request body' });
    });
  });

  app.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });

  app.use('/api/auth', createAuthRouter(db, jwtSecret));

  app.get(
    '/api/expenses/stream',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const userId = req.user!.id;
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      sseClients.set(res, userId);
      res.write('event: connected\ndata: {"status":"ok"}\n\n');

      const keepAlive = setInterval(() => {
        try {
          res.write(': keepalive\n\n');
        } catch {
          clearInterval(keepAlive);
          sseClients.delete(res);
        }
      }, 25000);
      keepAlive.unref?.();

      req.on('close', () => {
        clearInterval(keepAlive);
        sseClients.delete(res);
      });
    }
  );

  const processNotificationIngest = async (params: {
    userId: string;
    title: string;
    body: string;
    source: string;
  }) => {
    const parsed = parseUpiNotification(params.title, params.body);
    if (!parsed.matched) {
      return {
        status: 'ignored' as const,
        reason: parsed.reason,
      };
    }

    // 1. Check user's learned merchant_rules first
    const primaryKey = normalizeMerchantKey(parsed.merchant);
    const vpaKey = extractUpiVpa(parsed.rawText);
    let matchedRule = primaryKey
      ? await db.getMerchantRule(params.userId, primaryKey)
      : null;
    if (!matchedRule && vpaKey && vpaKey !== primaryKey) {
      matchedRule = await db.getMerchantRule(params.userId, vpaKey);
    }

    let finalMerchant = parsed.merchant;
    let finalCategory = parsed.category;
    let finalUpiRef = parsed.upiRef ?? null;
    let needsReview = 0;

    if (matchedRule) {
      finalCategory = matchedRule.category;
      finalMerchant = matchedRule.customLabel.trim() || parsed.merchant;
      needsReview = 0;
    } else if (parsed.type === 'income') {
      needsReview = 0;
    } else {
      const isPersonalOrGeneric = isPersonalOrGenericRecipient(
        parsed.merchant,
        parsed.rawText
      );
      // Hybrid AI enrichment (Local Ollama -> Cloud Groq -> deterministic fallback)
      const enriched = await enrichParsedExpenseWithAI(parsed, resolvedLlmConfig);
      finalMerchant = enriched.merchant;
      finalCategory = enriched.category;
      finalUpiRef = enriched.upiRef ?? null;
      needsReview = isPersonalOrGeneric ? 1 : 0;
    }

    const duplicate = await db.findRecentDuplicate(
      parsed.amount,
      finalMerchant,
      60,
      new Date(),
      params.userId,
      finalUpiRef ?? undefined,
      parsed.type
    );
    if (duplicate) {
      return { status: 'duplicate' as const };
    }

    const expense = await db.insertExpense({
      userId: params.userId,
      type: parsed.type,
      amount: parsed.amount,
      merchant: finalMerchant,
      description: finalMerchant,
      note: finalMerchant,
      category: finalCategory,
      paymentMethod: parsed.paymentMethod,
      source: params.source,
      upiRef: finalUpiRef,
      needs_review: needsReview,
    });

    const availableBalance = await db.getAvailableBalance(params.userId);

    broadcastExpenseEvent(params.userId, 'expense', {
      action: 'ingested',
      expense,
      available_balance: availableBalance,
    });

    return {
      status: 'saved' as const,
      expense,
      available_balance: availableBalance,
    };
  };

  /**
   * Real-time PhonePe / UPI notification webhook ingestion endpoint.
   * Resolves the target user via `users.webhook_token` (or default admin INGEST_API_KEY fallback).
   */
  app.post('/api/expenses/ingest', async (req: Request, res: Response) => {
    const payload =
      req.body && typeof req.body === 'object' ? req.body : {};
    const title = typeof payload.title === 'string' ? payload.title : '';
    const body = typeof payload.body === 'string' ? payload.body : '';
    const source =
      typeof payload.source === 'string' && payload.source.trim()
        ? payload.source.trim()
        : 'PhonePe';

    const providedKey = req.header('x-api-key')?.trim();
    if (!providedKey) {
      console.warn(
        `[ingest] Rejected request: missing x-api-key header (source=${source})`
      );
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    try {
      let targetUser: UserRecord | null =
        await db.getUserByWebhookToken(providedKey);
      let authMethod: 'webhook_token' | 'ingest_api_key' | null = targetUser
        ? 'webhook_token'
        : null;

      if (
        !targetUser &&
        ingestApiKey &&
        isValidApiKey(providedKey, ingestApiKey)
      ) {
        targetUser = await db.ensureDefaultAdminUser(ingestApiKey);
        authMethod = 'ingest_api_key';
      }

      if (!targetUser) {
        console.warn(
          `[ingest] Rejected request: no matching user webhook_token or INGEST_API_KEY (source=${source}, tokenPrefix=${providedKey.slice(0, 8)}...)`
        );
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      console.log(
        `[ingest] Authenticated request: userId=${targetUser.id}, auth=${authMethod}, source=${source}`
      );
      console.log('[ingest payload]', JSON.stringify(req.body));

      const result = await processNotificationIngest({
        userId: targetUser.id,
        title,
        body,
        source,
      });

      const statusDetail =
        result.status === 'saved'
          ? `status=saved, type=${result.expense.type}, expenseId=${result.expense.id}, amount=${result.expense.amount}, merchant="${result.expense.merchant}", category="${result.expense.category}"`
          : result.status === 'ignored'
            ? `status=ignored, reason="${result.reason}"`
            : 'status=duplicate';
      console.log(
        `[ingest] Completed: userId=${targetUser.id}, source=${source}, ${statusDetail}`
      );

      res.status(200).json(result);
    } catch (error) {
      console.error(
        `[ingest] Unexpected error processing webhook (source=${source}):`,
        error
      );
      res.status(500).json({ error: 'Failed to process ingest webhook' });
    }
  });

  /**
   * Simulate a real bank UPI debit SMS for the logged-in user through the same parser & SSE pipeline.
   */
  app.post(
    '/api/expenses/test-ingest',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const randomRef = String(
        crypto.randomInt(100_000_000_000, 999_999_999_999)
      );
      const now = new Date();
      const dd = String(now.getDate()).padStart(2, '0');
      const mm = String(now.getMonth() + 1).padStart(2, '0');
      const yy = String(now.getFullYear()).slice(-2);

      const result = await processNotificationIngest({
        userId: req.user!.id,
        title: 'HDFC Bank',
        body: `Sent Rs.149.00 from HDFC Bank A/c X1234 to SWIGGY INSTAMART on ${dd}-${mm}-${yy}. UPI Ref ${randomRef}.`,
        source: 'SimulatedSMS',
      });

      res.status(200).json(result);
    }
  );

  // Protected per-user balance management endpoints
  app.get(
    '/api/balance',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const available_balance = await db.getAvailableBalance(req.user!.id);
      res.json({ available_balance });
    }
  );

  app.put(
    '/api/balance',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const userId = req.user!.id;
      const body = req.body ?? {};
      const mode = body.mode;
      const amount = Number(body.amount);
      const note = typeof body.note === 'string' ? body.note : undefined;

      if (mode !== 'set' && mode !== 'add' && mode !== 'subtract') {
        res
          .status(400)
          .json({ error: 'Invalid mode. Expected "set", "add", or "subtract".' });
        return;
      }

      if (!Number.isFinite(amount) || (mode !== 'set' && amount < 0)) {
        res.status(400).json({ error: 'Valid numeric amount is required.' });
        return;
      }

      const updated = await db.updateAvailableBalance(userId, {
        mode,
        amount,
        note,
      });

      broadcastExpenseEvent(userId, 'expense', {
        action: 'balance_updated',
        available_balance: updated.available_balance,
      });

      res.json(updated);
    }
  );

  // Protected per-user frontend synchronization & summary endpoints
  app.get(
    '/api/expenses',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const userId = req.user!.id;
      const [transactions, budgets, available_balance] = await Promise.all([
        db.listExpenses(userId),
        db.getBudgets(userId),
        db.getAvailableBalance(userId),
      ]);
      res.json({
        transactions,
        budgets,
        available_balance,
      });
    }
  );

  app.get(
    '/api/expenses/summary',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const summary = await db.getExpenseSummary(req.user!.id);
      res.json(summary);
    }
  );

  app.post(
    '/api/expenses',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const userId = req.user!.id;
      const body = req.body ?? {};
      const amount = Number(body.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        res.status(400).json({ error: 'Valid positive amount is required' });
        return;
      }

      const saved = await db.insertExpense({
        id: typeof body.id === 'string' ? body.id : undefined,
        userId,
        type: body.type === 'income' ? 'income' : 'expense',
        amount,
        merchant:
          typeof body.merchant === 'string'
            ? body.merchant
            : typeof body.note === 'string'
              ? body.note
              : '',
        description: typeof body.note === 'string' ? body.note : '',
        note: typeof body.note === 'string' ? body.note : '',
        category: typeof body.category === 'string' ? body.category : 'Other',
        date: typeof body.date === 'string' ? body.date : undefined,
        paymentMethod: parsePaymentMethod(body.paymentMethod, 'UPI'),
        source: typeof body.source === 'string' ? body.source : 'manual',
        createdAt:
          typeof body.createdAt === 'string' ? body.createdAt : undefined,
      });

      const available_balance = await db.getAvailableBalance(userId);
      broadcastExpenseEvent(userId, 'expense', {
        action: 'created',
        expense: saved,
        available_balance,
      });
      res.status(201).json({ transaction: saved, available_balance });
    }
  );

  app.post(
    '/api/expenses/bulk',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const userId = req.user!.id;
      const items = Array.isArray(req.body?.transactions)
        ? req.body.transactions
        : [];
      const saved = await db.insertExpensesBulk(
        items
          .filter((item: Record<string, unknown>) => Number(item?.amount) > 0)
          .map((item: Record<string, unknown>) => ({
            id: typeof item.id === 'string' ? item.id : undefined,
            userId,
            type: item.type === 'income' ? 'income' : 'expense',
            amount: Number(item.amount),
            merchant:
              typeof item.merchant === 'string'
                ? item.merchant
                : typeof item.note === 'string'
                  ? item.note
                  : '',
            description: typeof item.note === 'string' ? item.note : '',
            note: typeof item.note === 'string' ? item.note : '',
            category:
              typeof item.category === 'string' ? item.category : 'Other',
            date: typeof item.date === 'string' ? item.date : undefined,
            paymentMethod: parsePaymentMethod(item.paymentMethod, 'UPI'),
            source: typeof item.source === 'string' ? item.source : 'csv',
            createdAt:
              typeof item.createdAt === 'string' ? item.createdAt : undefined,
          })),
        userId
      );

      if (req.body?.budgets && typeof req.body.budgets === 'object') {
        await db.replaceBudgets(
          req.body.budgets as Record<string, number>,
          userId
        );
      }

      const available_balance = await db.getAvailableBalance(userId);
      broadcastExpenseEvent(userId, 'expense', {
        action: 'bulk_created',
        available_balance,
      });
      res.status(201).json({ transactions: saved, available_balance });
    }
  );

  const handleUpdateExpense = async (
    req: AuthenticatedRequest,
    res: Response
  ) => {
    const userId = req.user!.id;
    const body = req.body ?? {};
    const updatedMerchant =
      typeof body.merchant === 'string'
        ? body.merchant
        : typeof body.note === 'string'
          ? body.note
          : undefined;

    const updated = await db.updateExpense(
      String(req.params.id),
      {
        type:
          body.type === 'income'
            ? 'income'
            : body.type === 'expense'
              ? 'expense'
              : undefined,
        amount: body.amount !== undefined ? Number(body.amount) : undefined,
        note: typeof body.note === 'string' ? body.note : undefined,
        merchant: updatedMerchant,
        description: typeof body.note === 'string' ? body.note : undefined,
        category: typeof body.category === 'string' ? body.category : undefined,
        date: typeof body.date === 'string' ? body.date : undefined,
        paymentMethod:
          body.paymentMethod !== undefined
            ? parsePaymentMethod(body.paymentMethod, 'UPI')
            : undefined,
      },
      userId
    );

    if (!updated) {
      res.status(404).json({ error: 'Transaction not found' });
      return;
    }

    const available_balance = await db.getAvailableBalance(userId);
    broadcastExpenseEvent(userId, 'expense', {
      action: 'updated',
      expense: updated,
      available_balance,
    });
    res.json({ transaction: updated, available_balance });
  };

  app.put('/api/expenses/:id', requireAuth, handleUpdateExpense);
  app.patch('/api/expenses/:id', requireAuth, handleUpdateExpense);

  app.delete(
    '/api/expenses/:id',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const userId = req.user!.id;
      const expenseId = String(req.params.id);
      const deleted = await db.deleteExpense(expenseId, userId);
      if (!deleted) {
        res.status(404).json({ error: 'Transaction not found' });
        return;
      }
      const available_balance = await db.getAvailableBalance(userId);
      broadcastExpenseEvent(userId, 'expense', {
        action: 'deleted',
        id: expenseId,
        available_balance,
      });
      res.json({ deleted: true, available_balance });
    }
  );

  app.delete(
    '/api/expenses',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const userId = req.user!.id;
      await db.clearExpenses(userId);
      const available_balance = await db.getAvailableBalance(userId);
      broadcastExpenseEvent(userId, 'expense', {
        action: 'cleared',
        available_balance,
      });
      res.json({ cleared: true, available_balance });
    }
  );

  app.post(
    '/api/expenses/:id/resolve-tag',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const userId = req.user!.id;
      const expenseId = String(req.params.id);
      const existing = await db.getExpenseById(expenseId, userId);
      if (!existing) {
        res.status(404).json({ error: 'Transaction not found' });
        return;
      }

      const body = req.body ?? {};
      if (body.dismiss === true) {
        const dismissed = await db.updateExpense(
          expenseId,
          { needs_review: 0 },
          userId
        );
        broadcastExpenseEvent(userId, 'expense', {
          action: 'updated',
          expense: dismissed,
        });
        res.json({ transaction: dismissed, ruleSaved: false });
        return;
      }

      const rawNote = typeof body.note === 'string' ? body.note.trim() : '';
      const rawCategory =
        typeof body.category === 'string' ? body.category.trim() : '';
      const rememberMerchant = Boolean(body.rememberMerchant);

      const originalMerchantKey = normalizeMerchantKey(
        existing.merchant || existing.note
      );

      let resolvedCategory = existing.category || 'Other';
      if (rawCategory) {
        const matchedCat = [
          ...ALLOWED_EXPENSE_CATEGORIES,
          'Salary',
          'Freelance',
        ].find((c) => c.toLowerCase() === rawCategory.toLowerCase());
        resolvedCategory = matchedCat ?? rawCategory;
      } else if (rawNote) {
        resolvedCategory = await inferCategoryFromNoteWithAI(
          rawNote,
          existing.merchant || existing.note,
          resolvedLlmConfig
        );
      }

      const updatedNote = rawNote || existing.note || existing.merchant;
      const updatedMerchant = rawNote || existing.merchant;

      const updated = await db.resolveExpenseTag(expenseId, userId, {
        category: resolvedCategory,
        note: updatedNote,
        merchant: updatedMerchant,
      });

      let ruleSaved = false;
      if (rememberMerchant && originalMerchantKey) {
        await db.upsertMerchantRule(
          userId,
          originalMerchantKey,
          resolvedCategory,
          rawNote
        );
        ruleSaved = true;
      }

      broadcastExpenseEvent(userId, 'expense', {
        action: 'updated',
        expense: updated,
      });

      res.json({
        transaction: updated,
        ruleSaved,
      });
    }
  );

  app.put(
    '/api/budgets/:category',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const userId = req.user!.id;
      const limit = Number(req.body?.limit);
      if (!Number.isFinite(limit) || limit < 0) {
        res.status(400).json({ error: 'Valid non-negative limit is required' });
        return;
      }
      await db.setBudget(String(req.params.category), limit, userId);
      res.json({ category: String(req.params.category), limit });
    }
  );

  // Hybrid AI endpoints (Local Ollama primary -> Cloud Groq secondary -> deterministic fallback)
  app.get('/api/ai/models', async (_req: Request, res: Response) => {
    const result = await listHybridModels(resolvedLlmConfig);
    res.json(result);
  });

  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    const payload =
      req.body && typeof req.body === 'object'
        ? (req.body as Record<string, unknown>)
        : {};
    const result = await forwardHybridChatCompletion(payload, resolvedLlmConfig);
    res.status(result.status).json(result.body);
  });

  app.post(
    '/api/ai/assistant',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const userId = req.user!.id;
      const body =
        req.body && typeof req.body === 'object'
          ? (req.body as Record<string, unknown>)
          : {};
      const message =
        typeof body.message === 'string' ? body.message.trim() : '';
      if (!message) {
        res.status(400).json({ error: 'Message is required' });
        return;
      }

      const history = Array.isArray(body.history)
        ? (body.history as Array<{
            role: string;
            text?: string;
            content?: string;
          }>)
        : [];
      const currency: SupportedCurrency =
        body.currency === 'USD' || body.currency === 'EUR'
          ? body.currency
          : 'INR';

      const reqApiKey =
        typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
      const reqModel = typeof body.model === 'string' ? body.model.trim() : '';
      const perRequestConfig: LlmConfig = {
        ...resolvedLlmConfig,
        ...(reqApiKey.startsWith('gsk_')
          ? {
              groqApiKey: reqApiKey,
              ...(reqModel ? { groqModel: reqModel } : {}),
            }
          : reqModel && !reqModel.startsWith('grok-') && !reqModel.startsWith('openai/')
            ? { ollamaModel: reqModel }
            : {}),
      };

      const result = await runFinanceAssistant({
        db,
        userId,
        message,
        history,
        currency,
        llmConfig: perRequestConfig,
      });

      if (result.mutatingActionExecuted) {
        broadcastExpenseEvent(userId, 'expense', {
          action: 'ai_mutated',
          available_balance: result.updatedBalance,
        });
      }

      res.json(result);
    }
  );

  app.post(
    '/api/expenses/insights',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const summary = await db.getExpenseSummary(req.user!.id);
      const topCategories = Object.entries(summary.byCategory)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([cat, amt]) => `${cat}: ${amt}`)
        .join(', ');

      const aiRes = await generateAIResponse(
        `Income: ${summary.totalIncome}, Expenses: ${summary.totalExpenses}, Net: ${summary.netBalance}, Transactions: ${summary.transactionCount}, Top categories: ${topCategories || 'None'}. Give 2 short actionable insights.`,
        'You are a concise personal finance assistant. Keep the answer under 60 words.',
        resolvedLlmConfig
      );

      const deterministicInsight =
        summary.transactionCount === 0
          ? 'No transactions logged yet. Connect your phone SMS webhook or add an entry to get spending insights.'
          : `Logged ${summary.transactionCount} transactions totaling ${summary.totalExpenses} in expenses and ${summary.totalIncome} in income (${topCategories || 'No category breakdown'}).`;

      res.json({
        insight: aiRes.text || deterministicInsight,
        provider: aiRes.provider,
        model: aiRes.model ?? null,
        summary,
      });
    }
  );

  return app;
}