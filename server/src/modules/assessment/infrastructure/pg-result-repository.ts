/**
 * @file 结果仓储 PostgreSQL 实现
 * @author WorkBuddy
 */

import type pg from 'pg'
import type { ResultRepository } from '../domain/ports/index.js'
import { AssessmentResultSchema, type AssessmentResult } from '../domain/schemas/index.js'
import { getPool } from './pg-pool.js'

/** 将数据库行（含 JSONB 曲线）解析为完整评估结果。 */
function parseResult(row: pg.QueryResultRow): AssessmentResult {
  return AssessmentResultSchema.parse({
    sessionId: row['session_id'],
    bmi: Number(row['bmi']),
    bmiCategory: row['bmi_category'],
    dailyCalories: row['daily_calories'],
    weeklyRateKg: Number(row['weekly_rate_kg']),
    targetDate: Number(row['target_date']),
    projection: row['projection'],
    computedAt: Number(row['computed_at']),
  })
}

/** 以 assessment_results 表实现完整评估结果仓储。 */
export class PgResultRepository implements ResultRepository {
  /** 按 session_id 读取完整结果（受保护字段仅存于数据库，由应用层决定是否投影）。 */
  async findBySessionId(sessionId: string): Promise<AssessmentResult | null> {
    const result = await getPool().query('SELECT * FROM assessment_results WHERE session_id = $1', [
      sessionId,
    ])
    const row = result.rows[0]
    return row === undefined ? null : parseResult(row)
  }

  /** 按 session_id UPSERT 完整结果；已计算结果不覆盖（由用例保证幂等）。 */
  async save(result: AssessmentResult): Promise<AssessmentResult> {
    const inserted = await getPool().query(
      `INSERT INTO assessment_results (
         session_id, bmi, bmi_category, daily_calories, weekly_rate_kg, target_date, projection, computed_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
       ON CONFLICT (session_id) DO NOTHING
       RETURNING *`,
      [
        result.sessionId,
        result.bmi,
        result.bmiCategory,
        result.dailyCalories,
        result.weeklyRateKg,
        result.targetDate,
        JSON.stringify(result.projection),
        result.computedAt,
      ],
    )
    const row = inserted.rows[0]
    return row === undefined
      ? AssessmentResultSchema.parse(await this.findBySessionId(result.sessionId))
      : parseResult(row)
  }
}
