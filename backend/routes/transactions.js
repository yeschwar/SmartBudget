const express = require('express');
const { DEFAULT_VAT_RATE, parseBool, validateVatFields } = require('../services/vat');
const router = express.Router();

const DEFAULT_CATEGORIES = ['מזון וסופר', 'תחבורה ודלק', 'חשבונות ובית', 'בילויים ופנאי', 'אחר'];
const INCOME_CATEGORIES = ['משכורת', 'מלגה', 'פרילנס / עבודה נוספת', 'מתנה / מענק', 'החזר כספי', 'אחר'];
const VAT_INPUT_KEYS = ['vat_enabled', 'vat_rate', 'net_amount', 'vat_amount', 'customer_name', 'is_recognized'];
const DB_PAGE_SIZE = 1000;

// ==========================================
// פונקציות עזר וולידציה (מיוצאות גם לטובת בדיקות Unit)
// ==========================================

function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function formatIls(value) {
  return `₪${roundMoney(value).toLocaleString('he-IL', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  })}`;
}

function isValidDateString(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function isValidMonthString(monthStr) {
  if (typeof monthStr !== 'string' || !/^\d{4}-\d{2}$/.test(monthStr)) return false;
  const m = Number(monthStr.split('-')[1]);
  return m >= 1 && m <= 12;
}

function getMonthDateRange(month) {
  const startDate = `${month}-01`;
  const [y, m] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const endDate = `${month}-${String(lastDay).padStart(2, '0')}`;
  return { startDate, endDate };
}

function validateCategoryName(name) {
  const clean = typeof name === 'string' ? name.trim() : '';
  if (!clean) return { valid: false, error: 'יש להזין שם קטגוריה' };
  if (clean.length > 40) return { valid: false, error: 'שם הקטגוריה ארוך מדי (עד 40 תווים)' };
  return { valid: true, value: clean };
}

function validateBudgetInput({ category_id, month, limit_amount }) {
  if (!category_id || typeof category_id !== 'string') {
    return { valid: false, error: 'יש לבחור קטגוריה תקינה' };
  }
  if (!isValidMonthString(month)) {
    return { valid: false, error: 'חודש לא תקין (נדרש פורמט YYYY-MM)' };
  }
  const num = Number(limit_amount);
  if (!Number.isFinite(num) || num <= 0) {
    return { valid: false, error: 'תקרת התקציב חייבת להיות מספר חיובי גדול מ-0' };
  }
  return {
    valid: true,
    value: { category_id, month, limit_amount: roundMoney(num) }
  };
}

function validateTransactionInput(input = {}, options = {}) {
  const {
    type,
    amount,
    transaction_date,
    category_id,
    income_category,
    note,
    receipt_id,
    receipt_name
  } = input;

  if (type !== 'income' && type !== 'expense') {
    return { valid: false, error: 'סוג תנועה חייב להיות הכנסה או הוצאה' };
  }
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) {
    return { valid: false, error: 'הסכום חייב להיות מספר חיובי גדול מ-0' };
  }
  if (!isValidDateString(transaction_date)) {
    return { valid: false, error: 'יש להזין תאריך תקין' };
  }

  let resolvedCategoryId = null;
  let resolvedIncomeCategory = null;

  if (type === 'expense') {
    if (!category_id || typeof category_id !== 'string') {
      return { valid: false, error: 'יש לבחור קטגוריה עבור הוצאה' };
    }
    resolvedCategoryId = category_id;
  } else {
    const cleanIncomeCat = typeof income_category === 'string' ? income_category.trim() : '';
    if (cleanIncomeCat && !INCOME_CATEGORIES.includes(cleanIncomeCat)) {
      return { valid: false, error: 'קטגוריית הכנסה לא תקינה' };
    }
    resolvedIncomeCategory = cleanIncomeCat || null;
  }

  const cleanNote = typeof note === 'string' ? note.trim().slice(0, 250) : '';
  const roundedAmount = roundMoney(num);

  // VAT validation (US 268 / 258 / 263)
  const vat = validateVatFields(input, {
    type,
    amount: roundedAmount,
    defaultVatRate: options.defaultVatRate
  });

  if (!vat.valid) return vat;

  const value = {
    type,
    amount: roundedAmount,
    transaction_date,
    category_id: resolvedCategoryId,
    income_category: resolvedIncomeCategory,
    note: cleanNote,
    ...(vat.value || {})
  };

  // US 480: Link an expense to the receipt it was created from.
  if (receipt_id !== undefined && receipt_id !== null && receipt_id !== '') {
    const cleanReceiptId =
      typeof receipt_id === 'string' || typeof receipt_id === 'number'
        ? String(receipt_id).trim()
        : '';

    if (type !== 'expense') {
      return { valid: false, error: 'ניתן לקשר קבלה רק להוצאה' };
    }

    if (!cleanReceiptId || cleanReceiptId.length > 100) {
      return { valid: false, error: 'מזהה הקבלה אינו תקין' };
    }

    value.receipt_id = cleanReceiptId;

    const cleanReceiptName =
      typeof receipt_name === 'string' ? receipt_name.trim().slice(0, 200) : '';

    if (cleanReceiptName) {
      value.receipt_name = cleanReceiptName;
    }
  }

  return { valid: true, value };
}

// US 215 & US 220: הפקת התראה אחת בלבד (ללא כפילויות) עבור קטגוריה עם תקרה
function buildBudgetAlert({ category_id, category_name, month, spent_amount, limit_amount }) {
  if (limit_amount === null || limit_amount === undefined || limit_amount <= 0) {
    return null;
  }

  const spent = roundMoney(spent_amount);
  const limit = roundMoney(limit_amount);
  const remaining_amount = roundMoney(limit - spent);
  const utilization_percent = Math.round((spent / limit) * 1000) / 10;
  const is_exceeded = spent > limit;
  const is_approaching = !is_exceeded && utilization_percent >= 80;

  if (!is_exceeded && !is_approaching) {
    return null;
  }

  const exceeded_amount = is_exceeded ? roundMoney(spent - limit) : 0;
  const type = is_exceeded ? 'exceeded_100' : 'approaching_80';
  const level = is_exceeded ? 'exceeded' : 'warning';
  const dedup_key = month ? `${month}:${category_id}:${type}` : `${category_id}:${type}`;

  const message = is_exceeded
    ? `חריגה מתקרת התקציב ב-${category_name}: נוצלו ${utilization_percent}% (חריגה של ${formatIls(exceeded_amount)}).`
    : `התקרבות לתקרת התקציב ב-${category_name}: נוצלו ${utilization_percent}% (נותרו ${formatIls(Math.max(remaining_amount, 0))}).`;

  return {
    id: dedup_key,
    dedup_key,
    type,
    level,
    category_id,
    category_name,
    month: month || null,
    spent_amount: spent,
    limit_amount: limit,
    remaining_amount,
    exceeded_amount,
    utilization_percent,
    message
  };
}

function calculateMonthlyMetrics(transactions, categories, budgets, month = null) {
  let total_income = 0;
  let total_expenses = 0;
  const spentByCategory = new Map();

  for (const tx of transactions) {
    const amt = Number(tx.amount) || 0;
    if (tx.type === 'income') {
      total_income += amt;
    } else if (tx.type === 'expense') {
      total_expenses += amt;
      if (tx.category_id) {
        spentByCategory.set(tx.category_id, (spentByCategory.get(tx.category_id) || 0) + amt);
      }
    }
  }

  const budgetMap = new Map();
  for (const b of budgets) {
    budgetMap.set(b.category_id, Number(b.limit_amount) || 0);
  }

  const budget_alerts = [];

  const category_summary = categories.map((cat) => {
    const spent = roundMoney(spentByCategory.get(cat.id) || 0);
    const limit = budgetMap.has(cat.id) ? budgetMap.get(cat.id) : null;
    const remaining = limit !== null ? roundMoney(limit - spent) : null;
    const utilization_percent = limit && limit > 0 ? Math.round((spent / limit) * 1000) / 10 : null;
    const is_exceeded = limit !== null && spent > limit;
    const is_approaching = !is_exceeded && utilization_percent !== null && utilization_percent >= 80;
    const exceeded_amount = is_exceeded ? roundMoney(spent - limit) : 0;
    const alert_level =
      limit === null ? 'none' : is_exceeded ? 'exceeded' : is_approaching ? 'warning' : 'normal';

    const alert = buildBudgetAlert({
      category_id: cat.id,
      category_name: cat.name,
      month,
      spent_amount: spent,
      limit_amount: limit
    });
    if (alert) budget_alerts.push(alert);

    return {
      category_id: cat.id,
      category_name: cat.name,
      spent_amount: spent,
      limit_amount: limit,
      remaining_amount: remaining,
      exceeded_amount,
      utilization_percent,
      is_exceeded,
      is_approaching,
      alert_level
    };
  });

  // חריגות אדומיות מופיעות לפני התראות התקרבות כתומות
  budget_alerts.sort((a, b) => {
    if (a.type === b.type) return b.utilization_percent - a.utilization_percent;
    return a.type === 'exceeded_100' ? -1 : 1;
  });

  return {
    total_income: roundMoney(total_income),
    total_expenses: roundMoney(total_expenses),
    balance: roundMoney(total_income - total_expenses),
    category_summary,
    budget_alerts
  };
}

// שליפה מדורגת תומכת ב-5,000+ תנועות (עוקפת מגבלת 1,000 שורות של Supabase/PostgREST)
async function fetchAllMonthTransactions(supabase, userId, startDate, endDate, categoryId = null) {
  const buildQuery = () => {
    let q = supabase
      .from('transactions')
      .select('*')
      .eq('user_id', userId)
      .gte('transaction_date', startDate)
      .lte('transaction_date', endDate);
    if (categoryId) q = q.eq('category_id', categoryId);
    return q.order('transaction_date', { ascending: false });
  };

  const probe = buildQuery();
  if (typeof probe.range !== 'function') {
    return probe;
  }

  const allRows = [];
  let from = 0;

  while (true) {
    const res = await buildQuery().range(from, from + DB_PAGE_SIZE - 1);
    if (res.error) return res;
    const batch = res.data || [];
    allRows.push(...batch);
    if (batch.length < DB_PAGE_SIZE) break;
    from += DB_PAGE_SIZE;
  }

  return { data: allRows, error: null };
}

async function resolveDefaultVatRate(supabase, userId, body) {
  let defaultVatRate = DEFAULT_VAT_RATE;
  const hasRate = body.vat_rate !== undefined && body.vat_rate !== null && body.vat_rate !== '';
  if (parseBool(body.vat_enabled, false) && !hasRate) {
    const settings = await supabase
      .from('business_settings')
      .select('default_vat_rate')
      .eq('user_id', userId)
      .maybeSingle();
    if (settings.data) defaultVatRate = Number(settings.data.default_vat_rate);
  }
  return defaultVatRate;
}

// מחשב את ההתראה העדכנית לקטגוריה בודדת אחרי הוספה/עריכה, כולל האם זו יצירה ראשונה או עדכון ללא כפילות
async function computeCategoryBudgetAlert(supabase, userId, categoryId, month, newTxAmount, oldContribution = 0) {
  if (!categoryId || !month) return null;

  const budgetRes = await supabase
    .from('category_budgets')
    .select('*')
    .eq('user_id', userId)
    .eq('category_id', categoryId)
    .eq('month', month)
    .maybeSingle();

  if (budgetRes.error || !budgetRes.data) return null;

  const limitAmount = Number(budgetRes.data.limit_amount) || 0;
  if (limitAmount <= 0) return null;

  const { startDate, endDate } = getMonthDateRange(month);
  const [catRes, txRes] = await Promise.all([
    supabase
      .from('expense_categories')
      .select('id, name')
      .eq('id', categoryId)
      .eq('user_id', userId)
      .maybeSingle(),
    fetchAllMonthTransactions(supabase, userId, startDate, endDate, categoryId)
  ]);

  if (catRes.error || !catRes.data || txRes.error) return null;

  let spentAfter = 0;
  for (const tx of txRes.data || []) {
    if (tx.type === 'expense') spentAfter += Number(tx.amount) || 0;
  }
  spentAfter = roundMoney(spentAfter);
  const spentBefore = roundMoney(Math.max(0, spentAfter - (Number(newTxAmount) || 0) + (Number(oldContribution) || 0)));

  const alertAfter = buildBudgetAlert({
    category_id: categoryId,
    category_name: catRes.data.name,
    month,
    spent_amount: spentAfter,
    limit_amount: limitAmount
  });

  if (!alertAfter) return null;

  const alertBefore = buildBudgetAlert({
    category_id: categoryId,
    category_name: catRes.data.name,
    month,
    spent_amount: spentBefore,
    limit_amount: limitAmount
  });

  const action = alertBefore && alertBefore.type === alertAfter.type ? 'updated' : 'created';
  return { ...alertAfter, action };
}

// Middleware: אימות משתמש מחובר
router.use((req, res, next) => {
  if (!req.userId) {
    return res.status(401).json({ ok: false, error: 'נדרשת התחברות למערכת' });
  }
  next();
});

// ==========================================
// US-3: ניהול קטגוריות הוצאה
// ==========================================

router.get('/categories', async (req, res) => {
  let { data, error } = await req.supabase
    .from('expense_categories')
    .select('*')
    .eq('user_id', req.userId)
    .order('created_at', { ascending: true });

  if (error) return res.status(500).json({ ok: false, error: error.message });

  if (!data || data.length === 0) {
    const rows = DEFAULT_CATEGORIES.map((name) => ({ user_id: req.userId, name }));
    const inserted = await req.supabase.from('expense_categories').insert(rows).select();
    if (!inserted.error && inserted.data) {
      data = inserted.data;
    }
  }

  res.json({ ok: true, categories: data });
});

router.post('/categories', async (req, res) => {
  const check = validateCategoryName(req.body?.name);
  if (!check.valid) return res.status(400).json({ ok: false, error: check.error });

  const existing = await req.supabase
    .from('expense_categories')
    .select('id')
    .eq('user_id', req.userId)
    .eq('name', check.value)
    .maybeSingle();

  if (existing.data) {
    return res.status(409).json({ ok: false, error: 'קטגוריה בשם זה כבר קיימת' });
  }

  const { data, error } = await req.supabase
    .from('expense_categories')
    .insert([{ user_id: req.userId, name: check.value }])
    .select()
    .single();

  if (error) return res.status(500).json({ ok: false, error: error.message });
  res.status(201).json({ ok: true, category: data });
});

router.get('/categories/:id/usage', async (req, res) => {
  const categoryId = req.params.id;

  const catCheck = await req.supabase
    .from('expense_categories')
    .select('id, name')
    .eq('id', categoryId)
    .eq('user_id', req.userId)
    .maybeSingle();

  if (catCheck.error) return res.status(500).json({ ok: false, error: catCheck.error.message });
  if (!catCheck.data) {
    return res.status(404).json({ ok: false, error: 'הקטגוריה לא נמצאה' });
  }

  const linkedRes = await req.supabase
    .from('transactions')
    .select('id')
    .eq('user_id', req.userId)
    .eq('category_id', categoryId);

  if (linkedRes.error) return res.status(500).json({ ok: false, error: linkedRes.error.message });

  res.json({
    ok: true,
    category: catCheck.data,
    transaction_count: (linkedRes.data || []).length
  });
});

router.delete('/categories/:id', async (req, res) => {
  const categoryId = req.params.id;
  const reassignToId = req.body?.reassign_to_category_id || req.query?.reassign_to || null;

  const existingCat = await req.supabase
    .from('expense_categories')
    .select('id, name')
    .eq('id', categoryId)
    .eq('user_id', req.userId)
    .maybeSingle();

  if (existingCat.error) return res.status(500).json({ ok: false, error: existingCat.error.message });
  if (!existingCat.data) {
    return res.status(404).json({ ok: false, error: 'הקטגוריה לא נמצאה' });
  }

  const linkedRes = await req.supabase
    .from('transactions')
    .select('id')
    .eq('user_id', req.userId)
    .eq('category_id', categoryId);

  if (linkedRes.error) return res.status(500).json({ ok: false, error: linkedRes.error.message });

  const linkedCount = (linkedRes.data || []).length;

  if (linkedCount > 0) {
    if (!reassignToId || typeof reassignToId !== 'string') {
      return res.status(409).json({
        ok: false,
        code: 'CATEGORY_IN_USE',
        transaction_count: linkedCount,
        error: `לקטגוריה "${existingCat.data.name}" משויכות ${linkedCount} תנועות. יש לבחור קטגוריה אחרת להעברתן לפני המחיקה.`
      });
    }

    if (String(reassignToId) === String(categoryId)) {
      return res.status(400).json({
        ok: false,
        error: 'לא ניתן להעביר תנועות לאותה קטגוריה שנמחקת'
      });
    }

    const targetCat = await req.supabase
      .from('expense_categories')
      .select('id, name')
      .eq('id', reassignToId)
      .eq('user_id', req.userId)
      .maybeSingle();

    if (targetCat.error) return res.status(500).json({ ok: false, error: targetCat.error.message });
    if (!targetCat.data) {
      return res.status(400).json({ ok: false, error: 'קטגוריית היעד לא נמצאה' });
    }

    const moveRes = await req.supabase
      .from('transactions')
      .update({ category_id: reassignToId })
      .eq('user_id', req.userId)
      .eq('category_id', categoryId)
      .select();

    if (moveRes.error) return res.status(500).json({ ok: false, error: moveRes.error.message });
  }

  const { data, error } = await req.supabase
    .from('expense_categories')
    .delete()
    .eq('id', categoryId)
    .eq('user_id', req.userId)
    .select();

  if (error) return res.status(500).json({ ok: false, error: error.message });
  if (!data || data.length === 0) {
    return res.status(404).json({ ok: false, error: 'הקטגוריה לא נמצאה' });
  }

  res.json({ ok: true, moved_transactions: linkedCount });
});

// ==========================================
// US-4: הגדרת תקרת תקציב חודשית לקטגוריה
// ==========================================

router.post('/budgets', async (req, res) => {
  const check = validateBudgetInput(req.body || {});
  if (!check.valid) return res.status(400).json({ ok: false, error: check.error });

  const { category_id, month, limit_amount } = check.value;

  const existing = await req.supabase
    .from('category_budgets')
    .select('*')
    .eq('user_id', req.userId)
    .eq('category_id', category_id)
    .eq('month', month)
    .maybeSingle();

  if (existing.data) {
    const { data, error } = await req.supabase
      .from('category_budgets')
      .update({ limit_amount })
      .eq('id', existing.data.id)
      .eq('user_id', req.userId)
      .select()
      .single();

    if (error) return res.status(500).json({ ok: false, error: error.message });
    return res.json({ ok: true, budget: data });
  }

  const { data, error } = await req.supabase
    .from('category_budgets')
    .insert([{ user_id: req.userId, category_id, month, limit_amount }])
    .select()
    .single();

  if (error) return res.status(500).json({ ok: false, error: error.message });
  res.status(201).json({ ok: true, budget: data });
});

// ==========================================
// US-1, US-2, US-183, US-204, US-215, US-220: תנועות, עריכה, מחיקה, סיכום והתראות
// ==========================================

router.get('/', async (req, res) => {
  const defaultMonth = new Date().toISOString().slice(0, 7);
  const month = req.query.month || defaultMonth;
  if (!isValidMonthString(month)) {
    return res.status(400).json({ ok: false, error: 'פרמטר חודש לא תקין' });
  }

  const { startDate, endDate } = getMonthDateRange(month);

  const [txRes, catRes, budRes] = await Promise.all([
    fetchAllMonthTransactions(req.supabase, req.userId, startDate, endDate),
    req.supabase
      .from('expense_categories')
      .select('*')
      .eq('user_id', req.userId)
      .order('created_at', { ascending: true }),
    req.supabase
      .from('category_budgets')
      .select('*')
      .eq('user_id', req.userId)
      .eq('month', month)
  ]);

  if (txRes.error) return res.status(500).json({ ok: false, error: txRes.error.message });
  if (catRes.error) return res.status(500).json({ ok: false, error: catRes.error.message });
  if (budRes.error) return res.status(500).json({ ok: false, error: budRes.error.message });

  let categories = catRes.data || [];
  if (categories.length === 0) {
    const rows = DEFAULT_CATEGORIES.map((name) => ({ user_id: req.userId, name }));
    const seeded = await req.supabase.from('expense_categories').insert(rows).select();
    if (!seeded.error && seeded.data) categories = seeded.data;
  }

  const catNameById = new Map(categories.map((c) => [c.id, c.name]));
  const enrichedTransactions = (txRes.data || []).map((tx) => ({
    ...tx,
    category_name:
      tx.type === 'income'
        ? tx.income_category || 'הכנסה כללית'
        : tx.category_id
          ? catNameById.get(tx.category_id) || 'ללא קטגוריה'
          : 'ללא קטגוריה'
  }));

  const metrics = calculateMonthlyMetrics(enrichedTransactions, categories, budRes.data || [], month);

  res.json({
    ok: true,
    month,
    transactions: enrichedTransactions,
    categories,
    income_categories: INCOME_CATEGORIES,
    summary: {
      total_income: metrics.total_income,
      total_expenses: metrics.total_expenses,
      balance: metrics.balance
    },
    category_summary: metrics.category_summary,
    budget_alerts: metrics.budget_alerts
  });
});

router.post('/', async (req, res) => {
  const body = req.body || {};
  const defaultVatRate = await resolveDefaultVatRate(req.supabase, req.userId, body);
  const check = validateTransactionInput(body, { defaultVatRate });
  if (!check.valid) return res.status(400).json({ ok: false, error: check.error });

  // US 480: one receipt creates one expense (the double click / resend protection)
  if (check.value.receipt_id) {
    const { data: existing, error: existingErr } = await req.supabase
      .from('transactions')
      .select('id')
      .eq('user_id', req.userId)
      .eq('receipt_id', check.value.receipt_id)
      .maybeSingle();
    if (existingErr) return res.status(500).json({ ok: false, error: existingErr.message });
    if (existing) {
      return res.status(409).json({ ok: false, error: 'כבר נוצרה הוצאה מהקבלה הזו' });
    }
  }

  const { data, error } = await req.supabase
    .from('transactions')
    .insert([{ user_id: req.userId, ...check.value }])
    .select()
    .single();

  if (error) return res.status(500).json({ ok: false, error: error.message });

  const budget_alert =
    data.type === 'expense'
      ? await computeCategoryBudgetAlert(
          req.supabase,
          req.userId,
          data.category_id,
          data.transaction_date.slice(0, 7),
          data.amount,
          0
        )
      : null;

  res.status(201).json({ ok: true, transaction: data, budget_alert });
});

router.put('/:id', async (req, res) => {
  const txId = req.params.id;
  const body = req.body || {};

  const existing = await req.supabase
    .from('transactions')
    .select('*')
    .eq('id', txId)
    .eq('user_id', req.userId)
    .maybeSingle();

  if (existing.error) return res.status(500).json({ ok: false, error: existing.error.message });
  if (!existing.data) {
    return res.status(404).json({ ok: false, error: 'התנועה לא נמצאה' });
  }

  // מניעת הפיכת הוצאה המקושרת לקבלה להכנסה
  if (existing.data.receipt_id && body.type === 'income') {
    return res.status(400).json({ ok: false, error: 'לא ניתן לשנות הוצאה שמקושרת לקבלה להכנסה' });
  }

  // שימור מע"מ קיים במקרה שקריאת API חלקית לא שלחה אף שדה מע"מ
  const hasAnyVatField = VAT_INPUT_KEYS.some((k) =>
    Object.prototype.hasOwnProperty.call(body, k)
  );
  const inputForValidation =
    !hasAnyVatField &&
    existing.data.vat_rate !== null &&
    existing.data.vat_rate !== undefined &&
    existing.data.type === body.type
      ? {
          ...body,
          vat_enabled: true,
          vat_rate: Number(existing.data.vat_rate),
          ...(existing.data.customer_name !== null && existing.data.customer_name !== undefined
            ? { customer_name: existing.data.customer_name }
            : {}),
          ...(existing.data.is_recognized !== null && existing.data.is_recognized !== undefined
            ? { is_recognized: existing.data.is_recognized }
            : {})
        }
      : body;

  const defaultVatRate = await resolveDefaultVatRate(req.supabase, req.userId, inputForValidation);
  const check = validateTransactionInput(inputForValidation, { defaultVatRate });
  if (!check.valid) return res.status(400).json({ ok: false, error: check.error });

  if (check.value.type === 'expense') {
    const catCheck = await req.supabase
      .from('expense_categories')
      .select('id')
      .eq('id', check.value.category_id)
      .eq('user_id', req.userId)
      .maybeSingle();

    if (catCheck.error) return res.status(500).json({ ok: false, error: catCheck.error.message });
    if (!catCheck.data) {
      return res.status(400).json({ ok: false, error: 'הקטגוריה שנבחרה לא נמצאה' });
    }
  }

  // שמירה על ייחודיות receipt_id אם הוא עודכן ידנית
  if (check.value.receipt_id && check.value.receipt_id !== existing.data.receipt_id) {
    const dupRes = await req.supabase
      .from('transactions')
      .select('id')
      .eq('user_id', req.userId)
      .eq('receipt_id', check.value.receipt_id)
      .maybeSingle();
    if (dupRes.error) return res.status(500).json({ ok: false, error: dupRes.error.message });
    if (dupRes.data && String(dupRes.data.id) !== String(txId)) {
      return res.status(409).json({ ok: false, error: 'כבר נוצרה הוצאה מהקבלה הזו' });
    }
  }

  const { data, error } = await req.supabase
    .from('transactions')
    .update(check.value)
    .eq('id', txId)
    .eq('user_id', req.userId)
    .select()
    .single();

  if (error) return res.status(500).json({ ok: false, error: error.message });

  const newMonth = data.transaction_date.slice(0, 7);
  const oldMonth = existing.data.transaction_date ? String(existing.data.transaction_date).slice(0, 7) : null;
  const oldContribution =
    existing.data.type === 'expense' &&
    String(existing.data.category_id) === String(data.category_id) &&
    oldMonth === newMonth
      ? Number(existing.data.amount) || 0
      : 0;

  const budget_alert =
    data.type === 'expense'
      ? await computeCategoryBudgetAlert(
          req.supabase,
          req.userId,
          data.category_id,
          newMonth,
          data.amount,
          oldContribution
        )
      : null;

  res.json({ ok: true, transaction: data, budget_alert });
});

router.delete('/:id', async (req, res) => {
  const { data, error } = await req.supabase
    .from('transactions')
    .delete()
    .eq('id', req.params.id)
    .eq('user_id', req.userId)
    .select();

  if (error) return res.status(500).json({ ok: false, error: error.message });
  if (!data || data.length === 0) {
    return res.status(404).json({ ok: false, error: 'התנועה לא נמצאה' });
  }
  res.json({ ok: true });
});

router.helpers = {
  isValidDateString,
  isValidMonthString,
  validateCategoryName,
  validateBudgetInput,
  validateTransactionInput,
  buildBudgetAlert,
  calculateMonthlyMetrics
};

module.exports = router;