/**
 * @file 顺序 SQL 迁移执行器
 * @author WorkBuddy
 */

import 'dotenv/config'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations')

/** 在空库或增量库上应用全部未执行迁移。 */
async function main(): Promise<void> {
  const connectionString = process.env['DATABASE_URL']
  if (connectionString === undefined || connectionString.length === 0) {
    throw new Error('缺少环境变量 DATABASE_URL')
  }
  const client = new pg.Client({ connectionString })
  await client.connect()
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at BIGINT NOT NULL
    )`)
    const applied = await client.query<{ filename: string }>(
      'SELECT filename FROM schema_migrations',
    )
    const appliedSet = new Set(applied.rows.map((row) => row.filename))
    const files = (await readdir(migrationsDir)).filter((name) => name.endsWith('.sql')).sort()
    let count = 0
    for (const filename of files) {
      if (appliedSet.has(filename)) {
        continue
      }
      const sql = await readFile(path.join(migrationsDir, filename), 'utf8')
      await client.query('BEGIN')
      try {
        await client.query(sql)
        await client.query('INSERT INTO schema_migrations (filename, applied_at) VALUES ($1, $2)', [
          filename,
          Date.now(),
        ])
        await client.query('COMMIT')
        count += 1
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
    }
    console.info(`Applied ${count} migration(s); ${files.length - count} already applied`)
  } finally {
    await client.end()
  }
}

await main()
