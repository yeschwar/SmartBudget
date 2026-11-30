require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');

const app = express();
app.use(cors());
app.use(express.json());

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY);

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

// Aaron - infra test: write a ping row to the existing health_check table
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

// Aaron - infra test: read the latest ping rows from the health_check table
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

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Backend running on port ${PORT}`));
