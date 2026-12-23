/**
 * @file 步骤事件仓储 PostgreSQL 实现
 * @author WorkBuddy
 *
 * append-only：INSERT ... ON CONFLICT DO NOTHING 让重复投递天然幂等。
 */

import type pg from 'pg'
import type { StepEventRepository } from '../domain/ports/index.js'
import { StepEventSchema, type StepEvent } from '../domain/schemas/index.js'
import { getPool } from './pg-pool.js'

/** 数据库行 → 领域事件；JSONB 与 BIGINT 需显式转换。 */
function parseEvent(row: pg.QueryResultRow): StepEvent {
  return StepEventSchema.parse({
    eventId: row['event_id'],
    sessionId: row['session_id'],
    step: row['step'],
    payload: row['payload'],
    version: row['version'],
    receivedAt: Number(row['received_at']),
  })
}

/** 以 assessment_step_events 表实现不可变事件流。 */
export class PgStepEventRepository implements StepEventRepository {
  /** 追加一条事件；同 eventId 重复写入被忽略。 */
  async append(event: StepEvent): Promise<void> {
    await getPool().query(
      `INSERT INTO assessment_step_events
         (event_id, session_id, step, payload, version, received_at)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6)
       ON CONFLICT (event_id) DO NOTHING`,
      [
        event.eventId,
        event.sessionId,
        event.step,
        JSON.stringify(event.payload),
        event.version,
        event.receivedAt,
      ],
    )
  }

  /** 按 version 顺序读取某会话的全部事件。 */
  async findBySessionId(sessionId: string): Promise<StepEvent[]> {
    const result = await getPool().query(
      `SELECT * FROM assessment_step_events
       WHERE session_id = $1
       ORDER BY version, received_at, event_id`,
      [sessionId],
    )
    return result.rows.map(parseEvent)
  }
}
