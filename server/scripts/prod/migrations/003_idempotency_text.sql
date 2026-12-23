-- 幂等响应改为原样文本：JSONB 会重排对象键，导致重放响应与首次响应字节不一致。
-- TEXT 保存序列化后的原始 JSON 字符串，读取时 JSON.parse 可保持键顺序，重放完全等价。

ALTER TABLE idempotency_records
  ALTER COLUMN response TYPE TEXT USING response::text;
