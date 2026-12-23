/**
 * @file 结果页差异化返回用例单元测试
 */

import { describe, expect, it } from 'vitest'
import { FixedClock } from '../../../testkit/clock.js'
import type {
  ResultRepository,
  SessionRepository,
  SubscriptionRepository,
} from '../domain/ports/index.js'
import type {
  AssessmentConfig,
  AssessmentResult,
  AssessmentSession,
  Subscription,
} from '../domain/schemas/index.js'
import { GetResultUseCase } from './get-result.usecase.js'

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
const result: AssessmentResult = {
  sessionId: 's1',
  bmi: 26.1,
  bmiCategory: 'overweight',
  dailyCalories: 2411,
  weeklyRateKg: 0.25,
  targetDate: now + 1000,
  projection: [{ week: 1, weightKg: 79.8, expectedKg: 79.7, lowerKg: 79.6, upperKg: 79.8 }],
  computedAt: now,
  algorithmVersion: 'bayes-v1',
  inputSnapshot: { weightKg: 80 },
  inputHash: 'abc123',
  explain: {
    algorithmVersion: 'bayes-v1',
    formula: 'λ_post = λ₀ + Σλᵢ',
    prior: { meanKgPerWeek: 0.5, sdKgPerWeek: 0.2, precision: 25 },
    evidence: [],
    posterior: { meanKgPerWeek: 0.5, sdKgPerWeek: 0.1, precision: 100, lowerBoundKgPerWeek: 0.34 },
    dataCompleteness: {
      answeredSteps: 3,
      totalSteps: 6,
      collectedFields: 7,
      totalFields: 21,
      evidenceCount: 5,
      maxEvidenceCount: 17,
      uncertaintyReduction: 0.5,
      missingEnhancedSteps: ['lifestyle', 'nutrition', 'goalEvent'],
      note: '仅填写核心步骤',
    },
    feasibility: {
      eventDate: null,
      weeksToEvent: null,
      weeksNeeded: null,
      feasible: null,
      note: '未提供目标事件日期',
    },
    decision: {
      confidenceLevel: 0.9,
      conservativeRateKgPerWeek: 0.34,
      clampedTo: 'none',
      maxProjectionWeeks: 52,
      disclaimer: '预测仅供参考',
    },
  },
}

function createUseCase(subscription: Subscription | null): GetResultUseCase {
  const sessionRepository: SessionRepository = {
    findById: async () => session,
    save: async () => session,
  }
  const resultRepository: ResultRepository = {
    findBySessionId: async () => result,
    save: async () => result,
  }
  const subscriptionRepository: SubscriptionRepository = {
    findBySessionId: async () => subscription,
    save: async (value) => value,
  }
  return new GetResultUseCase({
    sessionRepository,
    resultRepository,
    subscriptionRepository,
    timeProvider: new FixedClock(now),
    config,
  })
}

describe('GetResultUseCase', () => {
  it('无订阅时只构造白名单字段，受保护字段不存在于响应对象', async () => {
    const response = await createUseCase(null).execute('s1')
    expect(response.access).toBe('teaser')
    expect(Object.keys(response).sort()).toEqual(
      [
        'access',
        'bmi',
        'bmiCategory',
        'dailyCalories',
        'dataCompleteness',
        'lockedFields',
        'policyVersion',
        'requiresSubscription',
        'sessionId',
        'upsellMessage',
      ].sort(),
    )
    expect(response).not.toHaveProperty('projection')
    expect(response).not.toHaveProperty('targetDate')
    expect(response).not.toHaveProperty('explain')
    expect(response).not.toHaveProperty('inputHash')
  })

  it('有效订阅时返回完整结果', async () => {
    const active: Subscription = {
      sessionId: 's1',
      status: 'active',
      startedAt: now,
      expiresAt: now + 86400000,
      createdAt: now,
      updatedAt: now,
    }
    const response = await createUseCase(active).execute('s1')
    expect(response.access).toBe('full')
    expect(response).toHaveProperty('projection')
  })

  it('过期订阅回落为脱敏结果', async () => {
    const expired: Subscription = {
      sessionId: 's1',
      status: 'active',
      startedAt: now - 100000,
      expiresAt: now - 1,
      createdAt: now - 100000,
      updatedAt: now - 100000,
    }
    expect((await createUseCase(expired).execute('s1')).access).toBe('teaser')
  })
})
