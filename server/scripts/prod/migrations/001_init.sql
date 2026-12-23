-- 健康测评核心表：会话、分步档案、评估结果、订阅、支付事件
CREATE TABLE IF NOT EXISTS assessment_sessions (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('draft', 'in_progress', 'computed')),
  current_step TEXT CHECK (current_step IN ('identity', 'body', 'activity')),
  version INTEGER NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS assessment_profiles (
  session_id TEXT PRIMARY KEY REFERENCES assessment_sessions(id) ON DELETE CASCADE,
  gender TEXT CHECK (gender IN ('male', 'female')),
  goal TEXT CHECK (goal IN ('lose_weight', 'gain_weight', 'maintain')),
  age INTEGER CHECK (age BETWEEN 14 AND 100),
  height_cm NUMERIC(6, 2) CHECK (height_cm BETWEEN 100 AND 250),
  weight_kg NUMERIC(6, 2) CHECK (weight_kg BETWEEN 25 AND 300),
  target_weight_kg NUMERIC(6, 2) CHECK (target_weight_kg BETWEEN 25 AND 300),
  activity_frequency TEXT CHECK (activity_frequency IN ('sedentary', 'light', 'moderate', 'active', 'very_active')),
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS assessment_results (
  session_id TEXT PRIMARY KEY REFERENCES assessment_sessions(id) ON DELETE CASCADE,
  bmi NUMERIC(5, 2) NOT NULL,
  bmi_category TEXT NOT NULL CHECK (bmi_category IN ('underweight', 'normal', 'overweight', 'obese')),
  daily_calories INTEGER NOT NULL,
  weekly_rate_kg NUMERIC(5, 2) NOT NULL,
  target_date BIGINT NOT NULL,
  projection JSONB NOT NULL,
  computed_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscriptions (
  session_id TEXT PRIMARY KEY REFERENCES assessment_sessions(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('inactive', 'active', 'expired', 'refunded')),
  started_at BIGINT,
  expires_at BIGINT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS payment_events (
  event_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES assessment_sessions(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('succeeded', 'failed')),
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_status ON assessment_sessions (status);
CREATE INDEX IF NOT EXISTS idx_subscriptions_expires_at ON subscriptions (status, expires_at);
CREATE INDEX IF NOT EXISTS idx_payment_events_session ON payment_events (session_id);
