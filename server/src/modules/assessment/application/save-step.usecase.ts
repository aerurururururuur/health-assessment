/**
 * @file 分步保存用例
 */

import type { TimeProvider } from '../../shared/domain/ports/index.js'
import { AssessmentSessionEntity } from '../domain/entities/index.js'
import { ConcurrentUpdateError, SessionNotFoundError } from '../domain/errors/index.js'
import type {
  ProfileRepository,
  SessionRepository,
  StepEventRepository,
} from '../domain/ports/index.js'
import {
  AssessmentProfileSchema,
  SaveStepRequestSchema,
  SaveStepResponseSchema,
  StepEventSchema,
  type SaveStepResponse,
} from '../domain/schemas/index.js'
import { createEmptyProfile } from '../domain/services/index.js'
import type { StepValidator } from '../domain/validators/index.js'

/** 分步保存用例所需的端口集合。 */
export interface SaveStepDeps {
  sessionRepository: SessionRepository
  profileRepository: ProfileRepository
  stepEventRepository: StepEventRepository
  validator: StepValidator
  timeProvider: TimeProvider
}

/** 校验增量数据、合并档案并以乐观锁持久化一步进度。 */
export class SaveStepUseCase {
  readonly #deps: SaveStepDeps

  constructor(deps: SaveStepDeps) {
    this.#deps = deps
  }

  /** 保存指定步骤，返回合并后的会话与档案。 */
  async execute(sessionId: string, rawBody: unknown): Promise<SaveStepResponse> {
    const body = SaveStepRequestSchema.parse(rawBody)
    const fields = this.#deps.validator.validateStep(body.step, body.data)
    const now = this.#deps.timeProvider.now()

    const existing = await this.#deps.sessionRepository.findById(sessionId)
    // 身份只能由 POST /sessions 服务端生成；不允许通过分步保存隐式创建自选 sessionId
    if (existing === null) {
      throw new SessionNotFoundError(sessionId)
    }
    const entity = new AssessmentSessionEntity(existing)
    if (body.expectedVersion !== undefined && !entity.versionMatches(body.expectedVersion)) {
      throw new ConcurrentUpdateError()
    }

    const currentProfile =
      (await this.#deps.profileRepository.findBySessionId(sessionId)) ??
      createEmptyProfile(sessionId, now)
    const mergedProfile = AssessmentProfileSchema.parse({
      ...currentProfile,
      ...fields,
      updatedAt: now,
    })
    // 矛盾数据在提交当场暴露，避免用户在「生成报告中」才收到 400
    this.#deps.validator.validateCrossFields(mergedProfile, body.step)

    entity.applyStep(body.step, now)
    const session = await this.#deps.sessionRepository.save(entity.toSnapshot(), existing.version)
    const profile = await this.#deps.profileRepository.save(mergedProfile)
    // 成功的状态迁移才追加不可变事件，形成可回放的进度证据链
    await this.#deps.stepEventRepository.append(
      StepEventSchema.parse({
        eventId: `${sessionId}:${session.version}`,
        sessionId,
        step: body.step,
        payload: fields,
        version: session.version,
        receivedAt: now,
      }),
    )
    return SaveStepResponseSchema.parse({ session, profile })
  }
}
