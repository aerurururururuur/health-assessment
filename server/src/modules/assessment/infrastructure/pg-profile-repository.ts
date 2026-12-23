/**
 * @file 档案仓储 PostgreSQL 实现
 * @author WorkBuddy
 *
 * UPSERT 采用 COALESCE 字段级合并：即便两个不同步骤的保存并发交错，
 * 也不会用 null 覆盖另一请求刚写入的列。
 */

import type pg from 'pg'
import type { ProfileRepository } from '../domain/ports/index.js'
import { AssessmentProfileSchema, type AssessmentProfile } from '../domain/schemas/index.js'
import { getPool } from './pg-pool.js'

/** 将数据库行映射为领域快照；NUMERIC 驱动返回字符串，需显式转数字。 */
function parseProfile(row: pg.QueryResultRow): AssessmentProfile {
  return AssessmentProfileSchema.parse({
    sessionId: row['session_id'],
    gender: row['gender'],
    goal: row['goal'],
    age: row['age'],
    heightCm: row['height_cm'] === null ? null : Number(row['height_cm']),
    weightKg: row['weight_kg'] === null ? null : Number(row['weight_kg']),
    targetWeightKg: row['target_weight_kg'] === null ? null : Number(row['target_weight_kg']),
    activityFrequency: row['activity_frequency'],
    updatedAt: Number(row['updated_at']),
  })
}

/** 以 assessment_profiles 表实现分步档案仓储。 */
export class PgProfileRepository implements ProfileRepository {
  /** 按 session_id 读取档案。 */
  async findBySessionId(sessionId: string): Promise<AssessmentProfile | null> {
    const result = await getPool().query(
      'SELECT * FROM assessment_profiles WHERE session_id = $1',
      [sessionId],
    )
    const row = result.rows[0]
    return row === undefined ? null : parseProfile(row)
  }

  /** 按字段级 COALESCE 合并写入，保证 null 不会抹除已有值。 */
  async save(profile: AssessmentProfile): Promise<AssessmentProfile> {
    const result = await getPool().query(
      `INSERT INTO assessment_profiles (
         session_id, gender, goal, age, height_cm, weight_kg, target_weight_kg, activity_frequency, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (session_id) DO UPDATE SET
         gender = COALESCE(EXCLUDED.gender, assessment_profiles.gender),
         goal = COALESCE(EXCLUDED.goal, assessment_profiles.goal),
         age = COALESCE(EXCLUDED.age, assessment_profiles.age),
         height_cm = COALESCE(EXCLUDED.height_cm, assessment_profiles.height_cm),
         weight_kg = COALESCE(EXCLUDED.weight_kg, assessment_profiles.weight_kg),
         target_weight_kg = COALESCE(EXCLUDED.target_weight_kg, assessment_profiles.target_weight_kg),
         activity_frequency = COALESCE(EXCLUDED.activity_frequency, assessment_profiles.activity_frequency),
         updated_at = EXCLUDED.updated_at
       RETURNING *`,
      [
        profile.sessionId,
        profile.gender,
        profile.goal,
        profile.age,
        profile.heightCm,
        profile.weightKg,
        profile.targetWeightKg,
        profile.activityFrequency,
        profile.updatedAt,
      ],
    )
    const row = result.rows[0]
    if (row === undefined) {
      throw new Error('档案写入未返回结果')
    }
    return parseProfile(row)
  }
}
