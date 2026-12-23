-- 增量创新：结果可复现、步骤事件溯源、写接口统一幂等
-- 全部使用 IF NOT EXISTS / ADD COLUMN IF NOT EXISTS，兼容已上线且含演示数据的库。

ALTER TABLE assessment_results
  ADD COLUMN IF NOT EXISTS algorithm_version TEXT NOT NULL DEFAULT 'legacy-v1',
  ADD COLUMN IF NOT EXISTS input_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS input_hash TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bayes_explain JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS assessment_step_events (
  event_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES assessment_sessions(id) ON DELETE CASCADE,
  step TEXT NOT NULL CHECK (step IN ('identity', 'body', 'activity')),
  payload JSONB NOT NULL,
  version INTEGER NOT NULL,
  received_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS idempotency_records (
  key TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL,
  request_fingerprint TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  response JSONB NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_step_events_session ON assessment_step_events (session_id, version);
CREATE INDEX IF NOT EXISTS idx_idempotency_created_at ON idempotency_records (created_at);
