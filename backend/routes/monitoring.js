const express = require('express');
const { logAuditEvent } = require('../middleware/requestLogger');
const { getPaginatedTransactionsReport } = require('../services/performanceService');

const router = express.Router();

let cachedHealth = null;
let cachedAt = 0;
let inFlightHealthPromise = null;
const HEALTH_CACHE_TTL_MS = 2000;

// בדיקת בריאות עם Cache + איחוד בקשות מקביליות (Singleflight) למניעת Cache Stampede (US 81 & US 76)
async function checkSystemHealth(supabase, { bypassCache = false } = {}) {
  const now = Date.now();
  if (!bypassCache && cachedHealth && now - cachedAt < HEALTH_CACHE_TTL_MS) {
    return {
      ...cachedHealth,
      cached: true,
      timestamp: new Date().toISOString(),
    };
  }

  // אם כבר יש בדיקה פעילה מול Supabase כרגע — כל שאר הבקשות המקביליות ממתינות לאותה תוצאה
  if (!bypassCache && inFlightHealthPromise) {
    return inFlightHealthPromise;
  }

  const runCheck = async () => {
    const start = Date.now();
    const timeoutMs = 2000;

    try {
      const dbCheckPromise = supabase.from('health_check').select('status').limit(1);
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('DB_HEALTH_TIMEOUT')), timeoutMs)
      );

      const { data, error } = await Promise.race([dbCheckPromise, timeoutPromise]);
      const dbLatencyMs = Date.now() - start;

      if (error) {
        return {
          ok: false,
          status: 'degraded',
          server: 'up',
          database: 'down',
          dbLatencyMs,
          error: error.message,
          uptimeSeconds: Math.round(process.uptime()),
          timestamp: new Date().toISOString(),
        };
      }

      const result = {
        ok: true,
        status: 'healthy',
        server: 'up',
        database: 'up',
        db_message: data?.[0]?.status || 'Connected',
        dbLatencyMs,
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      };

      cachedHealth = result;
      cachedAt = Date.now();
      return result;
    } catch (err) {
      return {
        ok: false,
        status: 'degraded',
        server: 'up',
        database: 'down',
        dbLatencyMs: Date.now() - start,
        error: err.message,
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      };
    } finally {
      inFlightHealthPromise = null;
    }
  };

  inFlightHealthPromise = runCheck();
  return inFlightHealthPromise;
}

// GET /api/monitoring/health
router.get('/health', async (req, res) => {
  const health = await checkSystemHealth(req.supabase);
  health.requestId = req.requestId;
  return res.status(health.ok ? 200 : 503).json(health);
});

// GET /api/monitoring/performance/transactions - שאילתה מעומדת ומאונדקסת + מדידת SLA (US 76)
router.get('/performance/transactions', async (req, res) => {
  if (!req.userId) {
    return res.status(401).json({ ok: false, error: 'משתמש לא מחובר' });
  }

  try {
    const report = await getPaginatedTransactionsReport(req.supabase, req.userId, req.query);
    return res.json({
      ok: true,
      ...report,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// GET /api/monitoring/logs - שליפת יומן שגיאות ויומן ביקורת (עם עימוד)
router.get('/logs', async (req, res) => {
  if (!req.userId) {
    return res.status(401).json({ ok: false, error: 'משתמש לא מחובר' });
  }

  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 15));
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  try {
    const [errorsRes, auditRes] = await Promise.all([
      req.supabase
        .from('system_error_logs')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(from, to),
      req.supabase
        .from('security_audit_logs')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(from, to),
    ]);

    return res.json({
      ok: true,
      errorLogs: errorsRes.data || [],
      auditLogs: auditRes.data || [],
      pagination: {
        page,
        limit,
        totalErrors: errorsRes.count || 0,
        totalAudits: auditRes.count || 0,
      },
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'שגיאה בטעינת יומני הניטור' });
  }
});

// POST /api/monitoring/audit - רישום יזום של פעולה רגישה ביומן הביקורת
router.post('/audit', async (req, res) => {
  const { action, resource, details } = req.body || {};
  if (!action) {
    return res.status(400).json({ ok: false, error: 'חסר סוג פעולה (action)' });
  }

  await logAuditEvent(req.supabase, {
    userId: req.userId || null,
    action: String(action).slice(0, 80),
    resource: String(resource || 'system').slice(0, 120),
    details: String(details || '').slice(0, 300),
    requestId: req.requestId,
  });

  return res.status(201).json({ ok: true, requestId: req.requestId });
});

// POST /api/monitoring/simulate-error - נקודת קצה לבדיקת תיעוד שגיאות
router.post('/simulate-error', (req, res, next) => {
  const err = new Error('Simulated server error for logging verification');
  err.name = 'SimulatedMonitoringError';
  err.statusCode = 500;
  next(err);
});

router.checkSystemHealth = checkSystemHealth;
module.exports = router;