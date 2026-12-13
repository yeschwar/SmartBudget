const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const express = require('express');
const goalsRouter = require('../routes/goals');

const {
  formatDateISO,
  isValidDateString,
  validateNewGoal,
  validateEditGoal,
  validateDeposit,
  calculateGoalMetrics
} = goalsRouter.helpers;

// ==========================================
// 1. בדיקות יחידה ללוגיקה העסקית (Unit Tests)
// ==========================================

describe('Savings Goals - Unit Tests (Validation & Calculations)', () => {
  const fixedToday = new Date('2026-05-01T10:00:00Z');

  it('validateNewGoal: דוחה שם ריק, סכום לא חיובי, תאריך לא תקין ותאריך עבר/היום', () => {
    assert.equal(validateNewGoal({ name: '   ', target_amount: 1000, target_date: '2026-08-01' }, fixedToday).valid, false);
    assert.equal(validateNewGoal({ name: 'חופשה', target_amount: 0, target_date: '2026-08-01' }, fixedToday).valid, false);
    assert.equal(validateNewGoal({ name: 'חופשה', target_amount: -500, target_date: '2026-08-01' }, fixedToday).valid, false);
    assert.equal(validateNewGoal({ name: 'חופשה', target_amount: 1000, target_date: 'invalid-date' }, fixedToday).valid, false);
    assert.equal(validateNewGoal({ name: 'חופשה', target_amount: 1000, target_date: '2026-05-01' }, fixedToday).valid, false);
    assert.equal(validateNewGoal({ name: 'חופשה', target_amount: 1000, target_date: '2026-04-15' }, fixedToday).valid, false);
  });

  it('validateNewGoal: מאשר קלט תקין ומנרמל רווחים ועיגול עשרוני', () => {
    const res = validateNewGoal({ name: '  קרן חירום  ', target_amount: 5000.556, target_date: '2026-11-01' }, fixedToday);
    assert.equal(res.valid, true);
    assert.deepEqual(res.value, {
      name: 'קרן חירום',
      target_amount: 5000.56,
      target_date: '2026-11-01'
    });
  });

  it('validateDeposit: דוחה סכום שלילי/אפס או תאריך הפקדה עתידי ומאשר הפקדה תקינה', () => {
    assert.equal(validateDeposit({ amount: 0, deposit_date: '2026-05-01' }, fixedToday).valid, false);
    assert.equal(validateDeposit({ amount: -100, deposit_date: '2026-05-01' }, fixedToday).valid, false);
    assert.equal(validateDeposit({ amount: 300, deposit_date: '2026-05-10' }, fixedToday).valid, false);

    const validRes = validateDeposit({ amount: 450, deposit_date: '2026-04-28' }, fixedToday);
    assert.equal(validRes.valid, true);
    assert.deepEqual(validRes.value, { amount: 450, deposit_date: '2026-04-28' });
  });

  it('validateEditGoal: מאמת עריכת פרטי יעד קיים', () => {
    assert.equal(validateEditGoal({ name: '', target_amount: 2000, target_date: '2026-09-01' }).valid, false);
    assert.equal(validateEditGoal({ name: 'רכב', target_amount: -10, target_date: '2026-09-01' }).valid, false);
    assert.equal(validateEditGoal({ name: 'רכב', target_amount: 20000, target_date: '2026-09-01' }).valid, true);
  });

  it('calculateGoalMetrics: מחשב 0% ליעד חדש, התקדמות ביניים, חיסכון חודשי נדרש, השגת 100% ואיחור', () => {
    // 1. יעד חדש (0%)
    const fresh = calculateGoalMetrics(
      { target_amount: 6000, current_amount: 0, target_date: '2026-10-28', status: 'active' },
      fixedToday
    );
    assert.equal(fresh.progress_percent, 0);
    assert.equal(fresh.remaining_amount, 6000);
    assert.equal(fresh.is_achieved, false);
    assert.equal(fresh.is_overdue, false);
    assert.equal(fresh.months_remaining, 6);
    assert.equal(fresh.monthly_required, 1000);

    // 2. יעד שהושג (100% ומעלה)
    const achieved = calculateGoalMetrics(
      { target_amount: 3000, current_amount: 3200, target_date: '2026-08-01', status: 'active' },
      fixedToday
    );
    assert.equal(achieved.is_achieved, true);
    assert.equal(achieved.remaining_amount, 0);
    assert.equal(achieved.monthly_required, 0);

    // 3. יעד שחלף תאריך היעד שלו (Overdue)
    const overdue = calculateGoalMetrics(
      { target_amount: 4000, current_amount: 1000, target_date: '2026-04-01', status: 'active' },
      fixedToday
    );
    assert.equal(overdue.is_overdue, true);
    assert.equal(overdue.is_achieved, false);
  });

  it('isValidDateString & formatDateISO: בדיקת תקינות תאריכים', () => {
    assert.equal(formatDateISO(fixedToday), '2026-05-01');
    assert.equal(isValidDateString('2026-02-30'), false);
    assert.equal(isValidDateString('2026-07-15'), true);
  });
});

// ==========================================
// 2. בדיקות אינטגרציה ואבטחה לנתיבי ה-API
// ==========================================

function createMockSupabase() {
  const db = {
    savings_goals: [],
    goal_deposits: []
  };

  function createQueryBuilder(table) {
    let mode = 'select';
    let patchData = null;
    let workingRows = [];
    const filters = [];
    let isSingle = false;

    const builder = {
      select() {
        if (mode !== 'insert' && mode !== 'update') {
          mode = 'select';
        }
        return builder;
      },
      insert(rows) {
        mode = 'insert';
        workingRows = rows.map((r) => ({
          id: randomUUID(),
          created_at: new Date().toISOString(),
          ...r
        }));
        db[table].push(...workingRows);
        return builder;
      },
      update(patch) {
        mode = 'update';
        patchData = patch;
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
      order() {
        return builder;
      },
      single() {
        isSingle = true;
        return builder;
      },
      then(resolve, reject) {
        try {
          if (mode === 'insert') {
            return resolve({
              data: isSingle ? { ...workingRows[0] } : workingRows.map((r) => ({ ...r })),
              error: null
            });
          }

          const matched = db[table].filter((row) => filters.every((fn) => fn(row)));

          if (mode === 'select') {
            if (isSingle) {
              if (matched.length === 0) return resolve({ data: null, error: { message: 'Row not found' } });
              return resolve({ data: { ...matched[0] }, error: null });
            }
            return resolve({ data: matched.map((r) => ({ ...r })), error: null });
          }

          if (mode === 'update') {
            if (isSingle && matched.length === 0) {
              return resolve({ data: null, error: { message: 'Row not found' } });
            }
            for (const row of matched) {
              Object.assign(row, patchData);
            }
            return resolve({
              data: isSingle ? { ...matched[0] } : matched.map((r) => ({ ...r })),
              error: null
            });
          }

          if (mode === 'delete') {
            db[table] = db[table].filter((row) => !filters.every((fn) => fn(row)));
            return resolve({ error: null });
          }

          return resolve({ data: null, error: null });
        } catch (err) {
          return reject ? reject(err) : resolve({ data: null, error: { message: err.message } });
        }
      }
    };

    return builder;
  }

  return {
    from(table) {
      return createQueryBuilder(table);
    }
  };
}

describe('Savings Goals - API Integration & User Isolation Tests', () => {
  let server;
  let baseUrl;

  beforeEach(async () => {
    const mockSupabase = createMockSupabase();
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.supabase = mockSupabase;
      req.userId = req.headers['x-user-id'] || null;
      next();
    });
    app.use('/api/goals', goalsRouter);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}/api/goals`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('מחזור חיים מלא: יצירת יעד, הפקדה, מחיקת הפקדה, עריכה, סגירה לארכיון ושחזור', async () => {
    const userHeaders = { 'Content-Type': 'application/json', 'x-user-id': 'user-oz' };

    // 1. יצירת יעד חיסכון חדש
    const createRes = await fetch(baseUrl, {
      method: 'POST',
      headers: userHeaders,
      body: JSON.stringify({ name: 'טיול ליפן', target_amount: 10000, target_date: '2027-06-01' })
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.goal.progress_percent, 0);
    const goalId = created.goal.id;

    // 2. הפקדה ליעד
    const depRes = await fetch(`${baseUrl}/${goalId}/deposits`, {
      method: 'POST',
      headers: userHeaders,
      body: JSON.stringify({ amount: 2500, deposit_date: '2026-05-10' })
    });
    assert.equal(depRes.status, 201);
    const depJson = await depRes.json();
    assert.equal(depJson.goal.current_amount, 2500);
    assert.equal(depJson.goal.progress_percent, 25);
    const depositId = depJson.deposit.id;

    // 3. מחיקת הפקדה שגויה
    const delDepRes = await fetch(`${baseUrl}/${goalId}/deposits/${depositId}`, {
      method: 'DELETE',
      headers: userHeaders
    });
    assert.equal(delDepRes.status, 200);
    const afterDel = await delDepRes.json();
    assert.equal(afterDel.goal.current_amount, 0);

    // 4. עריכת פרטי היעד
    const editRes = await fetch(`${baseUrl}/${goalId}`, {
      method: 'PUT',
      headers: userHeaders,
      body: JSON.stringify({ name: 'טיול משפחתי', target_amount: 8000, target_date: '2027-07-01' })
    });
    assert.equal(editRes.status, 200);
    const edited = await editRes.json();
    assert.equal(edited.goal.name, 'טיול משפחתי');
    assert.equal(edited.goal.target_amount, 8000);

    // 5. סגירת יעד לארכיון ואימות שאינו נספר ביעדים הפעילים
    const closeRes = await fetch(`${baseUrl}/${goalId}/close`, {
      method: 'PATCH',
      headers: userHeaders
    });
    assert.equal(closeRes.status, 200);

    const listAfterClose = await (await fetch(baseUrl, { headers: userHeaders })).json();
    assert.equal(listAfterClose.summary.active_count, 0);
    assert.equal(listAfterClose.summary.archived_count, 1);

    // 6. חסימת הפקדה ליעד סגור בארכיון
    const blockedDep = await fetch(`${baseUrl}/${goalId}/deposits`, {
      method: 'POST',
      headers: userHeaders,
      body: JSON.stringify({ amount: 500, deposit_date: '2026-05-10' })
    });
    assert.equal(blockedDep.status, 400);

    // 7. שחזור יעד מהארכיון
    const reopenRes = await fetch(`${baseUrl}/${goalId}/reopen`, {
      method: 'PATCH',
      headers: userHeaders
    });
    assert.equal(reopenRes.status, 200);
  });

  it('אבטחה ובידוד נתונים: דחיית משתמש לא מחובר (401) וחסימת גישה ליעד של משתמש אחר (404)', async () => {
    // 1. בקשה ללא x-user-id
    const unauthRes = await fetch(baseUrl);
    assert.equal(unauthRes.status, 401);

    // 2. משתמש א' יוצר יעד
    const createRes = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-user-id': 'user-a' },
      body: JSON.stringify({ name: 'חיסכון אישי', target_amount: 4000, target_date: '2027-05-01' })
    });
    const { goal } = await createRes.json();

    // 3. משתמש ב' מנסה להפקיד או לסגור את היעד של משתמש א' -> נחסם (404)
    const crossDeposit = await fetch(`${baseUrl}/${goal.id}/deposits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-user-id': 'user-b' },
      body: JSON.stringify({ amount: 500, deposit_date: '2026-05-10' })
    });
    assert.equal(crossDeposit.status, 404);

    const crossClose = await fetch(`${baseUrl}/${goal.id}/close`, {
      method: 'PATCH',
      headers: { 'x-user-id': 'user-b' }
    });
    assert.equal(crossClose.status, 404);
  });
});