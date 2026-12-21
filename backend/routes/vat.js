const express = require('express');
const { DEFAULT_VAT_RATE, round2, isValidVatRate, summarizeVatReport } = require('../services/vat');

const router = express.Router();

function isValidMonthString(monthStr) {
  if (typeof monthStr !== 'string' || !/^\d{4}-\d{2}$/.test(monthStr)) return false;
  const m = Number(monthStr.split('-')[1]);
  return m >= 1 && m <= 12;
}

function monthRange(month) {
  const [y, m] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { startDate: `${month}-01`, endDate: `${month}-${String(lastDay).padStart(2, '0')}` };
}

// Authentication guard (same convention as the other routers).
router.use((req, res, next) => {
  if (!req.userId) {
    return res.status(401).json({ ok: false, error: 'נדרשת התחברות למערכת' });
  }
  next();
});

// US 268: the default VAT rate lives in the business settings and pre-fills every new transaction.
router.get('/settings', async (req, res) => {
  const { data, error } = await req.supabase
    .from('business_settings')
    .select('*')
    .eq('user_id', req.userId)
    .maybeSingle();

  if (error) {
    // Settings table not created yet: fall back to the standard rate instead of breaking the screen.
    return res.json({ ok: true, settings: { default_vat_rate: DEFAULT_VAT_RATE }, persisted: false });
  }
  const rate = data ? Number(data.default_vat_rate) : DEFAULT_VAT_RATE;
  res.json({ ok: true, settings: { default_vat_rate: rate }, persisted: Boolean(data) });
});

router.put('/settings', async (req, res) => {
  const raw = req.body?.default_vat_rate;
  if (!isValidVatRate(raw)) {
    return res.status(400).json({ ok: false, error: 'שיעור המע"מ חייב להיות בין 0 ל-100' });
  }
  const rate = round2(raw);

  const { data, error } = await req.supabase
    .from('business_settings')
    .upsert([{ user_id: req.userId, default_vat_rate: rate, updated_at: new Date().toISOString() }], {
      onConflict: 'user_id'
    })
    .select()
    .single();

  if (error) return res.status(500).json({ ok: false, error: error.message });
  res.json({ ok: true, settings: { default_vat_rate: Number(data.default_vat_rate) } });
});

// VAT report of one month: output VAT (income), input VAT (recognized expenses) and the balance to pay.
router.get('/report', async (req, res) => {
  const month = req.query.month || new Date().toISOString().slice(0, 7);
  if (!isValidMonthString(month)) {
    return res.status(400).json({ ok: false, error: 'פרמטר חודש לא תקין' });
  }
  const { startDate, endDate } = monthRange(month);

  const { data, error } = await req.supabase
    .from('transactions')
    .select('*')
    .eq('user_id', req.userId)
    .gte('transaction_date', startDate)
    .lte('transaction_date', endDate);

  if (error) return res.status(500).json({ ok: false, error: error.message });
  res.json({ ok: true, month, report: summarizeVatReport(data || []) });
});

module.exports = router;
