const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const claimsRouter = require('../routes/expenseClaims');
const {
  validateClaimInput,
  validateReview,
  buildExpenseFromClaim,
  summarizeClaims
} = require('../services/expenseClaims');
const { createFakeSupabase } = require('./helpers/fakeSupabase');

// ==========================================
// Pure helpers
// ==========================================

describe('Expense claims - validation (US 273)', () => {
  const today = '2026-12-27';

  it('accepts a valid claim and defaults the date to today', () => {
    const res = validateClaimInput({ amount: '120.5', description: '  Taxi to client ' }, { today });
    assert.equal(res.valid, true);
    assert.equal(res.value.amount, 120.5);
    assert.equal(res.value.description, 'Taxi to client');
    assert.equal(res.value.claim_date, today);
  });

  it('rejects a missing, zero, negative or huge amount', () => {
    for (const amount of [undefined, '', 0, -5, 'abc', 5000000]) {
      assert.equal(validateClaimInput({ amount, description: 'x' }, { today }).valid, false, String(amount));
    }
  });

  it('rejects an empty or too long description, a bad date and a future date', () => {
    assert.equal(validateClaimInput({ amount: 10, description: '   ' }, { today }).valid, false);
    assert.equal(validateClaimInput({ amount: 10, description: 'x'.repeat(201) }, { today }).valid, false);
    assert.equal(validateClaimInput({ amount: 10, description: 'x', claim_date: '2026-02-31' }, { today }).valid, false);
    assert.equal(validateClaimInput({ amount: 10, description: 'x', claim_date: '2026-12-28' }, { today }).valid, false);
  });

  it('validates the review decision and the optional note', () => {
    assert.equal(validateReview({ decision: 'approve' }).valid, true);
    assert.equal(validateReview({ decision: 'reject', note: ' חסר קבלה ' }).value.note, 'חסר קבלה');
    assert.equal(validateReview({ decision: 'maybe' }).valid, false);
    assert.equal(validateReview({ decision: 'approve', note: 'x'.repeat(251) }).valid, false);
    assert.equal(validateReview({ decision: 'approve', note: '   ' }).value.note, null);
  });

  it('builds a recognized business expense from a claim', () => {
    const tx = buildExpenseFromClaim({ amount: '99.99', claim_date: '2026-12-20', description: 'Parking' });
    assert.equal(tx.type, 'expense');
    assert.equal(tx.amount, 99.99);
    assert.equal(tx.is_recognized, true);
    assert.equal(tx.transaction_date, '2026-12-20');
    assert.match(tx.note, /Parking/);
  });

  it('summarizes the claims', () => {
    const s = summarizeClaims([
      { status: 'pending', amount: 10.1 },
      { status: 'pending', amount: 20.2 },
      { status: 'approved', amount: 50 },
      { status: 'rejected', amount: 7 }
    ]);
    assert.deepEqual(s, { pending_count: 2, pending_total: 30.3, approved_total: 50, rejected_count: 1 });
  });
});

// ==========================================
// Routes
// ==========================================

describe('Expense claims routes (US 273)', () => {
  let server;
  let base;
  let fake;

  async function call(method, path, body, userId = 'emp-1') {
    const headers = { 'Content-Type': 'application/json' };
    if (userId) headers['x-user-id'] = userId;
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: await res.json() };
  }

  const claimBody = { amount: 85, description: 'Train ticket', claim_date: '2026-12-01' };

  beforeEach(async () => {
    fake = createFakeSupabase({
      businesses: [{ id: 'biz-1', name: 'Biz', owner_id: 'owner-1' }],
      business_members: [
        { id: 'm1', business_id: 'biz-1', user_id: 'owner-1', role: 'owner' },
        { id: 'm2', business_id: 'biz-1', user_id: 'mgr-1', role: 'manager' },
        { id: 'm3', business_id: 'biz-1', user_id: 'emp-1', role: 'employee' },
        { id: 'm4', business_id: 'biz-1', user_id: 'emp-2', role: 'employee' },
        { id: 'm5', business_id: 'biz-2', user_id: 'other', role: 'owner' }
      ],
      expense_claims: [],
      transactions: [],
      security_audit_logs: []
    });
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      req.supabase = fake;
      req.userId = req.headers['x-user-id'] || null;
      next();
    });
    app.use('/api/expense-claims', claimsRouter);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}/api/expense-claims`;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('blocks outsiders (IDOR) and anonymous users', async () => {
    assert.equal((await call('GET', '/biz-1', null, 'other')).status, 403);
    assert.equal((await call('POST', '/biz-1', claimBody, 'other')).status, 403);
    assert.equal((await call('GET', '/biz-1', null, null)).status, 401);
  });

  it('an employee submits a claim (status pending) and rejects invalid input', async () => {
    const res = await call('POST', '/biz-1', claimBody);
    assert.equal(res.status, 201);
    assert.equal(res.json.claim.status, 'pending');
    assert.equal(res.json.claim.claimant_id, 'emp-1');
    assert.equal((await call('POST', '/biz-1', { amount: -1, description: 'x' })).status, 400);
    assert.equal(fake.tables.expense_claims.length, 1);
  });

  it('the manager sees the pending claims with amount and description; an employee sees only his own', async () => {
    await call('POST', '/biz-1', claimBody, 'emp-1');
    await call('POST', '/biz-1', { ...claimBody, description: 'Lunch' }, 'emp-2');

    const manager = await call('GET', '/biz-1', null, 'mgr-1');
    assert.equal(manager.json.claims.length, 2);
    assert.equal(manager.json.claims[0].amount !== undefined, true);
    assert.equal(manager.json.summary.pending_count, 2);
    assert.equal(manager.json.summary.pending_total, 170);

    const employee = await call('GET', '/biz-1', null, 'emp-1');
    assert.equal(employee.json.claims.length, 1);
    assert.equal(employee.json.claims[0].claimant_id, 'emp-1');
    assert.equal((await call('GET', '/biz-1?status=bogus')).status, 400);
  });

  it('an employee cannot approve or reject', async () => {
    const created = await call('POST', '/biz-1', claimBody);
    const res = await call('PUT', `/biz-1/${created.json.claim.id}/review`, { decision: 'approve' }, 'emp-2');
    assert.equal(res.status, 403);
    assert.equal(fake.tables.expense_claims[0].status, 'pending');
    assert.equal(fake.tables.transactions.length, 0);
  });

  it('approval records a recognized business expense for the owner (US 273)', async () => {
    const created = await call('POST', '/biz-1', claimBody);
    const res = await call('PUT', `/biz-1/${created.json.claim.id}/review`, { decision: 'approve', note: 'מאושר' }, 'mgr-1');
    assert.equal(res.status, 200);
    assert.equal(res.json.claim.status, 'approved');
    assert.equal(res.json.claim.review_note, 'מאושר');
    assert.equal(fake.tables.transactions.length, 1);
    const tx = fake.tables.transactions[0];
    assert.equal(tx.user_id, 'owner-1');
    assert.equal(tx.type, 'expense');
    assert.equal(tx.amount, 85);
    assert.equal(tx.is_recognized, true);
    assert.equal(fake.tables.expense_claims[0].transaction_id, tx.id);
    assert.equal(fake.tables.security_audit_logs.length, 1);
  });

  it('rejection records no expense and keeps the note', async () => {
    const created = await call('POST', '/biz-1', claimBody);
    const res = await call('PUT', `/biz-1/${created.json.claim.id}/review`, { decision: 'reject', note: 'חסרה קבלה' }, 'mgr-1');
    assert.equal(res.json.claim.status, 'rejected');
    assert.equal(res.json.claim.review_note, 'חסרה קבלה');
    assert.equal(fake.tables.transactions.length, 0);
  });

  it('a claim is decided only once (no double expense)', async () => {
    const created = await call('POST', '/biz-1', claimBody);
    const url = `/biz-1/${created.json.claim.id}/review`;
    assert.equal((await call('PUT', url, { decision: 'approve' }, 'mgr-1')).status, 200);
    assert.equal((await call('PUT', url, { decision: 'approve' }, 'mgr-1')).status, 409);
    assert.equal((await call('PUT', url, { decision: 'reject' }, 'owner-1')).status, 409);
    assert.equal(fake.tables.transactions.length, 1);
  });

  it('a manager cannot decide his own claim', async () => {
    const created = await call('POST', '/biz-1', claimBody, 'mgr-1');
    const res = await call('PUT', `/biz-1/${created.json.claim.id}/review`, { decision: 'approve' }, 'mgr-1');
    assert.equal(res.status, 403);
    assert.equal(fake.tables.expense_claims[0].status, 'pending');
  });

  it('cannot review a claim of another business, or an unknown claim', async () => {
    const created = await call('POST', '/biz-1', claimBody);
    fake.tables.business_members.push({ id: 'm6', business_id: 'biz-2', user_id: 'mgr-1', role: 'manager' });
    const cross = await call('PUT', `/biz-2/${created.json.claim.id}/review`, { decision: 'approve' }, 'mgr-1');
    assert.equal(cross.status, 404);
    assert.equal((await call('PUT', '/biz-1/nope/review', { decision: 'approve' }, 'mgr-1')).status, 404);
    assert.equal((await call('PUT', `/biz-1/${created.json.claim.id}/review`, { decision: 'x' }, 'mgr-1')).status, 400);
  });

  it('puts the claim back to pending when the expense cannot be recorded', async () => {
    const created = await call('POST', '/biz-1', claimBody);
    fake.failOn('transactions', 'insert', 'db down');
    const res = await call('PUT', `/biz-1/${created.json.claim.id}/review`, { decision: 'approve' }, 'mgr-1');
    assert.equal(res.status, 500);
    assert.equal(fake.tables.expense_claims[0].status, 'pending');
    assert.equal(fake.tables.transactions.length, 0);
  });
});
