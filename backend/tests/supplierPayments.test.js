const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const supplierRouter = require('../routes/supplierPayments');
const {
  validatePaymentInput,
  summarizePayments,
  buildUpcoming,
  addDays,
  parseDays,
  todayString
} = require('../services/supplierPayments');
const { createFakeSupabase } = require('./helpers/fakeSupabase');

// ==========================================
// Pure helpers
// ==========================================

describe('Supplier payments - validation (US 315)', () => {
  const ok = { supplier_name: '  Acme Supplies ', amount: '1200.456', due_date: '2030-02-01', note: ' invoice 77 ' };

  it('accepts a valid payment and cleans the values', () => {
    const res = validatePaymentInput(ok);
    assert.equal(res.valid, true);
    assert.equal(res.value.supplier_name, 'Acme Supplies');
    assert.equal(res.value.amount, 1200.46);
    assert.equal(res.value.note, 'invoice 77');
  });

  it('requires a supplier, a positive amount and a real date', () => {
    assert.equal(validatePaymentInput({ ...ok, supplier_name: '  ' }).valid, false);
    assert.equal(validatePaymentInput({ ...ok, supplier_name: 'x'.repeat(121) }).valid, false);
    for (const amount of [undefined, '', 0, -1, 'abc']) {
      assert.equal(validatePaymentInput({ ...ok, amount }).valid, false, String(amount));
    }
    assert.equal(validatePaymentInput({ ...ok, due_date: '' }).valid, false);
    assert.equal(validatePaymentInput({ ...ok, due_date: '2030-02-31' }).valid, false);
    assert.equal(validatePaymentInput({ ...ok, due_date: 'tomorrow' }).valid, false);
  });

  it('allows a date in the past (a payment that is already late)', () => {
    assert.equal(validatePaymentInput({ ...ok, due_date: '2020-01-01' }).valid, true);
  });

  it('adds days across month and year boundaries', () => {
    assert.equal(addDays('2026-12-25', 10), '2027-01-04');
    assert.equal(addDays('2026-02-20', 10), '2026-03-02');
  });

  it('parses the number of days of the forecast', () => {
    assert.equal(parseDays(undefined), 30);
    assert.equal(parseDays('14'), 14);
    assert.equal(parseDays('0'), null);
    assert.equal(parseDays('400'), null);
    assert.equal(parseDays('x'), null);
  });
});

describe('Supplier payments - summary and upcoming payments', () => {
  const today = '2026-12-27';
  const payments = [
    { id: 'a', status: 'open', amount: 100, due_date: '2026-12-20' }, // overdue
    { id: 'b', status: 'open', amount: 250.5, due_date: '2026-12-27' }, // due today
    { id: 'c', status: 'open', amount: 400, due_date: '2027-01-10' },
    { id: 'd', status: 'open', amount: 400, due_date: '2027-01-10' },
    { id: 'e', status: 'open', amount: 999, due_date: '2027-03-01' }, // outside 30 days
    { id: 'f', status: 'paid', amount: 70, due_date: '2026-12-01' }
  ];

  it('summarizes open, overdue, upcoming and paid amounts', () => {
    const s = summarizePayments(payments, today);
    assert.equal(s.open_count, 5);
    assert.equal(s.open_total, 2149.5);
    assert.equal(s.overdue_total, 100);
    assert.equal(s.upcoming_total, 1050.5);
    assert.equal(s.paid_total, 70);
  });

  it('groups the upcoming open payments by date for the cash-flow forecast', () => {
    const up = buildUpcoming(payments, today, 30);
    assert.equal(up.total, 1050.5);
    assert.deepEqual(up.groups.map((g) => [g.due_date, g.total]), [['2026-12-27', 250.5], ['2027-01-10', 800]]);
    assert.equal(up.overdue_total, 100);
    assert.equal(up.overdue_count, 1);
  });

  it('a paid payment is never upcoming, and a longer window includes later payments', () => {
    const up = buildUpcoming(payments, today, 120);
    assert.equal(up.total, 2049.5);
    assert.ok(!up.groups.some((g) => g.payments.some((p) => p.status === 'paid')));
  });

  it('todayString returns a date', () => {
    assert.match(todayString(), /^\d{4}-\d{2}-\d{2}$/);
  });
});

// ==========================================
// Routes
// ==========================================

describe('Supplier payments routes (US 315)', () => {
  let server;
  let base;
  let fake;

  async function call(method, path, body, userId = 'user-1') {
    const headers = { 'Content-Type': 'application/json' };
    if (userId) headers['x-user-id'] = userId;
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: await res.json() };
  }

  function dayOffset(days) {
    return addDays(todayString(), days);
  }

  beforeEach(async () => {
    fake = createFakeSupabase({ supplier_payments: [] });
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      req.supabase = fake;
      req.userId = req.headers['x-user-id'] || null;
      next();
    });
    app.use('/api/supplier-payments', supplierRouter);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}/api/supplier-payments`;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('requires a logged in user', async () => {
    assert.equal((await call('GET', '/', null, null)).status, 401);
    assert.equal((await call('POST', '/', {}, null)).status, 401);
  });

  it('records a payment with supplier, amount and date, status open', async () => {
    const res = await call('POST', '/', { supplier_name: 'Acme', amount: 500, due_date: dayOffset(10) });
    assert.equal(res.status, 201);
    assert.equal(res.json.payment.status, 'open');
    assert.equal(res.json.payment.user_id, 'user-1');
    assert.equal(fake.tables.supplier_payments.length, 1);
  });

  it('rejects invalid input without saving', async () => {
    assert.equal((await call('POST', '/', { supplier_name: '', amount: 5, due_date: dayOffset(1) })).status, 400);
    assert.equal((await call('POST', '/', { supplier_name: 'A', amount: 0, due_date: dayOffset(1) })).status, 400);
    assert.equal((await call('POST', '/', { supplier_name: 'A', amount: 5 })).status, 400);
    assert.equal(fake.tables.supplier_payments.length, 0);
  });

  it('lists the liabilities sorted by date with status, overdue flag and summary', async () => {
    await call('POST', '/', { supplier_name: 'Late', amount: 100, due_date: dayOffset(-5) });
    await call('POST', '/', { supplier_name: 'Soon', amount: 200, due_date: dayOffset(3) });
    await call('POST', '/', { supplier_name: 'Far', amount: 300, due_date: dayOffset(90) });

    const res = await call('GET', '/');
    assert.deepEqual(res.json.payments.map((p) => p.supplier_name), ['Late', 'Soon', 'Far']);
    assert.equal(res.json.payments[0].overdue, true);
    assert.equal(res.json.payments[1].overdue, false);
    assert.equal(res.json.summary.open_total, 600);
    assert.equal(res.json.summary.overdue_total, 100);
    assert.equal(res.json.summary.upcoming_total, 200);
  });

  it('filters by status and only shows the own payments', async () => {
    await call('POST', '/', { supplier_name: 'Mine', amount: 10, due_date: dayOffset(2) });
    await call('POST', '/', { supplier_name: 'Theirs', amount: 20, due_date: dayOffset(2) }, 'user-2');

    const mine = await call('GET', '/?status=open');
    assert.equal(mine.json.payments.length, 1);
    assert.equal(mine.json.payments[0].supplier_name, 'Mine');
    assert.equal((await call('GET', '/?status=paid')).json.payments.length, 0);
    assert.equal((await call('GET', '/?status=weird')).status, 400);
  });

  it('marks a payment as paid once, and it leaves the upcoming payments', async () => {
    const created = await call('POST', '/', { supplier_name: 'Acme', amount: 500, due_date: dayOffset(5) });
    const id = created.json.payment.id;

    let upcoming = await call('GET', '/upcoming?days=30');
    assert.equal(upcoming.json.upcoming.total, 500);

    const paid = await call('PUT', `/${id}/pay`);
    assert.equal(paid.status, 200);
    assert.equal(paid.json.payment.status, 'paid');
    assert.ok(paid.json.payment.paid_at);
    assert.equal((await call('PUT', `/${id}/pay`)).status, 409);

    upcoming = await call('GET', '/upcoming?days=30');
    assert.equal(upcoming.json.upcoming.total, 0);
  });

  it('shows the upcoming payments grouped by date for the expected cash flow', async () => {
    await call('POST', '/', { supplier_name: 'A', amount: 100, due_date: dayOffset(2) });
    await call('POST', '/', { supplier_name: 'B', amount: 50, due_date: dayOffset(2) });
    await call('POST', '/', { supplier_name: 'C', amount: 70, due_date: dayOffset(20) });
    await call('POST', '/', { supplier_name: 'D', amount: 999, due_date: dayOffset(60) });

    const res = await call('GET', '/upcoming?days=30');
    assert.equal(res.json.upcoming.total, 220);
    assert.equal(res.json.upcoming.groups.length, 2);
    assert.equal(res.json.upcoming.groups[0].total, 150);
    assert.equal((await call('GET', '/upcoming?days=0')).status, 400);
  });

  it('cannot pay or delete the payment of another user', async () => {
    const created = await call('POST', '/', { supplier_name: 'Acme', amount: 500, due_date: dayOffset(5) });
    const id = created.json.payment.id;
    assert.equal((await call('PUT', `/${id}/pay`, null, 'user-2')).status, 404);
    assert.equal((await call('DELETE', `/${id}`, null, 'user-2')).status, 404);
    assert.equal(fake.tables.supplier_payments[0].status, 'open');
    assert.equal((await call('DELETE', `/${id}`)).status, 200);
    assert.equal(fake.tables.supplier_payments.length, 0);
  });

  it('returns a clean 500 when the database fails', async () => {
    fake.failOn('supplier_payments', 'select', 'db down');
    const res = await call('GET', '/');
    assert.equal(res.status, 500);
    assert.equal(res.json.ok, false);
  });
});
