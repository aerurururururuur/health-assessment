/**
 * @file PostgreSQL 连接池
 * @author WorkBuddy
 */

import pg from 'pg'

let pool: pg.Pool | null = null

/** 获取进程级单例连接池；DATABASE_URL 由环境注入，不硬编码。 */
export function getPool(): pg.Pool {
  if (pool === null) {
    const connectionString = process.env['DATABASE_URL']
    if (connectionString === undefined || connectionString.length === 0) {
      throw new Error('缺少环境变量 DATABASE_URL')
    }
    pool = new pg.Pool({ connectionString, max: 10 })
  }
  return pool
}

/** 显式切换连接池目标（集成测试连接独立测试库时使用）。 */
export function configurePool(connectionString: string): void {
  pool = new pg.Pool({ connectionString, max: 10 })
}

/** 关闭连接池；测试收尾调用，避免进程挂起。 */
export async function closePool(): Promise<void> {
  if (pool !== null) {
    const current = pool
    pool = null
    await current.end()
  }
}

/** 在单事务内执行回调，供支付回调与状态迁移的原子写入使用。 */
export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
