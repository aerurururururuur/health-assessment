/**
 * @file 事件溯源、幂等、流程定义与访问策略的数据形状（唯一真理源）
 *
 * 借鉴参考竞品 funnel 的配置化思路：步骤与字段定义由服务端下发，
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

/** 单选/多选选项的展示元数据。 */
export const FieldOptionSchema = z.object({
  value: z.string(),
  label: z.string(),
  hint: z.string().optional(),
})
export type FieldOption = z.infer<typeof FieldOptionSchema>

/**
 * 字段定义：既驱动前端渲染，也由 StepValidator 生成 Zod 校验规则。
 * evidence 说明该字段映射成哪条似然观测；未标注的字段不参与速率推断。
 */
export const FieldDefinitionSchema = z.object({
  id: z.string(),
  label: z.string(),
  kind: z.enum(['enum', 'number', 'boolean', 'multi', 'date']),
  required: z.boolean(),
  options: z.array(FieldOptionSchema).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().positive().optional(),
  integer: z.boolean().optional(),
  unit: z.string().optional(),
  hint: z.string().optional(),
  evidence: z.string().optional(),
})
export type FieldDefinition = z.infer<typeof FieldDefinitionSchema>

/** 单个步骤定义；core 为评估必需，enhanced 为提升置信度的补充维度。 */
export const FlowStepDefinitionSchema = z.object({
  id: AssessmentStepSchema,
  order: z.number().int().positive(),
  tier: z.enum(['core', 'enhanced']),
  title: z.string(),
  description: z.string(),
  fields: z.array(FieldDefinitionSchema),
})
export type FlowStepDefinition = z.infer<typeof FlowStepDefinitionSchema>

/**
 * 目标方向与目标体重的一致性规则。
 * 服务端用它生成跨字段校验与报错文案，前端用它做即时提示与输入约束，
 * 避免「一个方向 + 一个数值」两处规则各写一份而出现不一致。
 */
export const ConsistencyRuleSchema = z.object({
  goal: z.string(),
  label: z.string(),
  direction: z.enum(['below', 'above', 'near']),
  minGapKg: z.number().nonnegative().default(0),
  toleranceKg: z.number().positive().default(2),
  hint: z.string(),
})
export type ConsistencyRule = z.infer<typeof ConsistencyRuleSchema>

/** 流程定义：服务端下发步骤、字段与条件规则，前端无需硬编码步骤顺序。 */
export const FlowDefinitionSchema = z.object({
  version: z.string(),
  algorithmVersion: z.string(),
  steps: z.array(FlowStepDefinitionSchema),
  consistency: z.array(ConsistencyRuleSchema).default([]),
  conditions: z.array(z.object({ when: z.string(), then: z.string() })),
  inference: z.object({
    formula: z.string(),
    maxEvidenceCount: z.number().int().positive(),
    excludedFields: z.array(z.string()),
    note: z.string(),
  }),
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
