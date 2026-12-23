/**
 * @file 进度恢复用例
 */

import type { TimeProvider } from '../../shared/domain/ports/index.js'
import { SessionNotFoundError } from '../domain/errors/index.js'
import type { ProfileRepository, SessionRepository } from '../domain/ports/index.js'
import {
  ProgressResponseSchema,
  type AssessmentStep,
  type ProgressResponse,
} from '../domain/schemas/index.js'
import { createEmptyProfile, FLOW_DEFINITION } from '../domain/services/index.js'

/** 进度恢复用例所需的端口集合。 */
export interface GetProgressDeps {
  sessionRepository: SessionRepository
  profileRepository: ProfileRepository
  timeProvider: TimeProvider
}

/** 读取会话与已填档案，并按流程定义推导尚未完成的步骤。 */
export class GetProgressUseCase {
  readonly #deps: GetProgressDeps

  constructor(deps: GetProgressDeps) {
    this.#deps = deps
  }

  /** 恢复指定会话的进度。 */
  async execute(sessionId: string): Promise<ProgressResponse> {
    const session = await this.#deps.sessionRepository.findById(sessionId)
    if (session === null) {
      throw new SessionNotFoundError(sessionId)
    }
    const now = this.#deps.timeProvider.now()
    const profile =
      (await this.#deps.profileRepository.findBySessionId(sessionId)) ??
      createEmptyProfile(sessionId, now)
    const record: Record<string, unknown> = { ...profile }
    const filled = (id: string): boolean => record[id] !== null && record[id] !== undefined
    const missingSteps: AssessmentStep[] = []
    const missingEnhancedSteps: AssessmentStep[] = []
    for (const step of FLOW_DEFINITION.steps) {
      if (step.tier === 'core') {
        if (step.fields.some((field) => field.required && !filled(field.id))) {
          missingSteps.push(step.id)
        }
      } else if (!step.fields.some((field) => filled(field.id))) {
        missingEnhancedSteps.push(step.id)
      }
    }
    const transitions: Record<string, string[]> = {
      draft: ['in_progress'],
      in_progress: ['computed'],
      computed: [],
    }
    return ProgressResponseSchema.parse({
      session,
      profile,
      missingSteps,
      missingEnhancedSteps,
      allowedTransitions: transitions[session.status] ?? [],
      stateMachineVersion: 'session-state-v1',
      flowVersion: FLOW_DEFINITION.version,
    })
  }
}
