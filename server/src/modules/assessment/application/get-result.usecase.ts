/**
 * @file 结果页鉴权与差异化返回用例
 *
 * 脱敏投影只在此处发生：非会员对象由白名单 Schema 重新构造，受保护字段
 * （targetDate / weeklyRateKg / projection）根本不会进入响应对象。
 */

import type { TimeProvider } from '../../shared/domain/ports/index.js'
import { AssessmentNotComputedError, SessionNotFoundError } from '../domain/errors/index.js'
import type {
  ResultRepository,
  SessionRepository,
  SubscriptionRepository,
} from '../domain/ports/index.js'
import {
  ACCESS_POLICY_VERSION,
  LOCKED_FIELDS,
  ResultResponseSchema,
  TeaserResultSchema,
  type AssessmentConfig,
  type ResultResponse,
} from '../domain/schemas/index.js'
import { SubscriptionStatusValue } from '../domain/value-objects/index.js'

/** 结果页用例所需的端口集合。 */
export interface GetResultDeps {
  sessionRepository: SessionRepository
  resultRepository: ResultRepository
  subscriptionRepository: SubscriptionRepository
  timeProvider: TimeProvider
  config: AssessmentConfig
}

/** 按订阅状态返回脱敏或完整结果。 */
export class GetResultUseCase {
  readonly #deps: GetResultDeps

  constructor(deps: GetResultDeps) {
    this.#deps = deps
  }

  /** 读取结果页数据。 */
  async execute(sessionId: string): Promise<ResultResponse> {
    const session = await this.#deps.sessionRepository.findById(sessionId)
    if (session === null) {
      throw new SessionNotFoundError(sessionId)
    }
    if (session.status !== 'computed') {
      throw new AssessmentNotComputedError()
    }
    const result = await this.#deps.resultRepository.findBySessionId(sessionId)
    if (result === null) {
      throw new AssessmentNotComputedError()
    }
    const now = this.#deps.timeProvider.now()
    const subscription = await this.#deps.subscriptionRepository.findBySessionId(sessionId)
    const status = new SubscriptionStatusValue(
      subscription?.status ?? 'inactive',
      subscription?.expiresAt ?? null,
    )
    if (status.isActive(now)) {
      return ResultResponseSchema.parse({ ...result, access: 'full', requiresSubscription: false })
    }
    return TeaserResultSchema.parse({
      sessionId: result.sessionId,
      bmi: result.bmi,
      bmiCategory: result.bmiCategory,
      dailyCalories: result.dailyCalories,
      access: 'teaser',
      requiresSubscription: true,
      upsellMessage: this.#deps.config.upsellMessage,
      policyVersion: ACCESS_POLICY_VERSION,
      lockedFields: [...LOCKED_FIELDS],
      dataCompleteness: result.explain.dataCompleteness,
    })
  }
}
