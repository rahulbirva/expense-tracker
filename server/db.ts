import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type TransactionType = 'expense' | 'income';
export type PaymentMethod = 'UPI' | 'Card' | 'Cash' | 'Bank Transfer';

export interface ExpenseRecord {
  id: string;
  type: TransactionType;
  amount: number;
  merchant: string;
  description: string;
  category: string;
  date: string;
  paymentMethod: PaymentMethod;
  note: string;
  source: string;
  created_at: string;
  createdAt: string;
}

export interface CreateExpenseInput {
  id?: string;
  type?: TransactionType;
  amount: number;
  merchant?: string;
  description?: string;
  category?: string;
  date?: string;
  paymentMethod?: PaymentMethod;
  note?: string;
  source?: string;
  createdAt?: string;
}

interface ExpenseRow {
  id: string;
  type: string;
  amount: number;
  merchant: string;
  description: string;
  category: string;
  date: string;
  payment_method: string;
  note: string;
  source: string;
  created_at: string;
}

interface BudgetRow {
  category: string;
  limit_amount: number;
}

function getTodayDateISO(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function mapRow(row: ExpenseRow): ExpenseRecord {
  return {
    id: row.id,
    type: row.type === 'income' ? 'income' : 'expense',
    amount: Number(row.amount),
    merchant: row.merchant,
    description: row.description,
    category: row.category,
    date: row.date,
    paymentMethod:
      row.payment_method === 'Card' ||
      row.payment_method === 'Cash' ||
      row.payment_method === 'Bank Transfer'
        ? row.payment_method
        : 'UPI',
    note: row.note,
    source: row.source,
    created_at: row.created_at,
    createdAt: row.created_at,
  };
}

export class ExpenseDatabase {
  private readonly db: DatabaseSync;

  constructor(dbPath: string = 'data/expenses.db') {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(path.resolve(dbPath));
      fs.mkdirSync(dir, { recursive: true });
    }

    this.db = new DatabaseSync(dbPath);
    if (dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS expenses (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL DEFAULT 'expense' CHECK (type IN ('expense', 'income')),
        amount REAL NOT NULL,
        merchant TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT 'UPI',
        date TEXT NOT NULL,
        payment_method TEXT NOT NULL DEFAULT 'UPI',
        note TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT 'PhonePe',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_expenses_dedup
        ON expenses (amount, merchant, created_at);

      CREATE INDEX IF NOT EXISTS idx_expenses_date
        ON expenses (date DESC, created_at DESC);

      CREATE TABLE IF NOT EXISTS budgets (
        category TEXT PRIMARY KEY,
        limit_amount REAL NOT NULL
      );
    `);
  }

  listExpenses(): ExpenseRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM expenses ORDER BY date DESC, created_at DESC')
      .all() as unknown as ExpenseRow[];
    return rows.map(mapRow);
  }

  findRecentDuplicate(
    amount: number,
    merchant: string,
    windowSeconds: number = 60,
    now: Date = new Date()
  ): ExpenseRecord | null {
    const cutoffIso = new Date(now.getTime() - windowSeconds * 1000).toISOString();
    const normalizedMerchant = merchant.trim().toLowerCase();

    const row = this.db
      .prepare(
        `
        SELECT * FROM expenses
        WHERE type = 'expense'
          AND ABS(amount - ?) < 1e-9
          AND LOWER(TRIM(merchant)) = ?
          AND created_at >= ?
        ORDER BY created_at DESC
        LIMIT 1
        `
      )
      .get(amount, normalizedMerchant, cutoffIso) as unknown as ExpenseRow | undefined;

    return row ? mapRow(row) : null;
  }

  insertExpense(input: CreateExpenseInput): ExpenseRecord {
    const now = new Date();
    const id = input.id ?? crypto.randomUUID();
    const type: TransactionType = input.type ?? 'expense';
    const amount = Number(Number(input.amount).toFixed(2));
    const merchant = (input.merchant ?? input.note ?? '').trim();
    const description = (input.description ?? merchant ?? input.note ?? '').trim();
    const note = (input.note ?? description ?? merchant).trim();
    const category = (input.category ?? 'UPI').trim() || 'UPI';
    const date = input.date ?? getTodayDateISO(now);
    const paymentMethod: PaymentMethod = input.paymentMethod ?? 'UPI';
    const source = (input.source ?? 'PhonePe').trim() || 'PhonePe';
    const createdAt = input.createdAt ?? now.toISOString();

    this.db
      .prepare(
        `
        INSERT INTO expenses (
          id, type, amount, merchant, description, category,
          date, payment_method, note, source, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `
      )
      .run(
        id,
        type,
        amount,
        merchant,
        description,
        category,
        date,
        paymentMethod,
        note,
        source,
        createdAt
      );

    return {
      id,
      type,
      amount,
      merchant,
      description,
      category,
      date,
      paymentMethod,
      note,
      source,
      created_at: createdAt,
      createdAt,
    };
  }

  insertExpensesBulk(inputs: CreateExpenseInput[]): ExpenseRecord[] {
    const insertStmt = this.db.prepare(`
      INSERT OR IGNORE INTO expenses (
        id, type, amount, merchant, description, category,
        date, payment_method, note, source, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const now = new Date();
    const created: ExpenseRecord[] = [];

    this.db.exec('BEGIN');
    try {
      for (const input of inputs) {
        const id = input.id ?? crypto.randomUUID();
        const type: TransactionType = input.type ?? 'expense';
        const amount = Number(Number(input.amount).toFixed(2));
        const merchant = (input.merchant ?? input.note ?? '').trim();
        const description = (input.description ?? merchant ?? input.note ?? '').trim();
        const note = (input.note ?? description ?? merchant).trim();
        const category = (input.category ?? 'UPI').trim() || 'UPI';
        const date = input.date ?? getTodayDateISO(now);
        const paymentMethod: PaymentMethod = input.paymentMethod ?? 'UPI';
        const source = (input.source ?? 'manual').trim() || 'manual';
        const createdAt = input.createdAt ?? now.toISOString();

        insertStmt.run(
          id,
          type,
          amount,
          merchant,
          description,
          category,
          date,
          paymentMethod,
          note,
          source,
          createdAt
        );

        created.push({
          id,
          type,
          amount,
          merchant,
          description,
          category,
          date,
          paymentMethod,
          note,
          source,
          created_at: createdAt,
          createdAt,
        });
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }

    return created;
  }

  updateExpense(id: string, input: Partial<CreateExpenseInput>): ExpenseRecord | null {
    const existing = this.db
      .prepare('SELECT * FROM expenses WHERE id = ?')
      .get(id) as unknown as ExpenseRow | undefined;

    if (!existing) return null;

    const mapped = mapRow(existing);
    const type = input.type ?? mapped.type;
    const amount =
      input.amount !== undefined ? Number(Number(input.amount).toFixed(2)) : mapped.amount;
    const note = input.note !== undefined ? input.note.trim() : mapped.note;
    const merchant =
      input.merchant !== undefined ? input.merchant.trim() : mapped.merchant || note;
    const description =
      input.description !== undefined ? input.description.trim() : note || merchant;
    const category = input.category !== undefined ? input.category.trim() : mapped.category;
    const date = input.date ?? mapped.date;
    const paymentMethod = input.paymentMethod ?? mapped.paymentMethod;
    const source = input.source ?? mapped.source;

    this.db
      .prepare(
        `
        UPDATE expenses
        SET type = ?, amount = ?, merchant = ?, description = ?,
            category = ?, date = ?, payment_method = ?, note = ?, source = ?
        WHERE id = ?
        `
      )
      .run(
        type,
        amount,
        merchant,
        description,
        category,
        date,
        paymentMethod,
        note,
        source,
        id
      );

    return {
      id,
      type,
      amount,
      merchant,
      description,
      category,
      date,
      paymentMethod,
      note,
      source,
      created_at: mapped.created_at,
      createdAt: mapped.createdAt,
    };
  }

  deleteExpense(id: string): boolean {
    const result = this.db.prepare('DELETE FROM expenses WHERE id = ?').run(id);
    return Number(result.changes) > 0;
  }

  clearExpenses(): void {
    this.db.exec('DELETE FROM expenses;');
  }

  getBudgets(): Record<string, number> {
    const rows = this.db
      .prepare('SELECT category, limit_amount FROM budgets')
      .all() as unknown as BudgetRow[];
    const budgets: Record<string, number> = {};
    for (const row of rows) {
      budgets[row.category] = Number(row.limit_amount);
    }
    return budgets;
  }

  setBudget(category: string, limitAmount: number): void {
    this.db
      .prepare(
        `
        INSERT INTO budgets (category, limit_amount)
        VALUES (?, ?)
        ON CONFLICT(category) DO UPDATE SET limit_amount = excluded.limit_amount
        `
      )
      .run(category, Number(limitAmount));
  }

  replaceBudgets(budgets: Record<string, number>): void {
    const stmt = this.db.prepare(
      'INSERT INTO budgets (category, limit_amount) VALUES (?, ?)'
    );
    this.db.exec('BEGIN');
    try {
      this.db.exec('DELETE FROM budgets;');
      for (const [category, limit] of Object.entries(budgets)) {
        if (typeof limit === 'number' && Number.isFinite(limit) && limit >= 0) {
          stmt.run(category, limit);
        }
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }
}
