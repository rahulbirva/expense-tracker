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
        expectedCategory: 'UPI',
      },
      {
        payload: { title: '', body: 'Paid ₹1.00 to Local Kirana' },
        expectedAmount: 1,
        expectedMerchant: 'Local Kirana',
        expectedCategory: 'UPI',
      },
      {
        payload: { title: '', body: 'Money Sent: ₹50 to Merchant' },
        expectedAmount: 50,
        expectedMerchant: 'Merchant',
        expectedCategory: 'UPI',
      },
      {
        payload: { title: '', body: '₹75 paid to Blue Tokai' },
        expectedAmount: 75,
        expectedMerchant: 'Blue Tokai',
        expectedCategory: 'UPI',
      },
      {
        payload: { title: 'PhonePe', body: 'Paid ₹120 to Swiggy' },
        expectedAmount: 120,
        expectedMerchant: 'Swiggy',
        expectedCategory: 'UPI',
      },
      {
        payload: { title: '', body: 'Paid ₹1,250.50 to Ramesh Kumar' },
        expectedAmount: 1250.5,
        expectedMerchant: 'Ramesh Kumar',
        expectedCategory: 'UPI',
      },
      {
        payload: {
          title: 'Money sent: ₹500.00',
          body: 'to UPI ID xyz@okaxis',
        },
        expectedAmount: 500,
        expectedMerchant: 'xyz@okaxis',
        expectedCategory: 'UPI',
      },
      {
        payload: { title: 'Sent ₹200 to Merchant Name', body: '' },
        expectedAmount: 200,
        expectedMerchant: 'Merchant Name',
        expectedCategory: 'UPI',
      },
      {
        payload: {
          title: 'Bank Alert',
          body: 'Your A/c XX1234 is debited by Rs. 250.00',
          source: 'BankSMS',
        },
        expectedAmount: 250,
        expectedMerchant: 'UPI Payment',
        expectedCategory: 'UPI',
      },
      {
        payload: {
          title: 'SMS',
          body: 'Rs 350 debited from A/c XX9911 to VPA zomato@okicici',
        },
        expectedAmount: 350,
        expectedMerchant: 'zomato@okicici',
        expectedCategory: 'UPI',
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
          source: string;
          created_at: string;
        };
      }>(baseUrl, c.payload, TEST_API_KEY);

      assert.equal(res.status, 200);
      assert.equal(res.body.status, 'saved');
      assert.equal(res.body.expense.amount, c.expectedAmount);
      assert.equal(res.body.expense.merchant, c.expectedMerchant);
      assert.equal(res.body.expense.category, c.expectedCategory);
      assert.equal(
        res.body.expense.source,
        c.payload.source ?? 'PhonePe'
      );
      assert.ok(res.body.expense.created_at);
    }

    assert.equal(db.listExpenses().length, cases.length);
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
