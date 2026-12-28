const express = require('express');
const { requireBusinessRole, logSecurityEvent } = require('../middleware/rbac');
const {
  validateClaimInput,
  validateReview,
  buildExpenseFromClaim,
  summarizeClaims
} = require('../services/expenseClaims');

const router = express.Router();

// Routes are scoped to one business: /api/expense-claims/:businessId/...
// requireBusinessRole checks membership (no IDOR) and the role.
const anyMember = requireBusinessRole(['owner', 'manager', 'employee']);
const managerOnly = requireBusinessRole(['owner', 'manager']);

const STATUSES = ['pending', 'approved', 'rejected'];

function fail(res, err) {
  return res.status(500).json({ ok: false, error: err.message });
}

// An employee submits a reimbursement request.
router.post('/:businessId', anyMember, async (req, res) => {
  const check = validateClaimInput(req.body);
  if (!check.valid) return res.status(400).json({ ok: false, error: check.error });

  try {
    const { data, error } = await req.supabase
      .from('expense_claims')
      .insert([{
        business_id: req.params.businessId,
        claimant_id: req.userId,
        status: 'pending',
        ...check.value
      }])
      .select()
      .single();
    if (error) throw new Error(error.message);
    res.status(201).json({ ok: true, claim: data });
  } catch (err) {
    fail(res, err);
  }
});

// Managers see all the claims of the business (pending by default, with amount and description).
// An employee sees only his own claims.
router.get('/:businessId', anyMember, async (req, res) => {
  const wanted = req.query.status || 'pending';
  if (wanted !== 'all' && !STATUSES.includes(wanted)) {
    return res.status(400).json({ ok: false, error: 'סטטוס לא תקין' });
  }
  const isManager = req.membership.role === 'owner' || req.membership.role === 'manager';

  try {
    let query = req.supabase
      .from('expense_claims')
      .select('*')
      .eq('business_id', req.params.businessId)
      .order('created_at', { ascending: false });
    if (!isManager) query = query.eq('claimant_id', req.userId);
    if (wanted !== 'all') query = query.eq('status', wanted);

    const { data, error } = await query;
    if (error) throw new Error(error.message);
    const claims = data || [];
    res.json({ ok: true, role: req.membership.role, claims, summary: summarizeClaims(claims) });
  } catch (err) {
    fail(res, err);
  }
});

// US 273: approve or reject a claim (optional note). An approved claim is recorded as a recognized business expense.
router.put('/:businessId/:id/review', managerOnly, async (req, res) => {
  const check = validateReview(req.body);
  if (!check.valid) return res.status(400).json({ ok: false, error: check.error });
  const { decision, note } = check.value;
  const businessId = req.params.businessId;

  try {
    const found = await req.supabase
      .from('expense_claims')
      .select('*')
      .eq('id', req.params.id)
      .eq('business_id', businessId)
      .maybeSingle();
    if (found.error) throw new Error(found.error.message);
    const claim = found.data;
    if (!claim) return res.status(404).json({ ok: false, error: 'הבקשה לא נמצאה' });
    if (claim.status !== 'pending') return res.status(409).json({ ok: false, error: 'הבקשה כבר טופלה' });
    if (claim.claimant_id === req.userId) {
      return res.status(403).json({ ok: false, error: 'לא ניתן לאשר או לדחות בקשה של עצמך' });
    }

    // The status condition makes a double click safe: only one request can decide the claim.
    const decided = await req.supabase
      .from('expense_claims')
      .update({
        status: decision === 'approve' ? 'approved' : 'rejected',
        review_note: note,
        reviewed_by: req.userId,
        reviewed_at: new Date().toISOString()
      })
      .eq('id', claim.id)
      .eq('business_id', businessId)
      .eq('status', 'pending')
      .select();
    if (decided.error) throw new Error(decided.error.message);
    if (!decided.data || decided.data.length === 0) {
      return res.status(409).json({ ok: false, error: 'הבקשה כבר טופלה' });
    }

    let transaction = null;
    if (decision === 'approve') {
      const biz = await req.supabase.from('businesses').select('owner_id').eq('id', businessId).maybeSingle();
      const ownerId = biz.data && biz.data.owner_id;
      let inserted = { error: biz.error || (ownerId ? null : { message: 'בעל העסק לא נמצא' }) };
      if (ownerId) {
        inserted = await req.supabase
          .from('transactions')
          .insert([{ user_id: ownerId, ...buildExpenseFromClaim(claim) }])
          .select()
          .single();
      }
      if (inserted.error) {
        // Nothing was recorded: put the claim back to "pending" so the manager can retry.
        await req.supabase
          .from('expense_claims')
          .update({ status: 'pending', review_note: null, reviewed_by: null, reviewed_at: null })
          .eq('id', claim.id);
        throw new Error(inserted.error.message);
      }
      transaction = inserted.data;
      await req.supabase.from('expense_claims').update({ transaction_id: transaction.id }).eq('id', claim.id);
    }

    await logSecurityEvent(req.supabase, {
      userId: req.userId,
      action: decision === 'approve' ? 'EXPENSE_CLAIM_APPROVED' : 'EXPENSE_CLAIM_REJECTED',
      resource: `expense_claim:${claim.id}`,
      details: `business:${businessId}`
    });

    res.json({
      ok: true,
      claim: { ...decided.data[0], transaction_id: transaction ? transaction.id : null },
      transaction
    });
  } catch (err) {
    fail(res, err);
  }
});

module.exports = router;
