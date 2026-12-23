/**
 * @file 创建测评会话用例
 * @author WorkBuddy
 *
 * 匿名身份由服务端生成，前端不得自选 sessionId；后续请求以该 ID 作为持有凭证。
 */

import type { IdGenerator, TimeProvider } from '../../shared/domain/ports/index.js'
import { ConcurrentUpdateError } from '../domain/errors/index.js'
import type { SessionRepository } from '../domain/ports/index.js'
import { AssessmentSessionSchema, type AssessmentSession } from '../domain/schemas/index.js'
import { AssessmentSessionEntity } from '../domain/entities/index.js'

/** 创建会话用例所需的端口集合。 */
export interface CreateSessionDeps {
  sessionRepository: SessionRepository
  idGenerator: IdGenerator
  timeProvider: TimeProvider
}

/** 生成一个全新的草稿会话并落库。 */
export class CreateSessionUseCase {
  readonly #deps: CreateSessionDeps

  constructor(deps: CreateSessionDeps) {
    this.#deps = deps
  }

  /** 最多重试 3 次以应对极小概率的 ID 冲突。 */
  async execute(): Promise<AssessmentSession> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const id = this.#deps.idGenerator.generate()
      const now = this.#deps.timeProvider.now()
      const snapshot = AssessmentSessionEntity.create(id, now).toSnapshot()
      try {
        return AssessmentSessionSchema.parse(
          await this.#deps.sessionRepository.save(snapshot, null),
        )
      } catch (error) {
        if (error instanceof ConcurrentUpdateError && attempt < 2) {
          continue
        }
        throw error
      }
    }
    throw new ConcurrentUpdateError()
  }
}
