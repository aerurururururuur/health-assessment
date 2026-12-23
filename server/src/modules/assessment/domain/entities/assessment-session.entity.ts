/**
 * @file 测评会话实体
 * @author WorkBuddy
 *
 * 状态迁移与版本号递增只能通过实体业务方法发生，用例与仓储不得直接改写快照字段。
 */

import { InvalidSessionStateError } from '../errors/index.js'
import {
  AssessmentSessionSchema,
  type AssessmentSession,
  type AssessmentStep,
} from '../schemas/index.js'

/** 封装测评会话状态机与乐观锁版本。 */
export class AssessmentSessionEntity {
  readonly #state: AssessmentSession

  constructor(state: AssessmentSession) {
    this.#state = AssessmentSessionSchema.parse(state)
  }

  /** 创建全新的草稿会话。 */
  static create(id: string, now: number): AssessmentSessionEntity {
    return new AssessmentSessionEntity({
      id,
      status: 'draft',
      currentStep: null,
      version: 0,
      createdAt: now,
      updatedAt: now,
    })
  }

  /** 应用一次分步保存：草稿转为进行中，版本号 +1。 */
  applyStep(step: AssessmentStep, now: number): void {
    if (this.#state.status === 'computed') {
      throw new InvalidSessionStateError('评估已完成，不可再修改进度')
    }
    this.#state.status = 'in_progress'
    this.#state.currentStep = step
    this.#state.version += 1
    this.#state.updatedAt = now
  }

  /** 标记评估计算完成。 */
  markComputed(now: number): void {
    if (this.#state.status === 'computed') {
      throw new InvalidSessionStateError('评估已完成，请勿重复提交')
    }
    this.#state.status = 'computed'
    this.#state.version += 1
    this.#state.updatedAt = now
  }

  /** 校验调用方持有的版本号是否与当前一致。 */
  versionMatches(expectedVersion: number): boolean {
    return this.#state.version === expectedVersion
  }

  /** 输出只读快照，供仓储持久化与 API 投影。 */
  toSnapshot(): AssessmentSession {
    return AssessmentSessionSchema.parse(this.#state)
  }
}
