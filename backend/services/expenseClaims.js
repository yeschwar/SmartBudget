'use strict';

// Pure helpers for employee expense claims (US 273). No I/O.
// A claim: { id, business_id, claimant_id, amount, description, claim_date, status }
// status: pending | approved | rejected

const MAX_AMOUNT = 1000000;
const MAX_DESCRIPTION = 200;
const MAX_NOTE = 250;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const STATUS_LABELS = { pending: 'ממתינה', approved: 'אושרה', rejected: 'נדחתה' };

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function isRealDate(str) {
  const m = DATE_RE.exec(str);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

function todayString(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(now);
}

// An employee asks to be reimbursed for an expense.
function validateClaimInput(input, { today = todayString() } = {}) {
  const body = input || {};
  const amount = Number(body.amount);
  if (body.amount === undefined || body.amount === null || body.amount === '' || !Number.isFinite(amount) || amount <= 0) {
    return { valid: false, error: 'יש להזין סכום חיובי' };
  }
  if (amount > MAX_AMOUNT) return { valid: false, error: 'הסכום גבוה מדי' };

  const description = typeof body.description === 'string' ? body.description.trim() : '';
  if (!description) return { valid: false, error: 'יש להזין תיאור להוצאה' };
  if (description.length > MAX_DESCRIPTION) return { valid: false, error: `התיאור ארוך מדי (עד ${MAX_DESCRIPTION} תווים)` };

  const claimDate = body.claim_date ? String(body.claim_date) : today;
  if (!isRealDate(claimDate)) return { valid: false, error: 'תאריך ההוצאה לא תקין' };
  if (claimDate > today) return { valid: false, error: 'לא ניתן לבקש החזר על הוצאה עתידית' };

  return { valid: true, value: { amount: round2(amount), description, claim_date: claimDate } };
}

// The manager approves or rejects, with an optional note.
function validateReview(input) {
  const body = input || {};
  if (body.decision !== 'approve' && body.decision !== 'reject') {
    return { valid: false, error: 'החלטה לא תקינה (approve / reject)' };
  }
  let note = null;
  if (body.note !== undefined && body.note !== null && body.note !== '') {
    if (typeof body.note !== 'string') return { valid: false, error: 'ההערה לא תקינה' };
    note = body.note.trim();
    if (note.length > MAX_NOTE) return { valid: false, error: `ההערה ארוכה מדי (עד ${MAX_NOTE} תווים)` };
    if (!note) note = null;
  }
  return { valid: true, value: { decision: body.decision, note } };
}

// An approved claim is recorded as a recognized business expense of the business owner.
function buildExpenseFromClaim(claim) {
  return {
    type: 'expense',
    amount: round2(claim.amount),
    transaction_date: claim.claim_date,
    note: `החזר הוצאה לעובד: ${claim.description}`.slice(0, 250),
    is_recognized: true
  };
}

function summarizeClaims(claims) {
  const summary = { pending_count: 0, pending_total: 0, approved_total: 0, rejected_count: 0 };
  for (const c of claims || []) {
    if (c.status === 'pending') {
      summary.pending_count += 1;
      summary.pending_total = round2(summary.pending_total + Number(c.amount));
    } else if (c.status === 'approved') {
      summary.approved_total = round2(summary.approved_total + Number(c.amount));
    } else if (c.status === 'rejected') {
      summary.rejected_count += 1;
    }
  }
  return summary;
}

module.exports = {
  MAX_AMOUNT,
  STATUS_LABELS,
  todayString,
  validateClaimInput,
  validateReview,
  buildExpenseFromClaim,
  summarizeClaims
};
