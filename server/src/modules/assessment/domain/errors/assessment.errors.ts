/**
 * @file 测评模块领域错误
 * @author WorkBuddy
 */

import { DomainError } from '../../../shared/domain/errors/index.js'

/** 步骤数据或跨字段业务规则校验失败。 */
export class InvalidStepError extends DomainError {
  constructor(details: Record<string, string[]>, message = '测评步骤数据不合法') {
    super({ code: 40001, message, details }, 400)
  }
}

/** 指定 sessionId 不存在。 */
export class SessionNotFoundError extends DomainError {
  constructor(sessionId: string) {
    super({ code: 40401, message: `测评会话不存在: ${sessionId}` }, 404)
  }
}

/** 会话当前状态不允许该操作（如已计算后再次改进度）。 */
export class InvalidSessionStateError extends DomainError {
  constructor(message = '当前会话状态不允许此操作') {
    super({ code: 40901, message }, 409)
  }
}

/** 结果尚未计算，不能读取结果页。 */
export class AssessmentNotComputedError extends DomainError {
  constructor() {
    super({ code: 40902, message: '请先完成全部测评步骤并触发评估' }, 409)
  }
}

/** 并发更新导致版本号冲突。 */
export class ConcurrentUpdateError extends DomainError {
  constructor() {
    super({ code: 40903, message: '测评进度已被其他请求更新，请重试' }, 409)
  }
}

/** 幂等键已被不同请求体占用。 */
export class IdempotencyConflictError extends DomainError {
  constructor() {
    super({ code: 40904, message: '幂等键已被不同请求占用' }, 409)
  }
}

/** 模拟支付回调校验失败。 */
export class PaymentRejectedError extends DomainError {
  constructor(message = '支付回调未通过校验') {
    super({ code: 40201, message }, 402)
  }
}
