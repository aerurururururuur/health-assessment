/**
 * @file 结果仓储 PostgreSQL 实现
 *
 * 结果可复现：算法版本、输入快照、输入指纹与解释链随结果一同落库；
 * 仅当输入指纹变化时刷新既有行，使线上旧数据自动升级而不重复计算。
 */

import type pg from 'pg'
import type { ResultRepository } from '../domain/ports/index.js'
import {
  AssessmentResultSchema,
  BayesExplainSchema,
  type AssessmentResult,
} from '../domain/schemas/index.js'
import { getPool } from './pg-pool.js'

/** 兼容算法升级前的结果行（bayes_explain 默认空对象）。 */
const LEGACY_EXPLAIN = BayesExplainSchema.parse({
  algorithmVersion: 'legacy-v1',
  formula: '',
  prior: { meanKgPerWeek: 0, sdKgPerWeek: 1, precision: 1 },
  evidence: [],
  posterior: { meanKgPerWeek: 0, sdKgPerWeek: 1, precision: 1, lowerBoundKgPerWeek: 0 },
  dataCompleteness: {
    answeredSteps: 0,
    totalSteps: 6,
    collectedFields: 0,
    totalFields: 21,
    evidenceCount: 0,
    maxEvidenceCount: 17,
    uncertaintyReduction: 0,
    missingEnhancedSteps: ['lifestyle', 'nutrition', 'goalEvent'],
    note: '算法升级前的历史结果，未记录数据完整度',
  },
  feasibility: {
    eventDate: null,
    weeksToEvent: null,
    weeksNeeded: null,
    feasible: null,
    note: '算法升级前的历史结果，未做可行性判定',
  },
  decision: {
    confidenceLevel: 0.9,
    conservativeRateKgPerWeek: 0,
    clampedTo: 'none',
    maxProjectionWeeks: 52,
    disclaimer: '',
  },
})

/** 将数据库行（含 JSONB 曲线与解释链）解析为完整评估结果。 */
function parseResult(row: pg.QueryResultRow): AssessmentResult {
  const rawExplain = row['bayes_explain']
  return AssessmentResultSchema.parse({
    sessionId: row['session_id'],
    bmi: Number(row['bmi']),
    bmiCategory: row['bmi_category'],
    dailyCalories: row['daily_calories'],
    weeklyRateKg: Number(row['weekly_rate_kg']),
    targetDate: Number(row['target_date']),
    projection: row['projection'],
    computedAt: Number(row['computed_at']),
    algorithmVersion: row['algorithm_version'] ?? 'legacy-v1',
    inputSnapshot: row['input_snapshot'] ?? {},
    inputHash: row['input_hash'] ?? '',
    explain: (() => {
      if (rawExplain === null || typeof rawExplain !== 'object') {
        return LEGACY_EXPLAIN
      }
      // 线上旧算法版本的解释链缺新字段时降级，避免 /result 直接 500
      const parsed = BayesExplainSchema.safeParse(rawExplain)
      return parsed.success ? parsed.data : LEGACY_EXPLAIN
    })(),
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

  /** UPSERT 完整结果；同输入指纹不覆盖，算法或输入变化时刷新。 */
  async save(result: AssessmentResult): Promise<AssessmentResult> {
    const inserted = await getPool().query(
      `INSERT INTO assessment_results (
         session_id, bmi, bmi_category, daily_calories, weekly_rate_kg, target_date,
         projection, computed_at, algorithm_version, input_snapshot, input_hash, bayes_explain
       ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10::jsonb, $11, $12::jsonb)
       ON CONFLICT (session_id) DO UPDATE SET
         bmi = EXCLUDED.bmi,
         bmi_category = EXCLUDED.bmi_category,
         daily_calories = EXCLUDED.daily_calories,
         weekly_rate_kg = EXCLUDED.weekly_rate_kg,
         target_date = EXCLUDED.target_date,
         projection = EXCLUDED.projection,
         computed_at = EXCLUDED.computed_at,
         algorithm_version = EXCLUDED.algorithm_version,
         input_snapshot = EXCLUDED.input_snapshot,
         input_hash = EXCLUDED.input_hash,
         bayes_explain = EXCLUDED.bayes_explain
       WHERE assessment_results.input_hash <> EXCLUDED.input_hash
          OR assessment_results.algorithm_version <> EXCLUDED.algorithm_version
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
        result.algorithmVersion,
        JSON.stringify(result.inputSnapshot),
        result.inputHash,
        JSON.stringify(result.explain),
      ],
    )
    const row = inserted.rows[0]
    return row === undefined
      ? AssessmentResultSchema.parse(await this.findBySessionId(result.sessionId))
      : parseResult(row)
  }
}
