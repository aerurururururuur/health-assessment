/**
 * @file 分层依赖与单一真实来源守卫
 * @author WorkBuddy
 */

import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC_ROOT = path.resolve(__dirname, '../../modules')

/** 递归收集 src/modules 下所有 .ts 文件。 */
async function collectTsFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await collectTsFiles(full)))
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
      files.push(full)
    }
  }
  return files
}

const files = await collectTsFiles(SRC_ROOT)

describe('分层依赖守卫', () => {
  const read = async (file: string): Promise<string> => readFile(file, 'utf8')

  it('domain 层不引用框架、I/O、node 内置模块、upper layers', async () => {
    const domainFiles = files.filter((file) => file.includes(`${path.sep}domain${path.sep}`))
    expect(domainFiles.length).toBeGreaterThan(0)
    for (const file of domainFiles) {
      const content = await read(file)
      expect(content, file).not.toMatch(/from\s+['"](express|pg|pino|node:)/)
      expect(content, file).not.toMatch(/from\s+['"][^'"]*\/(infrastructure|application)\//)
    }
  })

  it('application 层不直接引用基础设施层', async () => {
    const appFiles = files.filter((file) => file.includes(`${path.sep}application${path.sep}`))
    expect(appFiles.length).toBeGreaterThan(0)
    for (const file of appFiles) {
      const content = await read(file)
      expect(content, file).not.toMatch(/from\s+['"][^'"]*\/infrastructure\//)
    }
  })

  it('数据形状只在 domain/schemas 定义，其余位置禁止手写对象类型与 as 断言', async () => {
    for (const file of files) {
      if (file.includes(`${path.sep}domain${path.sep}schemas${path.sep}`)) {
        continue
      }
      const content = await read(file)
      expect(content, file).not.toMatch(/export\s+(interface|type)\s+\w+\s*=\s*\{/)
      expect(content, file).not.toMatch(/\bas\s+(?!const\b)[A-Z]/)
    }
  })
})
