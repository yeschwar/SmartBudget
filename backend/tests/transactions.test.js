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
// 1. בדיקות יחידה (Unit Tests) לוולידציה, תקציב, התראות וביצועים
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

    const metrics = calculateMonthlyMetrics(txs, categories, budgets, '2026-12');
    assert.equal(metrics.total_income, 6000);
    assert.equal(metrics.total_expenses, 1550);
    assert.equal(metrics.balance, 4450);

    const food = metrics.category_summary.find((c) => c.category_id === 'c1');
    assert.equal(food.spent_amount, 1250);
    assert.equal(food.utilization_percent, 125);
    assert.equal(food.is_exceeded, true);
    assert.equal(food.exceeded_amount, 250);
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

  it('US 204/215/220: מצבי צבע (ירוק/כתום/אדום) והתראה אחת בלבד לכל קטגוריה עם תקרה', () => {
    const categories = [
      { id: 'c-green', name: 'בריאות' },
      { id: 'c-80', name: 'מזון' },
      { id: 'c-100', name: 'פנאי' },
      { id: 'c-over', name: 'תחבורה' },
      { id: 'c-none', name: 'אחר' }
    ];
    const budgets = [
      { category_id: 'c-green', limit_amount: 1000 },
      { category_id: 'c-80', limit_amount: 1000 },
      { category_id: 'c-100', limit_amount: 500 },
      { category_id: 'c-over', limit_amount: 400 }
    ];
    const txs = [
      { type: 'expense', amount: 790, category_id: 'c-green' },  // 79% - ירוק, ללא התראה
      { type: 'expense', amount: 800, category_id: 'c-80' },     // 80% בדיוק - כתום + התראה
      { type: 'expense', amount: 500, category_id: 'c-100' },    // 100% בדיוק - כתום + התראה (נותרו 0)
      { type: 'expense', amount: 475, category_id: 'c-over' },   // 118.8% - אדום + חריגה (75)
      { type: 'expense', amount: 9000, category_id: 'c-none' }   // ללא תקרה - ללא התראה
    ];

    const metrics = calculateMonthlyMetrics(txs, categories, budgets, '2026-12');
    const byId = Object.fromEntries(metrics.category_summary.map((c) => [c.category_id, c]));

    assert.equal(byId['c-green'].alert_level, 'normal');
    assert.equal(byId['c-green'].is_approaching, false);
    assert.equal(byId['c-green'].is_exceeded, false);

    assert.equal(byId['c-80'].alert_level, 'warning');
    assert.equal(byId['c-80'].is_approaching, true);
    assert.equal(byId['c-80'].remaining_amount, 200);

    assert.equal(byId['c-100'].alert_level, 'warning');
    assert.equal(byId['c-100'].is_approaching, true);
    assert.equal(byId['c-100'].is_exceeded, false);
    assert.equal(byId['c-100'].remaining_amount, 0);

    assert.equal(byId['c-over'].alert_level, 'exceeded');
    assert.equal(byId['c-over'].is_exceeded, true);
    assert.equal(byId['c-over'].exceeded_amount, 75);

    assert.equal(byId['c-none'].alert_level, 'none');

    // בדיוק 3 התראות (c-over אדומה ראשונה, ואז c-100 ו-c-80 כתומות; ללא c-green וללא c-none)
    assert.equal(metrics.budget_alerts.length, 3);
    assert.equal(metrics.budget_alerts[0].category_id, 'c-over');
    assert.equal(metrics.budget_alerts[0].type, 'exceeded_100');
    assert.match(metrics.budget_alerts[0].message, /75/);

    const alert80 = metrics.budget_alerts.find((a) => a.category_id === 'c-80');
    assert.equal(alert80.type, 'approaching_80');
    assert.match(alert80.message, /מזון/);
    assert.match(alert80.message, /200/);
  });

  it('US 204 Performance: calculateMonthlyMetrics מעבד 5,000 תנועות בפחות מ-2 שניות', () => {
    const categories = [
      { id: 'c1', name: 'מזון' },
      { id: 'c2', name: 'דלק' }
    ];
    const budgets = [{ category_id: 'c1', limit_amount: 50000 }];
    const txs = Array.from({ length: 5000 }, (_, i) => ({
      type: i % 5 === 0 ? 'income' : 'expense',
      amount: 20,
      category_id: i % 5 === 0 ? null : i % 2 === 0 ? 'c1' : 'c2'
    }));

    const start = performance.now();
    const metrics = calculateMonthlyMetrics(txs, categories, budgets, '2026-12');
    const elapsedMs = performance.now() - start;

    assert.equal(metrics.total_income, 20000);
    assert.equal(metrics.total_expenses, 80000);
    assert.equal(elapsedMs < 2000, true, `חישוב לקח ${elapsedMs.toFixed(1)}ms`);
  });
});

// ==========================================
// 2. בדיקות אינטגרציה לנתיבי ה-API, בידוד משתמשים וביצועים
// ==========================================

function createMockSupabase() {
  const db = {
    expense_categories: [],
    category_budgets: [],
    transactions: [],
    business_settings: []
  };

  function queryBuilder(table) {
    let mode = 'select';
    let workingRows = [];
    let patch = null;
    const filters = [];
    let singleMode = null;
    let rangeStart = null;
    let rangeEnd = null;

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
      range(from, to) {
        rangeStart = from;
        rangeEnd = to;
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
          const rows =
            rangeStart !== null && rangeEnd !== null
              ? matched.slice(rangeStart, rangeEnd + 1)
              : matched;
          return resolve({ data: rows.map((r) => ({ ...r })), error: null });
        }
        if (mode === 'update') {
          matched.forEach((r) => Object.assign(r, patch));
          if (singleMode === 'single') {
            return matched.length
              ? resolve({ data: { ...matched[0] }, error: null })
              : resolve({ data: null, error: { message: 'Not found' } });
          }
          return resolve({ data: matched.map((r) => ({ ...r })), error: null });
        }
        if (mode === 'delete') {
          db[table] = db[table].filter((row) => !filters.every((fn) => fn(row)));
          return resolve({ data: matched, error: null });
        }
      }
    };
    return builder;
  }

  return { db, from: (t) => queryBuilder(t) };
}

describe('Transactions & Budgets - API Integration Tests', () => {
  let server;
  let baseUrl;
  let mockDb;

  beforeEach(async () => {
    mockDb = createMockSupabase();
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

    const catRes = await fetch(`${baseUrl}/categories`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'לימודים' })
    });
    assert.equal(catRes.status, 201);
    const { category } = await catRes.json();

    const budRes = await fetch(`${baseUrl}/budgets`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ category_id: category.id, month: '2026-12', limit_amount: 500 })
    });
    assert.equal(budRes.status, 201);

    const incRes = await fetch(baseUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ type: 'income', amount: 4000, transaction_date: '2026-12-03', note: 'מלגה' })
    });
    assert.equal(incRes.status, 201);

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

    const usageRes = await fetch(`${baseUrl}/categories/${catOld.id}/usage`, { headers });
    assert.equal(usageRes.status, 200);
    assert.equal((await usageRes.json()).transaction_count, 1);

    const blockedRes = await fetch(`${baseUrl}/categories/${catOld.id}`, { method: 'DELETE', headers });
    assert.equal(blockedRes.status, 409);
    assert.equal((await blockedRes.json()).code, 'CATEGORY_IN_USE');

    const selfRes = await fetch(`${baseUrl}/categories/${catOld.id}`, {
      method: 'DELETE',
      headers,
      body: JSON.stringify({ reassign_to_category_id: catOld.id })
    });
    assert.equal(selfRes.status, 400);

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

    const emptyDelRes = await fetch(`${baseUrl}/categories/${catEmpty.id}`, { method: 'DELETE', headers });
    assert.equal(emptyDelRes.status, 200);
    assert.equal((await emptyDelRes.json()).moved_transactions, 0);
  });

  it('US 183: PUT /transactions/:id מעדכן תנועה, אוכף בידוד משתמשים ומחזיר 404 למזהה לא קיים', async () => {
    const ownerHeaders = { 'Content-Type': 'application/json', 'x-user-id': 'user-yehonatan' };
    const otherHeaders = { 'Content-Type': 'application/json', 'x-user-id': 'user-other' };

    const cat = (
      await (
        await fetch(`${baseUrl}/categories`, {
          method: 'POST',
          headers: ownerHeaders,
          body: JSON.stringify({ name: 'אוכל בחוץ' })
        })
      ).json()
    ).category;

    await fetch(`${baseUrl}/budgets`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ category_id: cat.id, month: '2026-12', limit_amount: 500 })
    });

    const created = (
      await (
        await fetch(baseUrl, {
          method: 'POST',
          headers: ownerHeaders,
          body: JSON.stringify({
            type: 'expense',
            amount: 200,
            transaction_date: '2026-12-08',
            category_id: cat.id,
            note: 'ארוחת צהריים'
          })
        })
      ).json()
    ).transaction;

    // ניסיון עריכה ע"י משתמש אחר נחסם (404)
    const unauthRes = await fetch(`${baseUrl}/${created.id}`, {
      method: 'PUT',
      headers: otherHeaders,
      body: JSON.stringify({ type: 'income', amount: 100, transaction_date: '2026-12-08' })
    });
    assert.equal(unauthRes.status, 404);

    // עדכון ל-420 ₪ (84% מהתקרה -> התראת התקרבות נוצרת)
    const updRes = await fetch(`${baseUrl}/${created.id}`, {
      method: 'PUT',
      headers: ownerHeaders,
      body: JSON.stringify({
        type: 'expense',
        amount: 420,
        transaction_date: '2026-12-08',
        category_id: cat.id,
        note: 'ארוחה משפחתית'
      })
    });
    assert.equal(updRes.status, 200);
    const updJson = await updRes.json();
    assert.equal(updJson.budget_alert.type, 'approaching_80');
    assert.equal(updJson.budget_alert.action, 'created');
    assert.equal(updJson.budget_alert.remaining_amount, 80);

    const dash = await (await fetch(`${baseUrl}?month=2026-12`, { headers: ownerHeaders })).json();
    assert.equal(dash.transactions[0].amount, 420);
    assert.equal(dash.transactions[0].note, 'ארוחה משפחתית');
    assert.equal(dash.summary.total_expenses, 420);
    assert.equal(dash.budget_alerts.length, 1);

    // מזהה שלא קיים מחזיר 404
    const missingRes = await fetch(`${baseUrl}/non-existent-id`, {
      method: 'PUT',
      headers: ownerHeaders,
      body: JSON.stringify({ type: 'income', amount: 100, transaction_date: '2026-12-08' })
    });
    assert.equal(missingRes.status, 404);
  });

  it('US 183 + PR #16: עריכת הוצאה שמקושרת לקבלה שומרת על הקישור ומונעת הפיכתה להכנסה', async () => {
    const headers = { 'Content-Type': 'application/json', 'x-user-id': 'user-yehonatan' };
    const cat = (
      await (
        await fetch(`${baseUrl}/categories`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ name: 'ציוד' })
        })
      ).json()
    ).category;

    const created = (
      await (
        await fetch(baseUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            type: 'expense',
            amount: 100,
            transaction_date: '2026-12-11',
            category_id: cat.id,
            note: 'קבלה משרדית',
            receipt_id: 'rec-99',
            receipt_name: 'invoice-99.pdf'
          })
        })
      ).json()
    ).transaction;

    // מניעת המרה להכנסה
    const blockIncome = await fetch(`${baseUrl}/${created.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        type: 'income',
        amount: 100,
        transaction_date: '2026-12-11'
      })
    });
    assert.equal(blockIncome.status, 400);

    // עריכת סכום בלי לשלוח שדות קבלה משמרת אותם
    const editRes = await fetch(`${baseUrl}/${created.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        type: 'expense',
        amount: 135,
        transaction_date: '2026-12-11',
        category_id: cat.id,
        note: 'סכום מתוקן'
      })
    });
    assert.equal(editRes.status, 200);
    const updatedTx = (await editRes.json()).transaction;
    assert.equal(updatedTx.amount, 135);
    assert.equal(updatedTx.receipt_id, 'rec-99');
    assert.equal(updatedTx.receipt_name, 'invoice-99.pdf');
  });

  it('US 215 & US 220: מניעת כפילות בהתראות 80% ועדכון התראת חריגה באותו חודש', async () => {
    const headers = { 'Content-Type': 'application/json', 'x-user-id': 'user-yehonatan' };
    const catLimit = (
      await (
        await fetch(`${baseUrl}/categories`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ name: 'קניות' })
        })
      ).json()
    ).category;
    const catNoLimit = (
      await (
        await fetch(`${baseUrl}/categories`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ name: 'כללי' })
        })
      ).json()
    ).category;

    await fetch(`${baseUrl}/budgets`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ category_id: catLimit.id, month: '2026-12', limit_amount: 1000 })
    });

    const addExp = async (category_id, amount) => {
      const res = await fetch(baseUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          type: 'expense',
          amount,
          transaction_date: '2026-12-15',
          category_id
        })
      });
      return res.json();
    };

    // 1. מתחת ל-80% -> ללא התראה
    const r1 = await addExp(catLimit.id, 500);
    assert.equal(r1.budget_alert, null);

    // 2. חציית 80% -> נוצרת התראה אחת
    const r2 = await addExp(catLimit.id, 300); // 800/1000 = 80%
    assert.equal(r2.budget_alert.type, 'approaching_80');
    assert.equal(r2.budget_alert.action, 'created');
    assert.equal(r2.budget_alert.remaining_amount, 200);

    // 3. הוספת הוצאה נוספת שעדיין ב-80%-100% -> עדכון בלבד, ללא התראה כפולה
    const r3 = await addExp(catLimit.id, 100); // 900/1000 = 90%
    assert.equal(r3.budget_alert.type, 'approaching_80');
    assert.equal(r3.budget_alert.action, 'updated');
    assert.equal(r3.budget_alert.remaining_amount, 100);

    let dash = await (await fetch(`${baseUrl}?month=2026-12`, { headers })).json();
    assert.equal(dash.budget_alerts.length, 1);

    // 4. חציית 100% -> התראת חריגה אדומה אחת (מחליפה את התראת ה-80%)
    const r4 = await addExp(catLimit.id, 250); // 1150/1000 = 115%
    assert.equal(r4.budget_alert.type, 'exceeded_100');
    assert.equal(r4.budget_alert.action, 'created');
    assert.equal(r4.budget_alert.exceeded_amount, 150);

    // 5. חריגה נוספת באותו חודש -> מעדכנת את ההתראה, ללא כפילות
    const r5 = await addExp(catLimit.id, 100); // 1250/1000 = 125%
    assert.equal(r5.budget_alert.type, 'exceeded_100');
    assert.equal(r5.budget_alert.action, 'updated');
    assert.equal(r5.budget_alert.exceeded_amount, 250);

    // 6. קטגוריה ללא תקרה אינה מפיקה התראה
    const rNoLimit = await addExp(catNoLimit.id, 5000);
    assert.equal(rNoLimit.budget_alert, null);

    dash = await (await fetch(`${baseUrl}?month=2026-12`, { headers })).json();
    assert.equal(dash.budget_alerts.length, 1);
    assert.equal(dash.budget_alerts[0].type, 'exceeded_100');
    assert.equal(dash.budget_alerts[0].exceeded_amount, 250);
  });

  it('US 204 Performance: GET /transactions טוען 5,000 תנועות כולל pagination בפחות מ-2 שניות', async () => {
    const headers = { 'x-user-id': 'user-perf' };
    const catId = randomUUID();
    mockDb.db.expense_categories.push({
      id: catId,
      user_id: 'user-perf',
      name: 'סופר',
      created_at: new Date().toISOString()
    });
    mockDb.db.category_budgets.push({
      id: randomUUID(),
      user_id: 'user-perf',
      category_id: catId,
      month: '2026-12',
      limit_amount: 40000
    });

    for (let i = 0; i < 5000; i++) {
      mockDb.db.transactions.push({
        id: `tx-${i}`,
        user_id: 'user-perf',
        type: 'expense',
        amount: 10,
        transaction_date: `2026-12-${String((i % 28) + 1).padStart(2, '0')}`,
        category_id: catId,
        income_category: null,
        note: `tx ${i}`,
        created_at: new Date().toISOString()
      });
    }

    const start = performance.now();
    const res = await fetch(`${baseUrl}?month=2026-12`, { headers });
    const dash = await res.json();
    const elapsedMs = performance.now() - start;

    assert.equal(res.status, 200);
    assert.equal(dash.transactions.length, 5000);
    assert.equal(dash.summary.total_expenses, 50000);
    assert.equal(dash.budget_alerts.length, 1);
    assert.equal(dash.budget_alerts[0].exceeded_amount, 10000);
    assert.equal(elapsedMs < 2000, true, `GET לקח ${elapsedMs.toFixed(1)}ms`);
  });
});