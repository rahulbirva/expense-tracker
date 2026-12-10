import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import type { ExpenseDatabase } from './db.js';
import { parseUpiNotification } from './upiNotificationParser.js';

export interface AppOptions {
  db: ExpenseDatabase;
  ingestApiKey: string;
  ollamaBaseUrl?: string;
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

export function createApp({ db, ingestApiKey, ollamaBaseUrl }: AppOptions) {
  const app = express();
  const resolvedOllamaBaseUrl = (
    ollamaBaseUrl ||
    process.env.OLLAMA_BASE_URL ||
    'http://127.0.0.1:11434'
  ).replace(/\/+$/, '');

  const sseClients = new Set<Response>();
  const broadcastExpenseEvent = (
    eventName: string,
    data: Record<string, unknown>
  ) => {
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(frame);
      } catch {
        sseClients.delete(client);
      }
    }
  };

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

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/expenses/stream', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    sseClients.add(res);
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
  });

  /**
   * Real-time PhonePe / UPI notification webhook ingestion endpoint.
   */
  app.post('/api/expenses/ingest', (req: Request, res: Response) => {
    const providedKey = req.header('x-api-key');
    if (!isValidApiKey(providedKey, ingestApiKey)) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const payload =
      req.body && typeof req.body === 'object' ? req.body : {};
    const title = typeof payload.title === 'string' ? payload.title : '';
    const body = typeof payload.body === 'string' ? payload.body : '';
    const source =
      typeof payload.source === 'string' && payload.source.trim()
        ? payload.source.trim()
        : 'PhonePe';

    console.log('[ingest payload]', JSON.stringify(req.body));
    const parsed = parseUpiNotification(title, body);
    if (!parsed.matched) {
      res.status(200).json({
        status: 'ignored',
        reason: parsed.reason,
      });
      return;
    }

    const duplicate = db.findRecentDuplicate(parsed.amount, parsed.merchant, 60);
    if (duplicate) {
      res.status(200).json({ status: 'duplicate' });
      return;
    }

    const expense = db.insertExpense({
      type: 'expense',
      amount: parsed.amount,
      merchant: parsed.merchant,
      description: parsed.merchant,
      note: parsed.merchant,
      category: parsed.category,
      paymentMethod: parsed.paymentMethod,
      source,
    });

    broadcastExpenseEvent('expense', { action: 'ingested', expense });

    res.status(200).json({
      status: 'saved',
      expense,
    });
  });

  // Frontend synchronization endpoints
  app.get('/api/expenses', (_req: Request, res: Response) => {
    res.json({
      transactions: db.listExpenses(),
      budgets: db.getBudgets(),
    });
  });

  app.post('/api/expenses', (req: Request, res: Response) => {
    const body = req.body ?? {};
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Valid positive amount is required' });
      return;
    }

    const saved = db.insertExpense({
      id: typeof body.id === 'string' ? body.id : undefined,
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
      createdAt: typeof body.createdAt === 'string' ? body.createdAt : undefined,
    });

    broadcastExpenseEvent('expense', { action: 'created', expense: saved });
    res.status(201).json({ transaction: saved });
  });

  app.post('/api/expenses/bulk', (req: Request, res: Response) => {
    const items = Array.isArray(req.body?.transactions) ? req.body.transactions : [];
    const saved = db.insertExpensesBulk(
      items
        .filter((item: Record<string, unknown>) => Number(item?.amount) > 0)
        .map((item: Record<string, unknown>) => ({
          id: typeof item.id === 'string' ? item.id : undefined,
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
          category: typeof item.category === 'string' ? item.category : 'Other',
          date: typeof item.date === 'string' ? item.date : undefined,
          paymentMethod: parsePaymentMethod(item.paymentMethod, 'UPI'),
          source: typeof item.source === 'string' ? item.source : 'csv',
          createdAt: typeof item.createdAt === 'string' ? item.createdAt : undefined,
        }))
    );

    if (req.body?.budgets && typeof req.body.budgets === 'object') {
      db.replaceBudgets(req.body.budgets as Record<string, number>);
    }

    broadcastExpenseEvent('expense', { action: 'bulk_created' });
    res.status(201).json({ transactions: saved });
  });

  app.put('/api/expenses/:id', (req: Request<{ id: string }>, res: Response) => {
    const body = req.body ?? {};
    const updated = db.updateExpense(req.params.id, {
      type: body.type === 'income' ? 'income' : body.type === 'expense' ? 'expense' : undefined,
      amount: body.amount !== undefined ? Number(body.amount) : undefined,
      note: typeof body.note === 'string' ? body.note : undefined,
      merchant: typeof body.note === 'string' ? body.note : undefined,
      description: typeof body.note === 'string' ? body.note : undefined,
      category: typeof body.category === 'string' ? body.category : undefined,
      date: typeof body.date === 'string' ? body.date : undefined,
      paymentMethod:
        body.paymentMethod !== undefined
          ? parsePaymentMethod(body.paymentMethod, 'UPI')
          : undefined,
    });

    if (!updated) {
      res.status(404).json({ error: 'Transaction not found' });
      return;
    }

    broadcastExpenseEvent('expense', { action: 'updated', expense: updated });
    res.json({ transaction: updated });
  });

  app.delete('/api/expenses/:id', (req: Request<{ id: string }>, res: Response) => {
    const deleted = db.deleteExpense(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Transaction not found' });
      return;
    }
    broadcastExpenseEvent('expense', { action: 'deleted', id: req.params.id });
    res.json({ deleted: true });
  });

  app.delete('/api/expenses', (_req: Request, res: Response) => {
    db.clearExpenses();
    broadcastExpenseEvent('expense', { action: 'cleared' });
    res.json({ cleared: true });
  });

  app.put('/api/budgets/:category', (req: Request<{ category: string }>, res: Response) => {
    const limit = Number(req.body?.limit);
    if (!Number.isFinite(limit) || limit < 0) {
      res.status(400).json({ error: 'Valid non-negative limit is required' });
      return;
    }
    db.setBudget(req.params.category, limit);
    res.json({ category: req.params.category, limit });
  });

  // Local Ollama OpenAI-compatible proxy endpoints
  app.get('/api/ai/models', async (_req: Request, res: Response) => {
    try {
      const upstream = await fetch(`${resolvedOllamaBaseUrl}/api/tags`);
      if (!upstream.ok) {
        res.status(502).json({
          models: [],
          error: `Ollama returned HTTP ${upstream.status}`,
        });
        return;
      }
      const data = (await upstream.json()) as {
        models?: Array<{ name?: string }>;
      };
      const models = (data.models ?? [])
        .map((m) => m.name)
        .filter((name): name is string => Boolean(name));
      res.json({ models });
    } catch {
      res.status(502).json({
        models: [],
        error: `Could not reach local Ollama at ${resolvedOllamaBaseUrl}. Start it with "ollama serve".`,
      });
    }
  });

  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    try {
      const upstream = await fetch(
        `${resolvedOllamaBaseUrl}/v1/chat/completions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(req.body ?? {}),
        }
      );

      const text = await upstream.text();
      res.status(upstream.status);
      try {
        res.json(JSON.parse(text));
      } catch {
        res.json({ error: { message: text || `Ollama error (${upstream.status})` } });
      }
    } catch {
      res.status(502).json({
        error: {
          message: `Could not connect to local Ollama at ${resolvedOllamaBaseUrl}. Make sure Ollama is running (ollama serve).`,
        },
      });
    }
  });

  return app;
}