/**
 * @file 统一 API 响应形状
 * @author WorkBuddy
 */

import { z } from 'zod'

/** 成功响应的信封形状，`result` 由各模块 Schema 细化。 */
export const ApiSuccessEnvelopeSchema = z.object({
  code: z.literal(0),
  message: z.literal('ok'),
  result: z.unknown(),
})

/** 失败响应的信封形状，错误码使用 5 位数字（HTTP 状态 × 100 + 序号）。 */
export const ApiErrorEnvelopeSchema = z.object({
  code: z.number().int(),
  message: z.string(),
  details: z.record(z.string(), z.array(z.string())).optional(),
})
export type ApiErrorEnvelope = z.infer<typeof ApiErrorEnvelopeSchema>

/** 统一信封构造器输入形状。 */
export const ErrorPayloadSchema = z.object({
  code: z.number().int(),
  message: z.string(),
  details: z.record(z.string(), z.array(z.string())).optional(),
})
export type ErrorPayload = z.infer<typeof ErrorPayloadSchema>
