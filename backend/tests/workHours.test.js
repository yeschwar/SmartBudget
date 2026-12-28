const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const workHoursRouter = require('../routes/workHours');
const {
  validateReportInput,
  findOverlap,
  isEditable,
  isDeletable,
  monthRange,
  summarizeMonth,
  formatDuration,
  workDateFor
} = require('../services/workHours');
const { createFakeSupabase } = require('./helpers/fakeSupabase');

// Helper: an ISO time "daysAgo" days ago at the given UTC hour (always in the past).
function at(daysAgo, hour, minute = 0) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  d.setUTCHours(hour, minute, 0, 0);
  return d.toISOString();
}

// ==========================================
// Pure helpers
// ==========================================

describe('Work hours - validation (US 369)', () => {
  const now = new Date('2026-12-27T12:00:00Z');

  it('accepts a valid report and calculates the duration and the work date', () => {
    const res = validateReportInput({ start_at: '2026-12-20T07:00:00Z', end_at: '2026-12-20T15:30:00Z' }, { now });
    assert.equal(res.valid, true);
    assert.equal(res.value.duration_minutes, 510);
    assert.equal(res.value.work_date, '2026-12-20');
  });

  it('requires the end to be after the start', () => {
    const same = validateReportInput({ start_at: '2026-12-20T07:00:00Z', end_at: '2026-12-20T07:00:00Z' }, { now });
    const before = validateReportInput({ start_at: '2026-12-20T09:00:00Z', end_at: '2026-12-20T07:00:00Z' }, { now });
    assert.equal(same.valid, false);
    assert.equal(before.valid, false);
    assert.match(before.error, /אחרי שעת ההתחלה/);
  });

  it('rejects missing or invalid times, future hours and reports longer than 24 hours', () => {
    assert.equal(validateReportInput({}, { now }).valid, false);
    assert.equal(validateReportInput({ start_at: 'abc', end_at: 'def' }, { now }).valid, false);
    assert.equal(validateReportInput({ start_at: '2026-12-28T07:00:00Z', end_at: '2026-12-28T09:00:00Z' }, { now }).valid, false);
    assert.equal(validateReportInput({ start_at: '2026-12-18T07:00:00Z', end_at: '2026-12-20T09:00:00Z' }, { now }).valid, false);
  });

  it('uses the Israel calendar day as the work date', () => {
    assert.equal(workDateFor(new Date('2026-12-27T22:30:00Z')), '2026-12-28');
  });
});

describe('Work hours - overlap, editing and summary', () => {
  const reports = [
    { id: 'a', status: 'approved', start_at: '2026-12-20T07:00:00Z', end_at: '2026-12-20T11:00:00Z', work_date: '2026-12-20', duration_minutes: 240 },
    { id: 'b', status: 'rejected', start_at: '2026-12-21T07:00:00Z', end_at: '2026-12-21T11:00:00Z', work_date: '2026-12-21', duration_minutes: 240 },
    { id: 'c', status: 'pending', start_at: '2026-12-22T07:00:00Z', end_at: '2026-12-22T09:30:00Z', work_date: '2026-12-22', duration_minutes: 150 },
    { id: 'd', status: 'open', start_at: '2026-12-23T07:00:00Z', end_at: null, work_date: '2026-12-23', duration_minutes: null }
  ];

  it('detects overlapping reports, but not touching ones', () => {
    assert.equal(findOverlap(reports, '2026-12-20T10:00:00Z', '2026-12-20T12:00:00Z').id, 'a');
    assert.equal(findOverlap(reports, '2026-12-20T11:00:00Z', '2026-12-20T12:00:00Z'), null);
  });

  it('ignores rejected reports and the report being edited', () => {
    assert.equal(findOverlap(reports, '2026-12-21T08:00:00Z', '2026-12-21T09:00:00Z'), null);
    assert.equal(findOverlap(reports, '2026-12-22T08:00:00Z', '2026-12-22T09:00:00Z', { ignoreId: 'c' }), null);
  });

  it('treats an open report as running until now', () => {
    assert.equal(findOverlap(reports, '2026-12-23T12:00:00Z', '2026-12-23T13:00:00Z').id, 'd');
  });

  it('allows editing only pending reports (US 374)', () => {
    assert.equal(isEditable(reports[2]), true);
    assert.equal(isEditable(reports[0]), false);
    assert.equal(isEditable(reports[1]), false);
    assert.equal(isEditable(reports[3]), false);
    assert.equal(isDeletable(reports[3]), true);
    assert.equal(isDeletable(reports[0]), false);
  });

  it('builds month ranges, including December', () => {
    assert.deepEqual(monthRange('2026-12'), { from: '2026-12-01', to: '2027-01-01' });
    assert.deepEqual(monthRange('2026-02'), { from: '2026-02-01', to: '2026-03-01' });
    assert.equal(monthRange('2026-13'), null);
  });

  it('summarizes the month by status (US 379)', () => {
    const s = summarizeMonth(reports);
    assert.equal(s.approved_minutes, 240);
    assert.equal(s.pending_minutes, 150);
    assert.equal(s.rejected_minutes, 240);
    assert.equal(s.total_minutes, 390);
    assert.equal(s.reports_count, 3);
    assert.equal(s.days_count, 2);
    assert.equal(formatDuration(390), '6:30');
  });
});

// ==========================================
// Routes
// ==========================================

describe('Work hours routes (US 364 / 369 / 374 / 379)', () => {
  let server;
  let base;
  let fake;

  async function call(method, path, body, userId = 'emp-1') {
    const headers = { 'Content-Type': 'application/json' };
    if (userId) headers['x-user-id'] = userId;
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: await res.json() };
  }

  beforeEach(async () => {
    fake = createFakeSupabase(
      {
        business_members: [
          { id: 'm1', business_id: 'biz-1', user_id: 'emp-1', role: 'employee' },
          { id: 'm2', business_id: 'biz-1', user_id: 'emp-2', role: 'employee' },
          { id: 'm3', business_id: 'biz-1', user_id: 'mgr-1', role: 'manager' },
          { id: 'm4', business_id: 'biz-2', user_id: 'other', role: 'owner' }
        ],
        work_hours: [],
        security_audit_logs: []
      },
      { uniques: { work_hours: [] } }
    );
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      req.supabase = fake;
      req.userId = req.headers['x-user-id'] || null;
      next();
    });
    app.use('/api/work-hours', workHoursRouter);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}/api/work-hours`;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('blocks users who are not members of the business (IDOR) and anonymous users', async () => {
    assert.equal((await call('GET', '/biz-1', null, 'other')).status, 403);
    assert.equal((await call('POST', '/biz-1/clock-in', null, 'other')).status, 403);
    assert.equal((await call('GET', '/biz-1', null, null)).status, 401);
  });

  it('clock in opens a report with a start time, clock out closes it and calculates the duration (US 364)', async () => {
    const inRes = await call('POST', '/biz-1/clock-in');
    assert.equal(inRes.status, 201);
    assert.equal(inRes.json.report.status, 'open');
    assert.equal(inRes.json.report.end_at, null);

    // Pretend the shift started 2 hours ago.
    fake.tables.work_hours[0].start_at = new Date(Date.now() - 2 * 3600 * 1000).toISOString();

    const outRes = await call('POST', '/biz-1/clock-out');
    assert.equal(outRes.status, 200);
    assert.equal(outRes.json.report.status, 'pending');
    assert.ok(outRes.json.report.duration_minutes >= 119 && outRes.json.report.duration_minutes <= 121);
    assert.ok(outRes.json.report.end_at);
  });

  it('does not open a second report while one is open (US 364)', async () => {
    await call('POST', '/biz-1/clock-in');
    const again = await call('POST', '/biz-1/clock-in');
    assert.equal(again.status, 409);
    assert.equal(fake.tables.work_hours.length, 1);
  });

  it('clock out without an open report is refused, and a second clock out too', async () => {
    assert.equal((await call('POST', '/biz-1/clock-out')).status, 409);
    await call('POST', '/biz-1/clock-in');
    await call('POST', '/biz-1/clock-out');
    assert.equal((await call('POST', '/biz-1/clock-out')).status, 409);
  });

  it('a different employee can clock in at the same time', async () => {
    await call('POST', '/biz-1/clock-in', null, 'emp-1');
    assert.equal((await call('POST', '/biz-1/clock-in', null, 'emp-2')).status, 201);
  });

  it('creates a manual report as "pending approval" (US 369)', async () => {
    const res = await call('POST', '/biz-1/manual', { start_at: at(3, 7), end_at: at(3, 15, 30) });
    assert.equal(res.status, 201);
    assert.equal(res.json.report.status, 'pending');
    assert.equal(res.json.report.source, 'manual');
    assert.equal(res.json.report.duration_minutes, 510);
  });

  it('rejects an end time before the start time, and an overlapping report with a clear message (US 369)', async () => {
    const bad = await call('POST', '/biz-1/manual', { start_at: at(3, 9), end_at: at(3, 7) });
    assert.equal(bad.status, 400);
    assert.match(bad.json.error, /אחרי שעת ההתחלה/);

    await call('POST', '/biz-1/manual', { start_at: at(3, 7), end_at: at(3, 11) });
    const clash = await call('POST', '/biz-1/manual', { start_at: at(3, 10), end_at: at(3, 12) });
    assert.equal(clash.status, 409);
    assert.match(clash.json.error, /חופף/);
    assert.equal(fake.tables.work_hours.length, 1);
  });

  it('an overlap with another employee is allowed', async () => {
    await call('POST', '/biz-1/manual', { start_at: at(3, 7), end_at: at(3, 11) }, 'emp-1');
    assert.equal((await call('POST', '/biz-1/manual', { start_at: at(3, 8), end_at: at(3, 10) }, 'emp-2')).status, 201);
  });

  it('edits a pending report and keeps it pending for the manager (US 374)', async () => {
    const created = await call('POST', '/biz-1/manual', { start_at: at(3, 7), end_at: at(3, 11) });
    const id = created.json.report.id;
    const edited = await call('PUT', `/biz-1/${id}`, { start_at: at(3, 7), end_at: at(3, 12) });
    assert.equal(edited.status, 200);
    assert.equal(edited.json.report.duration_minutes, 300);
    assert.equal(edited.json.report.status, 'pending');
  });

  it('does not edit or delete an approved report (US 374)', async () => {
    const created = await call('POST', '/biz-1/manual', { start_at: at(3, 7), end_at: at(3, 11) });
    const id = created.json.report.id;
    const approve = await call('PUT', `/biz-1/${id}/review`, { decision: 'approve' }, 'mgr-1');
    assert.equal(approve.status, 200);

    const edit = await call('PUT', `/biz-1/${id}`, { start_at: at(3, 7), end_at: at(3, 12) });
    assert.equal(edit.status, 409);
    assert.match(edit.json.error, /שאושר/);
    assert.equal((await call('DELETE', `/biz-1/${id}`)).status, 409);
    assert.equal(fake.tables.work_hours[0].duration_minutes, 240);
  });

  it('deletes a pending report (US 374)', async () => {
    const created = await call('POST', '/biz-1/manual', { start_at: at(3, 7), end_at: at(3, 11) });
    const del = await call('DELETE', `/biz-1/${created.json.report.id}`);
    assert.equal(del.status, 200);
    assert.equal(fake.tables.work_hours.length, 0);
  });

  it('an employee cannot edit or delete the report of someone else', async () => {
    const created = await call('POST', '/biz-1/manual', { start_at: at(3, 7), end_at: at(3, 11) }, 'emp-2');
    const id = created.json.report.id;
    assert.equal((await call('PUT', `/biz-1/${id}`, { start_at: at(3, 7), end_at: at(3, 12) }, 'emp-1')).status, 404);
    assert.equal((await call('DELETE', `/biz-1/${id}`, null, 'emp-1')).status, 404);
    assert.equal(fake.tables.work_hours.length, 1);
  });

  it('lists my reports with status and a monthly summary, filtered by month (US 379)', async () => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - 3);
    const month = workDateFor(d).slice(0, 7);
    await call('POST', '/biz-1/manual', { start_at: at(3, 7), end_at: at(3, 9) });
    await call('POST', '/biz-1/manual', { start_at: at(2, 7), end_at: at(2, 10) });
    fake.tables.work_hours[0].status = 'approved';
    await call('POST', '/biz-1/manual', { start_at: at(2, 12), end_at: at(2, 13) }, 'emp-2');

    const res = await call('GET', `/biz-1?month=${month}`);
    assert.equal(res.status, 200);
    assert.equal(res.json.reports.length, 2);
    assert.equal(res.json.summary.approved_minutes, 120);
    assert.equal(res.json.summary.pending_minutes, 180);
    assert.equal(res.json.summary.total_minutes, 300);

    const empty = await call('GET', '/biz-1?month=2020-01');
    assert.equal(empty.json.reports.length, 0);
    assert.equal(empty.json.summary.total_minutes, 0);
    assert.equal((await call('GET', '/biz-1?month=2026-13')).status, 400);
  });

  it('only managers see the team and approve or reject reports', async () => {
    const created = await call('POST', '/biz-1/manual', { start_at: at(3, 7), end_at: at(3, 11) });
    const id = created.json.report.id;

    assert.equal((await call('GET', '/biz-1/team/pending', null, 'emp-1')).status, 403);
    assert.equal((await call('PUT', `/biz-1/${id}/review`, { decision: 'approve' }, 'emp-1')).status, 403);

    const pending = await call('GET', '/biz-1/team/pending', null, 'mgr-1');
    assert.equal(pending.json.reports.length, 1);

    assert.equal((await call('PUT', `/biz-1/${id}/review`, { decision: 'maybe' }, 'mgr-1')).status, 400);
    const rejected = await call('PUT', `/biz-1/${id}/review`, { decision: 'reject' }, 'mgr-1');
    assert.equal(rejected.json.report.status, 'rejected');
    assert.equal((await call('PUT', `/biz-1/${id}/review`, { decision: 'approve' }, 'mgr-1')).status, 409);
  });

  it('returns a clean 500 when the database fails', async () => {
    fake.failOn('work_hours', 'select', 'db down');
    const res = await call('GET', '/biz-1');
    assert.equal(res.status, 500);
    assert.equal(res.json.ok, false);
  });
});
