'use strict';

// Pure helpers for payments the business owes to suppliers (US 315). No I/O.
// A payment: { id, user_id, supplier_name, amount, due_date, status: 'open' | 'paid', paid_at, note }

const MAX_AMOUNT = 100000000;
const MAX_SUPPLIER = 120;
const MAX_NOTE = 250;
const DEFAULT_UPCOMING_DAYS = 30;
const MAX_UPCOMING_DAYS = 365;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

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

function addDays(dateStr, days) {
  const m = DATE_RE.exec(dateStr);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Supplier, amount and payment date are required. A past date is allowed (a payment that is already late).
function validatePaymentInput(input) {
  const body = input || {};
  const supplier = typeof body.supplier_name === 'string' ? body.supplier_name.trim() : '';
  if (!supplier) return { valid: false, error: 'יש להזין שם ספק' };
  if (supplier.length > MAX_SUPPLIER) return { valid: false, error: `שם הספק ארוך מדי (עד ${MAX_SUPPLIER} תווים)` };

  const amount = Number(body.amount);
  if (body.amount === undefined || body.amount === null || body.amount === '' || !Number.isFinite(amount) || amount <= 0) {
    return { valid: false, error: 'יש להזין סכום חיובי' };
  }
  if (amount > MAX_AMOUNT) return { valid: false, error: 'הסכום גבוה מדי' };

  if (!body.due_date || !isRealDate(String(body.due_date))) {
    return { valid: false, error: 'יש להזין תאריך תשלום תקין' };
  }

  let note = '';
  if (body.note !== undefined && body.note !== null) {
    if (typeof body.note !== 'string') return { valid: false, error: 'ההערה לא תקינה' };
    note = body.note.trim();
    if (note.length > MAX_NOTE) return { valid: false, error: `ההערה ארוכה מדי (עד ${MAX_NOTE} תווים)` };
  }

  return {
    valid: true,
    value: { supplier_name: supplier, amount: round2(amount), due_date: String(body.due_date), note }
  };
}

function isOverdue(payment, today = todayString()) {
  return payment.status === 'open' && payment.due_date < today;
}

// The list shows two statuses (open / paid). "Overdue" is a flag on an open payment.
function withFlags(payment, today = todayString()) {
  return { ...payment, overdue: isOverdue(payment, today) };
}

function summarizePayments(payments, today = todayString(), days = DEFAULT_UPCOMING_DAYS) {
  const limit = addDays(today, days);
  const s = { open_count: 0, open_total: 0, overdue_count: 0, overdue_total: 0, upcoming_total: 0, paid_total: 0 };
  for (const p of payments || []) {
    const amount = Number(p.amount);
    if (p.status === 'paid') {
      s.paid_total = round2(s.paid_total + amount);
      continue;
    }
    s.open_count += 1;
    s.open_total = round2(s.open_total + amount);
    if (p.due_date < today) {
      s.overdue_count += 1;
      s.overdue_total = round2(s.overdue_total + amount);
    } else if (p.due_date <= limit) {
      s.upcoming_total = round2(s.upcoming_total + amount);
    }
  }
  return s;
}

// Expected outgoing cash for the cash-flow forecast: open payments due from today until today + days,
// grouped by due date. Overdue open payments are returned separately (they are due now).
function buildUpcoming(payments, today = todayString(), days = DEFAULT_UPCOMING_DAYS) {
  const limit = addDays(today, days);
  const open = (payments || []).filter((p) => p.status === 'open');
  const byDate = new Map();
  for (const p of open) {
    if (p.due_date < today || p.due_date > limit) continue;
    if (!byDate.has(p.due_date)) byDate.set(p.due_date, []);
    byDate.get(p.due_date).push(p);
  }
  const groups = [...byDate.keys()].sort().map((date) => {
    const items = byDate.get(date);
    return { due_date: date, total: round2(items.reduce((sum, p) => sum + Number(p.amount), 0)), payments: items };
  });
  const overdue = open.filter((p) => p.due_date < today);
  return {
    from: today,
    to: limit,
    days,
    total: round2(groups.reduce((sum, g) => sum + g.total, 0)),
    groups,
    overdue_total: round2(overdue.reduce((sum, p) => sum + Number(p.amount), 0)),
    overdue_count: overdue.length
  };
}

function parseDays(value) {
  if (value === undefined || value === null || value === '') return DEFAULT_UPCOMING_DAYS;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > MAX_UPCOMING_DAYS) return null;
  return n;
}

module.exports = {
  DEFAULT_UPCOMING_DAYS,
  todayString,
  addDays,
  validatePaymentInput,
  isOverdue,
  withFlags,
  summarizePayments,
  buildUpcoming,
  parseDays
};
