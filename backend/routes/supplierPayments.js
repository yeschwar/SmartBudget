const express = require('express');
const {
  validatePaymentInput,
  withFlags,
  summarizePayments,
  buildUpcoming,
  parseDays,
  todayString
} = require('../services/supplierPayments');

const router = express.Router();

// Authentication guard (same convention as the other routers).
router.use((req, res, next) => {
  if (!req.userId) {
    return res.status(401).json({ ok: false, error: 'נדרשת התחברות למערכת' });
  }
  next();
});

const FILTERS = ['open', 'paid'];

async function loadPayments(req) {
  const { data, error } = await req.supabase
    .from('supplier_payments')
    .select('*')
    .eq('user_id', req.userId)
    .order('due_date', { ascending: true });
  if (error) throw new Error(error.message);
  return data || [];
}

// US 315: record a payment owed to a supplier (supplier, amount, payment date).
router.post('/', async (req, res) => {
  const check = validatePaymentInput(req.body);
  if (!check.valid) return res.status(400).json({ ok: false, error: check.error });

  try {
    const { data, error } = await req.supabase
      .from('supplier_payments')
      .insert([{ user_id: req.userId, status: 'open', ...check.value }])
      .select()
      .single();
    if (error) throw new Error(error.message);
    res.status(201).json({ ok: true, payment: withFlags(data) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// US 315: the list of liabilities with the status (open / paid), sorted by payment date.
router.get('/', async (req, res) => {
  const filter = req.query.status;
  if (filter !== undefined && !FILTERS.includes(filter)) {
    return res.status(400).json({ ok: false, error: 'סטטוס לא תקין (open / paid)' });
  }

  try {
    const all = await loadPayments(req);
    const today = todayString();
    const shown = filter ? all.filter((p) => p.status === filter) : all;
    res.json({
      ok: true,
      payments: shown.map((p) => withFlags(p, today)),
      summary: summarizePayments(all, today)
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// US 315: upcoming payments for the expected cash flow (grouped by payment date).
router.get('/upcoming', async (req, res) => {
  const days = parseDays(req.query.days);
  if (days === null) return res.status(400).json({ ok: false, error: 'מספר הימים חייב להיות בין 1 ל-365' });

  try {
    const all = await loadPayments(req);
    res.json({ ok: true, upcoming: buildUpcoming(all, todayString(), days) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Mark a payment as paid. The status condition makes a double click safe.
router.put('/:id/pay', async (req, res) => {
  try {
    const { data, error } = await req.supabase
      .from('supplier_payments')
      .update({ status: 'paid', paid_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .eq('user_id', req.userId)
      .eq('status', 'open')
      .select();
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) {
      const exists = await req.supabase
        .from('supplier_payments')
        .select('id')
        .eq('id', req.params.id)
        .eq('user_id', req.userId)
        .maybeSingle();
      if (exists.data) return res.status(409).json({ ok: false, error: 'התשלום כבר סומן כשולם' });
      return res.status(404).json({ ok: false, error: 'התשלום לא נמצא' });
    }
    res.json({ ok: true, payment: withFlags(data[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const { data, error } = await req.supabase
      .from('supplier_payments')
      .delete()
      .eq('id', req.params.id)
      .eq('user_id', req.userId)
      .select();
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) return res.status(404).json({ ok: false, error: 'התשלום לא נמצא' });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;
