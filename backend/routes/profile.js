const express = require('express');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const { sendPasswordResetEmail } = require('../services/emailService');

const router = express.Router();

// לקוח Admin של Supabase לפעולות ניהול משתמשים (עדכון סיסמה/אימייל ומחיקת חשבון)
function getAdminClient() {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is missing in environment variables');
  }
  return createClient(process.env.SUPABASE_URL, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

// לקוח רגיל לאימות סיסמה נוכחית בלי לשמור session
function getAnonClient() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

// ==========================================
// פונקציות עזר טהורות לוולידציה והצפנת טוקנים (מיוצאות גם לבדיקות יחידה)
// ==========================================

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(raw) {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function isValidEmail(email) {
  return email.length > 0 && email.length <= 254 && EMAIL_REGEX.test(email);
}

function validatePasswordComplexity(password) {
  if (typeof password !== 'string' || password.length < 8) {
    return { valid: false, error: 'הסיסמה חייבת להכיל לפחות 8 תווים' };
  }
  if (password.length > 72) {
    return { valid: false, error: 'הסיסמה ארוכה מדי (עד 72 תווים)' };
  }
  if (!/[A-Za-zא-ת]/.test(password) || !/[0-9]/.test(password)) {
    return { valid: false, error: 'הסיסמה חייבת לכלול לפחות אות אחת וספרה אחת' };
  }
  return { valid: true };
}

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

function generateRawToken() {
  return crypto.randomBytes(32).toString('hex');
}

async function verifyCurrentPassword(email, password) {
  if (!password || typeof password !== 'string') return false;
  const { error } = await getAnonClient().auth.signInWithPassword({ email, password });
  return !error;
}

async function bumpTokenVersion(supabase, userId) {
  const { data: existing } = await supabase
    .from('user_profiles')
    .select('token_version')
    .eq('user_id', userId)
    .maybeSingle();

  const nextVersion = (existing?.token_version || 1) + 1;
  await supabase.from('user_profiles').upsert(
    { user_id: userId, token_version: nextVersion, updated_at: new Date().toISOString() },
    { onConflict: 'user_id' }
  );
  return nextVersion;
}

// ==========================================
// User Story 5.2.1: בקשת איפוס סיסמה במייל
// ==========================================
router.post('/forgot-password', async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!isValidEmail(email)) {
    return res.status(400).json({ ok: false, error: 'יש להזין כתובת אימייל תקינה' });
  }

  // הודעה אחידה לחלוטין למניעת חשיפה האם האימייל קיים במערכת
  const genericResponse = {
    ok: true,
    message: 'אם כתובת האימייל קיימת במערכת, נשלח אליה קישור לאיפוס סיסמה (תקף ל-15 דקות).',
  };

  try {
    const admin = getAdminClient();
    const { data: listData, error: listErr } = await admin.auth.admin.listUsers({ perPage: 1000 });
    if (listErr) {
      console.error('forgot-password listUsers error:', listErr.message);
      return res.status(500).json({ ok: false, error: 'שגיאה בעיבוד הבקשה, נסה שוב מאוחר יותר' });
    }

    const user = (listData?.users || []).find((u) => normalizeEmail(u.email) === email);
    if (!user) {
      return res.json(genericResponse);
    }

    const rawToken = generateRawToken();
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    const { error: insertErr } = await req.supabase.from('password_resets').insert({
      user_id: user.id,
      token_hash: tokenHash,
      expires_at: expiresAt,
    });

    if (insertErr) {
      console.error('forgot-password insert error:', insertErr.message);
      return res.status(500).json({ ok: false, error: 'שגיאה ביצירת בקשת איפוס' });
    }

    const baseUrl = (process.env.APP_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
    const resetLink = `${baseUrl}/?resetToken=${rawToken}`;
    await sendPasswordResetEmail(email, resetLink);

    return res.json(genericResponse);
  } catch (err) {
    console.error('forgot-password exception:', err.message);
    return res.status(500).json({ ok: false, error: 'שגיאת שרת בשליחת בקשת האיפוס' });
  }
});

// ==========================================
// User Story 5.2.2: הגדרת סיסמה חדשה דרך הקישור
// ==========================================
router.post('/reset-password', async (req, res) => {
  const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (!rawToken) {
    return res.status(400).json({ ok: false, error: 'קישור האיפוס אינו תקין' });
  }

  const passCheck = validatePasswordComplexity(newPassword);
  if (!passCheck.valid) {
    return res.status(400).json({ ok: false, error: passCheck.error });
  }

  try {
    const tokenHash = hashToken(rawToken);
    const { data: resetRow, error: fetchErr } = await req.supabase
      .from('password_resets')
      .select('*')
      .eq('token_hash', tokenHash)
      .maybeSingle();

    if (fetchErr || !resetRow) {
      return res.status(400).json({ ok: false, error: 'קישור האיפוס אינו תקף' });
    }
    if (resetRow.used_at) {
      return res.status(400).json({ ok: false, error: 'קישור איפוס זה כבר נוצל בעבר' });
    }
    if (new Date(resetRow.expires_at) <= new Date()) {
      return res.status(400).json({ ok: false, error: 'פג תוקפו של קישור האיפוס, יש לבקש קישור חדש' });
    }

    const admin = getAdminClient();
    const { error: updateErr } = await admin.auth.admin.updateUserById(resetRow.user_id, {
      password: newPassword,
    });

    if (updateErr) {
      console.error('reset-password updateUser error:', updateErr.message);
      return res.status(500).json({ ok: false, error: 'עדכון הסיסמה נכשל' });
    }

    // סימון הטוקן כמשומש (חד-פעמי) וביטול כל הסשנים הקודמים
    await req.supabase
      .from('password_resets')
      .update({ used_at: new Date().toISOString() })
      .eq('id', resetRow.id);

    await bumpTokenVersion(req.supabase, resetRow.user_id);

    return res.json({ ok: true, message: 'הסיסמה עודכנה בהצלחה. כעת ניתן להתחבר עם הסיסמה החדשה.' });
  } catch (err) {
    console.error('reset-password exception:', err.message);
    return res.status(500).json({ ok: false, error: 'שגיאת שרת בהגדרת סיסמה חדשה' });
  }
});

// ==========================================
// User Story 5.2.3: שליפה ועריכת פרופיל משתמש
// ==========================================
router.get('/', async (req, res) => {
  if (!req.userId) {
    return res.status(401).json({ ok: false, error: 'משתמש לא מחובר' });
  }

  try {
    const admin = getAdminClient();
    const { data: userData, error: userErr } = await admin.auth.admin.getUserById(req.userId);
    if (userErr || !userData?.user) {
      return res.status(404).json({ ok: false, error: 'משתמש לא נמצא' });
    }

    const { data: prof } = await req.supabase
      .from('user_profiles')
      .select('full_name, token_version')
      .eq('user_id', req.userId)
      .maybeSingle();

    return res.json({
      ok: true,
      profile: {
        id: userData.user.id,
        email: userData.user.email,
        full_name: prof?.full_name || '',
        token_version: prof?.token_version || 1,
      },
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'שגיאה בטעינת פרטי הפרופיל' });
  }
});

router.put('/', async (req, res) => {
  if (!req.userId) {
    return res.status(401).json({ ok: false, error: 'משתמש לא מחובר' });
  }

  const fullName = typeof req.body?.full_name === 'string' ? req.body.full_name.trim() : undefined;
  const newEmail = req.body?.email !== undefined ? normalizeEmail(req.body.email) : undefined;
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  try {
    const admin = getAdminClient();
    const { data: userData, error: userErr } = await admin.auth.admin.getUserById(req.userId);
    if (userErr || !userData?.user) {
      return res.status(404).json({ ok: false, error: 'משתמש לא נמצא' });
    }

    const currentUser = userData.user;
    const emailChanged = newEmail !== undefined && newEmail !== normalizeEmail(currentUser.email);
    const passwordChanged = newPassword.length > 0;

    if (emailChanged && !isValidEmail(newEmail)) {
      return res.status(400).json({ ok: false, error: 'כתובת האימייל החדשה אינה תקינה' });
    }

    if (passwordChanged) {
      const passCheck = validatePasswordComplexity(newPassword);
      if (!passCheck.valid) {
        return res.status(400).json({ ok: false, error: passCheck.error });
      }
    }

    // שינוי אימייל או סיסמה מחייב אימות הסיסמה הנוכחית
    if (emailChanged || passwordChanged) {
      if (!currentPassword) {
        return res.status(400).json({ ok: false, error: 'יש להזין את הסיסמה הנוכחית כדי לשנות אימייל או סיסמה' });
      }
      const validPass = await verifyCurrentPassword(currentUser.email, currentPassword);
      if (!validPass) {
        return res.status(401).json({ ok: false, error: 'הסיסמה הנוכחית שגויה' });
      }
    }

    const authUpdates = {};
    if (emailChanged) {
      authUpdates.email = newEmail;
      authUpdates.email_confirm = true;
    }
    if (passwordChanged) {
      authUpdates.password = newPassword;
    }

    let updatedEmail = currentUser.email;
    if (Object.keys(authUpdates).length > 0) {
      const { data: updatedAuth, error: updErr } = await admin.auth.admin.updateUserById(req.userId, authUpdates);
      if (updErr) {
        return res.status(400).json({ ok: false, error: 'עדכון פרטי ההתחברות נכשל (ייתכן שהאימייל כבר תפוס)' });
      }
      updatedEmail = updatedAuth?.user?.email || updatedEmail;
    }

    let tokenVersion = 1;
    const { data: existingProf } = await req.supabase
      .from('user_profiles')
      .select('full_name, token_version')
      .eq('user_id', req.userId)
      .maybeSingle();

    tokenVersion = existingProf?.token_version || 1;
    if (passwordChanged) {
      tokenVersion += 1;
    }

    const finalFullName = fullName !== undefined ? fullName : (existingProf?.full_name || '');
    await req.supabase.from('user_profiles').upsert(
      {
        user_id: req.userId,
        full_name: finalFullName,
        token_version: tokenVersion,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    );

    return res.json({
      ok: true,
      message: 'פרטי הפרופיל עודכנו בהצלחה',
      profile: {
        id: req.userId,
        email: updatedEmail,
        full_name: finalFullName,
        token_version: tokenVersion,
      },
    });
  } catch (err) {
    console.error('update profile exception:', err.message);
    return res.status(500).json({ ok: false, error: 'שגיאת שרת בעדכון הפרופיל' });
  }
});

// ==========================================
// User Story 5.2.4: מחיקת חשבון לצמיתות
// ==========================================
router.delete('/', async (req, res) => {
  if (!req.userId) {
    return res.status(401).json({ ok: false, error: 'משתמש לא מחובר' });
  }

  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  if (!currentPassword) {
    return res.status(400).json({ ok: false, error: 'יש להזין סיסמה נוכחית לאישור מחיקת החשבון' });
  }

  try {
    const admin = getAdminClient();
    const { data: userData, error: userErr } = await admin.auth.admin.getUserById(req.userId);
    if (userErr || !userData?.user) {
      return res.status(404).json({ ok: false, error: 'משתמש לא נמצא' });
    }

    const validPass = await verifyCurrentPassword(userData.user.email, currentPassword);
    if (!validPass) {
      return res.status(401).json({ ok: false, error: 'הסיסמה שגויה, החשבון לא נמחק' });
    }

    // מחיקת כל נתוני המשתמש מכל הטבלאות לפני מחיקת המשתמש עצמו
    const tablesToClean = [
      'goal_deposits',
      'savings_goals',
      'transactions',
      'category_budgets',
      'expense_categories',
      'receipts',
      'business_members',
      'password_resets',
      'user_profiles',
    ];

    for (const table of tablesToClean) {
      await req.supabase.from(table).delete().eq('user_id', req.userId);
    }

    const { error: delErr } = await admin.auth.admin.deleteUser(req.userId);
    if (delErr) {
      console.error('deleteUser error:', delErr.message);
      return res.status(500).json({ ok: false, error: 'מחיקת החשבון נכשלה' });
    }

    return res.json({ ok: true, message: 'החשבון וכל הנתונים המקושרים אליו נמחקו לצמיתות' });
  } catch (err) {
    console.error('delete account exception:', err.message);
    return res.status(500).json({ ok: false, error: 'שגיאת שרת במחיקת החשבון' });
  }
});

router.helpers = {
  normalizeEmail,
  isValidEmail,
  validatePasswordComplexity,
  hashToken,
  generateRawToken,
};

module.exports = router;