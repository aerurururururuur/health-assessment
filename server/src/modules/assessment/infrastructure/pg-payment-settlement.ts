/**
 * @file 支付结算 PostgreSQL 实现
 * @author WorkBuddy
 *
 * 单事务内先插入幂等事件再激活订阅：event_id 唯一键保证并发重复回调只有一个成功，
 * 任一环节失败整体回滚，避免「收了钱没开通」或「开通了没流水」。
 */

import type pg from 'pg'
import { PaymentRejectedError } from '../domain/errors/index.js'
import type { PaymentSettlementPort, SettlementOutcome } from '../domain/ports/index.js'
import type { PaymentEvent, Subscription } from '../domain/schemas/index.js'
import { withTransaction } from './pg-pool.js'
import { parseSubscription } from './pg-subscription-repository.js'

/** 以事务方式落实支付事件与订阅状态。 */
export class PgPaymentSettlement implements PaymentSettlementPort {
  /** 幂等结算；eventId 冲突时核对订单归属并返回已有订阅。 */
  async settle(event: PaymentEvent, subscription: Subscription): Promise<SettlementOutcome> {
    return withTransaction(async (client) => {
      const inserted = await client.query(
        `INSERT INTO payment_events (event_id, session_id, amount_cents, currency, status, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (event_id) DO NOTHING
         RETURNING event_id`,
        [
          event.eventId,
          event.sessionId,
          event.amountCents,
          event.currency,
          event.status,
          event.createdAt,
        ],
      )
      if (inserted.rows[0] === undefined) {
        return this.#handleReplay(client, event)
      }
      const subscriptionResult = await client.query(
        `INSERT INTO subscriptions (session_id, status, started_at, expires_at, created_at, updated_at)
         VALUES ($1, 'active', $2, $3, $4, $4)
         ON CONFLICT (session_id) DO UPDATE SET
           status = 'active',
           started_at = $2,
           expires_at = GREATEST(COALESCE(subscriptions.expires_at, 0), $3),
           updated_at = $4
         RETURNING *`,
        [
          subscription.sessionId,
          subscription.startedAt,
          subscription.expiresAt,
          subscription.updatedAt,
        ],
      )
      const row = subscriptionResult.rows[0]
      if (row === undefined) {
        throw new Error('订阅激活未返回结果')
      }
      return { subscription: parseSubscription(row), replayed: false }
    })
  }

  /** 校验重放事件与原订单一致，返回当前订阅。 */
  async #handleReplay(client: pg.PoolClient, event: PaymentEvent): Promise<SettlementOutcome> {
    const existingEvent = await client.query(
      'SELECT session_id, amount_cents, currency FROM payment_events WHERE event_id = $1',
      [event.eventId],
    )
    const prior = existingEvent.rows[0]
    if (prior === undefined) {
      throw new PaymentRejectedError('支付流水一致性异常')
    }
    if (
      prior['session_id'] !== event.sessionId ||
      Number(prior['amount_cents']) !== event.amountCents ||
      prior['currency'] !== event.currency
    ) {
      throw new PaymentRejectedError('幂等键已被其他订单占用')
    }
    const existingSubscription = await client.query(
      'SELECT * FROM subscriptions WHERE session_id = $1',
      [event.sessionId],
    )
    const subscriptionRow = existingSubscription.rows[0]
    if (subscriptionRow === undefined) {
      throw new PaymentRejectedError('支付流水与订阅状态不一致')
    }
    return { subscription: parseSubscription(subscriptionRow), replayed: true }
  }
}
