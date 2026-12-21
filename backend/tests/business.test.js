const test = require('node:test');
const assert = require('node:assert/strict');
const businessRouter = require('../routes/business');
const {
  ROLE_HIERARCHY,
  hasRolePrivilege,
  requireBusinessRole,
} = require('../middleware/rbac');

const {
  normalizeEmail,
  isValidEmail,
  hashToken,
  generateRawToken,
} = businessRouter.helpers;

// יצירת אובייקט מדומה (Mock) לבדיקת Middleware של Express ו-Supabase
function createMockEnv({ membership = null, dbError = null } = {}) {
  const auditLogs = [];

  const mockSupabase = {
    from(table) {
      if (table === 'business_members') {
        return {
          select() { return this; },
          eq() { return this; },
          async maybeSingle() {
            return { data: membership, error: dbError };
          },
        };
      }
      if (table === 'security_audit_logs') {
        return {
          async insert(row) {
            auditLogs.push(row);
            return { error: null };
          },
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  };

  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };

  return { mockSupabase, res, auditLogs };
}

test('Invitation helpers normalize/validate emails and generate SHA-256 token hashes', () => {
  assert.equal(normalizeEmail('  Manager@Biz.CO.IL '), 'manager@biz.co.il');
  assert.equal(isValidEmail('employee@company.com'), true);
  assert.equal(isValidEmail('not-an-email'), false);

  const raw1 = generateRawToken();
  const raw2 = generateRawToken();
  assert.equal(raw1.length, 64);
  assert.notEqual(raw1, raw2);
  assert.equal(hashToken(raw1), hashToken(raw1));
  assert.notEqual(hashToken(raw1), raw1);
});

test('Role hierarchy enforces owner > manager > employee', () => {
  assert.equal(ROLE_HIERARCHY.owner > ROLE_HIERARCHY.manager, true);
  assert.equal(ROLE_HIERARCHY.manager > ROLE_HIERARCHY.employee, true);
  assert.equal(hasRolePrivilege('owner', 'manager'), true);
  assert.equal(hasRolePrivilege('manager', 'employee'), true);
  assert.equal(hasRolePrivilege('employee', 'manager'), false);
  assert.equal(hasRolePrivilege('manager', 'owner'), false);
});

test('requireBusinessRole rejects unauthenticated requests with 401', async () => {
  const { mockSupabase, res } = createMockEnv();
  const req = { userId: null, params: { businessId: 'biz-1' }, supabase: mockSupabase };
  let nextCalled = false;

  await requireBusinessRole(['owner'])(req, res, () => { nextCalled = true; });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.ok, false);
});

test('requireBusinessRole blocks IDOR access (non-member) with 403 and logs audit event', async () => {
  const { mockSupabase, res, auditLogs } = createMockEnv({ membership: null });
  const req = {
    userId: 'attacker-user-99',
    params: { businessId: 'biz-secret-1' },
    method: 'GET',
    originalUrl: '/api/business/biz-secret-1',
    supabase: mockSupabase,
  };
  let nextCalled = false;

  await requireBusinessRole(['owner', 'manager', 'employee'])(req, res, () => { nextCalled = true; });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'IDOR_FORBIDDEN');
  assert.equal(auditLogs.length, 1);
  assert.equal(auditLogs[0].action, 'IDOR_ACCESS_BLOCKED');
  assert.equal(auditLogs[0].user_id, 'attacker-user-99');
});

test('requireBusinessRole blocks employee from owner-only action (RBAC 403) and logs event', async () => {
  const { mockSupabase, res, auditLogs } = createMockEnv({
    membership: { id: 'mem-1', business_id: 'biz-1', user_id: 'emp-1', role: 'employee' },
  });
  const req = {
    userId: 'emp-1',
    params: { businessId: 'biz-1' },
    method: 'POST',
    originalUrl: '/api/business/biz-1/invite',
    supabase: mockSupabase,
  };
  let nextCalled = false;

  await requireBusinessRole(['owner', 'manager'])(req, res, () => { nextCalled = true; });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'RBAC_FORBIDDEN');
  assert.equal(auditLogs.length, 1);
  assert.equal(auditLogs[0].action, 'RBAC_PERMISSION_DENIED');
});

test('requireBusinessRole allows authorized owner and attaches membership to req', async () => {
  const membership = { id: 'mem-owner', business_id: 'biz-1', user_id: 'owner-1', role: 'owner' };
  const { mockSupabase, res, auditLogs } = createMockEnv({ membership });
  const req = {
    userId: 'owner-1',
    params: { businessId: 'biz-1' },
    supabase: mockSupabase,
  };
  let nextCalled = false;

  await requireBusinessRole(['owner'])(req, res, () => { nextCalled = true; });

  assert.equal(nextCalled, true);
  assert.deepEqual(req.membership, membership);
  assert.equal(auditLogs.length, 0);
});