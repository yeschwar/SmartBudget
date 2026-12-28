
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

-- ==========================================
-- Feature 5.2: איפוס סיסמה וניהול פרופיל
-- ==========================================

CREATE TABLE IF NOT EXISTS public.user_profiles (
  user_id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL DEFAULT '',
  token_version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.password_resets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_password_resets_token_hash ON public.password_resets (token_hash);

-- ==========================================
-- Feature 5.3: תפקידים והרשאות (RBAC) ומשתמשי העסק
-- ==========================================

CREATE TABLE IF NOT EXISTS public.businesses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.business_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'employee')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_business_members_user_id ON public.business_members (user_id);
CREATE INDEX IF NOT EXISTS idx_business_members_business_id ON public.business_members (business_id);

CREATE TABLE IF NOT EXISTS public.business_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('manager', 'employee')),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_business_invitations_token ON public.business_invitations (token_hash);

CREATE TABLE IF NOT EXISTS public.security_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NULL,
  action TEXT NOT NULL,
  resource TEXT NOT NULL,
  details TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- הרשאות גישה מלאות ל-API וכיבוי RLS
GRANT ALL ON TABLE
  public.user_profiles,
  public.password_resets,
  public.businesses,
  public.business_members,
  public.business_invitations,
  public.security_audit_logs
TO anon, authenticated;

ALTER TABLE public.user_profiles DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.password_resets DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.businesses DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_members DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_invitations DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.security_audit_logs DISABLE ROW LEVEL SECURITY;

-- ==========================================

-- ==========================================
-- US 480: Link expenses to receipts.
-- Safe to run on an existing database.
-- ==========================================

ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS receipt_id TEXT DEFAULT NULL;

ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS receipt_name TEXT DEFAULT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_user_receipt
  ON transactions (user_id, receipt_id)
  WHERE receipt_id IS NOT NULL;

-- ==========================================
-- US 300 / 305 / 310: Customer invoices and overdue alerts.
-- Safe to run on an existing database.
-- ==========================================

CREATE TABLE IF NOT EXISTS public.invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  invoice_number INTEGER NOT NULL CHECK (invoice_number > 0),
  customer_name TEXT NOT NULL,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  vat_rate NUMERIC(5, 2) NOT NULL DEFAULT 18
    CHECK (vat_rate >= 0 AND vat_rate <= 100),
  net_amount NUMERIC(12, 2) NOT NULL CHECK (net_amount > 0),
  vat_amount NUMERIC(12, 2) NOT NULL CHECK (vat_amount >= 0),
  total_amount NUMERIC(12, 2) NOT NULL CHECK (total_amount > 0),
  issue_date DATE NOT NULL,
  due_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'paid', 'overdue')),
  paid_at TIMESTAMPTZ DEFAULT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (due_date >= issue_date),
  UNIQUE (user_id, invoice_number)
);

CREATE TABLE IF NOT EXISTS public.invoice_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  invoice_id UUID NOT NULL
    REFERENCES public.invoices(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'invoice_overdue',
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (invoice_id, type)
);

CREATE INDEX IF NOT EXISTS idx_invoices_user_status_due
  ON public.invoices (user_id, status, due_date);

CREATE INDEX IF NOT EXISTS idx_invoice_alerts_user
  ON public.invoice_alerts (user_id, is_read);

ALTER TABLE public.invoices DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_alerts DISABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.invoices, public.invoice_alerts
TO anon, authenticated;

-- ==========================================
-- US 18: Usage mode (household / business).
-- ==========================================

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS usage_mode TEXT DEFAULT NULL
    CHECK (usage_mode IS NULL OR usage_mode IN ('household', 'business'));

-- ==========================================
-- Feature 2.1: Business VAT (US 268, 258, 263).
-- transactions.amount remains the GROSS total (VAT included).
-- ==========================================

ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS vat_rate NUMERIC(5, 2) DEFAULT NULL
    CHECK (vat_rate IS NULL OR (vat_rate >= 0 AND vat_rate <= 100)),
  ADD COLUMN IF NOT EXISTS net_amount NUMERIC(12, 2) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS vat_amount NUMERIC(12, 2) DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS customer_name TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS is_recognized BOOLEAN DEFAULT NULL;

CREATE TABLE IF NOT EXISTS public.business_settings (
  user_id TEXT PRIMARY KEY,
  default_vat_rate NUMERIC(5, 2) NOT NULL DEFAULT 18
    CHECK (default_vat_rate >= 0 AND default_vat_rate <= 100),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.business_settings DISABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.business_settings
TO anon, authenticated;

-- ==========================================
-- Sprint 3 - Feature 5.4: התראות, ביצועים, ניטור ותיעוד
-- ==========================================

-- 1. העדפות ערוצי התראה לכל משתמש וסוג אירוע (User Story 71)

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'both' CHECK (channel IN ('in_app', 'email', 'both', 'none')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, event_type)
);

CREATE INDEX IF NOT EXISTS idx_notification_preferences_user_id
  ON public.notification_preferences (user_id);

-- 2. טבלת התראות ומעקב שליחת מיילים / ניסיונות חוזרים (User Stories 66 & 71)

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  link TEXT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  email_status TEXT NOT NULL DEFAULT 'skipped' CHECK (email_status IN ('skipped', 'sent', 'failed')),
  email_attempts INTEGER NOT NULL DEFAULT 0,
  email_error TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON public.notifications (user_id, created_at DESC);

-- 3. לוג שגיאות שרת לניטור ואיתור תקלות (User Story 81)

CREATE TABLE IF NOT EXISTS public.system_error_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id TEXT NOT NULL,
  error_type TEXT NOT NULL,
  route TEXT NULL,
  status_code INTEGER NOT NULL DEFAULT 500,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_system_error_logs_created
  ON public.system_error_logs (created_at DESC);

-- 4. הרחבת יומן הביקורת הקיים לפעולות רגישות (User Story 81)

ALTER TABLE IF EXISTS public.security_audit_logs
  ADD COLUMN IF NOT EXISTS request_id TEXT NULL,
  ADD COLUMN IF NOT EXISTS metadata JSONB NULL;

CREATE INDEX IF NOT EXISTS idx_security_audit_logs_created
  ON public.security_audit_logs (created_at DESC);

-- 5. אינדקסים לשאילתות כבדות לשיפור ביצועים ועימוד (User Story 76)

CREATE INDEX IF NOT EXISTS idx_transactions_user_date
  ON public.transactions (user_id, transaction_date DESC);

CREATE INDEX IF NOT EXISTS idx_savings_goals_user_created
  ON public.savings_goals (user_id, created_at DESC);

-- הרשאות גישה ל-API וכיבוי RLS בהתאם למדיניות הפרויקט

GRANT ALL ON TABLE
  public.notification_preferences,
  public.notifications,
  public.system_error_logs
TO anon, authenticated;

ALTER TABLE public.notification_preferences DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_error_logs DISABLE ROW LEVEL SECURITY;

-- ==========================================
-- Feature 2.3 (US 315): Payments the business owes to suppliers.
-- status: open | paid. A payment is "overdue" when it is open and its due date passed (calculated, not stored).
-- Safe to run on an existing database.
-- ==========================================

CREATE TABLE IF NOT EXISTS public.supplier_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  supplier_name TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  due_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid')),
  paid_at TIMESTAMPTZ NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_supplier_payments_user_status_due
  ON public.supplier_payments (user_id, status, due_date);

ALTER TABLE public.supplier_payments DISABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.supplier_payments
TO anon, authenticated;

-- ==========================================
-- Feature 2.1 (US 273): Employee expense claims and their approval.
-- An approved claim is recorded as a recognized business expense in "transactions".
-- Safe to run on an existing database.
-- ==========================================

CREATE TABLE IF NOT EXISTS public.expense_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  claimant_id TEXT NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  description TEXT NOT NULL,
  claim_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  review_note TEXT NULL,
  reviewed_by TEXT NULL,
  reviewed_at TIMESTAMPTZ NULL,
  transaction_id UUID NULL REFERENCES public.transactions(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expense_claims_business_status
  ON public.expense_claims (business_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_expense_claims_claimant
  ON public.expense_claims (business_id, claimant_id);

ALTER TABLE public.expense_claims DISABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.expense_claims
TO anon, authenticated;

-- ==========================================
-- Feature 3.2 (US 364 / 369 / 374 / 379): Digital work-hours reports.
-- ==========================================

CREATE TABLE IF NOT EXISTS public.work_hours (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  work_date DATE NOT NULL,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NULL,
  duration_minutes INTEGER NULL CHECK (duration_minutes IS NULL OR duration_minutes >= 0),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('clock', 'manual')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('open', 'pending', 'approved', 'rejected')),
  reviewed_by TEXT NULL,
  reviewed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_at IS NULL OR end_at > start_at),
  CHECK ((status = 'open') = (end_at IS NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_work_hours_one_open
  ON public.work_hours (business_id, user_id)
  WHERE status = 'open';

CREATE INDEX IF NOT EXISTS idx_work_hours_user_date
  ON public.work_hours (business_id, user_id, work_date);

CREATE INDEX IF NOT EXISTS idx_work_hours_business_status
  ON public.work_hours (business_id, status);

ALTER TABLE public.work_hours DISABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.work_hours
TO anon, authenticated;

-- ==========================================
-- Feature 4.3 (US 470 / 475 / 485): Automatic category suggestion.
-- ==========================================

CREATE TABLE IF NOT EXISTS public.merchant_category_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  merchant_key TEXT NOT NULL,
  category_id UUID NOT NULL REFERENCES public.expense_categories(id) ON DELETE CASCADE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, merchant_key)
);

CREATE INDEX IF NOT EXISTS idx_merchant_category_rules_user
  ON public.merchant_category_rules (user_id);

ALTER TABLE public.merchant_category_rules DISABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.merchant_category_rules
TO anon, authenticated;
