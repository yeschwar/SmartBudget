'use strict';

// Pure helpers for the digital work-hours reports (Feature 3.2). No I/O.
// A report is: { id, user_id, work_date, start_at, end_at, duration_minutes, status, source }
// status: open (clocked in, not clocked out) | pending (waiting for the manager) | approved | rejected

const TIME_ZONE = 'Asia/Jerusalem';
const MAX_SHIFT_MINUTES = 24 * 60;
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

const STATUS_LABELS = {
  open: 'פתוח',
  pending: 'ממתין לאישור',
  approved: 'אושר',
  rejected: 'נדחה'
};

function parseInstant(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

// Calendar day (YYYY-MM-DD) of an instant in the business time zone.
function workDateFor(date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

function minutesBetween(start, end) {
  return Math.round((end.getTime() - start.getTime()) / 60000);
}

function formatDuration(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

// US 369 / 374: validates a manual report (also used when editing).
// Input: { start_at, end_at } as ISO date-time strings.
function validateReportInput(input, { now = new Date() } = {}) {
  const start = parseInstant(input && input.start_at);
  const end = parseInstant(input && input.end_at);
  if (!start || !end) return { valid: false, error: 'יש להזין תאריך, שעת התחלה ושעת סיום תקינים' };
  if (end.getTime() <= start.getTime()) return { valid: false, error: 'שעת הסיום חייבת להיות אחרי שעת ההתחלה' };
  if (end.getTime() > now.getTime() + 60 * 1000) return { valid: false, error: 'לא ניתן לדווח על שעות עתידיות' };
  const duration = minutesBetween(start, end);
  if (duration > MAX_SHIFT_MINUTES) return { valid: false, error: 'דיווח אחד לא יכול להימשך יותר מ-24 שעות' };
  return {
    valid: true,
    value: {
      work_date: workDateFor(start),
      start_at: start.toISOString(),
      end_at: end.toISOString(),
      duration_minutes: duration
    }
  };
}

// Open reports have no end yet, so they cover everything after their start.
function findOverlap(reports, startAt, endAt, { ignoreId = null } = {}) {
  const start = new Date(startAt).getTime();
  const end = new Date(endAt).getTime();
  return (
    (reports || []).find((r) => {
      if (r.id === ignoreId) return false;
      if (r.status === 'rejected') return false;
      const rStart = new Date(r.start_at).getTime();
      const rEnd = r.end_at ? new Date(r.end_at).getTime() : Infinity;
      return start < rEnd && rStart < end;
    }) || null
  );
}

// US 374: only a report that still waits for approval can be edited.
function isEditable(report) {
  return Boolean(report) && report.status === 'pending';
}

// A forgotten open report or a pending one can be removed.
function isDeletable(report) {
  return Boolean(report) && (report.status === 'pending' || report.status === 'open');
}

function editBlockedReason(report) {
  if (!report) return 'הדיווח לא נמצא';
  if (report.status === 'approved') return 'דיווח שאושר אינו ניתן לעריכה';
  if (report.status === 'rejected') return 'דיווח שנדחה אינו ניתן לעריכה';
  if (report.status === 'open') return 'יש לסגור את הדיווח הפתוח (יציאה) לפני עריכה';
  return null;
}

function isValidMonth(month) {
  return typeof month === 'string' && MONTH_RE.test(month);
}

function currentMonth(now = new Date()) {
  return workDateFor(now).slice(0, 7);
}

// First day of the month and first day of the next month (exclusive end), as YYYY-MM-DD.
function monthRange(month) {
  const m = MONTH_RE.exec(month);
  if (!m) return null;
  const year = Number(m[1]);
  const mon = Number(m[2]);
  const nextYear = mon === 12 ? year + 1 : year;
  const nextMon = mon === 12 ? 1 : mon + 1;
  const pad = (n) => String(n).padStart(2, '0');
  return { from: `${year}-${pad(mon)}-01`, to: `${nextYear}-${pad(nextMon)}-01` };
}

// US 379: monthly totals. Open reports have no duration yet and are not counted.
function summarizeMonth(reports) {
  const summary = {
    total_minutes: 0,
    approved_minutes: 0,
    pending_minutes: 0,
    rejected_minutes: 0,
    reports_count: 0,
    days_count: 0
  };
  const days = new Set();
  for (const r of reports || []) {
    if (r.status === 'open') continue;
    const minutes = Number(r.duration_minutes) || 0;
    summary.reports_count += 1;
    if (r.status === 'approved') summary.approved_minutes += minutes;
    else if (r.status === 'pending') summary.pending_minutes += minutes;
    else if (r.status === 'rejected') summary.rejected_minutes += minutes;
    if (r.status !== 'rejected') {
      summary.total_minutes += minutes;
      days.add(r.work_date);
    }
  }
  summary.days_count = days.size;
  return summary;
}

module.exports = {
  TIME_ZONE,
  MAX_SHIFT_MINUTES,
  STATUS_LABELS,
  parseInstant,
  workDateFor,
  minutesBetween,
  formatDuration,
  validateReportInput,
  findOverlap,
  isEditable,
  isDeletable,
  editBlockedReason,
  isValidMonth,
  currentMonth,
  monthRange,
  summarizeMonth
};
