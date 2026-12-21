const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const express = require('express');
const transactionsRouter = require('../routes/transactions');
const vatRouter = require('../routes/vat');
const {
  DEFAULT_VAT_RATE,
  calculateVat,
  validateVatFields,
  summarizeVatReport
} = require('../services/vat');

const { validateTransactionInput } = transactionsRouter.helpers;

// ==========================================
// 1. Unit tests - VAT calculation (US 268)
// ==========================================

describe('VAT - calculateVat', () => {
  it('extracts net and VAT from a gross amount (amount includes VAT)', () => {
    const r = calculateVat(118, 18, true);
    assert.deepEqual(r, { gross_amount: 118, net_amount: 100, vat_amount: 18, vat_rate: 18 });
  });

  it('adds VAT on top of a net amount (amount before VAT)', () => {
    const r = calculateVat(100, 18, false);
    assert.deepEqual(r, { gross_amount: 118, net_amount: 100, vat_amount: 18, vat_rate: 18 });
  });

  it('keeps net + VAT equal to gross after rounding', () => {
    for (const amount of [0.07, 1, 9.99, 33.33, 99.99, 1234.56, 100000.01]) {
      for (const includes of [true, false]) {
        const r = calculateVat(amount, 18, includes);
        assert.equal(Math.round((r.net_amount + r.vat_amount) * 100) / 100, r.gross_amount);
      }
    }
  });

  it('supports a 0% rate and a custom per-transaction rate', () => {
    assert.equal(calculateVat(250, 0, true).vat_amount, 0);
    assert.equal(calculateVat(250, 0, true).net_amount, 250);
    const custom = calculateVat(117, 17, true);
    assert.equal(custom.net_amount, 100);
    assert.equal(custom.vat_amount, 17);
  });

  it('rejects non-positive amounts and rates outside 0-100', () => {
    assert.throws(() => calculateVat(0, 18), RangeError);
    assert.throws(() => calculateVat(-5, 18), RangeError);
    assert.throws(() => calculateVat(100, -1), RangeError);
    assert.throws(() => calculateVat(100, 101), RangeError);
    assert.throws(() => calculateVat(100, 'abc'), RangeError);
  });
});

describe('VAT - validateVatFields', () => {
  it('returns no VAT data when VAT is not enabled', () => {
    const r = validateVatFields({ vat_rate: 18 }, { type: 'income', amount: 100 });
    assert.equal(r.valid, true);
    assert.equal(r.value, null);
  });

  it('uses the business default rate when the transaction has no rate', () => {
    const r = validateVatFields({ vat_enabled: true }, { type: 'income', amount: 117, defaultVatRate: 17 });
    assert.equal(r.valid, true);
    assert.equal(r.value.vat_rate, 17);
    assert.equal(r.value.net_amount, 100);
    assert.equal(r.value.vat_amount, 17);
    assert.equal(r.value.amount, 117);
  });

  it('lets a single transaction override the default rate', () => {
    const r = validateVatFields(
      { vat_enabled: true, vat_rate: 0 },
      { type: 'expense', amount: 200, defaultVatRate: DEFAULT_VAT_RATE }
    );
    assert.equal(r.value.vat_rate, 0);
    assert.equal(r.value.vat_amount, 0);
  });

  it('income (US 258): amount before VAT becomes gross total, customer is trimmed', () => {
    const r = validateVatFields(
      { vat_enabled: true, vat_rate: 18, amount_includes_vat: false, customer_name: '  Acme Ltd  ' },
      { type: 'income', amount: 1000 }
    );
    assert.equal(r.valid, true);
    assert.equal(r.value.net_amount, 1000);
    assert.equal(r.value.vat_amount, 180);
    assert.equal(r.value.amount, 1180);
    assert.equal(r.value.customer_name, 'Acme Ltd');
    assert.equal('is_recognized' in r.value, false);
  });

  it('income: rejects a customer name longer than 100 characters', () => {
    const r = validateVatFields(
      { vat_enabled: true, customer_name: 'x'.repeat(101) },
      { type: 'income', amount: 100 }
    );
    assert.equal(r.valid, false);
  });

  it('expense (US 263): recognized by default, can be marked as not recognized', () => {
    const def = validateVatFields({ vat_enabled: true }, { type: 'expense', amount: 118 });
    assert.equal(def.value.is_recognized, true);
    assert.equal('customer_name' in def.value, false);

    const no = validateVatFields({ vat_enabled: true, is_recognized: false }, { type: 'expense', amount: 118 });
    assert.equal(no.value.is_recognized, false);
  });

  it('rejects an invalid VAT rate', () => {
    const r = validateVatFields({ vat_enabled: true, vat_rate: 150 }, { type: 'income', amount: 100 });
    assert.equal(r.valid, false);
  });
});

describe('VAT - validateTransactionInput integration', () => {
  it('keeps the stored shape unchanged for transactions without VAT', () => {
    const r = validateTransactionInput({ type: 'income', amount: 500, transaction_date: '2026-12-01' });
    assert.equal(r.valid, true);
    assert.equal('vat_rate' in r.value, false);
    assert.equal('net_amount' in r.value, false);
    assert.equal(r.value.amount, 500);
  });

  it('stores the gross total when the typed amount is before VAT', () => {
    const r = validateTransactionInput(
      {
        type: 'income',
        amount: 1000,
        transaction_date: '2026-12-01',
        vat_enabled: true,
        vat_rate: 18,
        amount_includes_vat: false,
        customer_name: 'Acme'
      },
      { defaultVatRate: 18 }
    );
    assert.equal(r.valid, true);
    assert.equal(r.value.amount, 1180);
    assert.equal(r.value.net_amount, 1000);
    assert.equal(r.value.vat_amount, 180);
  });

  it('still requires a category for expenses and propagates VAT errors', () => {
    assert.equal(
      validateTransactionInput({ type: 'expense', amount: 100, transaction_date: '2026-12-01', vat_enabled: true })
        .valid,
      false
    );
    const bad = validateTransactionInput({
      type: 'expense',
      amount: 100,
      transaction_date: '2026-12-01',
      category_id: 'c1',
      vat_enabled: true,
      vat_rate: 500
    });
    assert.equal(bad.valid, false);
  });
});

// ==========================================
// 2. Unit tests - VAT report
// ==========================================

describe('VAT - summarizeVatReport', () => {
  it('sums output VAT from income and input VAT from recognized expenses only', () => {
    const txs = [
      { type: 'income', amount: 1180, net_amount: 1000, vat_amount: 180, vat_rate: '18.00' },
      { type: 'income', amount: 590, net_amount: 500, vat_amount: 90, vat_rate: 18 },
      { type: 'expense', amount: 236, net_amount: 200, vat_amount: 36, vat_rate: 18, is_recognized: true },
      { type: 'expense', amount: 118, net_amount: 100, vat_amount: 18, vat_rate: 18, is_recognized: false },
      { type: 'expense', amount: 80, vat_rate: null },
      { type: 'income', amount: 300 }
    ];
    const r = summarizeVatReport(txs);
    assert.equal(r.output_vat, 270);
    assert.equal(r.input_vat, 36);
    assert.equal(r.vat_payable, 234);
    assert.equal(r.net_income, 1500);
    assert.equal(r.gross_income, 1770);
    assert.equal(r.net_recognized_expenses, 200);
    assert.equal(r.income_count, 2);
    assert.equal(r.recognized_expense_count, 1);
    assert.equal(r.excluded_expense_count, 1);
    assert.equal(r.excluded_expense_amount, 118);
  });

  it('returns a negative balance (refund) when input VAT exceeds output VAT', () => {
    const r = summarizeVatReport([
      { type: 'income', amount: 118, net_amount: 100, vat_amount: 18, vat_rate: 18 },
      { type: 'expense', amount: 590, net_amount: 500, vat_amount: 90, vat_rate: 18, is_recognized: true }
    ]);
    assert.equal(r.vat_payable, -72);
  });

  it('handles an empty period', () => {
    const r = summarizeVatReport([]);
    assert.equal(r.vat_payable, 0);
    assert.equal(r.income_count, 0);
  });
});

// ==========================================
// 3. API tests with a mocked Supabase client
// ==========================================

function createMockSupabase() {
  const db = {
    transactions: [],
    business_settings: [],
    expense_categories: [],
    category_budgets: []
  };

  function from(table) {
    let mode = 'select';
    let rows = [];
    let single = null;
    const filters = [];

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
      upsert(list, opts) {
        mode = 'upsert';
        const key = opts && opts.onConflict;
        rows = list.map((r) => {
          const existing = db[table].find((x) => x[key] === r[key]);
          if (existing) {
            Object.assign(existing, r);
            return existing;
          }
          const created = { ...r };
          db[table].push(created);
          return created;
        });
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
        single = 'single';
        return b;
      },
      maybeSingle() {
        single = 'maybe';
        return b;
      },
      then(resolve) {
        if (mode === 'insert' || mode === 'upsert') {
          return resolve({ data: single ? { ...rows[0] } : rows.map((r) => ({ ...r })), error: null });
        }
        const matched = db[table].filter((r) => filters.every((f) => f(r)));
        if (single === 'maybe') {
          return resolve({ data: matched.length ? { ...matched[0] } : null, error: null });
        }
        if (single === 'single') {
          return matched.length
            ? resolve({ data: { ...matched[0] }, error: null })
            : resolve({ data: null, error: { message: 'Not found' } });
        }
        return resolve({ data: matched.map((r) => ({ ...r })), error: null });
      }
    };
    return b;
  }

  return { from };
}

describe('VAT - API', () => {
  let server;
  let baseUrl;
  const headers = { 'Content-Type': 'application/json', 'x-user-id': 'user-aaron' };

  beforeEach(async () => {
    const mockDb = createMockSupabase();
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.supabase = mockDb;
      req.userId = req.headers['x-user-id'] || null;
      next();
    });
    app.use('/api/transactions', transactionsRouter);
    app.use('/api/vat', vatRouter);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}/api`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  it('requires authentication', async () => {
    const res = await fetch(`${baseUrl}/vat/settings`);
    assert.equal(res.status, 401);
  });

  it('settings: defaults to 18%, validates the rate and persists changes (US 268)', async () => {
    const first = await (await fetch(`${baseUrl}/vat/settings`, { headers })).json();
    assert.equal(first.settings.default_vat_rate, 18);
    assert.equal(first.persisted, false);

    const bad = await fetch(`${baseUrl}/vat/settings`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ default_vat_rate: 120 })
    });
    assert.equal(bad.status, 400);

    const ok = await fetch(`${baseUrl}/vat/settings`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ default_vat_rate: 17 })
    });
    assert.equal(ok.status, 200);

    const again = await (await fetch(`${baseUrl}/vat/settings`, { headers })).json();
    assert.equal(again.settings.default_vat_rate, 17);
    assert.equal(again.persisted, true);
  });

  it('income with VAT uses the saved default rate and feeds the VAT report (US 268 + 258)', async () => {
    await fetch(`${baseUrl}/vat/settings`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ default_vat_rate: 17 })
    });

    const res = await fetch(`${baseUrl}/transactions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        type: 'income',
        amount: 1170,
        transaction_date: '2026-12-10',
        vat_enabled: true,
        customer_name: 'Acme Ltd'
      })
    });
    assert.equal(res.status, 201);
    const { transaction } = await res.json();
    assert.equal(transaction.vat_rate, 17);
    assert.equal(transaction.net_amount, 1000);
    assert.equal(transaction.vat_amount, 170);
    assert.equal(transaction.amount, 1170);
    assert.equal(transaction.customer_name, 'Acme Ltd');

    const report = (await (await fetch(`${baseUrl}/vat/report?month=2026-12`, { headers })).json()).report;
    assert.equal(report.output_vat, 170);
    assert.equal(report.net_income, 1000);
    assert.equal(report.income_count, 1);
  });

  it('expense: recognized feeds input VAT, not recognized is excluded (US 263)', async () => {
    const cat = await (
      await fetch(`${baseUrl}/transactions/categories`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'Office' })
      })
    ).json();

    const post = (body) =>
      fetch(`${baseUrl}/transactions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          type: 'expense',
          transaction_date: '2026-12-11',
          category_id: cat.category.id,
          vat_enabled: true,
          vat_rate: 18,
          ...body
        })
      });

    assert.equal((await post({ amount: 236, is_recognized: true })).status, 201);
    assert.equal((await post({ amount: 118, is_recognized: false })).status, 201);
    assert.equal((await post({ amount: 100, vat_enabled: false })).status, 201);

    const report = (await (await fetch(`${baseUrl}/vat/report?month=2026-12`, { headers })).json()).report;
    assert.equal(report.input_vat, 36);
    assert.equal(report.recognized_expense_count, 1);
    assert.equal(report.excluded_expense_count, 1);
    assert.equal(report.vat_payable, -36);
  });

  it('report is limited to the requested month and to the signed-in user', async () => {
    const send = (userId, date) =>
      fetch(`${baseUrl}/transactions`, {
        method: 'POST',
        headers: { ...headers, 'x-user-id': userId },
        body: JSON.stringify({
          type: 'income',
          amount: 118,
          transaction_date: date,
          vat_enabled: true,
          vat_rate: 18
        })
      });
    await send('user-aaron', '2026-12-05');
    await send('user-aaron', '2026-11-05');
    await send('someone-else', '2026-12-06');

    const mine = (await (await fetch(`${baseUrl}/vat/report?month=2026-12`, { headers })).json()).report;
    assert.equal(mine.income_count, 1);
    assert.equal(mine.output_vat, 18);

    const bad = await fetch(`${baseUrl}/vat/report?month=2026-13`, { headers });
    assert.equal(bad.status, 400);
  });
});
