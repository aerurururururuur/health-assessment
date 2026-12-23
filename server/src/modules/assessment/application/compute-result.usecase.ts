/**
 * @file 触发健康评估用例
 * @author WorkBuddy
 */

import type { TimeProvider } from '../../shared/domain/ports/index.js'
import { AssessmentSessionEntity } from '../domain/entities/index.js'
import { SessionNotFoundError } from '../domain/errors/index.js'
import type {
  ProfileRepository,
  ResultRepository,
  SessionRepository,
} from '../domain/ports/index.js'
import { AssessmentResultSchema, type AssessmentResult } from '../domain/schemas/index.js'
import { createEmptyProfile, type HealthEvaluator } from '../domain/services/index.js'
import type { StepValidator } from '../domain/validators/index.js'

/** 评估计算用例所需的端口集合。 */
export interface ComputeResultDeps {
  sessionRepository: SessionRepository
  profileRepository: ProfileRepository
  resultRepository: ResultRepository
  validator: StepValidator
  evaluator: HealthEvaluator
  timeProvider: TimeProvider
}

/** 校验完整档案、运行算法并持久化完整结果与会话终态。 */
export class ComputeResultUseCase {
  readonly #deps: ComputeResultDeps

  constructor(deps: ComputeResultDeps) {
    this.#deps = deps
  }

  /** 触发一次评估；已计算的会话不会重复计算。 */
  async execute(sessionId: string): Promise<AssessmentResult> {
    const existing = await this.#deps.sessionRepository.findById(sessionId)
    if (existing === null) {
      throw new SessionNotFoundError(sessionId)
    }
    const cached = await this.#deps.resultRepository.findBySessionId(sessionId)
    if (existing.status === 'computed' && cached !== null) {
      return AssessmentResultSchema.parse(cached)
    }
    const now = this.#deps.timeProvider.now()
    const profile =
      (await this.#deps.profileRepository.findBySessionId(sessionId)) ??
      createEmptyProfile(sessionId, now)
    this.#deps.validator.validateCompleteProfile(profile)
    const result = this.#deps.evaluator.evaluate(profile, now)
    const entity = new AssessmentSessionEntity(existing)
    entity.markComputed(now)
    await this.#deps.resultRepository.save(result)
    await this.#deps.sessionRepository.save(entity.toSnapshot(), existing.version)
    return AssessmentResultSchema.parse(result)
  }
}
