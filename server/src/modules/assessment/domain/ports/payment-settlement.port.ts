/**
 * @file 支付结算原子端口
 * @author WorkBuddy
 *
 * 支付事件写入与订阅激活必须原子完成；该端口把「事务边界」显式建模，
 * 避免应用层直接依赖具体数据库事务实现。
 */

import type { PaymentEvent, Subscription } from '../schemas/index.js'

/** 一次结算的结果，replayed 标识重复回调。 */
export interface SettlementOutcome {
  subscription: Subscription
  replayed: boolean
}

/** 支付回调的原子持久化端口。 */
export interface PaymentSettlementPort {
  /** 在单事务内插入幂等事件并激活订阅；同 eventId 重放返回已有订阅。 */
  settle(event: PaymentEvent, subscription: Subscription): Promise<SettlementOutcome>
}
