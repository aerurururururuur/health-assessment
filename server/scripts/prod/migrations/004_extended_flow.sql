-- 流程扩展为 6 步：扩展维度存 JSONB，放宽步骤 CHECK 约束
-- 全部幂等，兼容已上线且含演示数据与真实会话的库。

ALTER TABLE assessment_profiles
  ADD COLUMN IF NOT EXISTS extended_data JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 001/002 的列级 CHECK 由 PostgreSQL 自动命名；先删再加，替换为 6 步集合
ALTER TABLE assessment_sessions DROP CONSTRAINT IF EXISTS assessment_sessions_current_step_check;
ALTER TABLE assessment_sessions ADD CONSTRAINT assessment_sessions_current_step_check
  CHECK (current_step IN ('identity', 'body', 'activity', 'lifestyle', 'nutrition', 'goalEvent'));

ALTER TABLE assessment_step_events DROP CONSTRAINT IF EXISTS assessment_step_events_step_check;
ALTER TABLE assessment_step_events ADD CONSTRAINT assessment_step_events_step_check
  CHECK (step IN ('identity', 'body', 'activity', 'lifestyle', 'nutrition', 'goalEvent'));

CREATE INDEX IF NOT EXISTS idx_profiles_extended_data ON assessment_profiles USING GIN (extended_data);
