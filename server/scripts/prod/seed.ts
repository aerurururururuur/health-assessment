/**
 * @file 演示数据播种脚本
 * @author WorkBuddy
 *
 * 预置两个可直接访问的会话，便于对比付费前后差异化返回：
 * - demo-free-session：已完成评估、订阅 inactive（脱敏）
 * - demo-paid-session：已完成评估、订阅 active（完整）
 * 脚本幂等，重复执行会刷新已支付演示会话的到期时间。
 */

import 'dotenv/config'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { APP_CONFIG, INPUT_FINGERPRINT } from '../../src/index.js'
import {
  closePool,
  getPool,
  PgProfileRepository,
  PgResultRepository,
  PgSessionRepository,
  PgSubscriptionRepository,
} from '../../src/modules/assessment/infrastructure/index.js'
import { HealthEvaluator } from '../../src/modules/assessment/domain/services/index.js'
import { createEmptyProfile } from '../../src/modules/assessment/domain/services/profile-factory.js'
import { AssessmentSessionEntity } from '../../src/modules/assessment/domain/entities/index.js'

const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations')

/** 按顺序应用尚未执行的迁移。 */
async function applyMigrations(): Promise<void> {
  const pool = getPool()
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    filename TEXT PRIMARY KEY,
    applied_at BIGINT NOT NULL
  )`)
  const applied = await pool.query<{ filename: string }>('SELECT filename FROM schema_migrations')
  const appliedSet = new Set(applied.rows.map((row) => row.filename))
  const files = (await readdir(migrationsDir)).filter((name) => name.endsWith('.sql')).sort()
  for (const filename of files) {
    if (appliedSet.has(filename)) continue
    const sql = await readFile(path.join(migrationsDir, filename), 'utf8')
    await pool.query(sql)
    await pool.query('INSERT INTO schema_migrations (filename, applied_at) VALUES ($1, $2)', [
      filename,
      Date.now(),
    ])
  }
}

/** 为一个演示会话写入完整档案、结果与订阅状态。 */
async function seedSession(sessionId: string, paid: boolean, now: number): Promise<void> {
  const pool = getPool()
  const sessionRepo = new PgSessionRepository()
  const profileRepo = new PgProfileRepository()
  const resultRepo = new PgResultRepository()
  const subscriptionRepo = new PgSubscriptionRepository()

  const entity = AssessmentSessionEntity.create(sessionId, now)
  entity.applyStep('identity', now)
  entity.applyStep('body', now)
  entity.applyStep('activity', now)
  entity.markComputed(now)
  const existing = await sessionRepo.findById(sessionId)
  await sessionRepo.save(entity.toSnapshot(), existing === null ? null : existing.version)

  const profile = {
    ...createEmptyProfile(sessionId, now),
    gender: 'male' as const,
    goal: 'lose_weight' as const,
    age: 29,
    heightCm: 175,
    weightKg: 78,
    targetWeightKg: 70,
    activityFrequency: 'moderate' as const,
  }
  await profileRepo.save(profile)
  const result = new HealthEvaluator(APP_CONFIG, INPUT_FINGERPRINT).evaluate(profile, now)
  await resultRepo.save(result)

  const expiresAt = now + APP_CONFIG.subscriptionDays * 24 * 60 * 60 * 1000
  await subscriptionRepo.save({
    sessionId,
    status: paid ? 'active' : 'inactive',
    startedAt: paid ? now : null,
    expiresAt: paid ? expiresAt : null,
    createdAt: now,
    updatedAt: now,
  })

  if (paid) {
    await pool.query(
      `INSERT INTO payment_events (event_id, session_id, amount_cents, currency, status, created_at)
       VALUES ($1, $2, $3, $4, 'succeeded', $5)
       ON CONFLICT (event_id) DO NOTHING`,
      ['evt-demo-paid', sessionId, APP_CONFIG.priceCents, APP_CONFIG.currency, now],
    )
  }
}

async function main(): Promise<void> {
  if (process.env['DATABASE_URL'] === undefined || process.env['DATABASE_URL'].length === 0) {
    throw new Error('缺少环境变量 DATABASE_URL')
  }
  await applyMigrations()
  const now = Date.now()
  await seedSession('demo-free-session', false, now)
  await seedSession('demo-paid-session', true, now)
  console.info('Seeded demo-free-session (teaser) and demo-paid-session (full)')
}

try {
  await main()
} finally {
  await closePool()
}
