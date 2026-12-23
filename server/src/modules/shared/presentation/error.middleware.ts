/**
 * @file 统一错误中间件
 * @author WorkBuddy
 */

import type { NextFunction, Request, Response } from 'express'
import { ZodError } from 'zod'
import { DomainError } from '../domain/errors/index.js'

/** 将领域错误与 Zod 校验错误翻译为统一失败信封。 */
export function errorMiddleware(
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (error instanceof DomainError) {
    res.status(error.status).json({
      code: error.code,
      message: error.message,
      ...(error.details === undefined ? {} : { details: error.details }),
    })
    return
  }
  if (error instanceof ZodError) {
    const details: Record<string, string[]> = {}
    for (const issue of error.issues) {
      const key = issue.path.join('.') || '_'
      const existing = details[key] ?? []
      existing.push(issue.message)
      details[key] = existing
    }
    res.status(400).json({ code: 40000, message: '请求参数不合法', details })
    return
  }
  res.status(500).json({ code: 50000, message: '服务内部错误' })
}
