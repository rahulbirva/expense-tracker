import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import type { ExpenseDatabase } from './db.js';
import { parseUpiNotification } from './upiNotificationParser.js';

export interface AppOptions {
  db: ExpenseDatabase;
  ingestApiKey: string;
}

function isValidApiKey(provided: string | undefined, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createApp({ db, ingestApiKey }: AppOptions) {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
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
      category: 'UPI',
      paymentMethod: 'UPI',
      source,
    });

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
      paymentMethod:
        body.paymentMethod === 'Card' || body.paymentMethod === 'Cash'
          ? body.paymentMethod
          : 'UPI',
      source: typeof body.source === 'string' ? body.source : 'manual',
      createdAt: typeof body.createdAt === 'string' ? body.createdAt : undefined,
    });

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
          paymentMethod:
            item.paymentMethod === 'Card' || item.paymentMethod === 'Cash'
              ? item.paymentMethod
              : 'UPI',
          source: typeof item.source === 'string' ? item.source : 'csv',
          createdAt: typeof item.createdAt === 'string' ? item.createdAt : undefined,
        }))
    );

    if (req.body?.budgets && typeof req.body.budgets === 'object') {
      db.replaceBudgets(req.body.budgets as Record<string, number>);
    }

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
        body.paymentMethod === 'Card' ||
        body.paymentMethod === 'Cash' ||
        body.paymentMethod === 'UPI'
          ? body.paymentMethod
          : undefined,
    });

    if (!updated) {
      res.status(404).json({ error: 'Transaction not found' });
      return;
    }

    res.json({ transaction: updated });
  });

  app.delete('/api/expenses/:id', (req: Request<{ id: string }>, res: Response) => {
    const deleted = db.deleteExpense(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Transaction not found' });
      return;
    }
    res.json({ deleted: true });
  });

  app.delete('/api/expenses', (_req: Request, res: Response) => {
    db.clearExpenses();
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

  return app;
}
