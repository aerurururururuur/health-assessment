/**
 * @file 脱敏策略自证用例
 * @author WorkBuddy
 *
 * 只返回字段集合与策略版本，不含任何结果数据；让服务端脱敏成为可观察契约。
 */

import { SessionNotFoundError } from '../domain/errors/index.js'
import type { SessionRepository } from '../domain/ports/index.js'
import {
  ACCESS_POLICY_VERSION,
  LOCKED_FIELDS,
  TEASER_FIELDS,
  AccessPolicyResponseSchema,
  type AssessmentConfig,
  type AccessPolicyResponse,
} from '../domain/schemas/index.js'

/** 策略自证用例所需的依赖。 */
export interface GetAccessPolicyDeps {
  sessionRepository: SessionRepository
  config: AssessmentConfig
}

/** 返回字段级访问策略。 */
export class GetAccessPolicyUseCase {
  readonly #deps: GetAccessPolicyDeps

  constructor(deps: GetAccessPolicyDeps) {
    this.#deps = deps
  }

  /** 查询指定会话的字段级访问策略（不泄露数据）。 */
  async execute(sessionId: string): Promise<AccessPolicyResponse> {
    const session = await this.#deps.sessionRepository.findById(sessionId)
    if (session === null) {
      throw new SessionNotFoundError(sessionId)
    }
    return AccessPolicyResponseSchema.parse({
      policyVersion: ACCESS_POLICY_VERSION,
      teaserFields: [...TEASER_FIELDS],
      lockedFields: [...LOCKED_FIELDS],
      requiresSubscription: true,
      hint: this.#deps.config.upsellMessage,
    })
  }
}
