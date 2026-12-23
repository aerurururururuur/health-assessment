/**
 * @file 演示数据播种脚本
 *
 * 预置两个可直接访问的会话，便于对比付费前后差异化返回：
 * - demo-free-session：已完成评估、订阅 inactive（脱敏）
 * - demo-paid-session：已完成评估、订阅 active（完整）
 * 档案覆盖 6 步 21 字段，并同步写入 append-only 事件流，
 * 因此演示会话的 /timeline 也能给出 consistent: true 的重放结论。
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
  PgStepEventRepository,
  PgSubscriptionRepository,
} from '../../src/modules/assessment/infrastructure/index.js'
import { HealthEvaluator } from '../../src/modules/assessment/domain/services/index.js'
import { createEmptyProfile } from '../../src/modules/assessment/domain/services/profile-factory.js'
import { AssessmentSessionEntity } from '../../src/modules/assessment/domain/entities/index.js'
import {
  StepEventSchema,
  type AssessmentStep,
} from '../../src/modules/assessment/domain/schemas/index.js'

const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations')

/** 与档案完全一致的 6 步增量数据，用于事件流重放。 */
const DEMO_STEPS: { step: AssessmentStep; payload: Record<string, unknown> }[] = [
  { step: 'identity', payload: { gender: 'male', goal: 'lose_weight', experience: 'beginner' } },
  {
    step: 'body',
    payload: { age: 29, heightCm: 175, weightKg: 78, targetWeightKg: 70, bodyType: 'average' },
  },
  {
    step: 'activity',
    payload: { activityFrequency: 'moderate', workSchedule: 'mixed', dailySteps: 8000 },
  },
  { step: 'lifestyle', payload: { sleepHours: 7.5, energyLevel: 'medium', stressLevel: 'low' } },
  {
    step: 'nutrition',
    payload: {
      waterLiters: 2,
      mealsPerDay: 3,
      dietPattern: 'balanced',
      lateNightSnack: false,
    },
  },
  { step: 'goalEvent', payload: { upcomingEvent: 'vacation', targetAreas: ['belly', 'legs'] } },
]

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

/** 为一个演示会话写入完整档案、事件流、结果与订阅状态。 */
async function seedSession(sessionId: string, paid: boolean, now: number): Promise<void> {
  const pool = getPool()
  const sessionRepo = new PgSessionRepository()
  const profileRepo = new PgProfileRepository()
  const resultRepo = new PgResultRepository()
  const subscriptionRepo = new PgSubscriptionRepository()
  const eventRepo = new PgStepEventRepository()

  const entity = AssessmentSessionEntity.create(sessionId, now)
  const profile = { ...createEmptyProfile(sessionId, now) }
  for (const item of DEMO_STEPS) {
    entity.applyStep(item.step, now)
    Object.assign(profile, item.payload)
  }
  entity.markComputed(now)
  // 会话必须先落库：步骤事件带 session_id 外键，空库播种时不能先写事件
  const existing = await sessionRepo.findById(sessionId)
  await sessionRepo.save(entity.toSnapshot(), existing === null ? null : existing.version)
  for (const [index, item] of DEMO_STEPS.entries()) {
    await eventRepo.append(
      StepEventSchema.parse({
        eventId: `${sessionId}:${index + 1}`,
        sessionId,
        step: item.step,
        payload: item.payload,
        version: index + 1,
        receivedAt: now,
      }),
    )
  }

  profile.updatedAt = now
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
  console.info(
    'Seeded demo-free-session (teaser) and demo-paid-session (full) with 6-step profiles',
  )
}

try {
  await main()
} finally {
  await closePool()
}
