import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createApp } from './app.js';
import { signAuthToken } from './auth.js';
import { ExpenseDatabase, normalizeTursoUrl } from './db.js';
import { generateAIResponse } from './llm.js';

const TEST_API_KEY = 'test-ingest-secret-123';

interface JsonResponse<T = Record<string, unknown>> {
  status: number;
  body: T;
}

async function startTestServer() {
  const db = new ExpenseDatabase(':memory:');
  await db.init();
  const app = createApp({ db, ingestApiKey: TEST_API_KEY });
  const server = http.createServer(app);

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address();
  assert(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return { db, server, baseUrl };
}

async function postIngest<T = Record<string, unknown>>(
  baseUrl: string,
  payload: Record<string, unknown>,
  apiKey?: string
): Promise<JsonResponse<T>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey !== undefined) {
    headers['x-api-key'] = apiKey;
  }

  const res = await fetch(`${baseUrl}/api/expenses/ingest`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  return {
    status: res.status,
    body: (await res.json()) as T,
  };
}

describe('POST /api/expenses/ingest', () => {
  let db: ExpenseDatabase;
  let server: http.Server;
  let baseUrl: string;

  beforeEach(async () => {
    ({ db, server, baseUrl } = await startTestServer());
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    db.close();
  });

  it('returns 401 Unauthorized when x-api-key is missing or invalid', async () => {
    const missing = await postIngest(baseUrl, {
      title: 'PhonePe',
      body: 'Paid ₹120 to Swiggy',
    });
    assert.equal(missing.status, 401);

    const invalid = await postIngest(
      baseUrl,
      { title: 'PhonePe', body: 'Paid ₹120 to Swiggy' },
      'wrong-key'
    );
    assert.equal(invalid.status, 401);
  });

  it('parses and saves PhonePe and bank SMS debit notifications', async () => {
    const cases = [
      {
        payload: { title: 'PhonePe', body: 'Paid ₹50 to Chai Point', source: 'PhonePe' },
        expectedAmount: 50,
        expectedMerchant: 'Chai Point',
        expectedCategory: 'Food',
        expectedPaymentMethod: 'UPI',
      },
      {
        payload: { title: '', body: 'Paid ₹1.00 to Local Kirana' },
        expectedAmount: 1,
        expectedMerchant: 'Local Kirana',
        expectedCategory: 'UPI',
        expectedPaymentMethod: 'UPI',
      },
      {
        payload: { title: '', body: 'Money Sent: ₹50 to Merchant' },
        expectedAmount: 50,
        expectedMerchant: 'Merchant',
        expectedCategory: 'UPI',
        expectedPaymentMethod: 'UPI',
      },
      {
        payload: { title: '', body: '₹75 paid to Blue Tokai' },
        expectedAmount: 75,
        expectedMerchant: 'Blue Tokai',
        expectedCategory: 'Food',
        expectedPaymentMethod: 'UPI',
      },
      {
        payload: { title: 'PhonePe', body: 'Paid ₹120 to Swiggy' },
        expectedAmount: 120,
        expectedMerchant: 'Swiggy',
        expectedCategory: 'Food',
        expectedPaymentMethod: 'UPI',
      },
      {
        payload: { title: '', body: 'Paid ₹1,250.50 to Ramesh Kumar' },
        expectedAmount: 1250.5,
        expectedMerchant: 'Ramesh Kumar',
        expectedCategory: 'UPI',
        expectedPaymentMethod: 'UPI',
      },
      {
        payload: {
          title: 'Money sent: ₹500.00',
          body: 'to UPI ID xyz@okaxis',
        },
        expectedAmount: 500,
        expectedMerchant: 'xyz@okaxis',
        expectedCategory: 'UPI',
        expectedPaymentMethod: 'UPI',
      },
      {
        payload: { title: 'Sent ₹200 to Merchant Name', body: '' },
        expectedAmount: 200,
        expectedMerchant: 'Merchant Name',
        expectedCategory: 'UPI',
        expectedPaymentMethod: 'UPI',
      },
      {
        payload: {
          title: 'Bank Alert',
          body: 'Your A/c XX1234 is debited by Rs. 250.00',
          source: 'BankSMS',
        },
        expectedAmount: 250,
        expectedMerchant: 'Bank Debit',
        expectedCategory: 'UPI',
        expectedPaymentMethod: 'Bank Transfer',
      },
      {
        payload: {
          title: 'SMS',
          body: 'Rs 350 debited from A/c XX9911 to VPA zomato@okicici',
        },
        expectedAmount: 350,
        expectedMerchant: 'zomato@okicici',
        expectedCategory: 'Food',
        expectedPaymentMethod: 'UPI',
      },
      {
        payload: {
          title: 'Kotak Bank',
          body: 'Sent Rs.1.00 from Kotak Bank A/c X0659 to PRAPTHI PRAVEEN HEGD on 10-12-26. UPI Ref 671016989277 Not you? Call 18002660',
          source: 'KotakSMS',
        },
        expectedAmount: 1,
        expectedMerchant: 'PRAPTHI PRAVEEN HEGD',
        expectedCategory: 'UPI',
        expectedPaymentMethod: 'UPI',
      },
      {
        payload: {
          title: 'HDFC Bank',
          body: 'Rs.1,500.00 debited from A/c XX4321 to ARJUN VERMA on 10-12-26. Ref NEFT998877',
          source: 'BankSMS',
        },
        expectedAmount: 1500,
        expectedMerchant: 'ARJUN VERMA',
        expectedCategory: 'UPI',
        expectedPaymentMethod: 'Bank Transfer',
      },
      {
        payload: {
          title: 'Card Alert',
          body: 'INR 499.00 spent on HDFC Card XX4321 at Amazon on 10-12-26.',
          source: 'BankSMS',
        },
        expectedAmount: 499,
        expectedMerchant: 'Amazon',
        expectedCategory: 'Shopping',
        expectedPaymentMethod: 'Bank Transfer',
      },
      {
        payload: {
          title: 'SIP Alert',
          body: 'SIP of Rs.5,000 in Parag Parikh Flexi Cap Fund via NACH Folio 12345678 is processed.',
          source: 'MFAlert',
        },
        expectedAmount: 5000,
        expectedMerchant: 'Parag Parikh Flexi Cap Fund',
        expectedCategory: 'Investments',
        expectedPaymentMethod: 'Bank Transfer',
      },
      {
        payload: {
          title: 'CDSL Allotment',
          body: 'Allotted 45.25 units in HDFC Mid-Cap Fund for Rs.2,500.00 Folio 998877',
          source: 'CDSL',
        },
        expectedAmount: 2500,
        expectedMerchant: 'HDFC Mid-Cap Fund',
        expectedCategory: 'Investments',
        expectedPaymentMethod: 'Bank Transfer',
      },
    ];

    for (const c of cases) {
      const res = await postIngest<{
        status: string;
        expense: {
          id: string;
          amount: number;
          merchant: string;
          category: string;
          paymentMethod: string;
          source: string;
          created_at: string;
        };
      }>(baseUrl, c.payload, TEST_API_KEY);

      assert.equal(res.status, 200);
      assert.equal(res.body.status, 'saved');
      assert.equal(res.body.expense.amount, c.expectedAmount);
      assert.equal(res.body.expense.merchant, c.expectedMerchant);
      assert.equal(res.body.expense.category, c.expectedCategory);
      assert.equal(res.body.expense.paymentMethod, c.expectedPaymentMethod);
      assert.equal(
        res.body.expense.source,
        c.payload.source ?? 'PhonePe'
      );
      assert.ok(res.body.expense.created_at);
    }

    assert.equal((await db.listExpenses()).length, cases.length);
  });

  it('safely parses multi-line SMS JSON payloads with raw newlines and broadcasts SSE', async () => {
    const admin = await db.ensureDefaultAdminUser(TEST_API_KEY);
    const adminJwt = signAuthToken(admin);

    const sseController = new AbortController();
    const sseRes = await fetch(
      `${baseUrl}/api/expenses/stream?token=${encodeURIComponent(adminJwt)}`,
      { signal: sseController.signal }
    );
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();

    // Read initial connected event
    const initialChunk = await reader.read();
    assert.ok(decoder.decode(initialChunk.value).includes('event: connected'));

    // Raw JSON containing unescaped \r\n newlines inside the body string literal
    const rawMultilineJson =
      '{"title": "Kotak Bank",\r\n"body": "Sent Rs.125.00 from Kotak Bank A/c X0659\nto CHAI BITES\non 10-12-26. UPI Ref 671016989278"}';

    const res = await fetch(`${baseUrl}/api/expenses/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': TEST_API_KEY,
      },
      body: rawMultilineJson,
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      status: string;
      expense: { amount: number; merchant: string; paymentMethod: string; category: string };
    };
    assert.equal(body.status, 'saved');
    assert.equal(body.expense.amount, 125);
    assert.equal(body.expense.merchant, 'CHAI BITES');
    assert.equal(body.expense.paymentMethod, 'UPI');
    assert.equal(body.expense.category, 'Food');

    const eventChunk = await reader.read();
    const sseText = decoder.decode(eventChunk.value);
    assert.ok(sseText.includes('event: expense'));
    assert.ok(sseText.includes('CHAI BITES'));

    sseController.abort();
  });

  it('ignores promotional, cashback, request, and credit notifications with 200', async () => {
    const nonExpenses = [
      { title: 'PhonePe Offer', body: 'Win up to ₹500 cashback on your next UPI scan!' },
      { title: 'PhonePe', body: 'Scratch card unlocked! Get flat ₹50 cashback.' },
      { title: 'Money Received', body: 'Received ₹1,500 from Rahul' },
      { title: 'Bank Alert', body: 'Your A/c XX1234 is credited by Rs. 2,000.00' },
      { title: 'Collect Request', body: 'Ramesh requested ₹300 on PhonePe' },
      { title: '', body: '' },
    ];

    for (const payload of nonExpenses) {
      const res = await postIngest<{ status: string; reason: string }>(
        baseUrl,
        payload,
        TEST_API_KEY
      );
      assert.equal(res.status, 200);
      assert.equal(res.body.status, 'ignored');
      assert.equal(res.body.reason, 'Not a debit transaction');
    }

    assert.equal((await db.listExpenses()).length, 0);
  });

  it('suppresses duplicate expenses with same amount and merchant within 60 seconds', async () => {
    const first = await postIngest<{ status: string }>(
      baseUrl,
      { title: 'PhonePe', body: 'Paid ₹120 to Swiggy' },
      TEST_API_KEY
    );
    assert.equal(first.status, 200);
    assert.equal(first.body.status, 'saved');

    // Exact duplicate from another notification source (e.g. Bank SMS) within 60s
    const duplicate = await postIngest<{ status: string }>(
      baseUrl,
      {
        title: 'HDFC Bank',
        body: 'Rs 120.00 debited from A/c XX1234 to VPA swiggy',
        source: 'SMS',
      },
      TEST_API_KEY
    );
    assert.equal(duplicate.status, 200);
    assert.equal(duplicate.body.status, 'duplicate');
    assert.equal((await db.listExpenses()).length, 1);

    // Different amount within 60s is saved normally
    const differentAmount = await postIngest<{ status: string }>(
      baseUrl,
      { title: 'PhonePe', body: 'Paid ₹180 to Swiggy' },
      TEST_API_KEY
    );
    assert.equal(differentAmount.status, 200);
    assert.equal(differentAmount.body.status, 'saved');
    assert.equal((await db.listExpenses()).length, 2);

    // Record older than 60s for same user should NOT suppress a new identical expense
    const admin = await db.ensureDefaultAdminUser(TEST_API_KEY);
    const seventySecondsAgo = new Date(Date.now() - 70_000).toISOString();
    await db.insertExpense({
      userId: admin.id,
      amount: 99,
      merchant: 'Tea Stall',
      category: 'Food',
      source: 'PhonePe',
      createdAt: seventySecondsAgo,
    });

    const afterWindow = await postIngest<{ status: string }>(
      baseUrl,
      { title: 'PhonePe', body: 'Paid ₹99 to Tea Stall' },
      TEST_API_KEY
    );
    assert.equal(afterWindow.status, 200);
    assert.equal(afterWindow.body.status, 'saved');
    assert.equal((await db.listExpenses()).length, 4);
  });

  it('exposes GET /health for cloud uptime checks', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok' });
  });

  it('allows Capacitor WebView origins and configured CORS_ORIGIN on preflight and API calls', async () => {
    const previousCorsOrigin = process.env.CORS_ORIGIN;
    process.env.CORS_ORIGIN = 'https://ledger-flow.vercel.app';
    try {
      for (const origin of [
        'https://localhost',
        'http://localhost',
        'capacitor://localhost',
        'https://ledger-flow.vercel.app',
      ]) {
        const preflight = await fetch(`${baseUrl}/api/auth/login`, {
          method: 'OPTIONS',
          headers: {
            Origin: origin,
            'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'Content-Type, Authorization, x-api-key',
          },
        });
        assert.equal(preflight.status, 204);
        assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
        assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true');
        const allowHeaders = preflight.headers.get('access-control-allow-headers') || '';
        assert.ok(allowHeaders.includes('Content-Type'));
        assert.ok(allowHeaders.includes('Authorization'));
        assert.ok(allowHeaders.includes('x-api-key'));

        const healthRes = await fetch(`${baseUrl}/health`, {
          headers: { Origin: origin },
        });
        assert.equal(healthRes.status, 200);
        assert.equal(healthRes.headers.get('access-control-allow-origin'), origin);
      }
    } finally {
      if (previousCorsOrigin === undefined) {
        delete process.env.CORS_ORIGIN;
      } else {
        process.env.CORS_ORIGIN = previousCorsOrigin;
      }
    }
  });

  it('resolves user webhook_token on POST /api/expenses/ingest even when INGEST_API_KEY is unset', async () => {
    const isolatedDb = new ExpenseDatabase(':memory:');
    await isolatedDb.init();
    const isolatedApp = createApp({ db: isolatedDb });
    const isolatedServer = http.createServer(isolatedApp);
    await new Promise<void>((resolve) => {
      isolatedServer.listen(0, '127.0.0.1', () => resolve());
    });

    try {
      const address = isolatedServer.address();
      assert(address && typeof address === 'object');
      const isolatedBaseUrl = `http://127.0.0.1:${address.port}`;

      const regRes = await fetch(`${isolatedBaseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'android-user@example.com',
          password: 'Password123!',
          name: 'Android User',
        }),
      });
      assert.equal(regRes.status, 201);
      const regJson = (await regRes.json()) as {
        user: { id: string; webhookToken: string };
      };
      assert.ok(regJson.user.webhookToken.startsWith('lf_live_'));

      const okRes = await postIngest<{
        status: string;
        expense: { userId: string; amount: number; merchant: string };
      }>(
        isolatedBaseUrl,
        {
          title: 'PhonePe',
          body: 'Paid ₹85 to Chai Corner',
          source: 'com.phonepe.app',
        },
        regJson.user.webhookToken
      );
      assert.equal(okRes.status, 200);
      assert.equal(okRes.body.status, 'saved');
      assert.equal(okRes.body.expense.userId, regJson.user.id);
      assert.equal(okRes.body.expense.amount, 85);

      const badRes = await postIngest(
        isolatedBaseUrl,
        {
          title: 'PhonePe',
          body: 'Paid ₹85 to Chai Corner',
          source: 'com.phonepe.app',
        },
        'lf_live_invalid_token'
      );
      assert.equal(badRes.status, 401);
    } finally {
      await new Promise<void>((resolve, reject) => {
        isolatedServer.close((err) => (err ? reject(err) : resolve()));
      });
      isolatedDb.close();
    }
  });
});

describe('Multi-user SaaS auth & isolation', () => {
  let db: ExpenseDatabase;
  let server: http.Server;
  let baseUrl: string;

  beforeEach(async () => {
    ({ db, server, baseUrl } = await startTestServer());
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    db.close();
  });

  it('rejects unauthenticated requests to protected expense endpoints', async () => {
    for (const [method, endpoint] of [
      ['GET', '/api/auth/me'],
      ['GET', '/api/expenses'],
      ['GET', '/api/expenses/summary'],
      ['POST', '/api/expenses'],
      ['POST', '/api/expenses/test-ingest'],
      ['DELETE', '/api/expenses/non-existent'],
      ['GET', '/api/expenses/stream'],
    ]) {
      const res = await fetch(`${baseUrl}${endpoint}`, { method });
      assert.equal(res.status, 401, `${method} ${endpoint} should return 401`);
    }
  });

  it('registers users with lf_live_ tokens, isolates expenses/webhooks, and rotates tokens', async () => {
    const regA = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@example.com',
        password: 'password123',
        name: 'Alice',
      }),
    });
    assert.equal(regA.status, 201);
    const setCookieA = regA.headers.get('set-cookie') ?? '';
    assert.ok(setCookieA.includes('lf_token='));
    assert.ok(setCookieA.includes('HttpOnly'));
    const aliceAuth = (await regA.json()) as {
      token: string;
      user: { id: string; email: string; name: string; webhookToken: string };
    };
    assert.match(aliceAuth.user.webhookToken, /^lf_live_[a-f0-9]{32}$/);

    const regB = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'bob@example.com',
        password: 'password456',
        name: 'Bob',
      }),
    });
    assert.equal(regB.status, 201);
    const bobAuth = (await regB.json()) as {
      token: string;
      user: { id: string; email: string; webhookToken: string };
    };
    assert.notEqual(aliceAuth.user.webhookToken, bobAuth.user.webhookToken);

    // Login & /api/auth/me verification
    const loginA = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@example.com',
        password: 'password123',
      }),
    });
    assert.equal(loginA.status, 200);
    const meA = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${aliceAuth.token}` },
    });
    assert.equal(meA.status, 200);
    const meABody = (await meA.json()) as { user: { id: string; email: string } };
    assert.equal(meABody.user.id, aliceAuth.user.id);

    // Same SMS sent to Alice and Bob via their own webhook tokens: per-user isolation + per-user dedup
    const smsPayload = {
      title: 'Kotak Bank',
      body: 'Sent Rs.150.00 from Kotak Bank A/c X0659 to SWIGGY on 10-12-26. UPI Ref 999888777666',
    };

    const ingestAlice = await postIngest<{
      status: string;
      expense: { id: string; userId: string; amount: number; upiRef: string };
    }>(baseUrl, smsPayload, aliceAuth.user.webhookToken);
    assert.equal(ingestAlice.status, 200);
    assert.equal(ingestAlice.body.status, 'saved');
    assert.equal(ingestAlice.body.expense.userId, aliceAuth.user.id);
    assert.equal(ingestAlice.body.expense.upiRef, '999888777666');

    // Identical UPI Ref for Bob MUST succeed (dedup is per-user, not global!)
    const ingestBob = await postIngest<{
      status: string;
      expense: { id: string; userId: string };
    }>(baseUrl, smsPayload, bobAuth.user.webhookToken);
    assert.equal(ingestBob.status, 200);
    assert.equal(ingestBob.body.status, 'saved');
    assert.equal(ingestBob.body.expense.userId, bobAuth.user.id);

    // Duplicate UPI Ref for Alice MUST be suppressed
    const ingestAliceDup = await postIngest<{ status: string }>(
      baseUrl,
      smsPayload,
      aliceAuth.user.webhookToken
    );
    assert.equal(ingestAliceDup.status, 200);
    assert.equal(ingestAliceDup.body.status, 'duplicate');

    // Alice's manual expense & GET isolation
    const aliceList = await fetch(`${baseUrl}/api/expenses`, {
      headers: { Authorization: `Bearer ${aliceAuth.token}` },
    });
    assert.equal(aliceList.status, 200);
    const aliceExpenses = (await aliceList.json()) as {
      transactions: Array<{ id: string; userId: string }>;
    };
    assert.equal(aliceExpenses.transactions.length, 1);
    assert.equal(aliceExpenses.transactions[0].id, ingestAlice.body.expense.id);

    const aliceSummary = await fetch(`${baseUrl}/api/expenses/summary`, {
      headers: { Authorization: `Bearer ${aliceAuth.token}` },
    });
    assert.equal(aliceSummary.status, 200);
    const summaryJson = (await aliceSummary.json()) as {
      totalExpenses: number;
      transactionCount: number;
    };
    assert.equal(summaryJson.totalExpenses, 150);
    assert.equal(summaryJson.transactionCount, 1);

    // Bob cannot delete Alice's expense
    const bobDeleteAlice = await fetch(
      `${baseUrl}/api/expenses/${ingestAlice.body.expense.id}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${bobAuth.token}` },
      }
    );
    assert.equal(bobDeleteAlice.status, 404);

    // Token regeneration invalidates old token and activates new token
    const regenRes = await fetch(`${baseUrl}/api/auth/regenerate-token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceAuth.token}` },
    });
    assert.equal(regenRes.status, 200);
    const regenBody = (await regenRes.json()) as {
      webhookToken: string;
      user: { webhookToken: string };
    };
    assert.match(regenBody.webhookToken, /^lf_live_[a-f0-9]{32}$/);
    assert.notEqual(regenBody.webhookToken, aliceAuth.user.webhookToken);

    const oldTokenIngest = await postIngest(
      baseUrl,
      { title: 'PhonePe', body: 'Paid ₹40 to Chai Point' },
      aliceAuth.user.webhookToken
    );
    assert.equal(oldTokenIngest.status, 401);

    const newTokenIngest = await postIngest<{ status: string }>(
      baseUrl,
      { title: 'PhonePe', body: 'Paid ₹40 to Chai Point' },
      regenBody.webhookToken
    );
    assert.equal(newTokenIngest.status, 200);
    assert.equal(newTokenIngest.body.status, 'saved');
  });

  it('simulates a bank UPI SMS via POST /api/expenses/test-ingest for the authenticated user', async () => {
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'sim@example.com',
        password: 'password123',
        name: 'Sim User',
      }),
    });
    assert.equal(reg.status, 201);
    const { token, user } = (await reg.json()) as {
      token: string;
      user: { id: string };
    };

    const simRes = await fetch(`${baseUrl}/api/expenses/test-ingest`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(simRes.status, 200);
    const simBody = (await simRes.json()) as {
      status: string;
      expense: {
        userId: string;
        amount: number;
        merchant: string;
        category: string;
        paymentMethod: string;
        source: string;
        upiRef: string;
      };
    };
    assert.equal(simBody.status, 'saved');
    assert.equal(simBody.expense.userId, user.id);
    assert.equal(simBody.expense.amount, 149);
    assert.equal(simBody.expense.merchant, 'SWIGGY INSTAMART');
    assert.equal(simBody.expense.category, 'Food');
    assert.equal(simBody.expense.paymentMethod, 'UPI');
    assert.equal(simBody.expense.source, 'SimulatedSMS');
    assert.match(simBody.expense.upiRef, /^\d{12}$/);
  });
});

describe('Database Turso vs local SQLite fallback', () => {
  it('falls back to a local SQLite file when Turso env vars are absent and initializes tables', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'expense-db-test-'));
    const localDbFile = path.join(tmpDir, 'local.db');
    const prevUrl = process.env.TURSO_DATABASE_URL;
    const prevToken = process.env.TURSO_AUTH_TOKEN;
    delete process.env.TURSO_DATABASE_URL;
    delete process.env.TURSO_AUTH_TOKEN;

    const localDb = new ExpenseDatabase(`file:${localDbFile}`);
    try {
      assert.equal(localDb.isTurso, false);
      await localDb.init();
      const inserted = await localDb.insertExpense({
        amount: 42,
        merchant: 'Local Test',
        category: 'Other',
      });
      const rows = await localDb.listExpenses();
      assert.equal(rows.length, 1);
      assert.equal(rows[0].id, inserted.id);
      assert.ok(fs.existsSync(localDbFile));
    } finally {
      localDb.close();
      if (prevUrl !== undefined) process.env.TURSO_DATABASE_URL = prevUrl;
      if (prevToken !== undefined) process.env.TURSO_AUTH_TOKEN = prevToken;
      try {
        fs.rmSync(tmpDir, {
          recursive: true,
          force: true,
          maxRetries: 5,
          retryDelay: 50,
        });
      } catch {
        // Ignore transient Windows WAL handle lock during temp cleanup
      }
    }
  });

  it('normalizes libsql:// Turso URLs to https://', () => {
    assert.equal(
      normalizeTursoUrl('libsql://expense-mohithjk.aws-ap-south-1.turso.io'),
      'https://expense-mohithjk.aws-ap-south-1.turso.io'
    );
    assert.equal(
      normalizeTursoUrl('https://expense-mohithjk.aws-ap-south-1.turso.io'),
      'https://expense-mohithjk.aws-ap-south-1.turso.io'
    );
  });
});

describe('Ollama AI proxy endpoints', () => {
  it('forwards /api/ai/chat and /api/ai/models to local Ollama', async () => {
    const receivedPaths: string[] = [];
    const mockOllama = http.createServer((req, res) => {
      receivedPaths.push(req.url ?? '');
      if (req.url === '/api/tags') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ models: [{ name: 'qwen2.5:7b' }] }));
        return;
      }
      if (req.url === '/v1/chat/completions') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [{ message: { content: 'Logged from Ollama.' } }],
          })
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => {
      mockOllama.listen(0, '127.0.0.1', () => resolve());
    });
    const ollamaAddr = mockOllama.address();
    assert(ollamaAddr && typeof ollamaAddr === 'object');

    const db = new ExpenseDatabase(':memory:');
    await db.init();
    const app = createApp({
      db,
      ingestApiKey: TEST_API_KEY,
      ollamaBaseUrl: `http://127.0.0.1:${ollamaAddr.port}`,
    });
    const apiServer = http.createServer(app);
    await new Promise<void>((resolve) => {
      apiServer.listen(0, '127.0.0.1', () => resolve());
    });
    const apiAddr = apiServer.address();
    assert(apiAddr && typeof apiAddr === 'object');
    const apiUrl = `http://127.0.0.1:${apiAddr.port}`;

    try {
      const modelsRes = await fetch(`${apiUrl}/api/ai/models`);
      assert.equal(modelsRes.status, 200);
      const modelsBody = (await modelsRes.json()) as { models: string[] };
      assert.deepEqual(modelsBody.models, ['qwen2.5:7b']);

      const chatRes = await fetch(`${apiUrl}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'qwen2.5:7b',
          messages: [{ role: 'user', content: 'hi' }],
        }),
      });
      assert.equal(chatRes.status, 200);
      const chatBody = (await chatRes.json()) as {
        choices: Array<{ message: { content: string } }>;
      };
      assert.equal(chatBody.choices[0].message.content, 'Logged from Ollama.');
      assert.deepEqual(receivedPaths, ['/api/tags', '/v1/chat/completions']);
    } finally {
      await new Promise<void>((resolve, reject) =>
        apiServer.close((err) => (err ? reject(err) : resolve()))
      );
      await new Promise<void>((resolve, reject) =>
        mockOllama.close((err) => (err ? reject(err) : resolve()))
      );
      db.close();
    }
  });

  it('supports hybrid Ollama -> Groq -> deterministic fallback and keeps /api/expenses/ingest working when LLMs are offline', async () => {
    let groqPayload: Record<string, unknown> | null = null;
    const mockOllama = http.createServer((req, res) => {
      if (req.url === '/api/chat') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            message: { content: 'From local Ollama' },
          })
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });

    const mockFailingOllama = http.createServer((_req, res) => {
      res.writeHead(503);
      res.end('Ollama down');
    });

    const mockGroq = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        groqPayload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<
          string,
          unknown
        >;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: '{"merchant": "Blue Bottle Cafe", "category": "Food"}',
                },
              },
            ],
          })
        );
      });
    });

    await Promise.all([
      new Promise<void>((r) => mockOllama.listen(0, '127.0.0.1', () => r())),
      new Promise<void>((r) =>
        mockFailingOllama.listen(0, '127.0.0.1', () => r())
      ),
      new Promise<void>((r) => mockGroq.listen(0, '127.0.0.1', () => r())),
    ]);

    const ollamaAddr = mockOllama.address();
    const failAddr = mockFailingOllama.address();
    const groqAddr = mockGroq.address();
    assert(ollamaAddr && typeof ollamaAddr === 'object');
    assert(failAddr && typeof failAddr === 'object');
    assert(groqAddr && typeof groqAddr === 'object');

    const groqUrl = `http://127.0.0.1:${groqAddr.port}/openai/v1/chat/completions`;

    try {
      // 1. Primary: Local Ollama succeeds
      const primaryRes = await generateAIResponse('hello', 'system', {
        ollamaBaseUrl: `http://127.0.0.1:${ollamaAddr.port}`,
        ollamaModel: 'qwen2.5:7b',
        groqApiKey: 'gsk_test',
        groqBaseUrl: groqUrl,
      });
      assert.equal(primaryRes.provider, 'ollama');
      assert.equal(primaryRes.text, 'From local Ollama');

      // 2. Secondary: Ollama fails -> Cloud Groq fallback succeeds with temperature 0.1
      const secondaryRes = await generateAIResponse('classify', 'system', {
        ollamaBaseUrl: `http://127.0.0.1:${failAddr.port}`,
        groqApiKey: 'gsk_test',
        groqModel: 'llama-3.1-8b-instant',
        groqBaseUrl: groqUrl,
      });
      assert.equal(secondaryRes.provider, 'groq');
      assert.equal(secondaryRes.model, 'llama-3.1-8b-instant');
      assert.ok(secondaryRes.text?.includes('Blue Bottle Cafe'));
      assert.equal(groqPayload?.['temperature'], 0.1);
      assert.equal(groqPayload?.['model'], 'llama-3.1-8b-instant');

      // 3. Tertiary: Both offline/failing -> deterministic fallback without throwing, and ingest still succeeds
      const tertiaryRes = await generateAIResponse('classify', 'system', {
        ollamaBaseUrl: `http://127.0.0.1:${failAddr.port}`,
        ollamaTimeoutMs: 250,
        groqApiKey: '',
      });
      assert.equal(tertiaryRes.provider, 'deterministic');
      assert.equal(tertiaryRes.text, null);

      const db = new ExpenseDatabase(':memory:');
      await db.init();
      const app = createApp({
        db,
        ingestApiKey: TEST_API_KEY,
        llmConfig: {
          ollamaBaseUrl: `http://127.0.0.1:${failAddr.port}`,
          ollamaTimeoutMs: 250,
          groqApiKey: '',
        },
      });
      const apiServer = http.createServer(app);
      await new Promise<void>((r) => apiServer.listen(0, '127.0.0.1', () => r()));
      const apiAddr = apiServer.address();
      assert(apiAddr && typeof apiAddr === 'object');

      try {
        const ingestRes = await postIngest<{
          status: string;
          expense: { amount: number; merchant: string; category: string };
        }>(
          `http://127.0.0.1:${apiAddr.port}`,
          {
            title: 'Kotak Bank',
            body: 'Sent Rs.210.00 from Kotak Bank A/c X0659 to LOCAL CORNER SHOP on 10-12-26. UPI Ref 112233445566',
          },
          TEST_API_KEY
        );
        assert.equal(ingestRes.status, 200);
        assert.equal(ingestRes.body.status, 'saved');
        assert.equal(ingestRes.body.expense.amount, 210);
        assert.equal(ingestRes.body.expense.merchant, 'LOCAL CORNER SHOP');
        assert.equal(ingestRes.body.expense.category, 'UPI');
      } finally {
        await new Promise<void>((resolve, reject) =>
          apiServer.close((err) => (err ? reject(err) : resolve()))
        );
        db.close();
      }
    } finally {
      await Promise.all([
        new Promise<void>((resolve, reject) =>
          mockOllama.close((err) => (err ? reject(err) : resolve()))
        ),
        new Promise<void>((resolve, reject) =>
          mockFailingOllama.close((err) => (err ? reject(err) : resolve()))
        ),
        new Promise<void>((resolve, reject) =>
          mockGroq.close((err) => (err ? reject(err) : resolve()))
        ),
      ]);
    }
  });
});
