const express = require('express');
const { suggestCategory, normalizeMerchant } = require('../services/categorySuggestion');

const router = express.Router();

// Authentication guard (same convention as the other routers).
router.use((req, res, next) => {
  if (!req.userId) {
    return res.status(401).json({ ok: false, error: 'נדרשת התחברות למערכת' });
  }
  next();
});

async function loadCategories(req) {
  const { data, error } = await req.supabase
    .from('expense_categories')
    .select('id, name')
    .eq('user_id', req.userId);
  if (error) throw new Error(error.message);
  return data || [];
}

async function loadRules(req) {
  const { data, error } = await req.supabase
    .from('merchant_category_rules')
    .select('*')
    .eq('user_id', req.userId);
  if (error) throw new Error(error.message);
  return data || [];
}

// US 470: suggest one category for an expense, based on the merchant name and the receipt items.
// The suggestion is only a proposal - nothing is saved here (US 475).
router.post('/suggest', async (req, res) => {
  const merchant = typeof req.body?.merchant === 'string' ? req.body.merchant : '';
  const items = req.body?.items;
  if (!merchant.trim() && !(Array.isArray(items) ? items.length : String(items || '').trim())) {
    return res.status(400).json({ ok: false, error: 'יש להזין שם בית עסק או פריטים לקבלת הצעה' });
  }

  try {
    const [categories, rules] = await Promise.all([loadCategories(req), loadRules(req)]);
    const suggestion = suggestCategory({ merchant, items, categories, learnedRules: rules });
    res.json({ ok: true, suggestion, categories });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// US 485: remember the category the user chose for a merchant, so the next receipt from it gets that suggestion.
router.post('/learn', async (req, res) => {
  const merchantKey = normalizeMerchant(req.body?.merchant);
  const categoryId = typeof req.body?.category_id === 'string' ? req.body.category_id : '';
  if (!merchantKey) return res.status(400).json({ ok: false, error: 'יש להזין שם בית עסק' });
  if (!categoryId) return res.status(400).json({ ok: false, error: 'יש לבחור קטגוריה' });

  try {
    const categories = await loadCategories(req);
    if (!categories.some((c) => c.id === categoryId)) {
      return res.status(400).json({ ok: false, error: 'הקטגוריה שנבחרה לא נמצאה' });
    }

    const { data, error } = await req.supabase
      .from('merchant_category_rules')
      .upsert(
        [{ user_id: req.userId, merchant_key: merchantKey, category_id: categoryId, updated_at: new Date().toISOString() }],
        { onConflict: 'user_id,merchant_key' }
      )
      .select();
    if (error) throw new Error(error.message);
    res.status(201).json({ ok: true, rule: data && data[0] ? data[0] : null });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// The learned corrections of the user.
router.get('/rules', async (req, res) => {
  try {
    const [categories, rules] = await Promise.all([loadCategories(req), loadRules(req)]);
    const names = new Map(categories.map((c) => [c.id, c.name]));
    res.json({
      ok: true,
      rules: rules.map((r) => ({ ...r, category_name: names.get(r.category_id) || null }))
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// US 485: reset the learning (delete all learned corrections of the user).
router.delete('/rules', async (req, res) => {
  try {
    const { data, error } = await req.supabase
      .from('merchant_category_rules')
      .delete()
      .eq('user_id', req.userId)
      .select();
    if (error) throw new Error(error.message);
    res.json({ ok: true, deleted: (data || []).length });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;
