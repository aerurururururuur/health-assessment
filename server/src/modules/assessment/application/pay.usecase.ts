/**
 * @file 模拟支付回调用例
 * @author WorkBuddy
 */

import type { TimeProvider } from '../../shared/domain/ports/index.js'
import {
  InvalidSessionStateError,
  PaymentRejectedError,
  SessionNotFoundError,
} from '../domain/errors/index.js'
import type { PaymentSettlementPort, SessionRepository } from '../domain/ports/index.js'
import {
  PayRequestSchema,
  PayResponseSchema,
  type AssessmentConfig,
  type PaymentEvent,
  type PayResponse,
  type Subscription,
} from '../domain/schemas/index.js'

const DAY_MS = 24 * 60 * 60 * 1000

/** 支付回调用例所需的端口集合。 */
export interface PayDeps {
  sessionRepository: SessionRepository
  settlement: PaymentSettlementPort
  timeProvider: TimeProvider
  config: AssessmentConfig
}

/** 以 eventId 幂等处理支付回调并激活订阅。 */
export class PayUseCase {
  readonly #deps: PayDeps

  constructor(deps: PayDeps) {
    this.#deps = deps
  }

  /** 处理一次模拟支付回调。 */
  async execute(rawBody: unknown): Promise<PayResponse> {
    const body = PayRequestSchema.parse(rawBody)
    if (body.amountCents !== this.#deps.config.priceCents) {
      throw new PaymentRejectedError('支付金额与订单不匹配')
    }
    const session = await this.#deps.sessionRepository.findById(body.sessionId)
    if (session === null) {
      throw new SessionNotFoundError(body.sessionId)
    }
    // 未产出评估结果时不允许开通订阅，避免「付费后仍无结果可看」的断点
    if (session.status !== 'computed') {
      throw new InvalidSessionStateError('请先完成测评并触发评估后再支付')
    }
    const now = this.#deps.timeProvider.now()
    const event: PaymentEvent = {
      eventId: body.eventId,
      sessionId: body.sessionId,
      amountCents: body.amountCents,
      currency: body.currency,
      status: body.status,
      createdAt: now,
    }
    const subscription: Subscription = {
      sessionId: body.sessionId,
      status: 'active',
      startedAt: now,
      expiresAt: now + this.#deps.config.subscriptionDays * DAY_MS,
      createdAt: now,
      updatedAt: now,
    }
    const outcome = await this.#deps.settlement.settle(event, subscription)
    return PayResponseSchema.parse({
      sessionId: body.sessionId,
      subscription: outcome.subscription,
      replayed: outcome.replayed,
    })
  }
}
