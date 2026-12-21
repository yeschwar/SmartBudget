const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const usageModeRouter = require('../routes/usageMode');
const { isValidUsageMode } = require('../services/usageMode');

// Minimal in-memory stand-in for the user_profiles table.
function createMockSupabase() {
  const rows = [];
  return {
    rows,
    from() {
      let mode = 'select';
      let payload = null;
      let userId = null;
      let single = null;
      const b = {
        select() {
          return b;
        },
        upsert(list) {
          mode = 'upsert';
          payload = list[0];
          return b;
        },
        eq(_col, val) {
          userId = val;
          return b;
        },
        single() {
          single = 'single';
          return b;
        },
        maybeSingle() {
          single = 'maybe';
          return b;
        },
        then(resolve) {
          if (mode === 'upsert') {
            const existing = rows.find((r) => r.user_id === payload.user_id);
            if (existing) Object.assign(existing, payload);
            else rows.push({ ...payload });
            const saved = rows.find((r) => r.user_id === payload.user_id);
            return resolve({ data: { ...saved }, error: null });
          }
          const found = rows.find((r) => r.user_id === userId);
          return resolve({ data: found ? { ...found } : null, error: null });
        }
      };
      return b;
    }
  };
}

describe('Usage mode - helpers', () => {
  it('accepts only household and business', () => {
    assert.equal(isValidUsageMode('household'), true);
    assert.equal(isValidUsageMode('business'), true);
    assert.equal(isValidUsageMode('Business'), false);
    assert.equal(isValidUsageMode(''), false);
    assert.equal(isValidUsageMode(null), false);
    assert.equal(isValidUsageMode(undefined), false);
  });
});

describe('Usage mode - API (US 18)', () => {
  let server;
  let baseUrl;
  let db;
  const headers = { 'Content-Type': 'application/json', 'x-user-id': 'user-aaron' };

  beforeEach(async () => {
    db = createMockSupabase();
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.supabase = db;
      req.userId = req.headers['x-user-id'] || null;
      next();
    });
    app.use('/api/usage-mode', usageModeRouter);
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}/api/usage-mode`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  it('requires authentication', async () => {
    assert.equal((await fetch(baseUrl)).status, 401);
    assert.equal((await fetch(baseUrl, { method: 'PUT', body: '{}' })).status, 401);
  });

  it('returns null when the user has not chosen a mode yet', async () => {
    const body = await (await fetch(baseUrl, { headers })).json();
    assert.equal(body.usage_mode, null);
    assert.deepEqual(body.available_modes, ['household', 'business']);
  });

  it('saves a mode and lets the user change it later in the settings', async () => {
    const first = await fetch(baseUrl, { method: 'PUT', headers, body: JSON.stringify({ usage_mode: 'household' }) });
    assert.equal(first.status, 200);
    assert.equal((await (await fetch(baseUrl, { headers })).json()).usage_mode, 'household');

    const second = await fetch(baseUrl, { method: 'PUT', headers, body: JSON.stringify({ usage_mode: 'business' }) });
    assert.equal(second.status, 200);
    assert.equal((await (await fetch(baseUrl, { headers })).json()).usage_mode, 'business');
    assert.equal(db.rows.length, 1);
  });

  it('rejects an invalid mode and keeps the previous one', async () => {
    await fetch(baseUrl, { method: 'PUT', headers, body: JSON.stringify({ usage_mode: 'business' }) });
    const bad = await fetch(baseUrl, { method: 'PUT', headers, body: JSON.stringify({ usage_mode: 'enterprise' }) });
    assert.equal(bad.status, 400);
    assert.equal((await (await fetch(baseUrl, { headers })).json()).usage_mode, 'business');
  });

  it('keeps each user mode separate', async () => {
    await fetch(baseUrl, { method: 'PUT', headers, body: JSON.stringify({ usage_mode: 'business' }) });
    const other = await (await fetch(baseUrl, { headers: { ...headers, 'x-user-id': 'someone-else' } })).json();
    assert.equal(other.usage_mode, null);
  });
});
