/**
 * @file 结果页差异化返回形状
 *
 * 非会员响应采用独立白名单 Schema，受保护字段根本不进入序列化对象，
 * 而不是置为 null 或交由前端隐藏。
 */

import { z } from 'zod'
import { AssessmentResultSchema } from '../assessment.js'
import { DataCompletenessSchema } from '../bayes.js'

/** 脱敏策略版本与受保护字段清单（单一真实源，供接口与策略自证共用）。 */
export const ACCESS_POLICY_VERSION = 'field-whitelist-v2'
export const TEASER_FIELDS = [
  'sessionId',
  'bmi',
  'bmiCategory',
  'dailyCalories',
  'dataCompleteness',
] as const
export const LOCKED_FIELDS = [
  'projection',
  'targetDate',
  'weeklyRateKg',
  'explain',
  'algorithmVersion',
  'inputSnapshot',
  'inputHash',
  'computedAt',
] as const

/** 非会员可见字段白名单。 */
export const TeaserResultSchema = AssessmentResultSchema.pick({
  sessionId: true,
  bmi: true,
  bmiCategory: true,
  dailyCalories: true,
}).extend({
  access: z.literal('teaser'),
  requiresSubscription: z.literal(true),
  upsellMessage: z.string(),
  policyVersion: z.literal(ACCESS_POLICY_VERSION),
  lockedFields: z.array(z.string()),
  dataCompleteness: DataCompletenessSchema,
})
export type TeaserResult = z.infer<typeof TeaserResultSchema>

/** 会员完整结果。 */
export const FullResultSchema = AssessmentResultSchema.extend({
  access: z.literal('full'),
  requiresSubscription: z.literal(false),
})
export type FullResult = z.infer<typeof FullResultSchema>

/** 结果接口响应的判别联合。 */
export const ResultResponseSchema = z.discriminatedUnion('access', [
  TeaserResultSchema,
  FullResultSchema,
])
export type ResultResponse = z.infer<typeof ResultResponseSchema>
