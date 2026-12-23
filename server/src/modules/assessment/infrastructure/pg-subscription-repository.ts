/**
 * @file 订阅仓储 PostgreSQL 实现
 * @author WorkBuddy
 */

import type pg from 'pg'
import type { SubscriptionRepository } from '../domain/ports/index.js'
import { SubscriptionSchema, type Subscription } from '../domain/schemas/index.js'
import { getPool } from './pg-pool.js'

/** 将订阅表行映射为领域快照。 */
export function parseSubscription(row: pg.QueryResultRow): Subscription {
  return SubscriptionSchema.parse({
    sessionId: row['session_id'],
    status: row['status'],
    startedAt: row['started_at'] === null ? null : Number(row['started_at']),
    expiresAt: row['expires_at'] === null ? null : Number(row['expires_at']),
    createdAt: Number(row['created_at']),
    updatedAt: Number(row['updated_at']),
  })
}

/** 以 subscriptions 表实现订阅仓储。 */
export class PgSubscriptionRepository implements SubscriptionRepository {
  /** 按 session_id 读取订阅。 */
  async findBySessionId(sessionId: string): Promise<Subscription | null> {
    const result = await getPool().query('SELECT * FROM subscriptions WHERE session_id = $1', [
      sessionId,
    ])
    const row = result.rows[0]
    return row === undefined ? null : parseSubscription(row)
  }

  /** 按 session_id UPSERT 订阅状态与到期时间。 */
  async save(subscription: Subscription): Promise<Subscription> {
    const result = await getPool().query(
      `INSERT INTO subscriptions (session_id, status, started_at, expires_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (session_id) DO UPDATE SET
         status = EXCLUDED.status,
         started_at = EXCLUDED.started_at,
         expires_at = EXCLUDED.expires_at,
         updated_at = EXCLUDED.updated_at
       RETURNING *`,
      [
        subscription.sessionId,
        subscription.status,
        subscription.startedAt,
        subscription.expiresAt,
        subscription.createdAt,
        subscription.updatedAt,
      ],
    )
    const row = result.rows[0]
    if (row === undefined) {
      throw new Error('订阅写入未返回结果')
    }
    return parseSubscription(row)
  }
}
