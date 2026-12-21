const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const express = require('express');
const transactionsRouter = require('../routes/transactions');

const { validateTransactionInput } = transactionsRouter.helpers;

// Small in-memory stand-in for the tables used by the transactions routes.
function createMockSupabase() {
  const db = { expense_categories: [], category_budgets: [], transactions: [] };

  function builderFor(table) {
    let mode = 'select';
    let rows = [];
    const filters = [];
    let one = null;
    const b = {
      select() {
        return b;
      },
      insert(list) {
        mode = 'insert';
        rows = list.map((r) => ({ id: randomUUID(), created_at: new Date().toISOString(), ...r }));
        db[table].push(...rows);
        return b;
      },
      delete() {
        mode = 'delete';
        return b;
      },
      eq(col, val) {
        filters.push((r) => String(r[col]) === String(val));
        return b;
      },
      gte(col, val) {
        filters.push((r) => String(r[col]) >= String(val));
        return b;
      },
      lte(col, val) {
        filters.push((r) => String(r[col]) <= String(val));
        return b;
      },
      order() {
        return b;
      },
      single() {
        one = 'single';
        return b;
      },
      maybeSingle() {
        one = 'maybe';
        return b;
      },
      then(resolve) {
        if (mode === 'insert') return resolve({ data: one ? { ...rows[0] } : rows, error: null });
        const matched = db[table].filter((r) => filters.every((f) => f(r)));
        if (mode === 'delete') {
          db[table] = db[table].filter((r) => !filters.every((f) => f(r)));
          return resolve({ data: matched, error: null });
        }
        if (one === 'maybe') return resolve({ data: matched[0] ? { ...matched[0] } : null, error: null });
        if (one === 'single') {
          return matched[0] ? resolve({ data: { ...matched[0] }, error: null }) : resolve({ data: null, error: { message: 'none' } });
        }
        return resolve({ data: matched.map((r) => ({ ...r })), error: null });
      }
    };
    return b;
  }

  return { db, from: (t) => builderFor(t) };
}

describe('Expense from receipt - validation (US 480)', () => {
  const base = { type: 'expense', amount: 80.5, transaction_date: '2026-12-10', category_id: 'cat-1' };

  it('keeps the receipt link and file name on an expense', () => {
    const res = validateTransactionInput({ ...base, receipt_id: ' r-123 ', receipt_name: ' shop.jpg ' });
    assert.equal(res.valid, true);
    assert.equal(res.value.receipt_id, 'r-123');
    assert.equal(res.value.receipt_name, 'shop.jpg');
  });

  it('accepts a numeric receipt id (the browser gallery uses numbers)', () => {
    assert.equal(validateTransactionInput({ ...base, receipt_id: 1734567890.5 }).value.receipt_id, '1734567890.5');
  });

  it('does not add receipt keys when there is no receipt', () => {
    const res = validateTransactionInput(base);
    assert.equal('receipt_id' in res.value, false);
    assert.equal('receipt_name' in res.value, false);
  });

  it('rejects a receipt on an income and an oversized receipt id', () => {
    assert.equal(validateTransactionInput({ type: 'income', amount: 10, transaction_date: '2026-12-10', receipt_id: 'r1' }).valid, false);
    assert.equal(validateTransactionInput({ ...base, receipt_id: 'x'.repeat(101) }).valid, false);
    assert.equal(validateTransactionInput({ ...base, receipt_id: {} }).valid, false);
  });
});

describe('Expense from receipt - API (US 480)', () => {
  let server;
  let baseUrl;
  let mock;
  const headers = { 'Content-Type': 'application/json', 'x-user-id': 'user-a' };

  beforeEach(async () => {
    mock = createMockSupabase();
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.supabase = mock;
      req.userId = req.headers['x-user-id'] || null;
      next();
    });
    app.use('/api/transactions', transactionsRouter);
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}/api/transactions`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  const create = (body, h = headers) => fetch(baseUrl, { method: 'POST', headers: h, body: JSON.stringify(body) });

  async function firstCategory() {
    const res = await (await fetch(`${baseUrl}/categories`, { headers })).json();
    return res.categories[0];
  }

  it('creates an expense from a receipt and counts it in the budget right away', async () => {
    const cat = await firstCategory();
    await fetch(`${baseUrl}/budgets`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ category_id: cat.id, month: '2026-12', limit_amount: 200 })
    });

    const res = await create({
      type: 'expense',
      amount: 120,
      transaction_date: '2026-12-10',
      category_id: cat.id,
      note: 'receipt',
      receipt_id: 'r-1',
      receipt_name: 'shop.jpg'
    });
    assert.equal(res.status, 201);
    const { transaction } = await res.json();
    assert.equal(transaction.receipt_id, 'r-1');
    assert.equal(transaction.receipt_name, 'shop.jpg');

    const month = await (await fetch(`${baseUrl}?month=2026-12`, { headers })).json();
    assert.equal(month.summary.total_expenses, 120);
    const usage = month.category_summary.find((c) => c.category_id === cat.id);
    assert.equal(usage.spent_amount, 120);
    assert.equal(usage.remaining_amount, 80);
    assert.equal(usage.utilization_percent, 60);
    assert.equal(month.transactions[0].receipt_id, 'r-1');
  });

  it('refuses a second expense from the same receipt (409)', async () => {
    const cat = await firstCategory();
    const body = { type: 'expense', amount: 10, transaction_date: '2026-12-10', category_id: cat.id, receipt_id: 'r-1' };
    assert.equal((await create(body)).status, 201);
    assert.equal((await create(body)).status, 409);
    assert.equal(mock.db.transactions.length, 1);
  });

  it('lets the same receipt be used again after its expense was deleted', async () => {
    const cat = await firstCategory();
    const body = { type: 'expense', amount: 10, transaction_date: '2026-12-10', category_id: cat.id, receipt_id: 'r-1' };
    const { transaction } = await (await create(body)).json();
    assert.equal((await fetch(`${baseUrl}/${transaction.id}`, { method: 'DELETE', headers })).status, 200);
    assert.equal((await create(body)).status, 201);
  });

  it('the same receipt id for another user is independent', async () => {
    const cat = await firstCategory();
    const body = { type: 'expense', amount: 10, transaction_date: '2026-12-10', category_id: cat.id, receipt_id: 'r-1' };
    assert.equal((await create(body)).status, 201);

    const otherHeaders = { ...headers, 'x-user-id': 'user-b' };
    const otherCat = (await (await fetch(`${baseUrl}/categories`, { headers: otherHeaders })).json()).categories[0];
    assert.equal((await create({ ...body, category_id: otherCat.id }, otherHeaders)).status, 201);
  });

  it('plain expenses without a receipt are unaffected', async () => {
    const cat = await firstCategory();
    const body = { type: 'expense', amount: 10, transaction_date: '2026-12-10', category_id: cat.id };
    assert.equal((await create(body)).status, 201);
    assert.equal((await create(body)).status, 201);
  });
});
