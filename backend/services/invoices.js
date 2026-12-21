'use strict';

// Pure helpers for customer invoices (US 300 / 305 / 310). No database access here.

const DEFAULT_VAT_RATE = 18;
const MAX_ITEMS = 50;

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function isValidDateString(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

function todayString(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Validates the request body and computes net / VAT / total from the line items.
function validateInvoiceInput(input = {}, { today = todayString() } = {}) {
  const customer = typeof input.customer_name === 'string' ? input.customer_name.trim() : '';
  if (!customer) return { valid: false, error: 'יש להזין שם לקוח' };
  if (customer.length > 120) return { valid: false, error: 'שם הלקוח ארוך מדי (עד 120 תווים)' };

  if (!Array.isArray(input.items) || input.items.length === 0) {
    return { valid: false, error: 'יש להוסיף לפחות פריט אחד לחשבונית' };
  }
  if (input.items.length > MAX_ITEMS) {
    return { valid: false, error: `ניתן להוסיף עד ${MAX_ITEMS} פריטים לחשבונית` };
  }

  const items = [];
  for (const raw of input.items) {
    const description = typeof raw?.description === 'string' ? raw.description.trim() : '';
    const quantity = Number(raw?.quantity);
    const unitPrice = Number(raw?.unit_price);
    if (!description) return { valid: false, error: 'לכל פריט חייב להיות תיאור' };
    if (description.length > 200) return { valid: false, error: 'תיאור הפריט ארוך מדי (עד 200 תווים)' };
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return { valid: false, error: 'הכמות בפריט חייבת להיות מספר חיובי' };
    }
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
      return { valid: false, error: 'המחיר בפריט חייב להיות מספר חיובי' };
    }
    items.push({
      description,
      quantity: round2(quantity),
      unit_price: round2(unitPrice),
      line_total: round2(quantity * unitPrice)
    });
  }

  const rawRate = input.vat_rate === undefined || input.vat_rate === null || input.vat_rate === '' ? DEFAULT_VAT_RATE : Number(input.vat_rate);
  if (!Number.isFinite(rawRate) || rawRate < 0 || rawRate > 100) {
    return { valid: false, error: 'שיעור המע"מ חייב להיות בין 0 ל-100' };
  }

  const issueDate = input.issue_date === undefined || input.issue_date === '' ? today : input.issue_date;
  if (!isValidDateString(issueDate)) return { valid: false, error: 'תאריך הוצאה לא תקין' };
  if (!isValidDateString(input.due_date)) return { valid: false, error: 'יש להזין תאריך פירעון תקין' };
  if (input.due_date < issueDate) {
    return { valid: false, error: 'תאריך הפירעון לא יכול להיות לפני תאריך ההוצאה' };
  }

  const net = round2(items.reduce((sum, item) => sum + item.line_total, 0));
  const vat = round2((net * rawRate) / 100);

  return {
    valid: true,
    value: {
      customer_name: customer,
      items,
      vat_rate: round2(rawRate),
      net_amount: net,
      vat_amount: vat,
      total_amount: round2(net + vat),
      issue_date: issueDate,
      due_date: input.due_date
    }
  };
}

// An unpaid invoice becomes overdue the day AFTER its due date.
function isOverdue(invoice, today = todayString()) {
  return invoice.status !== 'paid' && invoice.due_date < today;
}

function effectiveStatus(invoice, today = todayString()) {
  if (invoice.status === 'paid') return 'paid';
  return isOverdue(invoice, today) ? 'overdue' : 'open';
}

// Total open debt = everything not paid yet (open + overdue).
function summarizeInvoices(invoices, today = todayString()) {
  const summary = { open_count: 0, overdue_count: 0, paid_count: 0, open_debt_total: 0, overdue_total: 0 };
  for (const invoice of invoices) {
    const status = effectiveStatus(invoice, today);
    const total = Number(invoice.total_amount) || 0;
    if (status === 'paid') {
      summary.paid_count += 1;
    } else {
      summary.open_debt_total += total;
      if (status === 'overdue') {
        summary.overdue_count += 1;
        summary.overdue_total += total;
      } else {
        summary.open_count += 1;
      }
    }
  }
  summary.open_debt_total = round2(summary.open_debt_total);
  summary.overdue_total = round2(summary.overdue_total);
  return summary;
}

function overdueAlertMessage(invoice) {
  return `חשבונית מספר ${invoice.invoice_number} ללקוח ${invoice.customer_name} באיחור (תאריך פירעון: ${invoice.due_date})`;
}

module.exports = {
  DEFAULT_VAT_RATE,
  MAX_ITEMS,
  round2,
  isValidDateString,
  todayString,
  validateInvoiceInput,
  isOverdue,
  effectiveStatus,
  summarizeInvoices,
  overdueAlertMessage
};
