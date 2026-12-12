import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  createClient,
  type Client,
  type InStatement,
  type Row,
} from '@libsql/client';

export type TransactionType = 'expense' | 'income';
export type PaymentMethod = 'UPI' | 'Card' | 'Cash' | 'Bank Transfer';

export interface ExpenseRecord {
  id: string;
  userId: string | null;
  type: TransactionType;
  amount: number;
  merchant: string;
  description: string;
  category: string;
  date: string;
  paymentMethod: PaymentMethod;
  note: string;
  source: string;
  upiRef: string | null;
  needs_review: number;
  created_at: string;
  createdAt: string;
}

export interface CreateExpenseInput {
  id?: string;
  userId?: string | null;
  type?: TransactionType;
  amount: number;
  merchant?: string;
  description?: string;
  category?: string;
  date?: string;
  paymentMethod?: PaymentMethod;
  note?: string;
  source?: string;
  upiRef?: string | null;
  needs_review?: number;
  needsReview?: boolean | number;
  createdAt?: string;
}

export interface MerchantRuleRecord {
  id: string;
  userId: string;
  merchantKey: string;
  category: string;
  customLabel: string;
  createdAt: string;
  updatedAt: string;
}

export function normalizeMerchantKey(merchant: string): string {
  return merchant.trim().toLowerCase().replace(/\s+/g, ' ');
}

export interface UserRecord {
  id: string;
  email: string;
  name: string | null;
  passwordHash: string | null;
  webhookToken: string;
  availableBalance: number;
  createdAt: string;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string | null;
  webhookToken: string;
  availableBalance: number;
  createdAt: string;
}

export type BalanceUpdateMode = 'set' | 'add' | 'subtract';

export interface CreateUserInput {
  id?: string;
  email: string;
  name?: string | null;
  passwordHash?: string | null;
  webhookToken: string;
  availableBalance?: number;
  createdAt?: string;
}

function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Number(value.toFixed(2));
}

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    webhookToken: user.webhookToken,
    availableBalance: user.availableBalance,
    createdAt: user.createdAt,
  };
}

function getTodayDateISO(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function mapRow(row: Row): ExpenseRecord {
  const paymentMethodRaw = String(row.payment_method ?? 'UPI');
  const createdAt = String(row.created_at ?? '');
  return {
    id: String(row.id ?? ''),
    userId: row.user_id !== null && row.user_id !== undefined ? String(row.user_id) : null,
    type: row.type === 'income' ? 'income' : 'expense',
    amount: Number(row.amount ?? 0),
    merchant: String(row.merchant ?? ''),
    description: String(row.description ?? ''),
    category: String(row.category ?? 'UPI'),
    date: String(row.date ?? ''),
    paymentMethod:
      paymentMethodRaw === 'Card' ||
      paymentMethodRaw === 'Cash' ||
      paymentMethodRaw === 'Bank Transfer'
        ? paymentMethodRaw
        : 'UPI',
    note: String(row.note ?? ''),
    source: String(row.source ?? 'PhonePe'),
    upiRef: row.upi_ref !== null && row.upi_ref !== undefined ? String(row.upi_ref) : null,
    needs_review: Number(row.needs_review ?? 0) ? 1 : 0,
    created_at: createdAt,
    createdAt,
  };
}

function mapMerchantRuleRow(row: Row): MerchantRuleRecord {
  return {
    id: String(row.id ?? ''),
    userId: String(row.user_id ?? ''),
    merchantKey: String(row.merchant_key ?? ''),
    category: String(row.category ?? 'UPI'),
    customLabel: String(row.custom_label ?? ''),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  };
}

function mapUserRow(row: Row): UserRecord {
  return {
    id: String(row.id ?? ''),
    email: String(row.email ?? ''),
    name: row.name !== null && row.name !== undefined ? String(row.name) : null,
    passwordHash:
      row.password_hash !== null && row.password_hash !== undefined
        ? String(row.password_hash)
        : null,
    webhookToken: String(row.webhook_token ?? ''),
    availableBalance: roundCurrency(Number(row.available_balance ?? 0)),
    createdAt: String(row.created_at ?? ''),
  };
}

function resolveLocalSqliteUrl(dbPath: string): string {
  if (dbPath === ':memory:') {
    return ':memory:';
  }
  const cleanPath = dbPath.startsWith('file:')
    ? dbPath.slice('file:'.length)
    : dbPath;
  const resolved = path.resolve(cleanPath || 'local.db');
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  return pathToFileURL(resolved).href;
}

export function normalizeTursoUrl(url: string): string {
  return url.trim().replace(/^libsql:\/\//i, 'https://');
}

export class ExpenseDatabase {
  private readonly client: Client;
  public readonly isTurso: boolean;
  private initPromise: Promise<void> | null = null;

  constructor(dbPath: string = 'data/expenses.db') {
    const isMemory = dbPath === ':memory:';
    const rawTursoUrl = process.env.TURSO_DATABASE_URL?.trim();
    const tursoToken = process.env.TURSO_AUTH_TOKEN?.trim();

    if (!isMemory && rawTursoUrl && tursoToken) {
      this.isTurso = true;
      this.client = createClient({
        url: normalizeTursoUrl(rawTursoUrl),
        authToken: tursoToken,
      });
    } else {
      this.isTurso = false;
      this.client = createClient({
        url: resolveLocalSqliteUrl(dbPath),
      });
    }
  }

  init(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.runInit();
    }
    return this.initPromise;
  }

  private async runInit(): Promise<void> {
    await this.client.batch(
      [
        `CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT UNIQUE NOT NULL,
          name TEXT,
          password_hash TEXT,
          webhook_token TEXT UNIQUE NOT NULL,
          available_balance REAL NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        )`,
        `CREATE TABLE IF NOT EXISTS expenses (
          id TEXT PRIMARY KEY,
          user_id TEXT,
          type TEXT NOT NULL DEFAULT 'expense' CHECK (type IN ('expense', 'income')),
          amount REAL NOT NULL,
          merchant TEXT NOT NULL DEFAULT '',
          description TEXT NOT NULL DEFAULT '',
          category TEXT NOT NULL DEFAULT 'UPI',
          date TEXT NOT NULL,
          payment_method TEXT NOT NULL DEFAULT 'UPI',
          note TEXT NOT NULL DEFAULT '',
          source TEXT NOT NULL DEFAULT 'PhonePe',
          upi_ref TEXT,
          needs_review INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        )`,
        `CREATE TABLE IF NOT EXISTS merchant_rules (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          merchant_key TEXT NOT NULL,
          category TEXT NOT NULL,
          custom_label TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(user_id, merchant_key)
        )`,
        `CREATE TABLE IF NOT EXISTS budgets (
          category TEXT PRIMARY KEY,
          limit_amount REAL NOT NULL
        )`,
        `CREATE TABLE IF NOT EXISTS user_budgets (
          user_id TEXT NOT NULL,
          category TEXT NOT NULL,
          limit_amount REAL NOT NULL,
          PRIMARY KEY (user_id, category)
        )`,
        `CREATE TABLE IF NOT EXISTS balance_adjustments (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          mode TEXT NOT NULL CHECK (mode IN ('set', 'add', 'subtract')),
          amount REAL NOT NULL,
          delta REAL NOT NULL,
          previous_balance REAL NOT NULL,
          new_balance REAL NOT NULL,
          note TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        )`,
      ],
      'write'
    );

    // Safely migrate pre-existing tables without PRAGMA
    try {
      await this.client.execute('SELECT available_balance FROM users LIMIT 1');
    } catch {
      await this.client.execute(
        'ALTER TABLE users ADD COLUMN available_balance REAL DEFAULT 0'
      );
    }

    try {
      await this.client.execute('SELECT user_id FROM expenses LIMIT 1');
    } catch {
      await this.client.execute('ALTER TABLE expenses ADD COLUMN user_id TEXT');
    }

    try {
      await this.client.execute('SELECT upi_ref FROM expenses LIMIT 1');
    } catch {
      await this.client.execute('ALTER TABLE expenses ADD COLUMN upi_ref TEXT');
    }

    try {
      await this.client.execute('SELECT needs_review FROM expenses LIMIT 1');
    } catch {
      await this.client.execute(
        'ALTER TABLE expenses ADD COLUMN needs_review INTEGER NOT NULL DEFAULT 0'
      );
    }

    await this.client.batch(
      [
        `CREATE INDEX IF NOT EXISTS idx_users_email
          ON users (email)`,
        `CREATE INDEX IF NOT EXISTS idx_users_webhook_token
          ON users (webhook_token)`,
        `CREATE INDEX IF NOT EXISTS idx_expenses_dedup
          ON expenses (amount, merchant, created_at)`,
        `CREATE INDEX IF NOT EXISTS idx_expenses_date
          ON expenses (date DESC, created_at DESC)`,
        `CREATE INDEX IF NOT EXISTS idx_expenses_user_created
          ON expenses (user_id, created_at DESC)`,
        `CREATE INDEX IF NOT EXISTS idx_expenses_user_upi_ref
          ON expenses (user_id, upi_ref)`,
        `CREATE INDEX IF NOT EXISTS idx_expenses_user_review
          ON expenses (user_id, needs_review, created_at DESC)`,
        `CREATE INDEX IF NOT EXISTS idx_merchant_rules_user_key
          ON merchant_rules (user_id, merchant_key)`,
        `CREATE INDEX IF NOT EXISTS idx_balance_adjustments_user_created
          ON balance_adjustments (user_id, created_at DESC)`,
      ],
      'write'
    );
  }

  // --- User Management ---
  async createUser(input: CreateUserInput): Promise<UserRecord> {
    await this.init();
    const id = input.id ?? crypto.randomUUID();
    const email = input.email.trim().toLowerCase();
    const name = input.name?.trim() || null;
    const passwordHash = input.passwordHash ?? null;
    const webhookToken = input.webhookToken.trim();
    const availableBalance = roundCurrency(input.availableBalance ?? 0);
    const createdAt = input.createdAt ?? new Date().toISOString();

    await this.client.execute({
      sql: `
        INSERT INTO users (id, email, name, password_hash, webhook_token, available_balance, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `,
      args: [
        id,
        email,
        name,
        passwordHash,
        webhookToken,
        availableBalance,
        createdAt,
      ],
    });

    return {
      id,
      email,
      name,
      passwordHash,
      webhookToken,
      availableBalance,
      createdAt,
    };
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    await this.init();
    const result = await this.client.execute({
      sql: 'SELECT * FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1',
      args: [email.trim()],
    });
    return result.rows[0] ? mapUserRow(result.rows[0]) : null;
  }

  async getUserById(id: string): Promise<UserRecord | null> {
    await this.init();
    const result = await this.client.execute({
      sql: 'SELECT * FROM users WHERE id = ? LIMIT 1',
      args: [id],
    });
    return result.rows[0] ? mapUserRow(result.rows[0]) : null;
  }

  async getUserByWebhookToken(token: string): Promise<UserRecord | null> {
    await this.init();
    const result = await this.client.execute({
      sql: 'SELECT * FROM users WHERE webhook_token = ? LIMIT 1',
      args: [token.trim()],
    });
    return result.rows[0] ? mapUserRow(result.rows[0]) : null;
  }

  async updateUserWebhookToken(
    userId: string,
    newToken: string
  ): Promise<UserRecord | null> {
    await this.init();
    await this.client.execute({
      sql: 'UPDATE users SET webhook_token = ? WHERE id = ?',
      args: [newToken.trim(), userId],
    });
    return this.getUserById(userId);
  }

  async ensureDefaultAdminUser(ingestApiKey: string): Promise<UserRecord> {
    await this.init();
    const existingByToken = await this.getUserByWebhookToken(ingestApiKey);
    if (existingByToken) return existingByToken;

    const existingById = await this.getUserById('default-admin');
    if (existingById) return existingById;

    return this.createUser({
      id: 'default-admin',
      email: 'admin@ledgerflow.local',
      name: 'Default Admin',
      passwordHash: null,
      webhookToken: ingestApiKey,
    });
  }

  // --- Available Balance Management ---
  async getAvailableBalance(userId: string): Promise<number> {
    await this.init();
    const result = await this.client.execute({
      sql: 'SELECT available_balance FROM users WHERE id = ? LIMIT 1',
      args: [userId],
    });
    const raw = result.rows[0]?.available_balance;
    return roundCurrency(Number(raw ?? 0));
  }

  private async applyBalanceDelta(
    userId: string | null | undefined,
    delta: number
  ): Promise<number | null> {
    if (!userId) return null;
    const roundedDelta = roundCurrency(delta);
    if (Math.abs(roundedDelta) < 0.005) {
      return this.getAvailableBalance(userId);
    }
    await this.client.execute({
      sql: `
        UPDATE users
        SET available_balance = ROUND(COALESCE(available_balance, 0) + ?, 2)
        WHERE id = ?
      `,
      args: [roundedDelta, userId],
    });
    return this.getAvailableBalance(userId);
  }

  async updateAvailableBalance(
    userId: string,
    params: {
      mode: BalanceUpdateMode;
      amount: number;
      note?: string;
    }
  ): Promise<{
    available_balance: number;
    previous_balance: number;
    delta: number;
  }> {
    await this.init();
    const previousBalance = await this.getAvailableBalance(userId);
    const cleanAmount = roundCurrency(params.amount);
    let newBalance = previousBalance;
    let delta = 0;

    if (params.mode === 'set') {
      newBalance = cleanAmount;
      delta = roundCurrency(newBalance - previousBalance);
    } else if (params.mode === 'add') {
      delta = cleanAmount;
      newBalance = roundCurrency(previousBalance + delta);
    } else {
      delta = roundCurrency(-cleanAmount);
      newBalance = roundCurrency(previousBalance + delta);
    }

    const note = (params.note ?? '').trim().slice(0, 200);
    const adjustmentId = crypto.randomUUID();
    const createdAt = new Date().toISOString();

    await this.client.batch(
      [
        {
          sql: 'UPDATE users SET available_balance = ? WHERE id = ?',
          args: [newBalance, userId],
        },
        {
          sql: `
            INSERT INTO balance_adjustments (
              id, user_id, mode, amount, delta, previous_balance, new_balance, note, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `,
          args: [
            adjustmentId,
            userId,
            params.mode,
            cleanAmount,
            delta,
            previousBalance,
            newBalance,
            note,
            createdAt,
          ],
        },
      ],
      'write'
    );

    return {
      available_balance: newBalance,
      previous_balance: previousBalance,
      delta,
    };
  }

  async listExpenses(userId?: string): Promise<ExpenseRecord[]> {
    await this.init();
    if (userId) {
      const result = await this.client.execute({
        sql: 'SELECT * FROM expenses WHERE user_id = ? ORDER BY date DESC, created_at DESC',
        args: [userId],
      });
      return result.rows.map(mapRow);
    }
    const result = await this.client.execute(
      'SELECT * FROM expenses ORDER BY date DESC, created_at DESC'
    );
    return result.rows.map(mapRow);
  }

  async findRecentDuplicate(
    amount: number,
    merchant: string,
    windowSeconds: number = 60,
    now: Date = new Date(),
    userId?: string,
    upiRef?: string,
    type: TransactionType = 'expense'
  ): Promise<ExpenseRecord | null> {
    await this.init();

    if (userId && upiRef) {
      const refResult = await this.client.execute({
        sql: `
          SELECT * FROM expenses
          WHERE user_id = ?
            AND upi_ref = ?
          ORDER BY created_at DESC
          LIMIT 1
        `,
        args: [userId, upiRef],
      });
      if (refResult.rows[0]) {
        return mapRow(refResult.rows[0]);
      }
    }

    const cutoffIso = new Date(
      now.getTime() - windowSeconds * 1000
    ).toISOString();
    const normalizedMerchant = merchant.trim().toLowerCase();

    if (userId) {
      const result = await this.client.execute({
        sql: `
          SELECT * FROM expenses
          WHERE user_id = ?
            AND type = ?
            AND ABS(amount - ?) < 1e-9
            AND LOWER(TRIM(merchant)) = ?
            AND created_at >= ?
          ORDER BY created_at DESC
          LIMIT 1
        `,
        args: [userId, type, amount, normalizedMerchant, cutoffIso],
      });
      return result.rows[0] ? mapRow(result.rows[0]) : null;
    }

    const result = await this.client.execute({
      sql: `
        SELECT * FROM expenses
        WHERE type = ?
          AND ABS(amount - ?) < 1e-9
          AND LOWER(TRIM(merchant)) = ?
          AND created_at >= ?
        ORDER BY created_at DESC
        LIMIT 1
      `,
      args: [type, amount, normalizedMerchant, cutoffIso],
    });

    const row = result.rows[0];
    return row ? mapRow(row) : null;
  }

  async insertExpense(input: CreateExpenseInput): Promise<ExpenseRecord> {
    await this.init();
    const now = new Date();
    const id = input.id ?? crypto.randomUUID();
    const userId = input.userId ?? null;
    const type: TransactionType = input.type ?? 'expense';
    const amount = Number(Number(input.amount).toFixed(2));
    const merchant = (input.merchant ?? input.note ?? '').trim();
    const description = (
      input.description ??
      merchant ??
      input.note ??
      ''
    ).trim();
    const note = (input.note ?? description ?? merchant).trim();
    const category = (input.category ?? 'UPI').trim() || 'UPI';
    const date = input.date ?? getTodayDateISO(now);
    const paymentMethod: PaymentMethod = input.paymentMethod ?? 'UPI';
    const source = (input.source ?? 'PhonePe').trim() || 'PhonePe';
    const upiRef = input.upiRef?.trim() || null;
    const needsReview =
      input.needs_review !== undefined
        ? Number(input.needs_review)
          ? 1
          : 0
        : input.needsReview
          ? 1
          : 0;
    const createdAt = input.createdAt ?? now.toISOString();

    await this.client.execute({
      sql: `
        INSERT INTO expenses (
          id, user_id, type, amount, merchant, description, category,
          date, payment_method, note, source, upi_ref, needs_review, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      args: [
        id,
        userId,
        type,
        amount,
        merchant,
        description,
        category,
        date,
        paymentMethod,
        note,
        source,
        upiRef,
        needsReview,
        createdAt,
      ],
    });

    const signedDelta = type === 'income' ? amount : -amount;
    await this.applyBalanceDelta(userId, signedDelta);

    return {
      id,
      userId,
      type,
      amount,
      merchant,
      description,
      category,
      date,
      paymentMethod,
      note,
      source,
      upiRef,
      needs_review: needsReview,
      created_at: createdAt,
      createdAt,
    };
  }

  async insertExpensesBulk(
    inputs: CreateExpenseInput[],
    defaultUserId?: string
  ): Promise<ExpenseRecord[]> {
    await this.init();
    if (inputs.length === 0) return [];

    const now = new Date();
    const created: ExpenseRecord[] = [];
    const statements: InStatement[] = [];
    const providedIds = inputs
      .map((i) => i.id)
      .filter((id): id is string => Boolean(id));
    const existingIds = new Set<string>();

    if (providedIds.length > 0) {
      const placeholders = providedIds.map(() => '?').join(', ');
      const existingRes = await this.client.execute({
        sql: `SELECT id FROM expenses WHERE id IN (${placeholders})`,
        args: providedIds,
      });
      for (const row of existingRes.rows) {
        if (row.id) existingIds.add(String(row.id));
      }
    }

    const deltaByUser = new Map<string, number>();

    for (const input of inputs) {
      const id = input.id ?? crypto.randomUUID();
      const userId = input.userId ?? defaultUserId ?? null;
      const type: TransactionType = input.type ?? 'expense';
      const amount = Number(Number(input.amount).toFixed(2));
      const merchant = (input.merchant ?? input.note ?? '').trim();
      const description = (
        input.description ??
        merchant ??
        input.note ??
        ''
      ).trim();
      const note = (input.note ?? description ?? merchant).trim();
      const category = (input.category ?? 'UPI').trim() || 'UPI';
      const date = input.date ?? getTodayDateISO(now);
      const paymentMethod: PaymentMethod = input.paymentMethod ?? 'UPI';
      const source = (input.source ?? 'manual').trim() || 'manual';
      const upiRef = input.upiRef?.trim() || null;
      const needsReview =
        input.needs_review !== undefined
          ? Number(input.needs_review)
            ? 1
            : 0
          : input.needsReview
            ? 1
            : 0;
      const createdAt = input.createdAt ?? now.toISOString();

      if (userId && !existingIds.has(id)) {
        const signed = type === 'income' ? amount : -amount;
        deltaByUser.set(
          userId,
          roundCurrency((deltaByUser.get(userId) ?? 0) + signed)
        );
        existingIds.add(id);
      }

      statements.push({
        sql: `
          INSERT OR IGNORE INTO expenses (
            id, user_id, type, amount, merchant, description, category,
            date, payment_method, note, source, upi_ref, needs_review, created_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        args: [
          id,
          userId,
          type,
          amount,
          merchant,
          description,
          category,
          date,
          paymentMethod,
          note,
          source,
          upiRef,
          needsReview,
          createdAt,
        ],
      });

      created.push({
        id,
        userId,
        type,
        amount,
        merchant,
        description,
        category,
        date,
        paymentMethod,
        note,
        source,
        upiRef,
        needs_review: needsReview,
        created_at: createdAt,
        createdAt,
      });
    }

    await this.client.batch(statements, 'write');
    for (const [uid, netDelta] of deltaByUser.entries()) {
      await this.applyBalanceDelta(uid, netDelta);
    }
    return created;
  }

  async updateExpense(
    id: string,
    input: Partial<CreateExpenseInput>,
    userId?: string
  ): Promise<ExpenseRecord | null> {
    await this.init();
    const existingRes = userId
      ? await this.client.execute({
          sql: 'SELECT * FROM expenses WHERE id = ? AND user_id = ?',
          args: [id, userId],
        })
      : await this.client.execute({
          sql: 'SELECT * FROM expenses WHERE id = ?',
          args: [id],
        });
    const existing = existingRes.rows[0];
    if (!existing) return null;

    const mapped = mapRow(existing);
    const type = input.type ?? mapped.type;
    const amount =
      input.amount !== undefined
        ? Number(Number(input.amount).toFixed(2))
        : mapped.amount;
    const note = input.note !== undefined ? input.note.trim() : mapped.note;
    const merchant =
      input.merchant !== undefined
        ? input.merchant.trim()
        : mapped.merchant || note;
    const description =
      input.description !== undefined
        ? input.description.trim()
        : note || merchant;
    const category =
      input.category !== undefined ? input.category.trim() : mapped.category;
    const date = input.date ?? mapped.date;
    const paymentMethod = input.paymentMethod ?? mapped.paymentMethod;
    const source = input.source ?? mapped.source;
    const needsReview =
      input.needs_review !== undefined
        ? Number(input.needs_review)
          ? 1
          : 0
        : input.needsReview !== undefined
          ? input.needsReview
            ? 1
            : 0
          : mapped.needs_review;

    if (userId) {
      await this.client.execute({
        sql: `
          UPDATE expenses
          SET type = ?, amount = ?, merchant = ?, description = ?,
              category = ?, date = ?, payment_method = ?, note = ?, source = ?, needs_review = ?
          WHERE id = ? AND user_id = ?
        `,
        args: [
          type,
          amount,
          merchant,
          description,
          category,
          date,
          paymentMethod,
          note,
          source,
          needsReview,
          id,
          userId,
        ],
      });
    } else {
      await this.client.execute({
        sql: `
          UPDATE expenses
          SET type = ?, amount = ?, merchant = ?, description = ?,
              category = ?, date = ?, payment_method = ?, note = ?, source = ?, needs_review = ?
          WHERE id = ?
        `,
        args: [
          type,
          amount,
          merchant,
          description,
          category,
          date,
          paymentMethod,
          note,
          source,
          needsReview,
          id,
        ],
      });
    }

    const oldSigned =
      mapped.type === 'income' ? mapped.amount : -mapped.amount;
    const newSigned = type === 'income' ? amount : -amount;
    const balanceDelta = roundCurrency(newSigned - oldSigned);
    await this.applyBalanceDelta(mapped.userId, balanceDelta);

    return {
      id,
      userId: mapped.userId,
      type,
      amount,
      merchant,
      description,
      category,
      date,
      paymentMethod,
      note,
      source,
      upiRef: mapped.upiRef,
      needs_review: needsReview,
      created_at: mapped.created_at,
      createdAt: mapped.createdAt,
    };
  }

  async getExpenseById(
    id: string,
    userId?: string
  ): Promise<ExpenseRecord | null> {
    await this.init();
    const res = userId
      ? await this.client.execute({
          sql: 'SELECT * FROM expenses WHERE id = ? AND user_id = ? LIMIT 1',
          args: [id, userId],
        })
      : await this.client.execute({
          sql: 'SELECT * FROM expenses WHERE id = ? LIMIT 1',
          args: [id],
        });
    return res.rows[0] ? mapRow(res.rows[0]) : null;
  }

  async resolveExpenseTag(
    id: string,
    userId: string,
    input: { category: string; note?: string; merchant?: string }
  ): Promise<ExpenseRecord | null> {
    return this.updateExpense(
      id,
      {
        category: input.category,
        note: input.note,
        description: input.note,
        merchant: input.merchant,
        needs_review: 0,
      },
      userId
    );
  }

  // --- Merchant Learning Rules ---
  async getMerchantRule(
    userId: string,
    merchantKey: string
  ): Promise<MerchantRuleRecord | null> {
    await this.init();
    const normalizedKey = normalizeMerchantKey(merchantKey);
    if (!normalizedKey) return null;
    const res = await this.client.execute({
      sql: `
        SELECT * FROM merchant_rules
        WHERE user_id = ? AND merchant_key = ?
        LIMIT 1
      `,
      args: [userId, normalizedKey],
    });
    return res.rows[0] ? mapMerchantRuleRow(res.rows[0]) : null;
  }

  async upsertMerchantRule(
    userId: string,
    merchantKey: string,
    category: string,
    customLabel: string = ''
  ): Promise<MerchantRuleRecord> {
    await this.init();
    const normalizedKey = normalizeMerchantKey(merchantKey);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const cleanCategory = category.trim() || 'Other';
    const cleanLabel = customLabel.trim().slice(0, 100);

    await this.client.execute({
      sql: `
        INSERT INTO merchant_rules (
          id, user_id, merchant_key, category, custom_label, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, merchant_key) DO UPDATE SET
          category = excluded.category,
          custom_label = excluded.custom_label,
          updated_at = excluded.updated_at
      `,
      args: [id, userId, normalizedKey, cleanCategory, cleanLabel, now, now],
    });

    const saved = await this.getMerchantRule(userId, normalizedKey);
    return (
      saved ?? {
        id,
        userId,
        merchantKey: normalizedKey,
        category: cleanCategory,
        customLabel: cleanLabel,
        createdAt: now,
        updatedAt: now,
      }
    );
  }

  async deleteExpense(id: string, userId?: string): Promise<boolean> {
    await this.init();
    const existingRes = userId
      ? await this.client.execute({
          sql: 'SELECT id, user_id, type, amount FROM expenses WHERE id = ? AND user_id = ? LIMIT 1',
          args: [id, userId],
        })
      : await this.client.execute({
          sql: 'SELECT id, user_id, type, amount FROM expenses WHERE id = ? LIMIT 1',
          args: [id],
        });
    const existingRow = existingRes.rows[0];
    if (!existingRow) return false;

    const result = userId
      ? await this.client.execute({
          sql: 'DELETE FROM expenses WHERE id = ? AND user_id = ?',
          args: [id, userId],
        })
      : await this.client.execute({
          sql: 'DELETE FROM expenses WHERE id = ?',
          args: [id],
        });

    const deleted = Number(result.rowsAffected) > 0;
    if (deleted) {
      const targetUserId =
        existingRow.user_id !== null && existingRow.user_id !== undefined
          ? String(existingRow.user_id)
          : null;
      const rowType = existingRow.type === 'income' ? 'income' : 'expense';
      const rowAmount = Number(existingRow.amount ?? 0);
      const reverseDelta = rowType === 'income' ? -rowAmount : rowAmount;
      await this.applyBalanceDelta(targetUserId, reverseDelta);
    }

    return deleted;
  }

  async clearExpenses(userId?: string): Promise<void> {
    await this.init();
    if (userId) {
      const rows = await this.listExpenses(userId);
      let reverseDelta = 0;
      for (const tx of rows) {
        reverseDelta += tx.type === 'income' ? -tx.amount : tx.amount;
      }
      await this.client.execute({
        sql: 'DELETE FROM expenses WHERE user_id = ?',
        args: [userId],
      });
      await this.applyBalanceDelta(userId, reverseDelta);
      return;
    }
    await this.client.execute('DELETE FROM expenses');
  }

  async getExpenseSummary(userId: string): Promise<{
    totalIncome: number;
    totalExpenses: number;
    netBalance: number;
    transactionCount: number;
    byCategory: Record<string, number>;
  }> {
    const rows = await this.listExpenses(userId);
    let totalIncome = 0;
    let totalExpenses = 0;
    const byCategory: Record<string, number> = {};

    for (const tx of rows) {
      if (tx.type === 'income') {
        totalIncome += tx.amount;
      } else {
        totalExpenses += tx.amount;
        byCategory[tx.category] = Number(
          ((byCategory[tx.category] ?? 0) + tx.amount).toFixed(2)
        );
      }
    }

    return {
      totalIncome: Number(totalIncome.toFixed(2)),
      totalExpenses: Number(totalExpenses.toFixed(2)),
      netBalance: Number((totalIncome - totalExpenses).toFixed(2)),
      transactionCount: rows.length,
      byCategory,
    };
  }

  async getBudgets(userId?: string): Promise<Record<string, number>> {
    await this.init();
    if (userId) {
      const result = await this.client.execute({
        sql: 'SELECT category, limit_amount FROM user_budgets WHERE user_id = ?',
        args: [userId],
      });
      const budgets: Record<string, number> = {};
      for (const row of result.rows) {
        budgets[String(row.category ?? '')] = Number(row.limit_amount ?? 0);
      }
      return budgets;
    }

    const result = await this.client.execute(
      'SELECT category, limit_amount FROM budgets'
    );
    const budgets: Record<string, number> = {};
    for (const row of result.rows) {
      budgets[String(row.category ?? '')] = Number(row.limit_amount ?? 0);
    }
    return budgets;
  }

  async setBudget(
    category: string,
    limitAmount: number,
    userId?: string
  ): Promise<void> {
    await this.init();
    if (userId) {
      await this.client.execute({
        sql: `
          INSERT INTO user_budgets (user_id, category, limit_amount)
          VALUES (?, ?, ?)
          ON CONFLICT(user_id, category) DO UPDATE SET limit_amount = excluded.limit_amount
        `,
        args: [userId, category, Number(limitAmount)],
      });
      return;
    }

    await this.client.execute({
      sql: `
        INSERT INTO budgets (category, limit_amount)
        VALUES (?, ?)
        ON CONFLICT(category) DO UPDATE SET limit_amount = excluded.limit_amount
      `,
      args: [category, Number(limitAmount)],
    });
  }

  async replaceBudgets(
    budgets: Record<string, number>,
    userId?: string
  ): Promise<void> {
    await this.init();
    if (userId) {
      const statements: InStatement[] = [
        { sql: 'DELETE FROM user_budgets WHERE user_id = ?', args: [userId] },
      ];
      for (const [category, limit] of Object.entries(budgets)) {
        if (typeof limit === 'number' && Number.isFinite(limit) && limit >= 0) {
          statements.push({
            sql: 'INSERT INTO user_budgets (user_id, category, limit_amount) VALUES (?, ?, ?)',
            args: [userId, category, limit],
          });
        }
      }
      await this.client.batch(statements, 'write');
      return;
    }

    const statements: InStatement[] = ['DELETE FROM budgets'];
    for (const [category, limit] of Object.entries(budgets)) {
      if (typeof limit === 'number' && Number.isFinite(limit) && limit >= 0) {
        statements.push({
          sql: 'INSERT INTO budgets (category, limit_amount) VALUES (?, ?)',
          args: [category, limit],
        });
      }
    }
    await this.client.batch(statements, 'write');
  }

  close(): void {
    this.client.close();
  }
}
