const test = require('node:test');
const assert = require('node:assert/strict');
const { logServerError, logAuditEvent } = require('../middleware/requestLogger');
const { checkSystemHealth } = require('../routes/monitoring');
const { parsePagination, calculateP95 } = require('../services/performanceService');

test('US 81: checkSystemHealth responds under 1 second with server and DB status', async () => {
  const mockSupabase = {
    from() {
      return {
        select() {
          return {
            limit() {
              return Promise.resolve({ data: [{ status: 'OK' }], error: null });
            },
          };
        },
      };
    },
  };

  const t0 = Date.now();
  const health = await checkSystemHealth(mockSupabase);
  const elapsed = Date.now() - t0;

  assert.equal(health.ok, true);
  assert.equal(health.status, 'healthy');
  assert.equal(health.database, 'up');
  assert.ok(elapsed < 1000, `Expected response under 1000ms, got ${elapsed}ms`);
});

test('US 81: logServerError records timestamp, requestId and errorType', async () => {
  const insertedErrors = [];
  const mockSupabase = {
    from(table) {
      return {
        insert(row) {
          if (table === 'system_error_logs') insertedErrors.push(row);
          return Promise.resolve({ error: null });
        },
      };
    },
  };

  const err = new TypeError('Invalid payload structure');
  const logged = await logServerError(mockSupabase, err, {
    requestId: 'req-abc-123',
    originalUrl: '/api/notifications/test',
  });

  assert.equal(logged.requestId, 'req-abc-123');
  assert.equal(logged.errorType, 'TypeError');
  assert.ok(logged.timestamp);
  assert.equal(insertedErrors.length, 1);
  assert.equal(insertedErrors[0].request_id, 'req-abc-123');
});

test('US 81: logAuditEvent writes sensitive actions to security_audit_logs', async () => {
  const audits = [];
  const mockSupabase = {
    from(table) {
      return {
        insert(row) {
          if (table === 'security_audit_logs') audits.push(row);
          return Promise.resolve({ error: null });
        },
      };
    },
  };

  await logAuditEvent(mockSupabase, {
    userId: 'user-1',
    action: 'ROLE_PERMISSION_CHANGED',
    resource: '/api/business/role',
    details: 'עדכון הרשאה',
    requestId: 'req-999',
  });

  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, 'ROLE_PERMISSION_CHANGED');
  assert.equal(audits[0].request_id, 'req-999');
});

test('US 76: pagination helper and P95 percentile calculation work accurately', () => {
  const p = parsePagination({ page: '3', limit: '25' });
  assert.deepEqual(p, { page: 3, limit: 25, from: 50, to: 74 });

  // מגבלת מקסימום 100 רשומות לעמוד
  const capped = parsePagination({ page: '-2', limit: '500' });
  assert.deepEqual(capped, { page: 1, limit: 100, from: 0, to: 99 });

  const sampleLatencies = Array.from({ length: 100 }, (_, i) => (i + 1) * 10); // 10ms..1000ms
  const p95 = calculateP95(sampleLatencies);
  assert.equal(p95, 950);
  assert.ok(p95 <= 2000);
});