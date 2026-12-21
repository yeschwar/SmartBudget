'use strict';

// Pure VAT helpers (no I/O). Used by the transactions routes and the VAT routes.
// Amount convention: transactions.amount is always the GROSS total (VAT included),
// so existing monthly totals and budgets keep working unchanged.

// Israeli standard VAT rate (percent). Used when the business has not saved its own default yet.
const DEFAULT_VAT_RATE = 18;

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function isValidVatRate(rate) {
  if (rate === null || rate === undefined || rate === '') return false;
  const n = Number(rate);
  return Number.isFinite(n) && n >= 0 && n <= 100;
}

function parseBool(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === 1 || value === '1') return true;
  if (value === 'false' || value === 0 || value === '0') return false;
  return fallback;
}

// Splits an amount into net / VAT / gross.
// amountIncludesVat = true  -> `amount` is the gross total, VAT is extracted from it.
// amountIncludesVat = false -> `amount` is the net (before VAT), VAT is added on top.
// net + vat always equals gross exactly (rounded to 2 decimals).
function calculateVat(amount, vatRate, amountIncludesVat = true) {
  const a = Number(amount);
  const rate = Number(vatRate);
  if (!Number.isFinite(a) || a <= 0) throw new RangeError('amount must be a positive number');
  if (!isValidVatRate(rate)) throw new RangeError('VAT rate must be between 0 and 100');

  let gross;
  let net;
  let vat;
  if (amountIncludesVat) {
    gross = round2(a);
    net = round2(gross / (1 + rate / 100));
    vat = round2(gross - net);
  } else {
    net = round2(a);
    vat = round2((net * rate) / 100);
    gross = round2(net + vat);
  }
  return { gross_amount: gross, net_amount: net, vat_amount: vat, vat_rate: rate };
}

// Validates the optional VAT part of a transaction payload.
// Returns { valid: true, value: null } when the transaction has no VAT (private / non-VAT entry).
// Otherwise value holds the columns to store: amount (gross), net_amount, vat_amount, vat_rate and
// customer_name (income) or is_recognized (expense).
function validateVatFields(input, { type, amount, defaultVatRate = DEFAULT_VAT_RATE } = {}) {
  const payload = input || {};
  if (!parseBool(payload.vat_enabled, false)) return { valid: true, value: null };

  const hasRate = payload.vat_rate !== undefined && payload.vat_rate !== null && payload.vat_rate !== '';
  const rate = hasRate ? Number(payload.vat_rate) : Number(defaultVatRate);
  if (!isValidVatRate(rate)) {
    return { valid: false, error: 'שיעור המע"מ חייב להיות בין 0 ל-100' };
  }

  const includesVat = parseBool(payload.amount_includes_vat, true);
  let split;
  try {
    split = calculateVat(amount, rate, includesVat);
  } catch (err) {
    return { valid: false, error: 'סכום או שיעור מע"מ לא תקינים' };
  }

  const value = {
    amount: split.gross_amount,
    net_amount: split.net_amount,
    vat_amount: split.vat_amount,
    vat_rate: split.vat_rate
  };

  if (type === 'income') {
    const customer = typeof payload.customer_name === 'string' ? payload.customer_name.trim() : '';
    if (customer.length > 100) {
      return { valid: false, error: 'שם הלקוח ארוך מדי (עד 100 תווים)' };
    }
    value.customer_name = customer || null;
  } else {
    // A business expense is recognized by default; the user can explicitly mark it as not recognized.
    value.is_recognized = parseBool(payload.is_recognized, true);
  }

  return { valid: true, value };
}

// Builds the VAT report of a period from its transactions.
// - Income with VAT feeds output VAT (VAT collected).
// - Recognized expenses with VAT feed input VAT (VAT that can be deducted).
// - Not-recognized expenses are left out of the report and only counted separately.
// - Transactions without a VAT rate are not business-with-VAT entries and are ignored.
function summarizeVatReport(transactions) {
  const report = {
    output_vat: 0,
    input_vat: 0,
    vat_payable: 0,
    net_income: 0,
    gross_income: 0,
    net_recognized_expenses: 0,
    income_count: 0,
    recognized_expense_count: 0,
    excluded_expense_count: 0,
    excluded_expense_amount: 0
  };

  for (const tx of transactions || []) {
    if (tx.vat_rate === null || tx.vat_rate === undefined || tx.vat_rate === '') continue;
    const gross = Number(tx.amount) || 0;
    const net = Number(tx.net_amount) || 0;
    const vat = Number(tx.vat_amount) || 0;

    if (tx.type === 'income') {
      report.output_vat += vat;
      report.net_income += net;
      report.gross_income += gross;
      report.income_count += 1;
    } else if (tx.type === 'expense') {
      if (tx.is_recognized) {
        report.input_vat += vat;
        report.net_recognized_expenses += net;
        report.recognized_expense_count += 1;
      } else {
        report.excluded_expense_count += 1;
        report.excluded_expense_amount += gross;
      }
    }
  }

  for (const key of [
    'output_vat',
    'input_vat',
    'net_income',
    'gross_income',
    'net_recognized_expenses',
    'excluded_expense_amount'
  ]) {
    report[key] = round2(report[key]);
  }
  // Positive = VAT owed to the tax authority, negative = VAT refund.
  report.vat_payable = round2(report.output_vat - report.input_vat);
  return report;
}

module.exports = {
  DEFAULT_VAT_RATE,
  round2,
  isValidVatRate,
  parseBool,
  calculateVat,
  validateVatFields,
  summarizeVatReport
};
