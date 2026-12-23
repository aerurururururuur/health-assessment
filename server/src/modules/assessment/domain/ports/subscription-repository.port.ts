/**
 * @file 订阅与支付事件仓储端口
 * @author WorkBuddy
 */

import type { Subscription } from '../schemas/index.js'

/** 订阅状态持久化端口。 */
export interface SubscriptionRepository {
  findBySessionId(sessionId: string): Promise<Subscription | null>
  save(subscription: Subscription): Promise<Subscription>
}
