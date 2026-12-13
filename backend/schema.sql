-- תיעוד סכמת בסיס הנתונים של SmartBudget (Supabase PostgreSQL)

CREATE TABLE IF NOT EXISTS health_check (
  id SERIAL PRIMARY KEY,
  status TEXT NOT NULL,
  checked_at TIMESTAMP DEFAULT NOW()
);