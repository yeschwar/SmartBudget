const crypto = require('crypto');

// כתיבה בטוחה ליומן ביקורת (פעולות רגישות: התחברות, שינוי הרשאות, מחיקת נתונים)
async function logAuditEvent(supabase, { userId = null, action, resource, details = '', requestId = null, metadata = null }) {
  if (!supabase || !action) return;
  try {
    await supabase.from('security_audit_logs').insert({
      user_id: userId || null,
      action,
      resource: resource || 'system',
      details,
      request_id: requestId,
      metadata,
    });
  } catch (err) {
    console.error('[AUDIT_LOG_ERROR]', err.message);
  }
}

// כתיבה בטוחה ללוג שגיאות שרת עם חותמת זמן, מזהה בקשה וסוג שגיאה
async function logServerError(supabase, err, req = {}) {
  const timestamp = new Date().toISOString();
  const requestId = req.requestId || crypto.randomUUID();
  const errorType = err?.name || err?.code || 'InternalServerError';
  const route = req.originalUrl || req.url || 'unknown';
  const statusCode = err?.statusCode || err?.status || 500;
  const message = err?.message || 'Unexpected server error';

  console.error(
    JSON.stringify({
      level: 'ERROR',
      timestamp,
      requestId,
      errorType,
      route,
      statusCode,
      message,
    })
  );

  if (!supabase) return { timestamp, requestId, errorType, route, statusCode, message };

  try {
    await supabase.from('system_error_logs').insert({
      request_id: requestId,
      error_type: errorType,
      route,
      status_code: statusCode,
      message,
      created_at: timestamp,
    });
  } catch (dbErr) {
    console.error('[ERROR_LOG_DB_FAIL]', dbErr.message);
  }

  return { timestamp, requestId, errorType, route, statusCode, message };
}

// זיהוי אוטומטי של פעולות רגישות לתיעוד ביומן הביקורת מבלי לשנות קבצים של חברי צוות אחרים
function detectSensitiveAction(req, statusCode) {
  const path = (req.originalUrl || req.url || '').split('?')[0];
  const method = req.method;

  if (method === 'POST' && path === '/api/auth/login') {
    return {
      action: statusCode < 400 ? 'USER_LOGIN_SUCCESS' : 'USER_LOGIN_FAILED',
      resource: 'auth',
      details: statusCode < 400 ? 'התחברות מוצלחת למערכת' : 'ניסיון התחברות כושל',
    };
  }
  if ((method === 'PUT' || method === 'PATCH') && path.includes('/api/business') && path.includes('/role')) {
    return {
      action: 'ROLE_PERMISSION_CHANGED',
      resource: path,
      details: 'שינוי תפקיד / הרשאות משתמש בעסק',
    };
  }
  if (method === 'DELETE' && path === '/api/profile') {
    return {
      action: 'ACCOUNT_DELETED',
      resource: 'profile',
      details: 'מחיקת חשבון משתמש ונתוניו',
    };
  }
  if (method === 'DELETE' && (path.startsWith('/api/transactions') || path.startsWith('/api/goals') || path.startsWith('/api/business'))) {
    return {
      action: 'DATA_DELETED',
      resource: path,
      details: `מחיקת רשומה (${path})`,
    };
  }
  return null;
}

// Middleware ראשי למעקב בקשות, זמני תגובה ויומן ביקורת
function requestLoggerMiddleware(req, res, next) {
  const requestId = req.headers['x-request-id'] || crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const startNs = process.hrtime.bigint();

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startNs) / 1e6;

    // התראת ביצועים אם בקשה חורגת מ-2 שניות (תומך גם ב-US 76)
    if (durationMs > 2000) {
      console.warn(
        JSON.stringify({
          level: 'WARN_SLOW_REQUEST',
          timestamp: new Date().toISOString(),
          requestId,
          method: req.method,
          route: req.originalUrl,
          durationMs: Math.round(durationMs),
        })
      );
    }

    const sensitive = detectSensitiveAction(req, res.statusCode);
    if (sensitive && req.supabase) {
      logAuditEvent(req.supabase, {
        userId: req.userId || req.body?.email || null,
        action: sensitive.action,
        resource: sensitive.resource,
        details: sensitive.details,
        requestId,
        metadata: { method: req.method, statusCode: res.statusCode, durationMs: Math.round(durationMs) },
      });
    }
  });

  next();
}

// Middleware מרכזי ללכידת שגיאות שרת
async function errorLoggerMiddleware(err, req, res, next) {
  const logged = await logServerError(req.supabase, err, req);
  if (res.headersSent) return next(err);

  return res.status(logged.statusCode).json({
    ok: false,
    error: logged.message,
    requestId: logged.requestId,
    errorType: logged.errorType,
    timestamp: logged.timestamp,
  });
}

module.exports = {
  requestLoggerMiddleware,
  errorLoggerMiddleware,
  logAuditEvent,
  logServerError,
};