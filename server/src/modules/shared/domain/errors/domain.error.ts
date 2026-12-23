/**
 * @file 领域错误基类
 * @author WorkBuddy
 */

import { ErrorPayloadSchema, type ErrorPayload } from '../schemas/response.js'

/** 所有业务错误的基类：携带稳定错误码与 HTTP 状态，由表现层统一翻译。 */
export class DomainError extends Error {
  readonly code: number
  readonly status: number
  readonly details: ErrorPayload['details']

  constructor(payload: ErrorPayload, status: number) {
    const parsed = ErrorPayloadSchema.parse(payload)
    super(parsed.message)
    this.name = new.target.name
    this.code = parsed.code
    this.status = status
    this.details = parsed.details
  }
}

/** 基础架构能力尚未装配，明确返回 501 而非伪装成服务内部错误。 */
export class NotImplementedError extends DomainError {
  constructor(capability: string) {
    super({ code: 50100, message: `尚未实现: ${capability}` }, 501)
  }
}
