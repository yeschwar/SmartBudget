const express = require('express');
const {
  getUserPreferences,
  saveUserPreferences,
  dispatchNotification,
} = require('../services/notificationService');

const router = express.Router();

function requireUser(req, res) {
  if (!req.userId) {
    res.status(401).json({ ok: false, error: 'משתמש לא מחובר' });
    return false;
  }
  return true;
}

// GET /api/notifications/preferences - שליפת הגדרות ערוצי התראה
router.get('/preferences', async (req, res) => {
  if (!requireUser(req, res)) return;
  try {
    const preferences = await getUserPreferences(req.supabase, req.userId);
    return res.json({ ok: true, preferences });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// PUT /api/notifications/preferences - שמירת הגדרות ערוצי התראה בפרופיל
router.put('/preferences', async (req, res) => {
  if (!requireUser(req, res)) return;
  try {
    const { preferences } = req.body || {};
    const updated = await saveUserPreferences(req.supabase, req.userId, preferences);
    return res.json({ ok: true, preferences: updated });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

// GET /api/notifications - שליפת התראות המשתמש (עם עימוד ומונה התראות שלא נקראו)
router.get('/', async (req, res) => {
  if (!requireUser(req, res)) return;

  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 15));
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  try {
    const [listRes, unreadRes] = await Promise.all([
      req.supabase
        .from('notifications')
        .select('*', { count: 'exact' })
        .eq('user_id', req.userId)
        .order('created_at', { ascending: false })
        .range(from, to),
      req.supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', req.userId)
        .eq('is_read', false),
    ]);

    if (listRes.error) {
      return res.status(500).json({ ok: false, error: listRes.error.message });
    }

    return res.json({
      ok: true,
      notifications: listRes.data || [],
      unreadCount: unreadRes.count || 0,
      pagination: {
        page,
        limit,
        total: listRes.count || 0,
      },
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'שגיאה בטעינת התראות' });
  }
});

// PATCH /api/notifications/read-all - סימון כל ההתראות כנקראו
router.patch('/read-all', async (req, res) => {
  if (!requireUser(req, res)) return;
  try {
    const { error } = await req.supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', req.userId)
      .eq('is_read', false);

    if (error) return res.status(500).json({ ok: false, error: error.message });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// PATCH /api/notifications/:id/read - סימון התראה בודדת כנקראה
router.patch('/:id/read', async (req, res) => {
  if (!requireUser(req, res)) return;
  try {
    const { error } = await req.supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('id', req.params.id)
      .eq('user_id', req.userId);

    if (error) return res.status(500).json({ ok: false, error: error.message });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/notifications/test - הפעלת התראה לבדיקת כיבוד הערוצים, קישור המערכת ומנגנון Retry
router.post('/test', async (req, res) => {
  if (!requireUser(req, res)) return;

  const {
    eventType = 'budget_exceeded',
    title = 'חריגה מתקרת תקציב חודשית',
    message = 'הוצאות קטגוריית "מזון ומסעדות" חצו 100% מהתקציב החודשי שהוגדר.',
    link = '/#/transactions',
    email = null,
    simulateFailure = false,
  } = req.body || {};

  try {
    const result = await dispatchNotification({
      supabase: req.supabase,
      userId: req.userId,
      userEmail: email || req.headers['x-user-email'] || null,
      eventType,
      title,
      message,
      link,
      simulateFailure: Boolean(simulateFailure),
    });

    return res.status(201).json(result);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;