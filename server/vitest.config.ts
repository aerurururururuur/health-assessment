/**
 * @file 配置后端测试发现范围与路径别名
 * @author WorkBuddy
 */

import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  resolve: {
    alias: {
      '@shared': path.resolve(import.meta.dirname, 'src/modules/shared'),
      '@testkit': path.resolve(import.meta.dirname, 'src/testkit'),
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
})
