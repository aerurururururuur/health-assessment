/**
 * @file 会话仓储 PostgreSQL 实现
 * @author WorkBuddy
 */

import type pg from 'pg'
import { ConcurrentUpdateError } from '../domain/errors/index.js'
import type { SessionRepository } from '../domain/ports/index.js'
import { AssessmentSessionSchema, type AssessmentSession } from '../domain/schemas/index.js'
import { getPool } from './pg-pool.js'

/** 将数据库行映射为领域快照，跨边界统一经 Schema.parse。 */
function parseSession(row: pg.QueryResultRow): AssessmentSession {
  return AssessmentSessionSchema.parse({
    id: row['id'],
    status: row['status'],
    currentStep: row['current_step'],
    version: Number(row['version']),
    createdAt: Number(row['created_at']),
    updatedAt: Number(row['updated_at']),
  })
}

/** 以 assessment_sessions 表实现会话仓储，通过 version 条件更新实施乐观锁。 */
export class PgSessionRepository implements SessionRepository {
  /** 按主键读取会话快照。 */
  async findById(id: string): Promise<AssessmentSession | null> {
    const result = await getPool().query('SELECT * FROM assessment_sessions WHERE id = $1', [id])
    const row = result.rows[0]
    return row === undefined ? null : parseSession(row)
  }

  /** 新建会话或按期望版本条件更新；版本不匹配时抛出并发冲突。 */
  async save(
    session: AssessmentSession,
    expectedVersion: number | null,
  ): Promise<AssessmentSession> {
    if (expectedVersion === null) {
      const inserted = await getPool().query(
        `INSERT INTO assessment_sessions (id, status, current_step, version, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO NOTHING
         RETURNING *`,
        [
          session.id,
          session.status,
          session.currentStep,
          session.version,
          session.createdAt,
          session.updatedAt,
        ],
      )
      const row = inserted.rows[0]
      if (row === undefined) {
        throw new ConcurrentUpdateError()
      }
      return parseSession(row)
    }
    const updated = await getPool().query(
      `UPDATE assessment_sessions
       SET status = $2, current_step = $3, version = version + 1, updated_at = $4
       WHERE id = $1 AND version = $5
       RETURNING *`,
      [session.id, session.status, session.currentStep, session.updatedAt, expectedVersion],
    )
    const row = updated.rows[0]
    if (row === undefined) {
      throw new ConcurrentUpdateError()
    }
    return parseSession(row)
  }
}
