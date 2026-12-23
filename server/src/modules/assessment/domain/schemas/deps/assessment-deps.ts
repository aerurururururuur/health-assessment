/**
 * @file 测评模块配置形状
 * @author WorkBuddy
 */

import { z } from 'zod'
import { BayesPriorSchema } from '../bayes.js'

/** 模拟订阅与评估算法的参数，全部由配置注入而非散落常量。 */
export const AssessmentConfigSchema = z.object({
  subscriptionDays: z.number().int().positive(),
  priceCents: z.number().int().nonnegative(),
  currency: z.literal('CNY'),
  minWeeklyRateKg: z.number().finite().positive(),
  maxWeeklyRateKg: z.number().finite().positive(),
  upsellMessage: z.string().min(1),
  bayes: BayesPriorSchema.optional(),
})
export type AssessmentConfig = z.infer<typeof AssessmentConfigSchema>
