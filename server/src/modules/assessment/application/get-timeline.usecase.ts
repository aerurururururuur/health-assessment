/**
 * @file 步骤事件时间线与重放用例
 * @author WorkBuddy
 */

import type { TimeProvider } from '../../shared/domain/ports/index.js'
import { SessionNotFoundError } from '../domain/errors/index.js'
import type {
  ProfileRepository,
  SessionRepository,
  StepEventRepository,
} from '../domain/ports/index.js'
import { TimelineResponseSchema, type TimelineResponse } from '../domain/schemas/index.js'
import { createEmptyProfile, replayProfile } from '../domain/services/index.js'

/** 事件时间线用例所需的端口集合。 */
export interface GetTimelineDeps {
  sessionRepository: SessionRepository
  profileRepository: ProfileRepository
  stepEventRepository: StepEventRepository
  timeProvider: TimeProvider
}

/** 返回事件流，并证明当前档案可由事件流精确重放。 */
export class GetTimelineUseCase {
  readonly #deps: GetTimelineDeps

  constructor(deps: GetTimelineDeps) {
    this.#deps = deps
  }

  /** 读取并重放指定会话的步骤事件。 */
  async execute(sessionId: string): Promise<TimelineResponse> {
    const session = await this.#deps.sessionRepository.findById(sessionId)
    if (session === null) {
      throw new SessionNotFoundError(sessionId)
    }
    const now = this.#deps.timeProvider.now()
    const events = await this.#deps.stepEventRepository.findBySessionId(sessionId)
    const currentProfile =
      (await this.#deps.profileRepository.findBySessionId(sessionId)) ??
      createEmptyProfile(sessionId, now)
    const replayedProfile = replayProfile(sessionId, events, now)
    const fields = [
      'gender',
      'goal',
      'age',
      'heightCm',
      'weightKg',
      'targetWeightKg',
      'activityFrequency',
    ] as const
    const consistent = fields.every((field) => currentProfile[field] === replayedProfile[field])
    return TimelineResponseSchema.parse({
      sessionId,
      events,
      replayedProfile,
      currentProfile,
      consistent,
    })
  }
}
