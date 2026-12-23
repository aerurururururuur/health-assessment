/**
 * @file 事件溯源、幂等、流程定义与访问策略的数据形状（唯一真理源）
 * @author WorkBuddy
 *
 * 借鉴参考竞品 funnel 的配置化思路：步骤定义与条件规则由服务端下发，
 * 事件流与幂等记录让「进度怎么来的、请求重放了几次」成为可查询事实。
 */

import { z } from 'zod'
import { AssessmentProfileSchema, AssessmentStepSchema } from './assessment.js'

/** 一次分步保存的不可变事件；payload 为该步校验后的增量字段。 */
export const StepEventSchema = z.object({
  eventId: z.string(),
  sessionId: z.string(),
  step: AssessmentStepSchema,
  payload: z.record(z.string(), z.unknown()),
  version: z.number().int().nonnegative(),
  receivedAt: z.number().int(),
})
export type StepEvent = z.infer<typeof StepEventSchema>

/** 写接口幂等记录；同一 key 换请求体视为冲突。 */
export const IdempotencyRecordSchema = z.object({
  key: z.string(),
  endpoint: z.string(),
  requestFingerprint: z.string(),
  statusCode: z.number().int(),
  response: z.unknown(),
  createdAt: z.number().int(),
})
export type IdempotencyRecord = z.infer<typeof IdempotencyRecordSchema>

/** 流程定义：服务端下发步骤与条件规则，前端无需硬编码步骤顺序。 */
export const FlowDefinitionSchema = z.object({
  version: z.string(),
  algorithmVersion: z.string(),
  steps: z.array(
    z.object({
      id: AssessmentStepSchema,
      order: z.number().int().positive(),
      title: z.string(),
      fields: z.array(z.string()),
    }),
  ),
  conditions: z.array(z.object({ when: z.string(), then: z.string() })),
})
export type FlowDefinition = z.infer<typeof FlowDefinitionSchema>

/** 事件时间线：包含从事件流重放重建的档案与一致性结论。 */
export const TimelineResponseSchema = z.object({
  sessionId: z.string(),
  events: z.array(StepEventSchema),
  replayedProfile: AssessmentProfileSchema,
  currentProfile: AssessmentProfileSchema,
  consistent: z.boolean(),
})
export type TimelineResponse = z.infer<typeof TimelineResponseSchema>

/** 脱敏策略自证：只描述字段集合，不返回任何结果数据。 */
export const AccessPolicyResponseSchema = z.object({
  policyVersion: z.string(),
  teaserFields: z.array(z.string()),
  lockedFields: z.array(z.string()),
  requiresSubscription: z.boolean(),
  hint: z.string(),
})
export type AccessPolicyResponse = z.infer<typeof AccessPolicyResponseSchema>
