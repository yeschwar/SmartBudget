const express = require('express');
const { createClient } = require('@supabase/supabase-js');
const { isValidUsageMode } = require('../services/usageMode');
const router = express.Router();

// ==========================================
// לוגר מובנה (לא מתעד סיסמאות ולא כתובות אימייל)
// ==========================================

function logAuthEvent(level, action, details = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    module: 'auth',
    level,
    action,
    ...details
  };
  if (level === 'ERROR') {
    console.error(JSON.stringify(entry));
  } else {
    console.log(JSON.stringify(entry));
  }
}

// ==========================================
// לקוח Supabase ייעודי לאימות.
// נוצר מחדש בכל בקשה ובלי שמירת session, כדי שהתחברות של משתמש אחד
// לא תשנה את החיבור המשותף (req.supabase) שבו משתמשים שאר המודולים.
// ==========================================

const authClientFactory = {
  create() {
    return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    });
  }
};

// ==========================================
// פונקציות עזר טהורות לוולידציה (מיוצאות גם לבדיקות יחידה)
// ==========================================

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 72;

function normalizeEmail(raw) {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function isValidEmail(email) {
  return email.length > 0 && email.length <= 254 && EMAIL_REGEX.test(email);
}

function validateRegistration(payload) {
  const email = normalizeEmail(payload?.email);
  const password = typeof payload?.password === 'string' ? payload.password : '';

  if (!isValidEmail(email)) {
    return { valid: false, error: 'יש להזין כתובת אימייל תקינה' };
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return { valid: false, error: `הסיסמה חייבת להכיל לפחות ${MIN_PASSWORD_LENGTH} תווים` };
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return { valid: false, error: `הסיסמה ארוכה מדי (עד ${MAX_PASSWORD_LENGTH} תווים)` };
  }
  // The usage mode (household / business) is mandatory at registration.
  const usageMode = typeof payload?.usage_mode === 'string' ? payload.usage_mode : '';
  if (!isValidUsageMode(usageMode)) {
    return { valid: false, error: 'יש לבחור מצב שימוש: משק בית או עסקי' };
  }
  return { valid: true, value: { email, password, usage_mode: usageMode } };
}

function validateLogin(payload) {
  const email = normalizeEmail(payload?.email);
  const password = typeof payload?.password === 'string' ? payload.password : '';

  if (!isValidEmail(email)) {
    return { valid: false, error: 'יש להזין כתובת אימייל תקינה' };
  }
  if (!password) {
    return { valid: false, error: 'יש להזין סיסמה' };
  }
  return { valid: true, value: { email, password } };
}

function publicUser(user) {
  return { id: user.id, email: user.email };
}

// ==========================================
// נתיבים
// ==========================================

router.get('/status', (req, res) => {
  res.json({ ok: true, message: 'Auth API ready' });
});

// User Story: הרשמה עם אימייל וסיסמה
router.post('/register', async (req, res) => {
  const validation = validateRegistration(req.body);
  if (!validation.valid) {
    return res.status(400).json({ ok: false, error: validation.error });
  }

  try {
    const { email, password, usage_mode } = validation.value;
    const { data, error } = await authClientFactory.create().auth.signUp({
      email,
      password,
      // Kept in the auth metadata as a backup of the chosen mode.
      options: { data: { usage_mode } }
    });

    if (error) {
      const message = String(error.message || '').toLowerCase();
      if (error.code === 'user_already_exists' || message.includes('already registered')) {
        return res.status(409).json({ ok: false, error: 'כתובת האימייל הזו כבר רשומה במערכת' });
      }
      if (error.code === 'weak_password') {
        return res.status(400).json({ ok: false, error: 'הסיסמה חלשה מדי, יש לבחור סיסמה חזקה יותר' });
      }
      if (error.code === 'over_email_send_rate_limit' || error.status === 429) {
        return res.status(429).json({ ok: false, error: 'נשלחו יותר מדי בקשות, נסו שוב בעוד כמה דקות' });
      }
      logAuthEvent('ERROR', 'register_failed', { code: error.code, status: error.status });
      return res.status(500).json({ ok: false, error: 'ההרשמה נכשלה, נסו שוב מאוחר יותר' });
    }

    const user = data?.user;
    if (!user) {
      logAuthEvent('ERROR', 'register_no_user');
      return res.status(500).json({ ok: false, error: 'ההרשמה נכשלה, נסו שוב מאוחר יותר' });
    }

    // כשאישור אימייל מופעל ב-Supabase, אימייל קיים מחזיר "משתמש" עם identities ריק
    if (Array.isArray(user.identities) && user.identities.length === 0) {
      return res.status(409).json({ ok: false, error: 'כתובת האימייל הזו כבר רשומה במערכת' });
    }

    // Store the chosen usage mode on the profile (best effort: registration itself already succeeded).
    if (req.supabase) {
      const saved = await req.supabase
        .from('user_profiles')
        .upsert([{ user_id: user.id, usage_mode, updated_at: new Date().toISOString() }], { onConflict: 'user_id' });
      if (saved.error) {
        logAuthEvent('WARN', 'register_usage_mode_not_saved', { userId: user.id, code: saved.error.code });
      }
    }

    const needsConfirmation = !data.session;
    logAuthEvent('INFO', 'register_success', { userId: user.id, needsConfirmation });
    res.status(201).json({ ok: true, user: publicUser(user), needsConfirmation });
  } catch (err) {
    logAuthEvent('ERROR', 'register_exception', { message: err.message });
    res.status(500).json({ ok: false, error: 'שגיאת שרת, נסו שוב מאוחר יותר' });
  }
});

// User Story: התחברות למערכת
router.post('/login', async (req, res) => {
  const validation = validateLogin(req.body);
  if (!validation.valid) {
    return res.status(400).json({ ok: false, error: validation.error });
  }

  try {
    const { email, password } = validation.value;
    const { data, error } = await authClientFactory.create().auth.signInWithPassword({ email, password });

    if (error) {
      if (error.code === 'email_not_confirmed') {
        return res.status(403).json({ ok: false, error: 'יש לאשר את כתובת האימייל (קישור נשלח אליכם) לפני ההתחברות' });
      }
      if (error.code === 'invalid_credentials' || error.status === 400) {
        // הודעה כללית בכוונה, כדי לא לחשוף אם האימייל קיים במערכת
        logAuthEvent('WARN', 'login_rejected');
        return res.status(401).json({ ok: false, error: 'אימייל או סיסמה שגויים' });
      }
      logAuthEvent('ERROR', 'login_failed', { code: error.code, status: error.status });
      return res.status(500).json({ ok: false, error: 'ההתחברות נכשלה, נסו שוב מאוחר יותר' });
    }

    const user = data?.user;
    if (!user) {
      logAuthEvent('ERROR', 'login_no_user');
      return res.status(500).json({ ok: false, error: 'ההתחברות נכשלה, נסו שוב מאוחר יותר' });
    }

    logAuthEvent('INFO', 'login_success', { userId: user.id });
    res.json({ ok: true, user: publicUser(user) });
  } catch (err) {
    logAuthEvent('ERROR', 'login_exception', { message: err.message });
    res.status(500).json({ ok: false, error: 'שגיאת שרת, נסו שוב מאוחר יותר' });
  }
});

router.helpers = {
  validateRegistration,
  validateLogin,
  authClientFactory
};

module.exports = router;
