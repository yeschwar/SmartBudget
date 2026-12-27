const express = require('express');
const { requireBusinessRole, logSecurityEvent } = require('../middleware/rbac');
const {
  validateReportInput,
  findOverlap,
  isEditable,
  isDeletable,
  editBlockedReason,
  isValidMonth,
  currentMonth,
  monthRange,
  summarizeMonth,
  workDateFor,
  minutesBetween,
  MAX_SHIFT_MINUTES
} = require('../services/workHours');

const router = express.Router();
const UNIQUE_VIOLATION = '23505';

// Every route is scoped to one business: /api/work-hours/:businessId/...
// requireBusinessRole checks that the user belongs to the business (no IDOR) and has an allowed role.
const anyMember = requireBusinessRole(['owner', 'manager', 'employee']);
const managerOnly = requireBusinessRole(['owner', 'manager']);

function fail(res, err) {
  return res.status(500).json({ ok: false, error: err.message });
}

async function loadOwnReports(req, businessId) {
  const { data, error } = await req.supabase
    .from('work_hours')
    .select('*')
    .eq('business_id', businessId)
    .eq('user_id', req.userId);
  if (error) throw new Error(error.message);
  return data || [];
}

async function findOwnReport(req, businessId, id) {
  const { data, error } = await req.supabase
    .from('work_hours')
    .select('*')
    .eq('id', id)
    .eq('business_id', businessId)
    .eq('user_id', req.userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

function overlapMessage(report) {
  const day = report.work_date || '';
  return `הדיווח חופף לדיווח קיים מתאריך ${day}`;
}

// US 379: my reports (with status) and the monthly summary, filtered by month (YYYY-MM).
router.get('/:businessId', anyMember, async (req, res) => {
  const month = req.query.month || currentMonth();
  if (!isValidMonth(month)) return res.status(400).json({ ok: false, error: 'חודש לא תקין (YYYY-MM)' });
  const range = monthRange(month);

  try {
    const { data, error } = await req.supabase
      .from('work_hours')
      .select('*')
      .eq('business_id', req.params.businessId)
      .eq('user_id', req.userId)
      .gte('work_date', range.from)
      .lt('work_date', range.to)
      .order('start_at', { ascending: false });
    if (error) throw new Error(error.message);

    const reports = data || [];
    const open = await req.supabase
      .from('work_hours')
      .select('*')
      .eq('business_id', req.params.businessId)
      .eq('user_id', req.userId)
      .eq('status', 'open')
      .maybeSingle();
    if (open.error) throw new Error(open.error.message);

    res.json({
      ok: true,
      month,
      role: req.membership.role,
      open_report: open.data || null,
      reports,
      summary: summarizeMonth(reports)
    });
  } catch (err) {
    fail(res, err);
  }
});

// Managers: reports of the team that wait for approval.
router.get('/:businessId/team/pending', managerOnly, async (req, res) => {
  try {
    const { data, error } = await req.supabase
      .from('work_hours')
      .select('*')
      .eq('business_id', req.params.businessId)
      .eq('status', 'pending')
      .order('start_at', { ascending: true });
    if (error) throw new Error(error.message);
    res.json({ ok: true, reports: data || [] });
  } catch (err) {
    fail(res, err);
  }
});

// US 364: clock in (opens a report with the start time).
router.post('/:businessId/clock-in', anyMember, async (req, res) => {
  try {
    const existing = await req.supabase
      .from('work_hours')
      .select('id')
      .eq('business_id', req.params.businessId)
      .eq('user_id', req.userId)
      .eq('status', 'open')
      .maybeSingle();
    if (existing.error) throw new Error(existing.error.message);
    if (existing.data) {
      return res.status(409).json({ ok: false, error: 'כבר קיים דיווח פתוח - יש לדווח יציאה לפני פתיחת דיווח חדש' });
    }

    const now = new Date();
    const { data, error } = await req.supabase
      .from('work_hours')
      .insert([{
        business_id: req.params.businessId,
        user_id: req.userId,
        work_date: workDateFor(now),
        start_at: now.toISOString(),
        end_at: null,
        duration_minutes: null,
        source: 'clock',
        status: 'open'
      }])
      .select()
      .single();
    if (error) {
      // Two clicks at once: the database allows one open report per user and business.
      if (error.code === UNIQUE_VIOLATION) {
        return res.status(409).json({ ok: false, error: 'כבר קיים דיווח פתוח - יש לדווח יציאה לפני פתיחת דיווח חדש' });
      }
      throw new Error(error.message);
    }
    res.status(201).json({ ok: true, report: data });
  } catch (err) {
    fail(res, err);
  }
});

// US 364: clock out (closes the open report and calculates the duration).
router.post('/:businessId/clock-out', anyMember, async (req, res) => {
  try {
    const open = await req.supabase
      .from('work_hours')
      .select('*')
      .eq('business_id', req.params.businessId)
      .eq('user_id', req.userId)
      .eq('status', 'open')
      .maybeSingle();
    if (open.error) throw new Error(open.error.message);
    if (!open.data) return res.status(409).json({ ok: false, error: 'אין דיווח פתוח לסגירה - יש לדווח כניסה קודם' });

    const start = new Date(open.data.start_at);
    const end = new Date(Math.max(Date.now(), start.getTime() + 1000));
    const duration = minutesBetween(start, end);
    if (duration > MAX_SHIFT_MINUTES) {
      return res.status(409).json({
        ok: false,
        error: 'הדיווח הפתוח נמשך יותר מ-24 שעות. יש למחוק אותו ולהזין את השעות ידנית'
      });
    }

    // The status condition makes a double click safe: only one request can close the report.
    const { data, error } = await req.supabase
      .from('work_hours')
      .update({
        end_at: end.toISOString(),
        duration_minutes: duration,
        status: 'pending',
        updated_at: new Date().toISOString()
      })
      .eq('id', open.data.id)
      .eq('user_id', req.userId)
      .eq('status', 'open')
      .select();
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) {
      return res.status(409).json({ ok: false, error: 'הדיווח כבר נסגר' });
    }
    res.json({ ok: true, report: data[0] });
  } catch (err) {
    fail(res, err);
  }
});

// US 369: manual report (date, start time, end time). Created as "pending approval".
router.post('/:businessId/manual', anyMember, async (req, res) => {
  const check = validateReportInput(req.body || {});
  if (!check.valid) return res.status(400).json({ ok: false, error: check.error });

  try {
    const own = await loadOwnReports(req, req.params.businessId);
    const clash = findOverlap(own, check.value.start_at, check.value.end_at);
    if (clash) return res.status(409).json({ ok: false, error: overlapMessage(clash) });

    const { data, error } = await req.supabase
      .from('work_hours')
      .insert([{
        business_id: req.params.businessId,
        user_id: req.userId,
        source: 'manual',
        status: 'pending',
        ...check.value
      }])
      .select()
      .single();
    if (error) throw new Error(error.message);
    res.status(201).json({ ok: true, report: data });
  } catch (err) {
    fail(res, err);
  }
});

// US 374: edit a report that was not approved yet. After the edit it waits for the manager again.
router.put('/:businessId/:id', anyMember, async (req, res) => {
  const check = validateReportInput(req.body || {});
  if (!check.valid) return res.status(400).json({ ok: false, error: check.error });

  try {
    const report = await findOwnReport(req, req.params.businessId, req.params.id);
    if (!report) return res.status(404).json({ ok: false, error: 'הדיווח לא נמצא' });
    if (!isEditable(report)) return res.status(409).json({ ok: false, error: editBlockedReason(report) });

    const own = await loadOwnReports(req, req.params.businessId);
    const clash = findOverlap(own, check.value.start_at, check.value.end_at, { ignoreId: report.id });
    if (clash) return res.status(409).json({ ok: false, error: overlapMessage(clash) });

    const { data, error } = await req.supabase
      .from('work_hours')
      .update({
        ...check.value,
        status: 'pending',
        reviewed_by: null,
        reviewed_at: null,
        updated_at: new Date().toISOString()
      })
      .eq('id', report.id)
      .eq('user_id', req.userId)
      .eq('status', 'pending')
      .select();
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) {
      return res.status(409).json({ ok: false, error: 'הדיווח כבר טופל ואינו ניתן לעריכה' });
    }
    res.json({ ok: true, report: data[0] });
  } catch (err) {
    fail(res, err);
  }
});

// US 374: delete a report that was not approved yet.
router.delete('/:businessId/:id', anyMember, async (req, res) => {
  try {
    const report = await findOwnReport(req, req.params.businessId, req.params.id);
    if (!report) return res.status(404).json({ ok: false, error: 'הדיווח לא נמצא' });
    if (!isDeletable(report)) {
      return res.status(409).json({ ok: false, error: 'לא ניתן למחוק דיווח שכבר טופל על ידי המנהל' });
    }

    const { data, error } = await req.supabase
      .from('work_hours')
      .delete()
      .eq('id', report.id)
      .eq('user_id', req.userId)
      .in('status', ['open', 'pending'])
      .select();
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) {
      return res.status(409).json({ ok: false, error: 'הדיווח כבר טופל ואינו ניתן למחיקה' });
    }
    res.json({ ok: true });
  } catch (err) {
    fail(res, err);
  }
});

// Manager decision on a pending report (approve / reject).
router.put('/:businessId/:id/review', managerOnly, async (req, res) => {
  const decision = req.body && req.body.decision;
  if (decision !== 'approve' && decision !== 'reject') {
    return res.status(400).json({ ok: false, error: 'החלטה לא תקינה (approve / reject)' });
  }

  try {
    const { data, error } = await req.supabase
      .from('work_hours')
      .update({
        status: decision === 'approve' ? 'approved' : 'rejected',
        reviewed_by: req.userId,
        reviewed_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      })
      .eq('id', req.params.id)
      .eq('business_id', req.params.businessId)
      .eq('status', 'pending')
      .select();
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) {
      return res.status(409).json({ ok: false, error: 'הדיווח לא נמצא או שכבר טופל' });
    }
    await logSecurityEvent(req.supabase, {
      userId: req.userId,
      action: decision === 'approve' ? 'WORK_HOURS_APPROVED' : 'WORK_HOURS_REJECTED',
      resource: `work_hours:${req.params.id}`,
      details: `business:${req.params.businessId}`
    });
    res.json({ ok: true, report: data[0] });
  } catch (err) {
    fail(res, err);
  }
});

module.exports = router;
