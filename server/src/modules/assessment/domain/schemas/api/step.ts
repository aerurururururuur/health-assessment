/**
 * @file 分步保存 API 形状
 */

import { z } from 'zod'
import {
  AssessmentProfileSchema,
  AssessmentSessionSchema,
  AssessmentStatusSchema,
  AssessmentStepSchema,
} from '../assessment.js'

/** 路径参数中的 sessionId，禁止路径穿越与空白字符。 */
export const SessionIdParamsSchema = z.object({
  sessionId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, 'sessionId 格式不合法'),
})

/** 分步保存请求信封；具体字段与业务规则由 StepValidator 校验。 */
export const SaveStepRequestSchema = z
  .object({
    step: AssessmentStepSchema,
    data: z.record(z.string(), z.unknown()),
    expectedVersion: z.number().int().nonnegative().optional(),
  })
  .strict()
export type SaveStepRequest = z.infer<typeof SaveStepRequestSchema>

/** 分步保存响应形状。 */
export const SaveStepResponseSchema = z.object({
  session: AssessmentSessionSchema,
  profile: AssessmentProfileSchema,
})
export type SaveStepResponse = z.infer<typeof SaveStepResponseSchema>

/** 进度恢复响应形状。 */
export const ProgressResponseSchema = z.object({
  session: AssessmentSessionSchema,
  profile: AssessmentProfileSchema,
  missingSteps: z.array(AssessmentStepSchema),
  missingEnhancedSteps: z.array(AssessmentStepSchema),
  allowedTransitions: z.array(AssessmentStatusSchema),
  stateMachineVersion: z.string(),
  flowVersion: z.string(),
})
export type ProgressResponse = z.infer<typeof ProgressResponseSchema>
