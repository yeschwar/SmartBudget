const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const authRouter = require('../routes/auth');

const { validateRegistration, validateLogin, authClientFactory } = authRouter.helpers;

// ==========================================
// 1. בדיקות יחידה לוולידציה
// ==========================================

describe('Auth - Unit Tests (Validation)', () => {
  it('validateRegistration: דוחה אימייל לא תקין וסיסמה קצרה או ארוכה מדי', () => {
    assert.equal(validateRegistration({ email: '', password: '12345678' }).valid, false);
    assert.equal(validateRegistration({ email: 'abc', password: '12345678' }).valid, false);
    assert.equal(validateRegistration({ email: 'a@b', password: '12345678' }).valid, false);
    assert.equal(validateRegistration({ email: 'a@b.com', password: '1234567' }).valid, false);
    assert.equal(validateRegistration({ email: 'a@b.com', password: 'x'.repeat(73) }).valid, false);
    assert.equal(validateRegistration({}).valid, false);
    assert.equal(validateRegistration(undefined).valid, false);
  });

  it('validateRegistration: מאשר קלט תקין ומנרמל אימייל (רווחים ואותיות קטנות)', () => {
    const res = validateRegistration({ email: '  Aaron@Example.COM ', password: 'password123', usage_mode: 'household' });
    assert.equal(res.valid, true);
    assert.deepEqual(res.value, {
      email: 'aaron@example.com',
      password: 'password123',
      usage_mode: 'household'
    });
  });

  it('validateRegistration: usage mode is mandatory and must be household or business (US 18)', () => {
    const base = { email: 'a@b.com', password: 'password123' };
    assert.equal(validateRegistration(base).valid, false);
    assert.equal(validateRegistration({ ...base, usage_mode: '' }).valid, false);
    assert.equal(validateRegistration({ ...base, usage_mode: 'enterprise' }).valid, false);
    assert.equal(validateRegistration({ ...base, usage_mode: 'business' }).valid, true);
    assert.equal(validateRegistration({ ...base, usage_mode: 'household' }).valid, true);
  });

  it('validateLogin: דורש אימייל תקין וסיסמה לא ריקה', () => {
    assert.equal(validateLogin({ email: 'a@b.com', password: '' }).valid, false);
    assert.equal(validateLogin({ email: 'not-an-email', password: 'x' }).valid, false);
    assert.equal(validateLogin({ email: 'a@b.com', password: 'x' }).valid, true);
  });
});

// ==========================================
// 2. בדיקות נתיבים עם Supabase מדומה (בלי גישה לרשת או לבסיס הנתונים)
// ==========================================

describe('Auth - API Routes (mocked Supabase Auth)', () => {
  let server;
  let baseUrl;
  let originalCreate;
  let fakeAuth;
  let originalLog;
  let originalError;

  before(async () => {
    originalCreate = authClientFactory.create;
    originalLog = console.log;
    originalError = console.error;
    console.log = () => {};
    console.error = () => {};

    const app = express();
    app.use(express.json());
    app.use('/api/auth', authRouter);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}/api/auth`;
  });

  after(async () => {
    authClientFactory.create = originalCreate;
    console.log = originalLog;
    console.error = originalError;
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    fakeAuth = {};
    authClientFactory.create = () => ({ auth: fakeAuth });
  });

  async function post(path, body) {
    const res = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return { status: res.status, body: await res.json() };
  }

  it('POST /register: קלט לא תקין מחזיר 400 ולא פונה ל-Supabase', async () => {
    let called = false;
    fakeAuth.signUp = async () => {
      called = true;
      return {};
    };
    const res = await post('/register', { email: 'bad', password: '12345678', usage_mode: 'household' });
    assert.equal(res.status, 400);
    assert.equal(res.body.ok, false);
    assert.equal(called, false);
  });

  it('POST /register: הצלחה בלי session מחזירה 201 עם needsConfirmation ובלי סיסמה', async () => {
    fakeAuth.signUp = async ({ email }) => ({
      data: { user: { id: 'u-1', email, identities: [{ id: 'i-1' }] }, session: null },
      error: null
    });
    const res = await post('/register', { email: 'New@Example.com', password: 'password123', usage_mode: 'household' });
    assert.equal(res.status, 201);
    assert.deepEqual(res.body, {
      ok: true,
      user: { id: 'u-1', email: 'new@example.com' },
      needsConfirmation: true
    });
    assert.equal(JSON.stringify(res.body).includes('password123'), false);
  });

  it('POST /register: missing usage mode returns 400 and does not call Supabase (US 18)', async () => {
    let called = false;
    fakeAuth.signUp = async () => {
      called = true;
      return {};
    };
    const res = await post('/register', { email: 'a@b.com', password: 'password123' });
    assert.equal(res.status, 400);
    assert.equal(called, false);
  });

  it('POST /register: sends the usage mode as auth metadata (US 18)', async () => {
    let received;
    fakeAuth.signUp = async (args) => {
      received = args;
      return {
        data: { user: { id: 'u-9', email: args.email, identities: [{ id: 'i-9' }] }, session: null },
        error: null
      };
    };
    const res = await post('/register', { email: 'biz@example.com', password: 'password123', usage_mode: 'business' });
    assert.equal(res.status, 201);
    assert.deepEqual(received.options, { data: { usage_mode: 'business' } });
  });

  it('POST /register: הצלחה עם session (אישור אימייל כבוי) מחזירה needsConfirmation=false', async () => {
    fakeAuth.signUp = async ({ email }) => ({
      data: { user: { id: 'u-2', email, identities: [{ id: 'i-2' }] }, session: { access_token: 't' } },
      error: null
    });
    const res = await post('/register', { email: 'a@b.com', password: 'password123', usage_mode: 'household' });
    assert.equal(res.status, 201);
    assert.equal(res.body.needsConfirmation, false);
    assert.equal(res.body.session, undefined);
  });

  it('POST /register: אימייל קיים (identities ריק) מחזיר 409', async () => {
    fakeAuth.signUp = async ({ email }) => ({
      data: { user: { id: 'u-3', email, identities: [] }, session: null },
      error: null
    });
    const res = await post('/register', { email: 'a@b.com', password: 'password123', usage_mode: 'household' });
    assert.equal(res.status, 409);
  });

  it('POST /register: שגיאת user_already_exists מ-Supabase מחזירה 409', async () => {
    fakeAuth.signUp = async () => ({
      data: {},
      error: { code: 'user_already_exists', status: 422, message: 'User already registered' }
    });
    const res = await post('/register', { email: 'a@b.com', password: 'password123', usage_mode: 'household' });
    assert.equal(res.status, 409);
  });

  it('POST /register: חריגה מהרשת מחזירה 500 ולא מפילה את השרת', async () => {
    fakeAuth.signUp = async () => {
      throw new Error('network down');
    };
    const res = await post('/register', { email: 'a@b.com', password: 'password123', usage_mode: 'household' });
    assert.equal(res.status, 500);
    assert.equal(res.body.ok, false);
  });

  it('POST /login: פרטים שגויים מחזירים 401 עם הודעה כללית', async () => {
    fakeAuth.signInWithPassword = async () => ({
      data: {},
      error: { code: 'invalid_credentials', status: 400, message: 'Invalid login credentials' }
    });
    const res = await post('/login', { email: 'a@b.com', password: 'wrong' });
    assert.equal(res.status, 401);
    assert.equal(res.body.error, 'אימייל או סיסמה שגויים');
  });

  it('POST /login: אימייל שלא אושר מחזיר 403', async () => {
    fakeAuth.signInWithPassword = async () => ({
      data: {},
      error: { code: 'email_not_confirmed', status: 400, message: 'Email not confirmed' }
    });
    const res = await post('/login', { email: 'a@b.com', password: 'password123' });
    assert.equal(res.status, 403);
  });

  it('POST /login: הצלחה מחזירה רק id ו-email של המשתמש', async () => {
    fakeAuth.signInWithPassword = async ({ email }) => ({
      data: { user: { id: 'u-9', email, role: 'authenticated' }, session: { access_token: 'secret-token' } },
      error: null
    });
    const res = await post('/login', { email: 'a@b.com', password: 'password123' });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true, user: { id: 'u-9', email: 'a@b.com' } });
    assert.equal(JSON.stringify(res.body).includes('secret-token'), false);
  });

  it('POST /login: שדות חסרים מחזירים 400', async () => {
    const res = await post('/login', { email: 'a@b.com' });
    assert.equal(res.status, 400);
  });
});
