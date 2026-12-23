/**
 * @file 订阅状态值对象
 * @author WorkBuddy
 *
 * 订阅有效性由「状态 + 到期时间」共同判定，不能用单个布尔表达过期与退款。
 */

import { SubscriptionStatusSchema, type SubscriptionStatus } from '../schemas/index.js'

/** 封装订阅状态与到期判断。 */
export class SubscriptionStatusValue {
  readonly #status: SubscriptionStatus
  readonly #expiresAt: number | null

  constructor(status: SubscriptionStatus, expiresAt: number | null) {
    this.#status = SubscriptionStatusSchema.parse(status)
    this.#expiresAt = expiresAt
  }

  /** 只有 active 且未过期的订阅可访问完整结果。 */
  isActive(now: number): boolean {
    return this.#status === 'active' && this.#expiresAt !== null && this.#expiresAt > now
  }

  /** 读取时按当前时间收敛状态，过期订阅对外表现为 expired。 */
  resolved(now: number): SubscriptionStatus {
    if (this.#status === 'active' && !this.isActive(now)) {
      return 'expired'
    }
    return this.#status
  }
}
