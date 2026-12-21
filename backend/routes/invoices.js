const express = require('express');
const {
  validateInvoiceInput,
  effectiveStatus,
  summarizeInvoices,
  overdueAlertMessage,
  todayString
} = require('../services/invoices');

const router = express.Router();

// Authentication guard (same convention as the other routers).
router.use((req, res, next) => {
  if (!req.userId) {
    return res.status(401).json({ ok: false, error: 'נדרשת התחברות למערכת' });
  }
  next();
});

const UNIQUE_VIOLATION = '23505';

function withStatus(invoice, today) {
  return { ...invoice, status: effectiveStatus(invoice, today) };
}

// Marks unpaid invoices past their due date as overdue and creates one alert per invoice.
// Runs whenever the list or the alerts are read, so the alert exists from the day after the due date.
async function syncOverdue(req, today) {
  const { data: late, error } = await req.supabase
    .from('invoices')
    .select('*')
    .eq('user_id', req.userId)
    .in('status', ['open', 'overdue'])
    .lt('due_date', today);
  if (error) throw new Error(error.message);
  if (!late || late.length === 0) return;

  const toMark = late.filter((inv) => inv.status === 'open').map((inv) => inv.id);
  if (toMark.length > 0) {
    const { error: updErr } = await req.supabase
      .from('invoices')
      .update({ status: 'overdue' })
      .eq('user_id', req.userId)
      .in('id', toMark);
    if (updErr) throw new Error(updErr.message);
  }

  const alerts = late.map((inv) => ({
    user_id: req.userId,
    invoice_id: inv.id,
    type: 'invoice_overdue',
    message: overdueAlertMessage(inv)
  }));
  const { error: alertErr } = await req.supabase
    .from('invoice_alerts')
    .upsert(alerts, { onConflict: 'invoice_id,type', ignoreDuplicates: true });
  if (alertErr) throw new Error(alertErr.message);
}

// US 300: create an invoice (saved with status "open", unique running number per user)
router.post('/', async (req, res) => {
  const check = validateInvoiceInput(req.body || {});
  if (!check.valid) return res.status(400).json({ ok: false, error: check.error });

  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { data: last, error: lastErr } = await req.supabase
        .from('invoices')
        .select('invoice_number')
        .eq('user_id', req.userId)
        .order('invoice_number', { ascending: false })
        .limit(1);
      if (lastErr) throw new Error(lastErr.message);

      const nextNumber = (last && last[0] ? Number(last[0].invoice_number) : 0) + 1;
      const { data, error } = await req.supabase
        .from('invoices')
        .insert([{ user_id: req.userId, invoice_number: nextNumber, status: 'open', ...check.value }])
        .select()
        .single();

      if (!error) return res.status(201).json({ ok: true, invoice: withStatus(data, todayString()) });
      // Two requests picked the same number at once: try again with a fresh number.
      if (error.code !== UNIQUE_VIOLATION) throw new Error(error.message);
    }
    return res.status(409).json({ ok: false, error: 'לא ניתן היה להקצות מספר חשבונית, נסו שוב' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// US 305: list with status and total open debt
router.get('/', async (req, res) => {
  const today = todayString();
  try {
    await syncOverdue(req, today);
    const { data, error } = await req.supabase
      .from('invoices')
      .select('*')
      .eq('user_id', req.userId)
      .order('invoice_number', { ascending: false });
    if (error) throw new Error(error.message);

    const invoices = (data || []).map((inv) => withStatus(inv, today));
    res.json({ ok: true, invoices, summary: summarizeInvoices(invoices, today) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// US 310: overdue alerts (unread first)
router.get('/alerts', async (req, res) => {
  try {
    await syncOverdue(req, todayString());
    const { data, error } = await req.supabase
      .from('invoice_alerts')
      .select('*')
      .eq('user_id', req.userId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    res.json({ ok: true, alerts: data || [] });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/alerts/:id/read', async (req, res) => {
  const { data, error } = await req.supabase
    .from('invoice_alerts')
    .update({ is_read: true })
    .eq('id', req.params.id)
    .eq('user_id', req.userId)
    .select();
  if (error) return res.status(500).json({ ok: false, error: error.message });
  if (!data || data.length === 0) return res.status(404).json({ ok: false, error: 'ההתראה לא נמצאה' });
  res.json({ ok: true });
});

// US 305: mark an invoice as paid and record the payment as income
router.post('/:id/pay', async (req, res) => {
  const today = todayString();

  const { data: invoice, error: findErr } = await req.supabase
    .from('invoices')
    .select('*')
    .eq('id', req.params.id)
    .eq('user_id', req.userId)
    .maybeSingle();
  if (findErr) return res.status(500).json({ ok: false, error: findErr.message });
  if (!invoice) return res.status(404).json({ ok: false, error: 'החשבונית לא נמצאה' });
  if (invoice.status === 'paid') {
    return res.status(409).json({ ok: false, error: 'החשבונית כבר סומנה כשולמה' });
  }

  // Claim the invoice first (only if it is still unpaid) so a double click cannot create two incomes.
  const { data: claimed, error: claimErr } = await req.supabase
    .from('invoices')
    .update({ status: 'paid', paid_at: new Date().toISOString() })
    .eq('id', invoice.id)
    .eq('user_id', req.userId)
    .in('status', ['open', 'overdue'])
    .select();
  if (claimErr) return res.status(500).json({ ok: false, error: claimErr.message });
  if (!claimed || claimed.length === 0) {
    return res.status(409).json({ ok: false, error: 'החשבונית כבר סומנה כשולמה' });
  }

  const { data: tx, error: txErr } = await req.supabase
    .from('transactions')
    .insert([
      {
        user_id: req.userId,
        type: 'income',
        amount: invoice.total_amount,
        transaction_date: today,
        category_id: null,
        income_category: 'אחר',
        note: `תשלום חשבונית ${invoice.invoice_number} - ${invoice.customer_name}`.slice(0, 250)
      }
    ])
    .select()
    .single();

  if (txErr) {
    // Undo the status change so the invoice does not look paid without an income record.
    await req.supabase
      .from('invoices')
      .update({ status: invoice.status, paid_at: null })
      .eq('id', invoice.id)
      .eq('user_id', req.userId);
    return res.status(500).json({ ok: false, error: txErr.message });
  }

  // Paid invoices must not keep an active overdue alert.
  await req.supabase
    .from('invoice_alerts')
    .update({ is_read: true })
    .eq('invoice_id', invoice.id)
    .eq('user_id', req.userId);

  res.json({ ok: true, invoice: withStatus(claimed[0], today), transaction: tx });
});

module.exports = router;
