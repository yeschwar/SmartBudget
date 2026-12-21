const express = require('express');
const { USAGE_MODES, isValidUsageMode } = require('../services/usageMode');

const router = express.Router();

// Authentication guard (same convention as the other routers).
router.use((req, res, next) => {
  if (!req.userId) {
    return res.status(401).json({ ok: false, error: 'נדרשת התחברות למערכת' });
  }
  next();
});

// Returns the saved usage mode, or null when the user has not chosen one yet (accounts created before this feature).
router.get('/', async (req, res) => {
  const { data, error } = await req.supabase
    .from('user_profiles')
    .select('usage_mode')
    .eq('user_id', req.userId)
    .maybeSingle();

  if (error) return res.status(500).json({ ok: false, error: error.message });
  res.json({ ok: true, usage_mode: data?.usage_mode || null, available_modes: USAGE_MODES });
});

// Changes the usage mode (settings screen / first-login picker).
router.put('/', async (req, res) => {
  const mode = req.body?.usage_mode;
  if (!isValidUsageMode(mode)) {
    return res.status(400).json({ ok: false, error: 'מצב שימוש לא תקין (משק בית או עסקי)' });
  }

  const { data, error } = await req.supabase
    .from('user_profiles')
    .upsert([{ user_id: req.userId, usage_mode: mode, updated_at: new Date().toISOString() }], {
      onConflict: 'user_id'
    })
    .select('usage_mode')
    .single();

  if (error) return res.status(500).json({ ok: false, error: error.message });
  res.json({ ok: true, usage_mode: data.usage_mode });
});

module.exports = router;
