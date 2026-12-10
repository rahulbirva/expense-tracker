import assert from 'node:assert/strict';
import http from 'node:http';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createApp } from './app.js';
import { ExpenseDatabase } from './db.js';

const TEST_API_KEY = 'test-ingest-secret-123';

interface JsonResponse<T = Record<string, unknown>> {
  status: number;
  body: T;
}

async function startTestServer() {
  const db = new ExpenseDatabase(':memory:');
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

    assert.equal(db.listExpenses().length, cases.length);
  });

  it('safely parses multi-line SMS JSON payloads with raw newlines and broadcasts SSE', async () => {
    const sseController = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/expenses/stream`, {
      signal: sseController.signal,
    });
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

    assert.equal(db.listExpenses().length, 0);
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
    assert.equal(db.listExpenses().length, 1);

    // Different amount within 60s is saved normally
    const differentAmount = await postIngest<{ status: string }>(
      baseUrl,
      { title: 'PhonePe', body: 'Paid ₹180 to Swiggy' },
      TEST_API_KEY
    );
    assert.equal(differentAmount.status, 200);
    assert.equal(differentAmount.body.status, 'saved');
    assert.equal(db.listExpenses().length, 2);

    // Record older than 60s should NOT suppress a new identical expense
    const seventySecondsAgo = new Date(Date.now() - 70_000).toISOString();
    db.insertExpense({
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
    assert.equal(db.listExpenses().length, 4);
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
});
