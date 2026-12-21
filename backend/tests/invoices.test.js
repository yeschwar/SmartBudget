const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const invoicesRouter = require('../routes/invoices');
const {
  validateInvoiceInput,
  isOverdue,
  effectiveStatus,
  summarizeInvoices
} = require('../services/invoices');

// ==========================================
// Pure helpers
// ==========================================

describe('Invoices - validation and calculation (US 300)', () => {
  const base = {
    customer_name: ' Acme Ltd ',
    items: [
      { description: 'Consulting', quantity: 2, unit_price: 100 },
      { description: 'Travel', quantity: 1, unit_price: 50.5 }
    ],
    due_date: '2030-02-01',
    issue_date: '2030-01-01'
  };

  it('computes net, VAT (default 18%) and total from the items', () => {
    const res = validateInvoiceInput(base);
    assert.equal(res.valid, true);
    assert.equal(res.value.customer_name, 'Acme Ltd');
    assert.equal(res.value.net_amount, 250.5);
    assert.equal(res.value.vat_rate, 18);
    assert.equal(res.value.vat_amount, 45.09);
    assert.equal(res.value.total_amount, 295.59);
    assert.equal(res.value.items[0].line_total, 200);
  });

  it('accepts a custom VAT rate, including 0', () => {
    assert.equal(validateInvoiceInput({ ...base, vat_rate: 0 }).value.total_amount, 250.5);
    assert.equal(validateInvoiceInput({ ...base, vat_rate: 17 }).value.vat_amount, 42.59);
  });

  it('rejects missing customer, empty items, bad numbers, bad VAT and bad dates', () => {
    assert.equal(validateInvoiceInput({ ...base, customer_name: '  ' }).valid, false);
    assert.equal(validateInvoiceInput({ ...base, items: [] }).valid, false);
    assert.equal(validateInvoiceInput({ ...base, items: undefined }).valid, false);
    assert.equal(validateInvoiceInput({ ...base, items: [{ description: '', quantity: 1, unit_price: 1 }] }).valid, false);
    assert.equal(validateInvoiceInput({ ...base, items: [{ description: 'x', quantity: 0, unit_price: 1 }] }).valid, false);
    assert.equal(validateInvoiceInput({ ...base, items: [{ description: 'x', quantity: 1, unit_price: -5 }] }).valid, false);
    assert.equal(validateInvoiceInput({ ...base, vat_rate: 101 }).valid, false);
    assert.equal(validateInvoiceInput({ ...base, vat_rate: 'abc' }).valid, false);
    assert.equal(validateInvoiceInput({ ...base, due_date: '' }).valid, false);
    assert.equal(validateInvoiceInput({ ...base, due_date: '2030-02-31' }).valid, false);
    assert.equal(validateInvoiceInput({ ...base, due_date: '2029-12-31' }).valid, false);
  });

  it('defaults the issue date to today', () => {
    const res = validateInvoiceInput({ ...base, issue_date: undefined, due_date: '2999-01-01' }, { today: '2030-05-05' });
    assert.equal(res.value.issue_date, '2030-05-05');
  });
});

describe('Invoices - status and open debt (US 305 / 310)', () => {
  it('becomes overdue only the day AFTER the due date', () => {
    const inv = { status: 'open', due_date: '2030-03-10', total_amount: 100 };
    assert.equal(isOverdue(inv, '2030-03-09'), false);
    assert.equal(isOverdue(inv, '2030-03-10'), false);
    assert.equal(isOverdue(inv, '2030-03-11'), true);
    assert.equal(effectiveStatus(inv, '2030-03-11'), 'overdue');
  });

  it('a paid invoice is never overdue', () => {
    assert.equal(effectiveStatus({ status: 'paid', due_date: '2020-01-01' }, '2030-01-01'), 'paid');
  });

  it('sums the open debt (open + overdue) and ignores paid invoices', () => {
    const list = [
      { status: 'open', due_date: '2030-12-01', total_amount: 100 },
      { status: 'open', due_date: '2030-01-01', total_amount: 50.5 },
      { status: 'overdue', due_date: '2030-01-02', total_amount: 20 },
      { status: 'paid', due_date: '2030-01-01', total_amount: 999 }
    ];
    assert.deepEqual(summarizeInvoices(list, '2030-06-01'), {
      open_count: 1,
      overdue_count: 2,
      paid_count: 1,
      open_debt_total: 170.5,
      overdue_total: 70.5
    });
  });
});

// ==========================================
// API with an in-memory Supabase stand-in
// ==========================================

function createMockSupabase(failTransactions = false) {
  const tables = { invoices: [], invoice_alerts: [], transactions: [] };
  let seq = 0;

  function from(name) {
    const filters = [];
    let op = 'select';
    let payload = null;
    let upsertOpts = null;
    let orderBy = null;
    let limitN = null;
    let wantRows = false;
    let one = null;

    const b = {
      select() {
        wantRows = true;
        return b;
      },
      insert(list) {
        op = 'insert';
        payload = list;
        return b;
      },
      update(patch) {
        op = 'update';
        payload = patch;
        return b;
      },
      upsert(list, opts) {
        op = 'upsert';
        payload = list;
        upsertOpts = opts || {};
        return b;
      },
      eq(col, val) {
        filters.push((r) => r[col] === val);
        return b;
      },
      in(col, vals) {
        filters.push((r) => vals.includes(r[col]));
        return b;
      },
      lt(col, val) {
        filters.push((r) => r[col] < val);
        return b;
      },
      order(col, o) {
        orderBy = { col, asc: !o || o.ascending !== false };
        return b;
      },
      limit(n) {
        limitN = n;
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
      then(resolve, reject) {
        try {
          resolve(run());
        } catch (e) {
          reject(e);
        }
      }
    };

    function shape(rows) {
      let out = rows.map((r) => ({ ...r }));
      if (orderBy) {
        out.sort((a, c) => (a[orderBy.col] < c[orderBy.col] ? -1 : a[orderBy.col] > c[orderBy.col] ? 1 : 0));
        if (!orderBy.asc) out.reverse();
      }
      if (limitN !== null) out = out.slice(0, limitN);
      if (one === 'single') {
        return out.length === 1 ? { data: out[0], error: null } : { data: null, error: { message: 'no row' } };
      }
      if (one === 'maybe') return { data: out[0] || null, error: null };
      return { data: out, error: null };
    }

    function run() {
      const rows = tables[name];
      const match = (r) => filters.every((f) => f(r));

      if (op === 'insert') {
        if (name === 'transactions' && failTransactions) {
          return { data: null, error: { message: 'insert failed' } };
        }
        const created = [];
        for (const item of payload) {
          if (
            name === 'invoices' &&
            rows.some((r) => r.user_id === item.user_id && r.invoice_number === item.invoice_number)
          ) {
            return { data: null, error: { code: '23505', message: 'duplicate' } };
          }
          seq += 1;
          const row = { id: `id-${seq}`, created_at: new Date().toISOString(), is_read: false, ...item };
          rows.push(row);
          created.push(row);
        }
        return wantRows ? shape(created) : { data: null, error: null };
      }

      if (op === 'upsert') {
        const created = [];
        for (const item of payload) {
          const exists = rows.some((r) => r.invoice_id === item.invoice_id && r.type === item.type);
          if (exists) continue;
          seq += 1;
          const row = { id: `id-${seq}`, created_at: new Date().toISOString(), is_read: false, ...item };
          rows.push(row);
          created.push(row);
        }
        return wantRows ? shape(created) : { data: null, error: null };
      }

      if (op === 'update') {
        const hit = rows.filter(match);
        hit.forEach((r) => Object.assign(r, payload));
        return wantRows ? shape(hit) : { data: null, error: null };
      }

      return shape(rows.filter(match));
    }

    return b;
  }

  return { tables, from };
}

describe('Invoices - API (US 300 / 305 / 310)', () => {
  let server;
  let baseUrl;
  let db;
  const headers = { 'Content-Type': 'application/json', 'x-user-id': 'user-a' };
  const body = {
    customer_name: 'Acme',
    items: [{ description: 'Work', quantity: 1, unit_price: 100 }],
    due_date: '2999-01-01'
  };

  async function start(failTransactions = false) {
    db = createMockSupabase(failTransactions);
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.supabase = db;
      req.userId = req.headers['x-user-id'] || null;
      next();
    });
    app.use('/api/invoices', invoicesRouter);
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}/api/invoices`;
        resolve();
      });
    });
  }

  beforeEach(() => start());
  afterEach(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  const post = (path, data, h = headers) =>
    fetch(`${baseUrl}${path}`, { method: 'POST', headers: h, body: JSON.stringify(data) });

  // Seed an invoice directly (lets us build past due dates without waiting).
  function seed(overrides) {
    const row = {
      id: `seed-${db.tables.invoices.length + 1}`,
      user_id: 'user-a',
      invoice_number: db.tables.invoices.length + 1,
      customer_name: 'Seeded',
      items: [],
      net_amount: 100,
      vat_amount: 18,
      total_amount: 118,
      vat_rate: 18,
      issue_date: '2019-12-01',
      due_date: '2020-01-01',
      status: 'open',
      ...overrides
    };
    db.tables.invoices.push(row);
    return row;
  }

  it('requires authentication', async () => {
    assert.equal((await fetch(baseUrl)).status, 401);
    assert.equal((await post('', body, { 'Content-Type': 'application/json' })).status, 401);
  });

  it('creates an open invoice with a running number and computed amounts', async () => {
    const r1 = await post('', body);
    assert.equal(r1.status, 201);
    const first = (await r1.json()).invoice;
    assert.equal(first.invoice_number, 1);
    assert.equal(first.status, 'open');
    assert.equal(first.total_amount, 118);

    const second = (await (await post('', body)).json()).invoice;
    assert.equal(second.invoice_number, 2);
  });

  it('numbers invoices separately for each user', async () => {
    await post('', body);
    const other = (await (await post('', body, { ...headers, 'x-user-id': 'user-b' })).json()).invoice;
    assert.equal(other.invoice_number, 1);
  });

  it('rejects an invalid invoice without saving it', async () => {
    const res = await post('', { ...body, items: [] });
    assert.equal(res.status, 400);
    assert.equal(db.tables.invoices.length, 0);
  });

  it('lists invoices with their status and the total open debt', async () => {
    seed({ due_date: '2999-01-01', total_amount: 100 });
    seed({ due_date: '2020-01-01', total_amount: 50 });
    seed({ due_date: '2020-01-01', status: 'paid', total_amount: 999 });

    const res = await (await fetch(baseUrl, { headers })).json();
    const statuses = res.invoices.map((i) => i.status).sort();
    assert.deepEqual(statuses, ['open', 'overdue', 'paid']);
    assert.equal(res.summary.open_debt_total, 150);
    assert.equal(res.summary.overdue_count, 1);
  });

  it('only shows the invoices of the logged-in user', async () => {
    seed({ user_id: 'user-b' });
    const res = await (await fetch(baseUrl, { headers })).json();
    assert.equal(res.invoices.length, 0);
  });

  it('marks late invoices overdue and creates exactly one alert per invoice', async () => {
    const late = seed({ due_date: '2020-01-01' });
    seed({ due_date: '2999-01-01' });

    await fetch(baseUrl, { headers });
    await fetch(baseUrl, { headers });
    const alerts = (await (await fetch(`${baseUrl}/alerts`, { headers })).json()).alerts;

    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].invoice_id, late.id);
    assert.equal(db.tables.invoices.find((i) => i.id === late.id).status, 'overdue');
  });

  it('creates no alert for a paid invoice or one that is not late yet', async () => {
    seed({ due_date: '2020-01-01', status: 'paid' });
    seed({ due_date: '2999-01-01' });
    const alerts = (await (await fetch(`${baseUrl}/alerts`, { headers })).json()).alerts;
    assert.equal(alerts.length, 0);
  });

  it('marking an invoice as paid records the full amount as income', async () => {
    const inv = seed({ due_date: '2999-01-01', total_amount: 118, invoice_number: 7, customer_name: 'Acme' });
    const res = await post(`/${inv.id}/pay`, {});
    assert.equal(res.status, 200);
    const out = await res.json();
    assert.equal(out.invoice.status, 'paid');

    assert.equal(db.tables.transactions.length, 1);
    const tx = db.tables.transactions[0];
    assert.equal(tx.type, 'income');
    assert.equal(tx.amount, 118);
    assert.equal(tx.user_id, 'user-a');
    assert.ok(tx.note.includes('7'));
    assert.ok(tx.note.includes('Acme'));
  });

  it('paying twice returns 409 and records the income only once', async () => {
    const inv = seed({});
    assert.equal((await post(`/${inv.id}/pay`, {})).status, 200);
    assert.equal((await post(`/${inv.id}/pay`, {})).status, 409);
    assert.equal(db.tables.transactions.length, 1);
  });

  it('paying an overdue invoice works and silences its alert', async () => {
    const inv = seed({ due_date: '2020-01-01' });
    await fetch(baseUrl, { headers }); // creates the alert
    assert.equal(db.tables.invoice_alerts[0].is_read, false);
    assert.equal((await post(`/${inv.id}/pay`, {})).status, 200);
    assert.equal(db.tables.invoice_alerts[0].is_read, true);
  });

  it("cannot pay another user's invoice", async () => {
    const inv = seed({ user_id: 'user-b' });
    assert.equal((await post(`/${inv.id}/pay`, {})).status, 404);
    assert.equal(db.tables.transactions.length, 0);
  });

  it('restores the invoice when the income cannot be recorded', async () => {
    await new Promise((resolve) => server.close(resolve));
    await start(true);
    const inv = seed({});
    const res = await post(`/${inv.id}/pay`, {});
    assert.equal(res.status, 500);
    assert.equal(db.tables.invoices.find((i) => i.id === inv.id).status, 'open');
    assert.equal(db.tables.transactions.length, 0);
  });

  it('marks an alert as read, only for its owner', async () => {
    seed({ due_date: '2020-01-01' });
    const alerts = (await (await fetch(`${baseUrl}/alerts`, { headers })).json()).alerts;
    const other = await post(`/alerts/${alerts[0].id}/read`, {}, { ...headers, 'x-user-id': 'user-b' });
    assert.equal(other.status, 404);
    assert.equal((await post(`/alerts/${alerts[0].id}/read`, {})).status, 200);
  });
});
