require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');

const authRoutes = require('./routes/auth');
const transactionsRoutes = require('./routes/transactions');
const goalsRoutes = require('./routes/goals');
const receiptsRoutes = require('./routes/receipts');
const profileRoutes = require('./routes/profile');
const invoicesRoutes = require('./routes/invoices');
const usageModeRoutes = require('./routes/usageMode');
const vatRoutes = require('./routes/vat');
const businessRoutes = require('./routes/business'); 

const app = express();
app.use(cors());
app.use(express.json());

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

// בדיקות תשתית קיימות (Smoke Tests)
app.get('/api/health', async (req, res) => {
  const { data, error } = await supabase.from('health_check').select('*').limit(1);
  if (error) return res.status(500).json({ ok: false, error: error.message });
  res.json({ ok: true, db_message: data[0]?.status || 'No rows' });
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

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Backend running on port ${PORT}`));