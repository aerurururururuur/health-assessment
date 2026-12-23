/**
 * @file 贝叶斯速率推断（纯领域服务）
 * @author WorkBuddy
 *
 * 未知量 r = 每周体重变化幅度（kg/周）。先验 r ~ N(μ₀, σ₀²)；
 * 每个可观测协变量给出带噪声观测 xᵢ ~ N(r, σᵢ²)，精度 λᵢ = 1/σᵢ²。
 * 正态-正态共轭解析解：λ_post = λ₀ + Σλᵢ，μ_post = (λ₀μ₀ + Σλᵢxᵢ)/λ_post。
 * 决策取后验单侧下分位数 μ_post - z·σ_post，宁可保守也不夸大效果。
 *
 * 证据映射是启发式的人群经验参数（见 EVIDENCE_SD），不是临床结论；
 * 结果中随 explain 附免责声明，避免被误读为医学建议。
 */

import { z } from 'zod'
import {
  ActivityFrequencySchema,
  AssessmentProfileSchema,
  GenderSchema,
  GoalSchema,
  BayesPosteriorSchema,
  BayesPriorSchema,
  type BayesEvidence,
  type BayesPosterior,
  type BayesPrior,
} from '../schemas/index.js'

/** 共轭更新公式，随结果一同返回，便于复算与审阅。 */
export const BAYES_FORMULA =
  'p(r|data) ∝ p(r)·∏ᵢ p(xᵢ|r); λ_post = λ₀ + Σλᵢ; μ_post = (λ₀μ₀ + Σλᵢxᵢ)/λ_post; σ_post = 1/√λ_post'

/** 各类证据的观测噪声（标准差），越小表示该证据越可信。 */
const EVIDENCE_SD = {
  activity: 0.18,
  bmi: 0.2,
  age: 0.26,
  goalMagnitude: 0.22,
  gender: 0.3,
} as const

const ACTIVITY_ORDER: Record<z.infer<typeof ActivityFrequencySchema>, number> = {
  sedentary: 0,
  light: 1,
  moderate: 2,
  active: 3,
  very_active: 4,
}

const BMI_RATE: Record<'underweight' | 'normal' | 'overweight' | 'obese', number> = {
  underweight: 0.3,
  normal: 0.42,
  overweight: 0.58,
  obese: 0.72,
}

const CompleteEvidenceProfileSchema = AssessmentProfileSchema.extend({
  gender: GenderSchema,
  goal: GoalSchema,
  age: z.number().int(),
  heightCm: z.number().finite(),
  weightKg: z.number().finite(),
  targetWeightKg: z.number().finite(),
  activityFrequency: ActivityFrequencySchema,
})

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/** 构造一条似然观测；精度 λ = 1/σ²。 */
function evidence(source: string, observation: number, sd: number): BayesEvidence {
  return { source, observationKgPerWeek: observation, sdKgPerWeek: sd, precision: 1 / sd ** 2 }
}

/**
 * 把档案字段映射为对「每周速率」的带噪观测。
 * 只使用已落库的采集字段，不要求前端新增问题。
 */
export function collectEvidence(
  profile: z.infer<typeof AssessmentProfileSchema>,
  bmiCategory: 'underweight' | 'normal' | 'overweight' | 'obese',
): BayesEvidence[] {
  const complete = CompleteEvidenceProfileSchema.parse(profile)
  const delta = Math.abs(complete.targetWeightKg - complete.weightKg)
  const items: BayesEvidence[] = [
    evidence(
      'activityFrequency',
      0.3 + 0.11 * ACTIVITY_ORDER[complete.activityFrequency],
      EVIDENCE_SD.activity,
    ),
    evidence('bmiCategory', BMI_RATE[bmiCategory], EVIDENCE_SD.bmi),
    evidence('age', clamp(0.55 - (complete.age - 30) * 0.004, 0.25, 0.75), EVIDENCE_SD.age),
    evidence(
      'goalMagnitude',
      0.38 + Math.min(0.3, (delta / complete.weightKg) * 2),
      EVIDENCE_SD.goalMagnitude,
    ),
    evidence('gender', complete.gender === 'male' ? 0.52 : 0.46, EVIDENCE_SD.gender),
  ]
  return items
}

/** 正态共轭后验更新；纯函数，相同证据必得相同结果。 */
export function updatePosterior(prior: BayesPrior, evidence: BayesEvidence[]): BayesPosterior {
  const parsed = BayesPriorSchema.parse(prior)
  const precision0 = 1 / parsed.priorSdKgPerWeek ** 2
  let precision = precision0
  let weighted = precision0 * parsed.priorMeanKgPerWeek
  for (const item of evidence) {
    precision += item.precision
    weighted += item.precision * item.observationKgPerWeek
  }
  const mean = weighted / precision
  const sd = Math.sqrt(1 / precision)
  return BayesPosteriorSchema.parse({
    meanKgPerWeek: mean,
    sdKgPerWeek: sd,
    precision,
    lowerBoundKgPerWeek: Math.max(0, mean - parsed.confidenceZ * sd),
  })
}
