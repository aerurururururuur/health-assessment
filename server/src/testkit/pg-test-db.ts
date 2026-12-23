/**
 * @file 集成测试数据库辅助
 * @author WorkBuddy
 *
 * 仅允许在名称含 test/ci 的数据库上执行 TRUNCATE，防止误清空演示或生产库。
 */

import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { closePool, configurePool, getPool } from '../modules/assessment/infrastructure/index.js'

/** 读取集成测试库连接串；未配置时返回 undefined。 */
export function getTestDatabaseUrl(): string | undefined {
  return process.env['TEST_DATABASE_URL'] ?? process.env['DATABASE_URL']
}

/** 防止集成测试误操作非测试库。 */
function assertSafeTestDatabase(url: string): void {
  const dbName = new URL(url).pathname.replace(/^\//, '')
  if (!/test|ci/i.test(dbName)) {
    throw new Error(`拒绝在疑似非测试库上执行集成测试: ${dbName}`)
  }
}

/** 切换连接池到测试库并按顺序应用全部迁移。 */
export async function prepareTestDatabase(url: string): Promise<void> {
  assertSafeTestDatabase(url)
  configurePool(url)
  const migrationsDir = path.resolve(import.meta.dirname, '../../scripts/prod/migrations')
  const files = (await readdir(migrationsDir)).filter((name) => name.endsWith('.sql')).sort()
  for (const filename of files) {
    await getPool().query(await readFile(path.join(migrationsDir, filename), 'utf8'))
  }
}

/** 每个用例前清空全部业务表，保证测试相互隔离。 */
export async function resetTestDatabase(): Promise<void> {
  await getPool().query(
    'TRUNCATE TABLE payment_events, subscriptions, assessment_results, assessment_profiles, assessment_step_events, idempotency_records, assessment_sessions CASCADE',
  )
}

/** 关闭测试连接池。 */
export async function disposeTestDatabase(): Promise<void> {
  await closePool()
}
