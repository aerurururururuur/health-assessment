/**
 * @file 固定时钟测试替身
 * @author WorkBuddy
 */

import type { TimeProvider } from '../modules/shared/domain/ports/index.js'

/** 返回预设时间戳的时钟替身，用于时间与预测日期断言。 */
export class FixedClock implements TimeProvider {
  readonly #timestamp: number

  constructor(timestamp: number) {
    this.#timestamp = timestamp
  }

  now(): number {
    return this.#timestamp
  }
}
