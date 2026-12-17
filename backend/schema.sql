-- תיעוד סכמת בסיס הנתונים של SmartBudget (Supabase PostgreSQL)

CREATE TABLE IF NOT EXISTS health_check (
  id SERIAL PRIMARY KEY,
  status TEXT NOT NULL,
  checked_at TIMESTAMP DEFAULT NOW()
);

-- ==========================================
-- Feature 1.4: יעדי חיסכון ומעקב התקדמות
-- ==========================================

CREATE TABLE IF NOT EXISTS savings_goals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  target_amount NUMERIC(12, 2) NOT NULL CHECK (target_amount > 0),
  current_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (current_amount >= 0),
  target_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS goal_deposits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  goal_id UUID NOT NULL REFERENCES savings_goals(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  deposit_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_savings_goals_user_status ON savings_goals (user_id, status);
CREATE INDEX IF NOT EXISTS idx_goal_deposits_goal_id ON goal_deposits (goal_id);

-- ==========================================
-- Feature 1.1 & 1.2: קטגוריות, תקרות תקציב והכנסות/הוצאות (יהונתן)
-- ==========================================

CREATE TABLE IF NOT EXISTS expense_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, name)
);

CREATE TABLE IF NOT EXISTS category_budgets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  category_id UUID NOT NULL REFERENCES expense_categories(id) ON DELETE CASCADE,
  month TEXT NOT NULL, -- פורמט YYYY-MM
  limit_amount NUMERIC(12, 2) NOT NULL CHECK (limit_amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, category_id, month)
);

CREATE TABLE IF NOT EXISTS transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  transaction_date DATE NOT NULL,
  category_id UUID REFERENCES expense_categories(id) ON DELETE RESTRICT,
  income_category TEXT DEFAULT NULL,
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- בטוח להרצה גם על מסד קיים שנוצר לפני הוספת קטגוריות ההכנסה
ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS income_category TEXT DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_expense_categories_user ON expense_categories (user_id);
CREATE INDEX IF NOT EXISTS idx_category_budgets_user_month ON category_budgets (user_id, month);
CREATE INDEX IF NOT EXISTS idx_transactions_user_date ON transactions (user_id, transaction_date);
CREATE INDEX IF NOT EXISTS idx_transactions_user_category ON transactions (user_id, category_id);

-- כיבוי RLS והענקת הרשאות לטבלאות (תואם לחיבור עם SUPABASE_ANON_KEY ו-x-user-id בספרינט 1)
ALTER TABLE expense_categories DISABLE ROW LEVEL SECURITY;
ALTER TABLE category_budgets DISABLE ROW LEVEL SECURITY;
ALTER TABLE transactions DISABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE expense_categories, category_budgets, transactions
TO anon, authenticated;