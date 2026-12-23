/**
 * @file 贝叶斯评估参数、证据与解释链的数据形状（唯一真理源）
 *
 * 评估算法把「每周体重变化速率」视为未知随机变量，用正态共轭更新得到后验分布，
 * 再以后验下分位数作为保守预测速率。所有中间量都可序列化，便于结果复算与解释。
 */

import { z } from 'zod'

/** 贝叶斯先验与决策参数；由配置注入，缺失字段取默认值。 */
export const BayesPriorSchema = z.object({
  priorMeanKgPerWeek: z.number().finite().positive().default(0.5),
  priorSdKgPerWeek: z.number().finite().positive().default(0.2),
  confidenceZ: z.number().finite().positive().default(1.645),
  maxProjectionWeeks: z.number().int().positive().default(52),
})
export type BayesPrior = z.infer<typeof BayesPriorSchema>

/** 一条带噪声的似然观测：xᵢ ~ N(r, σᵢ²)。 */
export const BayesEvidenceSchema = z.object({
  source: z.string(),
  observationKgPerWeek: z.number().finite(),
  sdKgPerWeek: z.number().finite().positive(),
  precision: z.number().finite().positive(),
})
export type BayesEvidence = z.infer<typeof BayesEvidenceSchema>

/** 正态共轭更新后的后验分布。 */
export const BayesPosteriorSchema = z.object({
  meanKgPerWeek: z.number().finite(),
  sdKgPerWeek: z.number().finite().positive(),
  precision: z.number().finite().positive(),
  lowerBoundKgPerWeek: z.number().finite().nonnegative(),
})
export type BayesPosterior = z.infer<typeof BayesPosteriorSchema>

/**
 * 数据完整度：把「采集越全面、估计越可信」变成响应里可观察的量。
 * uncertaintyReduction = 1 - σ_post / σ_prior，证据越多越接近 1。
 */
export const DataCompletenessSchema = z.object({
  answeredSteps: z.number().int().nonnegative(),
  totalSteps: z.number().int().positive(),
  collectedFields: z.number().int().nonnegative(),
  totalFields: z.number().int().positive(),
  evidenceCount: z.number().int().nonnegative(),
  maxEvidenceCount: z.number().int().positive(),
  uncertaintyReduction: z.number().finite(),
  missingEnhancedSteps: z.array(z.string()),
  note: z.string(),
})
export type DataCompleteness = z.infer<typeof DataCompletenessSchema>

/** 目标事件可行性：只做判定，不改生理速率。 */
export const FeasibilitySchema = z.object({
  eventDate: z.number().int().nullable(),
  weeksToEvent: z.number().int().nullable(),
  weeksNeeded: z.number().int().nullable(),
  feasible: z.boolean().nullable(),
  note: z.string(),
})
export type Feasibility = z.infer<typeof FeasibilitySchema>

/** 服务端决策解释链：让结果可复算、可审计，而不是一个黑箱数字。 */
export const BayesExplainSchema = z.object({
  algorithmVersion: z.string(),
  formula: z.string(),
  prior: z.object({
    meanKgPerWeek: z.number().finite(),
    sdKgPerWeek: z.number().finite().positive(),
    precision: z.number().finite().positive(),
  }),
  evidence: z.array(BayesEvidenceSchema),
  posterior: BayesPosteriorSchema,
  dataCompleteness: DataCompletenessSchema,
  feasibility: FeasibilitySchema,
  decision: z.object({
    confidenceLevel: z.number().finite(),
    conservativeRateKgPerWeek: z.number().finite().nonnegative(),
    clampedTo: z.enum(['min', 'max', 'none']),
    maxProjectionWeeks: z.number().int().positive(),
    disclaimer: z.string(),
  }),
})
export type BayesExplain = z.infer<typeof BayesExplainSchema>
