/**
 * @file 支付回调用例单元测试
 * @author WorkBuddy
 */

import { describe, expect, it } from 'vitest'
import { FixedClock } from '../../../testkit/clock.js'
import { PaymentRejectedError } from '../domain/errors/index.js'
import type {
  PaymentSettlementPort,
  SessionRepository,
  SettlementOutcome,
} from '../domain/ports/index.js'
import type {
  AssessmentConfig,
  AssessmentSession,
  PaymentEvent,
  Subscription,
} from '../domain/schemas/index.js'
import { PayUseCase } from './pay.usecase.js'

const now = 1_800_000_000_000
const config: AssessmentConfig = {
  subscriptionDays: 30,
  priceCents: 9900,
  currency: 'CNY',
  minWeeklyRateKg: 0.25,
  maxWeeklyRateKg: 1,
  upsellMessage: '解锁完整预测曲线',
}
const session: AssessmentSession = {
  id: 's1',
  status: 'computed',
  currentStep: 'activity',
  version: 4,
  createdAt: now,
  updatedAt: now,
}
const payBody = {
  eventId: 'evt-1',
  sessionId: 's1',
  amountCents: 9900,
  currency: 'CNY',
  status: 'succeeded',
} as const

/** 与 PG 实现语义一致的内存幂等结算替身。 */
function createSettlement(): PaymentSettlementPort {
  const events = new Map<string, PaymentEvent>()
  const subscriptions = new Map<string, Subscription>()
  return {
    settle: async (event, subscription): Promise<SettlementOutcome> => {
      const prior = events.get(event.eventId)
      if (prior !== undefined) {
        if (prior.sessionId !== event.sessionId || prior.amountCents !== event.amountCents) {
          throw new PaymentRejectedError('幂等键已被其他订单占用')
        }
        const existing = subscriptions.get(event.sessionId)
        if (existing === undefined) {
          throw new PaymentRejectedError('支付流水与订阅状态不一致')
        }
        return { subscription: existing, replayed: true }
      }
      events.set(event.eventId, event)
      subscriptions.set(subscription.sessionId, subscription)
      return { subscription, replayed: false }
    },
  }
}

function createUseCase(): PayUseCase {
  const sessionRepository: SessionRepository = {
    findById: async (id) => (id === session.id ? session : null),
    save: async () => session,
  }
  return new PayUseCase({
    sessionRepository,
    settlement: createSettlement(),
    timeProvider: new FixedClock(now),
    config,
  })
}

describe('PayUseCase', () => {
  it('校验通过激活订阅并计算到期时间', async () => {
    const response = await createUseCase().execute(payBody)
    expect(response.replayed).toBe(false)
    expect(response.subscription).toMatchObject({
      status: 'active',
      startedAt: now,
      expiresAt: now + 30 * 24 * 60 * 60 * 1000,
    })
  })

  it('相同 eventId 重放不重复授权', async () => {
    const useCase = createUseCase()
    const first = await useCase.execute(payBody)
    const second = await useCase.execute(payBody)
    expect(second.replayed).toBe(true)
    expect(second.subscription).toEqual(first.subscription)
  })

  it('金额不符或 sessionId 不存在时被拒绝', async () => {
    const useCase = createUseCase()
    await expect(useCase.execute({ ...payBody, amountCents: 1 })).rejects.toThrow(
      PaymentRejectedError,
    )
    await expect(useCase.execute({ ...payBody, sessionId: 'ghost' })).rejects.toThrow()
    await expect(useCase.execute({ ...payBody, currency: 'USD' })).rejects.toThrow()
  })
})
