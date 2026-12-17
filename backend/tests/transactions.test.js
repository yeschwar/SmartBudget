const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const express = require('express');
const transactionsRouter = require('../routes/transactions');

const {
  validateCategoryName,
  validateBudgetInput,
  validateTransactionInput,
  calculateMonthlyMetrics
} = transactionsRouter.helpers;

// ==========================================
// 1. בדיקות יחידה (Unit Tests) לוולידציה ולחישובי תקציב
// ==========================================

describe('Transactions & Budgets - Unit Tests', () => {
  it('validateTransactionInput: מאמת הוספת הכנסה (ללא חובת קטגוריה) ודוחה סכום לא חיובי או תאריך חסר', () => {
    assert.equal(validateTransactionInput({ type: 'income', amount: 0, transaction_date: '2026-12-10' }).valid, false);
    assert.equal(validateTransactionInput({ type: 'income', amount: -50, transaction_date: '2026-12-10' }).valid, false);
    assert.equal(validateTransactionInput({ type: 'income', amount: 5000, transaction_date: '' }).valid, false);

    const ok = validateTransactionInput({
      type: 'income',
      amount: 7500,
      transaction_date: '2026-12-01',
      note: '  משכורת  '
    });
    assert.equal(ok.valid, true);
    assert.equal(ok.value.category_id, null);
    assert.equal(ok.value.note, 'משכורת');
  });

  it('validateTransactionInput: דורש קטגוריה וסכום חיובי עבור הוצאה', () => {
    assert.equal(
      validateTransactionInput({ type: 'expense', amount: 120, transaction_date: '2026-12-05' }).valid,
      false
    );
    assert.equal(
      validateTransactionInput({ type: 'expense', amount: -10, transaction_date: '2026-12-05', category_id: 'cat-1' }).valid,
      false
    );

    const ok = validateTransactionInput({
      type: 'expense',
      amount: 149.9,
      transaction_date: '2026-12-05',
      category_id: 'cat-1',
      note: 'סופר'
    });
    assert.equal(ok.valid, true);
    assert.equal(ok.value.amount, 149.9);
  });

  it('validateCategoryName & validateBudgetInput: בדיקת תקינות שם קטגוריה ותקרת תקציב', () => {
    assert.equal(validateCategoryName('   ').valid, false);
    assert.equal(validateCategoryName('  ביגוד  ').value, 'ביגוד');

    assert.equal(validateBudgetInput({ category_id: 'cat-1', month: '2026-12', limit_amount: 0 }).valid, false);
    assert.equal(validateBudgetInput({ category_id: 'cat-1', month: '2026-13', limit_amount: 500 }).valid, false);
    assert.equal(validateBudgetInput({ category_id: 'cat-1', month: '2026-12', limit_amount: 1200 }).valid, true);
  });

  it('calculateMonthlyMetrics: מחשב הכנסות, הוצאות, יתרה וניצול תקציב כולל זיהוי חריגה', () => {
    const categories = [
      { id: 'c1', name: 'מזון' },
      { id: 'c2', name: 'תחבורה' }
    ];
    const budgets = [{ category_id: 'c1', limit_amount: 1000 }];
    const txs = [
      { type: 'income', amount: 6000, category_id: null },
      { type: 'expense', amount: 1250, category_id: 'c1' },
      { type: 'expense', amount: 300, category_id: 'c2' }
    ];

    const metrics = calculateMonthlyMetrics(txs, categories, budgets);
    assert.equal(metrics.total_income, 6000);
    assert.equal(metrics.total_expenses, 1550);
    assert.equal(metrics.balance, 4450);

    const food = metrics.category_summary.find((c) => c.category_id === 'c1');
    assert.equal(food.spent_amount, 1250);
    assert.equal(food.utilization_percent, 125);
    assert.equal(food.is_exceeded, true);
  });

  it('validateTransactionInput: מאפשר קטגוריית הכנסה ייעודית וחוסם קטגוריה לא מוכרת', () => {
    const valid = validateTransactionInput({
      type: 'income',
      amount: 1500,
      transaction_date: '2026-12-02',
      income_category: 'מלגה',
      category_id: 'should-be-ignored'
    });
    assert.equal(valid.valid, true);
    assert.equal(valid.value.income_category, 'מלגה');
    assert.equal(valid.value.category_id, null);

    const invalid = validateTransactionInput({
      type: 'income',
      amount: 1500,
      transaction_date: '2026-12-02',
      income_category: 'מזון וסופר'
    });
    assert.equal(invalid.valid, false);
  });
});

// ==========================================
// 2. בדיקות אינטגרציה לנתיבי ה-API ובידוד משתמשים
// ==========================================

function createMockSupabase() {
  const db = {
    expense_categories: [],
    category_budgets: [],
    transactions: []
  };

  function queryBuilder(table) {
    let mode = 'select';
    let workingRows = [];
    let patch = null;
    const filters = [];
    let singleMode = null;

    const builder = {
      select() {
        if (mode !== 'insert' && mode !== 'update' && mode !== 'delete') mode = 'select';
        return builder;
      },
      insert(rows) {
        mode = 'insert';
        workingRows = rows.map((r) => ({ id: randomUUID(), created_at: new Date().toISOString(), ...r }));
        db[table].push(...workingRows);
        return builder;
      },
      update(p) {
        mode = 'update';
        patch = p;
        return builder;
      },
      delete() {
        mode = 'delete';
        return builder;
      },
      eq(col, val) {
        filters.push((row) => String(row[col]) === String(val));
        return builder;
      },
      gte(col, val) {
        filters.push((row) => String(row[col]) >= String(val));
        return builder;
      },
      lte(col, val) {
        filters.push((row) => String(row[col]) <= String(val));
        return builder;
      },
      order() {
        return builder;
      },
      single() {
        singleMode = 'single';
        return builder;
      },
      maybeSingle() {
        singleMode = 'maybe';
        return builder;
      },
      then(resolve) {
        if (mode === 'insert') {
          return resolve({
            data: singleMode ? { ...workingRows[0] } : workingRows.map((r) => ({ ...r })),
            error: null
          });
        }
        const matched = db[table].filter((row) => filters.every((fn) => fn(row)));
        if (mode === 'select') {
          if (singleMode === 'single') {
            return matched.length
              ? resolve({ data: { ...matched[0] }, error: null })
              : resolve({ data: null, error: { message: 'Not found' } });
          }
          if (singleMode === 'maybe') {
            return resolve({ data: matched.length ? { ...matched[0] } : null, error: null });
          }
          return resolve({ data: matched.map((r) => ({ ...r })), error: null });
        }
        if (mode === 'update') {
          matched.forEach((r) => Object.assign(r, patch));
          return resolve({ data: singleMode ? { ...matched[0] } : matched, error: null });
        }
        if (mode === 'delete') {
          db[table] = db[table].filter((row) => !filters.every((fn) => fn(row)));
          return resolve({ data: matched, error: null });
        }
      }
    };
    return builder;
  }

  return { from: (t) => queryBuilder(t) };
}

describe('Transactions & Budgets - API Integration Tests', () => {
  let server;
  let baseUrl;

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

  it('תרחיש מלא: יצירת קטגוריה, הגדרת תקרה, הוספת הכנסה והוצאה ועדכון הסיכום', async () => {
    const headers = { 'Content-Type': 'application/json', 'x-user-id': 'user-yehonatan' };

    // 1. יצירת קטגוריה מותאמת
    const catRes = await fetch(`${baseUrl}/categories`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'לימודים' })
    });
    assert.equal(catRes.status, 201);
    const { category } = await catRes.json();

    // 2. הגדרת תקרת תקציב חודשית לקטגוריה
    const budRes = await fetch(`${baseUrl}/budgets`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ category_id: category.id, month: '2026-12', limit_amount: 500 })
    });
    assert.equal(budRes.status, 201);

    // 3. הוספת הכנסה
    const incRes = await fetch(baseUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ type: 'income', amount: 4000, transaction_date: '2026-12-03', note: 'מלגה' })
    });
    assert.equal(incRes.status, 201);

    // 4. הוספת הוצאה בקטגוריה
    const expRes = await fetch(baseUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        type: 'expense',
        amount: 200,
        transaction_date: '2026-12-10',
        category_id: category.id,
        note: 'ספרים'
      })
    });
    assert.equal(expRes.status, 201);

    // 5. בדיקת סיכום חודשי וניצול תקציב
    const dashRes = await fetch(`${baseUrl}?month=2026-12`, { headers });
    const dash = await dashRes.json();
    assert.equal(dash.summary.total_income, 4000);
    assert.equal(dash.summary.total_expenses, 200);
    assert.equal(dash.summary.balance, 3800);

    const studySummary = dash.category_summary.find((c) => c.category_id === category.id);
    assert.equal(studySummary.spent_amount, 200);
    assert.equal(studySummary.limit_amount, 500);
    assert.equal(studySummary.utilization_percent, 40);
  });

  it('מחיקת קטגוריה: חוסמת מחיקה כשיש תנועות, מאפשרת העברה לקטגוריה קיימת ומוחקת קטגוריה ריקה מיד', async () => {
    const headers = { 'Content-Type': 'application/json', 'x-user-id': 'user-yehonatan' };

    const createCat = async (name) => {
      const res = await fetch(`${baseUrl}/categories`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name })
      });
      return (await res.json()).category;
    };

    const catOld = await createCat('דלק');
    const catTarget = await createCat('תחבורה');
    const catEmpty = await createCat('זמנית');

    await fetch(baseUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        type: 'expense',
        amount: 180,
        transaction_date: '2026-12-12',
        category_id: catOld.id,
        note: 'תדלוק'
      })
    });

    // 1. בדיקת כמות תנועות משויכות
    const usageRes = await fetch(`${baseUrl}/categories/${catOld.id}/usage`, { headers });
    assert.equal(usageRes.status, 200);
    assert.equal((await usageRes.json()).transaction_count, 1);

    // 2. מחיקה ללא קטגוריית יעד נחסמת (409)
    const blockedRes = await fetch(`${baseUrl}/categories/${catOld.id}`, { method: 'DELETE', headers });
    assert.equal(blockedRes.status, 409);
    assert.equal((await blockedRes.json()).code, 'CATEGORY_IN_USE');

    // 3. ניסיון העברה לאותה קטגוריה נחסם (400)
    const selfRes = await fetch(`${baseUrl}/categories/${catOld.id}`, {
      method: 'DELETE',
      headers,
      body: JSON.stringify({ reassign_to_category_id: catOld.id })
    });
    assert.equal(selfRes.status, 400);

    // 4. העברת התנועות לקטגוריה קיימת ומחיקה
    const moveDelRes = await fetch(`${baseUrl}/categories/${catOld.id}`, {
      method: 'DELETE',
      headers,
      body: JSON.stringify({ reassign_to_category_id: catTarget.id })
    });
    assert.equal(moveDelRes.status, 200);
    assert.equal((await moveDelRes.json()).moved_transactions, 1);

    const dash = await (await fetch(`${baseUrl}?month=2026-12`, { headers })).json();
    assert.equal(dash.categories.some((c) => c.id === catOld.id), false);
    assert.equal(dash.transactions[0].category_id, catTarget.id);
    assert.equal(dash.transactions[0].category_name, 'תחבורה');
    assert.equal(dash.category_summary.find((c) => c.category_id === catTarget.id).spent_amount, 180);

    // 5. קטגוריה ריקה נמחקת מיד ללא צורך בהעברה
    const emptyDelRes = await fetch(`${baseUrl}/categories/${catEmpty.id}`, { method: 'DELETE', headers });
    assert.equal(emptyDelRes.status, 200);
    assert.equal((await emptyDelRes.json()).moved_transactions, 0);
  });
});