
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');
const { requestLoggerMiddleware, errorLoggerMiddleware } = require('./middleware/requestLogger');
const notificationsRoutes = require('./routes/notifications');

const authRoutes = require('./routes/auth');
const transactionsRoutes = require('./routes/transactions');
const goalsRoutes = require('./routes/goals');
const receiptsRoutes = require('./routes/receipts');
const profileRoutes = require('./routes/profile');
const invoicesRoutes = require('./routes/invoices');
const usageModeRoutes = require('./routes/usageMode');
const vatRoutes = require('./routes/vat');
const businessRoutes = require('./routes/business');
const monitoringRoutes = require('./routes/monitoring');
const supplierPaymentsRoutes = require('./routes/supplierPayments');
const expenseClaimsRoutes = require('./routes/expenseClaims');

// Feature 3.2: Digital Work-Hours Reports
const workHoursRoutes = require('./routes/workHours');

// Feature 4.3: Automatic Category Suggestion
const categorizationRoutes = require('./routes/categorization');

const app = express();
app.use(cors());
app.use(express.json());
app.use(requestLoggerMiddleware);


// חיבור גלובלי ל-Supabase זמין לכל הנתיבים דרך req.supabase + בדיקת תוקף סשן
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY);

app.use(async (req, res, next) => {
  req.supabase = supabase;
  req.userId = req.headers['x-user-id'] || null;

  const clientTokenVersion = req.headers['x-token-version'];

  if (req.userId && clientTokenVersion) {
    const { data: prof } = await supabase
      .from('user_profiles')
      .select('token_version')
      .eq('user_id', req.userId)
      .maybeSingle();

    if (prof && Number(clientTokenVersion) < Number(prof.token_version)) {
      return res.status(401).json({
        ok: false,
        code: 'SESSION_REVOKED',
        error: 'הסשן פג תוקף בעקבות שינוי סיסמה. יש להתחבר מחדש.',
      });
    }
  }

  next();
});


// נקודת קצה /health תחת שנייה אחת (User Story 81) + תאימות ל-/api/health
app.get('/health', async (req, res) => {
  const health = await monitoringRoutes.checkSystemHealth(supabase);
  health.requestId = req.requestId;
  return res.status(health.ok ? 200 : 503).json(health);
});

app.get('/api/health', async (req, res) => {
  const health = await monitoringRoutes.checkSystemHealth(supabase);
  health.requestId = req.requestId;
  return res.status(health.ok ? 200 : 503).json(health);
});

app.post('/api/health', async (req, res) => {
  const { message } = req.body;

  if (!message || !message.trim()) {
    return res.status(400).json({ ok: false, error: 'יש להזין טקסט לשמירה' });
  }

  const { data, error } = await supabase
    .from('health_check')
    .insert([{ status: message.trim() }])
    .select();

  if (error) return res.status(500).json({ ok: false, error: error.message });

  res.status(201).json({ ok: true, inserted: data[0] });
});

app.post('/api/ping', async (req, res) => {
  const author = String(req.body?.author || 'aaron').slice(0, 50);

  const { data, error } = await supabase
    .from('health_check')
    .insert({ status: `ping: ${author}` })
    .select()
    .single();

  if (error) return res.status(500).json({ ok: false, error: error.message });

  res.status(201).json({ ok: true, ping: data });
});

app.get('/api/ping', async (req, res) => {
  const { data, error } = await supabase
    .from('health_check')
    .select('*')
    .like('status', 'ping: %')
    .order('checked_at', { ascending: false })
    .limit(10);

  if (error) return res.status(500).json({ ok: false, error: error.message });

  res.json({ ok: true, pings: data });
});


// חיבור מודולי הספרינט לפי מפתחים
app.use('/api/auth', authRoutes);
app.use('/api/transactions', transactionsRoutes);
app.use('/api/goals', goalsRoutes);
app.use('/api/receipts', receiptsRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/invoices', invoicesRoutes);
app.use('/api/usage-mode', usageModeRoutes);
app.use('/api/vat', vatRoutes);
app.use('/api/business', businessRoutes);
app.use('/api/monitoring', monitoringRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/supplier-payments', supplierPaymentsRoutes);
app.use('/api/expense-claims', expenseClaimsRoutes);

// Feature 3.2: Digital Work-Hours Reports
app.use('/api/work-hours', workHoursRoutes);

// Feature 4.3: Automatic Category Suggestion
app.use('/api/categorization', categorizationRoutes);
// לכידה ותיעוד של כל שגיאת שרת
app.use(errorLoggerMiddleware);

const PORT = process.env.PORT || 5000;

if (require.main === module) {
  app.listen(PORT, () => console.log(`Backend running on port ${PORT}`));
}

module.exports = app;
