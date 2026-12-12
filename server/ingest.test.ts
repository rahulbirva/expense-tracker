import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createClient } from '@libsql/client';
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

  it('ignores promotional, cashback, request, failed, and empty notifications with 200', async () => {
    const nonTransactions = [
      { title: 'PhonePe Offer', body: 'Win up to ₹500 cashback on your next UPI scan!' },
      { title: 'PhonePe', body: 'Scratch card unlocked! Get flat ₹50 cashback.' },
      { title: 'Cashback Credited', body: '₹25 cashback credited to your rewards wallet.' },
      { title: 'Collect Request', body: 'Ramesh requested ₹300 on PhonePe' },
      { title: 'PhonePe', body: 'Payment of ₹450 failed due to bank server error' },
      { title: '', body: '' },
    ];

    for (const payload of nonTransactions) {
      const res = await postIngest<{ status: string; reason: string }>(
        baseUrl,
        payload,
        TEST_API_KEY
      );
      assert.equal(res.status, 200);
      assert.equal(res.body.status, 'ignored');
      assert.equal(res.body.reason, 'Not a debit or credit transaction');
    }

    assert.equal((await db.listExpenses()).length, 0);
  });

  it('parses and saves incoming credit and UPI money-received notifications as income and increases available_balance', async () => {
    const admin = await db.ensureDefaultAdminUser(TEST_API_KEY);
    await db.updateAvailableBalance(admin.id, {
      mode: 'set',
      amount: 1000,
      note: 'Initial balance',
    });

    const creditCases = [
      {
        payload: {
          title: 'Money Received',
          body: 'Received ₹1,500 from Rahul',
          source: 'PhonePe',
        },
        expectedAmount: 1500,
        expectedMerchant: 'Rahul',
        expectedCategory: 'UPI',
        expectedPaymentMethod: 'UPI',
      },
      {
        payload: {
          title: 'Bank Alert',
          body: 'Your A/c XX1234 is credited by Rs. 2,000.00',
          source: 'BankSMS',
        },
        expectedAmount: 2000,
        expectedMerchant: 'Bank Credit',
        expectedCategory: 'Other',
        expectedPaymentMethod: 'Bank Transfer',
      },
      {
        payload: {
          title: 'Kotak Bank',
          body: 'Received Rs.500.00 in your Kotak Bank A/c X0659 from PRAPTHI PRAVEEN HEGD on 12-12-26. UPI Ref 671016989999',
          source: 'com.vivo.message',
        },
        expectedAmount: 500,
        expectedMerchant: 'PRAPTHI PRAVEEN HEGD',
        expectedCategory: 'UPI',
        expectedPaymentMethod: 'UPI',
      },
      {
        payload: {
          title: 'HDFC Bank',
          body: 'Rs. 3,250.00 credited to HDFC A/c XX4321 by NEFT from ACME CORP on 12-12-26',
          source: 'BankSMS',
        },
        expectedAmount: 3250,
        expectedMerchant: 'ACME CORP',
        expectedCategory: 'Other',
        expectedPaymentMethod: 'Bank Transfer',
      },
      {
        payload: {
          title: 'GPay',
          body: 'Rahul sent you ₹250',
          source: 'com.google.android.apps.nbu.paisa.user',
        },
        expectedAmount: 250,
        expectedMerchant: 'Rahul',
        expectedCategory: 'UPI',
        expectedPaymentMethod: 'UPI',
      },
      {
        payload: {
          title: 'Payroll',
          body: 'Salary of Rs.45,000 credited to A/c XX1234',
          source: 'BankSMS',
        },
        expectedAmount: 45000,
        expectedMerchant: 'Bank Credit',
        expectedCategory: 'Salary',
        expectedPaymentMethod: 'Bank Transfer',
      },
      {
        payload: {
          title: '',
          body: 'Received Rs.1.00 in your Kotak Bank AC 0659 from KSHAMA J AMIN on 12-12-26.UPI',
          source: 'com.vivo.message',
        },
        expectedAmount: 1,
        expectedMerchant: 'KSHAMA J AMIN',
        expectedCategory: 'UPI',
        expectedPaymentMethod: 'UPI',
      },
    ];

    for (const c of creditCases) {
      const res = await postIngest<{
        status: string;
        expense: {
          type: string;
          amount: number;
          merchant: string;
          category: string;
          paymentMethod: string;
          needs_review: number;
        };
      }>(baseUrl, c.payload, TEST_API_KEY);

      assert.equal(res.status, 200);
      assert.equal(res.body.status, 'saved');
      assert.equal(res.body.expense.type, 'income');
      assert.equal(res.body.expense.amount, c.expectedAmount);
      assert.equal(res.body.expense.merchant, c.expectedMerchant);
      assert.equal(res.body.expense.category, c.expectedCategory);
      assert.equal(res.body.expense.paymentMethod, c.expectedPaymentMethod);
      assert.equal(res.body.expense.needs_review, 0);
    }

    // 1000 + 1500 + 2000 + 500 + 3250 + 250 + 45000 + 1 = 53501
    assert.equal(await db.getAvailableBalance(admin.id), 53501);

    // Duplicate credit within 60 seconds should be suppressed cleanly
    const dupCredit = await postIngest<{ status: string }>(
      baseUrl,
      { title: 'PhonePe', body: 'Received ₹1,500 from Rahul' },
      TEST_API_KEY
    );
    assert.equal(dupCredit.status, 200);
    assert.equal(dupCredit.body.status, 'duplicate');
    assert.equal(await db.getAvailableBalance(admin.id), 53501);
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

describe('Available balance management & AI tool-calling assistant', () => {
  it('migrates legacy users table and auto-adjusts available_balance across balance & transaction endpoints', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledgerflow-bal-'));
    const legacyDbFile = path.join(tmpDir, 'legacy.db');
    const prevUrl = process.env.TURSO_DATABASE_URL;
    const prevToken = process.env.TURSO_AUTH_TOKEN;
    delete process.env.TURSO_DATABASE_URL;
    delete process.env.TURSO_AUTH_TOKEN;

    // Seed a legacy users table missing available_balance
    const rawClient = createClient({ url: pathToFileURL(legacyDbFile).href });
    await rawClient.execute(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        name TEXT,
        password_hash TEXT,
        webhook_token TEXT UNIQUE NOT NULL,
        created_at TEXT NOT NULL
      )
    `);
    await rawClient.execute({
      sql: `INSERT INTO users (id, email, name, password_hash, webhook_token, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      args: [
        'legacy-u1',
        'legacy@example.com',
        'Legacy User',
        null,
        'lf_live_legacy123',
        new Date().toISOString(),
      ],
    });
    rawClient.close();

    const db = new ExpenseDatabase(`file:${legacyDbFile}`);
    await db.init();
    const app = createApp({ db });
    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const addr = server.address();
    assert(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const token = signAuthToken({
        id: 'legacy-u1',
        email: 'legacy@example.com',
      });
      const authHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };

      const initialBalRes = await fetch(`${baseUrl}/api/balance`, {
        headers: authHeaders,
      });
      assert.equal(initialBalRes.status, 200);
      assert.deepEqual(await initialBalRes.json(), { available_balance: 0 });

      const setBalRes = await fetch(`${baseUrl}/api/balance`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ mode: 'set', amount: 10000, note: 'Opening' }),
      });
      assert.equal(setBalRes.status, 200);
      assert.equal((await setBalRes.json()).available_balance, 10000);

      const addBalRes = await fetch(`${baseUrl}/api/balance`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ mode: 'add', amount: 2500, note: 'Pocket money' }),
      });
      assert.equal(addBalRes.status, 200);
      assert.equal((await addBalRes.json()).available_balance, 12500);

      const subBalRes = await fetch(`${baseUrl}/api/balance`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ mode: 'subtract', amount: 500, note: 'Cash out' }),
      });
      assert.equal(subBalRes.status, 200);
      assert.equal((await subBalRes.json()).available_balance, 12000);

      // Creating an expense subtracts from available_balance
      const createRes = await fetch(`${baseUrl}/api/expenses`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          type: 'expense',
          amount: 150,
          category: 'Food',
          note: 'Chai Point',
        }),
      });
      assert.equal(createRes.status, 201);
      const createdJson = (await createRes.json()) as {
        transaction: { id: string };
        available_balance: number;
      };
      assert.equal(createdJson.available_balance, 11850);

      // Ingesting UPI SMS also deducts from user's available_balance
      const ingestRes = await postIngest<{
        status: string;
        available_balance: number;
      }>(
        baseUrl,
        { title: 'PhonePe', body: 'Paid ₹50 to Local Stall' },
        'lf_live_legacy123'
      );
      assert.equal(ingestRes.status, 200);
      assert.equal(ingestRes.body.status, 'saved');
      assert.equal(ingestRes.body.available_balance, 11800);

      // Updating expense amount from 150 -> 100 via PATCH refunds 50
      const patchRes = await fetch(
        `${baseUrl}/api/expenses/${createdJson.transaction.id}`,
        {
          method: 'PATCH',
          headers: authHeaders,
          body: JSON.stringify({ amount: 100 }),
        }
      );
      assert.equal(patchRes.status, 200);
      assert.equal((await patchRes.json()).available_balance, 11850);

      // Deleting expense (100) refunds 100
      const delRes = await fetch(
        `${baseUrl}/api/expenses/${createdJson.transaction.id}`,
        {
          method: 'DELETE',
          headers: authHeaders,
        }
      );
      assert.equal(delRes.status, 200);
      assert.equal((await delRes.json()).available_balance, 11950);

      // GET /api/expenses includes updated available_balance
      const listRes = await fetch(`${baseUrl}/api/expenses`, {
        headers: authHeaders,
      });
      assert.equal((await listRes.json()).available_balance, 11950);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
      db.close();
      if (prevUrl !== undefined) process.env.TURSO_DATABASE_URL = prevUrl;
      if (prevToken !== undefined) process.env.TURSO_AUTH_TOKEN = prevToken;
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {
        // Ignore transient Windows WAL handle lock
      }
    }
  });

  it('executes native tool_calls and JSON-fallback actions via POST /api/ai/assistant', async () => {
    const capturedPrompts: string[] = [];
    let callPhase = 0;

    const mockAiServer = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          messages?: Array<{ role: string; content: string }>;
          tools?: unknown[];
        };
        const sysMsg = body.messages?.find((m) => m.role === 'system')?.content ?? '';
        capturedPrompts.push(sysMsg);

        // Turn returning tool_outputs (no `tools` field on follow-up turn)
        const hasToolRole = body.messages?.some((m) => m.role === 'tool');
        if (hasToolRole) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              model: 'llama-3.1-8b-instant',
              choices: [
                {
                  message: {
                    role: 'assistant',
                    content: 'All ledger updates and budget changes applied.',
                  },
                },
              ],
            })
          );
          return;
        }

        callPhase += 1;
        if (callPhase === 1) {
          // 1. Native OpenAI tool_calls exercising set_balance, adjust_balance, add_transaction, set_budget
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              model: 'llama-3.1-8b-instant',
              choices: [
                {
                  message: {
                    role: 'assistant',
                    content: null,
                    tool_calls: [
                      {
                        id: 'tc_1',
                        type: 'function',
                        function: {
                          name: 'set_balance',
                          arguments: JSON.stringify({ amount: 12500 }),
                        },
                      },
                      {
                        id: 'tc_2',
                        type: 'function',
                        function: {
                          name: 'adjust_balance',
                          arguments: JSON.stringify({ delta: 2000, reason: 'Pocket money' }),
                        },
                      },
                      {
                        id: 'tc_3',
                        type: 'function',
                        function: {
                          name: 'add_transaction',
                          arguments: JSON.stringify({
                            type: 'expense',
                            amount: 120,
                            merchant: 'Chai Point',
                            category: 'Food',
                            notes: 'Morning tea',
                          }),
                        },
                      },
                      {
                        id: 'tc_4',
                        type: 'function',
                        function: {
                          name: 'set_budget',
                          arguments: JSON.stringify({ category: 'Food', limit: 6000 }),
                        },
                      },
                    ],
                  },
                },
              ],
            })
          );
          return;
        }

        if (callPhase === 2) {
          // 2. Native tool_calls updating by merchant match, deleting an expense, and querying summary
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              model: 'llama-3.1-8b-instant',
              choices: [
                {
                  message: {
                    role: 'assistant',
                    content: null,
                    tool_calls: [
                      {
                        id: 'tc_5',
                        type: 'function',
                        function: {
                          name: 'update_transaction',
                          arguments: JSON.stringify({
                            match_merchant: 'Chai Point',
                            amount: 60,
                          }),
                        },
                      },
                      {
                        id: 'tc_6',
                        type: 'function',
                        function: {
                          name: 'query_summary',
                          arguments: JSON.stringify({ timeframe: 'month' }),
                        },
                      },
                    ],
                  },
                },
              ],
            })
          );
          return;
        }

        if (callPhase === 3 && Array.isArray(body.tools)) {
          // 3a. Simulate small Ollama model rejecting `tools` parameter with HTTP 400
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              error: { message: 'phi3 does not support tools' },
            })
          );
          return;
        }

        // 3b. JSON action fallback response when retried without `tools`
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            model: 'phi3:latest',
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: JSON.stringify({
                    tool: 'delete_transaction',
                    arguments: { match_merchant: 'Chai Point' },
                    reply: 'Removed your last Chai Point entry and refunded ₹60.',
                  }),
                },
              },
            ],
          })
        );
      });
    });

    await new Promise<void>((r) => mockAiServer.listen(0, '127.0.0.1', () => r()));
    const aiAddr = mockAiServer.address();
    assert(aiAddr && typeof aiAddr === 'object');

    const db = new ExpenseDatabase(':memory:');
    await db.init();
    const app = createApp({
      db,
      ollamaBaseUrl: `http://127.0.0.1:${aiAddr.port}`,
    });
    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const addr = server.address();
    assert(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'ai-user@example.com',
          password: 'Password123!',
          name: 'AI Tester',
        }),
      });
      const regJson = (await regRes.json()) as {
        token: string;
        user: { id: string };
      };
      const authHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regJson.token}`,
      };

      // Turn 1: set 12500 + add 2000 - 120 Chai Point + Food budget 6000 => 14380
      const turn1 = await fetch(`${baseUrl}/api/ai/assistant`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          message: 'Set balance to 12500, add 2000 pocket money, log 120 Chai Point, Food cap 6000',
          currency: 'INR',
        }),
      });
      assert.equal(turn1.status, 200);
      const t1Json = (await turn1.json()) as {
        reply: string;
        mutatingActionExecuted: boolean;
        updatedBalance: number;
        actions: Array<{ tool: string }>;
      };
      assert.equal(t1Json.mutatingActionExecuted, true);
      assert.equal(t1Json.updatedBalance, 14380);
      assert.equal(t1Json.actions.length, 4);
      assert.equal(t1Json.reply, 'All ledger updates and budget changes applied.');
      assert.deepEqual(await db.getBudgets(regJson.user.id), { Food: 6000 });

      // Turn 2: update last Chai Point 120 -> 60 (refunds 60 => 14440) + query_summary
      const turn2 = await fetch(`${baseUrl}/api/ai/assistant`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          message: 'Change my last Chai Point expense to 60 and summarize this month',
          currency: 'INR',
        }),
      });
      assert.equal(turn2.status, 200);
      const t2Json = (await turn2.json()) as {
        mutatingActionExecuted: boolean;
        updatedBalance: number;
        stats?: Array<{ label: string; value: string }>;
      };
      assert.equal(t2Json.mutatingActionExecuted, true);
      assert.equal(t2Json.updatedBalance, 14440);
      assert.ok(t2Json.stats?.some((s) => s.label === 'Available Balance'));
      // Verify system prompt snapshot injected live balance & recent Chai Point tx
      assert.ok(capturedPrompts.some((p) => p.includes('14380') && p.includes('Chai Point')));

      // Turn 3: HTTP 400 tools unsupported fallback -> JSON action delete_transaction refunds 60 => 14500
      const turn3 = await fetch(`${baseUrl}/api/ai/assistant`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          message: 'Delete my last Chai Point order',
          currency: 'INR',
        }),
      });
      assert.equal(turn3.status, 200);
      const t3Json = (await turn3.json()) as {
        reply: string;
        mutatingActionExecuted: boolean;
        updatedBalance: number;
      };
      assert.equal(t3Json.mutatingActionExecuted, true);
      assert.equal(t3Json.updatedBalance, 14500);
      assert.equal(t3Json.reply, 'Removed your last Chai Point entry and refunded ₹60.');
      assert.equal((await db.listExpenses(regJson.user.id)).length, 0);
    } finally {
      await Promise.all([
        new Promise<void>((resolve, reject) =>
          server.close((err) => (err ? reject(err) : resolve()))
        ),
        new Promise<void>((resolve, reject) =>
          mockAiServer.close((err) => (err ? reject(err) : resolve()))
        ),
      ]);
      db.close();
    }
  });
});

describe('Quick-Tag pending review & merchant_rules learning', () => {
  it('flags personal/VPA payments as needs_review=1, learns rules via /resolve-tag, and auto-applies on repeat payments', async () => {
    const db = new ExpenseDatabase(':memory:');
    await db.init();
    const app = createApp({ db });
    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const addr = server.address();
    assert(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'quicktag@example.com',
          password: 'Password123!',
          name: 'QuickTag Tester',
        }),
      });
      const regJson = (await regRes.json()) as {
        token: string;
        user: { id: string; webhookToken: string };
      };
      const authHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regJson.token}`,
      };

      // 1. Known brand -> needs_review = 0
      const brandIngest = await postIngest<{
        status: string;
        expense: { id: string; category: string; needs_review: number };
      }>(
        baseUrl,
        { title: 'PhonePe', body: 'Paid ₹240 to Swiggy' },
        regJson.user.webhookToken
      );
      assert.equal(brandIngest.status, 200);
      assert.equal(brandIngest.body.expense.category, 'Food');
      assert.equal(brandIngest.body.expense.needs_review, 0);

      // 2. Generic VPA / personal name -> needs_review = 1
      const vpaIngest = await postIngest<{
        status: string;
        expense: { id: string; merchant: string; needs_review: number };
      }>(
        baseUrl,
        { title: 'PhonePe', body: 'Paid ₹40 to ramesh@okaxis' },
        regJson.user.webhookToken
      );
      assert.equal(vpaIngest.status, 200);
      assert.equal(vpaIngest.body.expense.merchant, 'ramesh@okaxis');
      assert.equal(vpaIngest.body.expense.needs_review, 1);

      // 3. Resolve with free text ("auto to college") + rememberMerchant=true -> Transport + saved rule
      const resolveRes = await fetch(
        `${baseUrl}/api/expenses/${vpaIngest.body.expense.id}/resolve-tag`,
        {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            note: 'auto to college',
            rememberMerchant: true,
          }),
        }
      );
      assert.equal(resolveRes.status, 200);
      const resolveJson = (await resolveRes.json()) as {
        transaction: {
          category: string;
          note: string;
          merchant: string;
          needs_review: number;
        };
        ruleSaved: boolean;
      };
      assert.equal(resolveJson.ruleSaved, true);
      assert.equal(resolveJson.transaction.category, 'Transport');
      assert.equal(resolveJson.transaction.note, 'auto to college');
      assert.equal(resolveJson.transaction.merchant, 'auto to college');
      assert.equal(resolveJson.transaction.needs_review, 0);

      // 4. Subsequent payment to ramesh@okaxis automatically applies learned rule with needs_review=0
      const repeatIngest = await postIngest<{
        status: string;
        expense: {
          merchant: string;
          note: string;
          category: string;
          needs_review: number;
        };
      }>(
        baseUrl,
        { title: 'GPay', body: 'Paid ₹55 to ramesh@okaxis' },
        regJson.user.webhookToken
      );
      assert.equal(repeatIngest.status, 200);
      assert.equal(repeatIngest.body.expense.category, 'Transport');
      assert.equal(repeatIngest.body.expense.merchant, 'auto to college');
      assert.equal(repeatIngest.body.expense.note, 'auto to college');
      assert.equal(repeatIngest.body.expense.needs_review, 0);

      // 5. Personal name without rule -> needs_review=1, dismiss clears flag without saving rule
      const personalIngest = await postIngest<{
        status: string;
        expense: { id: string; merchant: string; needs_review: number };
      }>(
        baseUrl,
        { title: 'SMS', body: 'Paid ₹120 to Priya' },
        regJson.user.webhookToken
      );
      assert.equal(personalIngest.body.expense.needs_review, 1);

      const dismissRes = await fetch(
        `${baseUrl}/api/expenses/${personalIngest.body.expense.id}/resolve-tag`,
        {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ dismiss: true }),
        }
      );
      assert.equal(dismissRes.status, 200);
      const dismissJson = (await dismissRes.json()) as {
        transaction: { needs_review: number };
        ruleSaved: boolean;
      };
      assert.equal(dismissJson.ruleSaved, false);
      assert.equal(dismissJson.transaction.needs_review, 0);
      assert.equal(await db.getMerchantRule(regJson.user.id, 'priya'), null);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
      db.close();
    }
  });
});
