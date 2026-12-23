/**
 * @file 幂等记录仓储 PostgreSQL 实现
 * @author WorkBuddy
 *
 * 主键即幂等键；save 返回 null 表示并发下已有记录，调用方应重新读取并核对指纹。
 */

import type pg from 'pg'
import type { IdempotencyRepository } from '../domain/ports/index.js'
import { IdempotencyRecordSchema, type IdempotencyRecord } from '../domain/schemas/index.js'
import { getPool } from './pg-pool.js'

function parseRecord(row: pg.QueryResultRow): IdempotencyRecord {
  return IdempotencyRecordSchema.parse({
    key: row['key'],
    endpoint: row['endpoint'],
    requestFingerprint: row['request_fingerprint'],
    statusCode: row['status_code'],
    response: JSON.parse(row['response']),
    createdAt: Number(row['created_at']),
  })
}

/** 以 idempotency_records 表实现写接口幂等。 */
export class PgIdempotencyRepository implements IdempotencyRepository {
  /** 按键读取已缓存响应。 */
  async findByKey(key: string): Promise<IdempotencyRecord | null> {
    const result = await getPool().query('SELECT * FROM idempotency_records WHERE key = $1', [key])
    const row = result.rows[0]
    return row === undefined ? null : parseRecord(row)
  }

  /** 尝试写入；唯一键冲突时返回 null。 */
  async save(record: IdempotencyRecord): Promise<IdempotencyRecord | null> {
    const result = await getPool().query(
      `INSERT INTO idempotency_records
         (key, endpoint, request_fingerprint, status_code, response, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (key) DO NOTHING
       RETURNING *`,
      [
        record.key,
        record.endpoint,
        record.requestFingerprint,
        record.statusCode,
        JSON.stringify(record.response),
        record.createdAt,
      ],
    )
    const row = result.rows[0]
    return row === undefined ? null : parseRecord(row)
  }
}
