/**
 * @file 贝叶斯速率推断（纯领域服务）
 *
 * 未知量 r = 每周体重变化幅度（kg/周）。先验 r ~ N(μ₀, σ₀²)；
 * 每个可观测协变量给出带噪声观测 xᵢ ~ N(r, σᵢ²)，精度 λᵢ = 1/σᵢ²。
 * 正态-正态共轭解析解：λ_post = λ₀ + Σλᵢ，μ_post = (λ₀μ₀ + Σλᵢxᵢ)/λ_post。
 * 决策取后验单侧下分位数 μ_post - z·σ_post，宁可保守也不夸大效果。
 *
 * 关键性质：λ_post 随证据条数单调增加，σ_post = 1/√λ_post 单调下降。
 * 因此「多采集一个维度」会真实地收窄置信带，而不是只让报告看起来更细。
 * 证据映射是启发式的人群经验参数（见 EVIDENCE_SD），不是临床结论。
 */

import { z } from 'zod'
import {
  ActivityFrequencySchema,
  AssessmentProfileSchema,
  GenderSchema,
  GoalSchema,
  BayesPosteriorSchema,
  BayesPriorSchema,
  type AssessmentProfile,
  type BayesEvidence,
  type BayesPosterior,
  type BayesPrior,
} from '../schemas/index.js'
export { BAYES_FORMULA } from './bayes-formula.js'

/** 各类证据的观测噪声（标准差），越小表示该证据越可信。 */
const EVIDENCE_SD = {
  activity: 0.18,
  bmi: 0.2,
  age: 0.26,
  goalMagnitude: 0.22,
  gender: 0.3,
  experience: 0.24,
  bodyType: 0.28,
  workSchedule: 0.25,
  dailySteps: 0.24,
  sleepHours: 0.26,
  energyLevel: 0.28,
  stressLevel: 0.27,
  waterLiters: 0.3,
  mealsPerDay: 0.3,
  dietPattern: 0.26,
  lateNightSnack: 0.32,
  upcomingEvent: 0.33,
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

const EXPERIENCE_RATE: Record<string, number> = {
  none: 0.62,
  beginner: 0.56,
  intermediate: 0.48,
  advanced: 0.42,
}
const BODY_TYPE_RATE: Record<string, number> = {
  lean: 0.42,
  average: 0.5,
  curvy: 0.6,
  athletic: 0.46,
}
const WORK_SCHEDULE_RATE: Record<string, number> = {
  seated: 0.42,
  mixed: 0.5,
  on_feet: 0.58,
  shift: 0.44,
}
const ENERGY_RATE: Record<string, number> = { low: 0.4, medium: 0.5, high: 0.6 }
const STRESS_RATE: Record<string, number> = { low: 0.58, medium: 0.5, high: 0.4 }
const DIET_RATE: Record<string, number> = {
  balanced: 0.52,
  high_protein: 0.6,
  low_carb: 0.56,
  vegetarian: 0.48,
  irregular: 0.36,
}
const EVENT_RATE: Record<string, number> = {
  none: 0.48,
  wedding: 0.56,
  vacation: 0.55,
  competition: 0.58,
  other: 0.52,
}

/** 核心字段必须齐备才允许推断；扩展字段允许缺失，缺一条就少一条证据。 */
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

/** 枚举型补充维度：有值才生成观测。 */
function addEnum(
  items: BayesEvidence[],
  source: keyof typeof EVIDENCE_SD,
  value: string | null,
  table: Record<string, number>,
): void {
  const observation = value === null ? undefined : table[value]
  if (observation !== undefined) {
    items.push(evidence(source, observation, EVIDENCE_SD[source]))
  }
}

/** 数值型补充维度：有值才生成观测。 */
function addNumber(
  items: BayesEvidence[],
  source: keyof typeof EVIDENCE_SD,
  value: number | null,
  project: (input: number) => number,
): void {
  if (value !== null) {
    items.push(evidence(source, project(value), EVIDENCE_SD[source]))
  }
}

/**
 * 把档案字段映射为对「每周速率」的带噪观测。
 * 核心 5 条 + 增强维度最多 12 条 = 最多 17 条；缺失字段不造观测、不补默认值。
 */
export function collectEvidence(
  profile: AssessmentProfile,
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
  addEnum(items, 'experience', complete.experience, EXPERIENCE_RATE)
  addEnum(items, 'bodyType', complete.bodyType, BODY_TYPE_RATE)
  addEnum(items, 'workSchedule', complete.workSchedule, WORK_SCHEDULE_RATE)
  addNumber(
    items,
    'dailySteps',
    complete.dailySteps,
    (v) => 0.35 + Math.min(0.35, (v / 12000) * 0.3),
  )
  addNumber(
    items,
    'sleepHours',
    complete.sleepHours,
    (v) => 0.6 - Math.min(0.2, Math.abs(v - 7.5) * 0.06),
  )
  addEnum(items, 'energyLevel', complete.energyLevel, ENERGY_RATE)
  addEnum(items, 'stressLevel', complete.stressLevel, STRESS_RATE)
  addNumber(items, 'waterLiters', complete.waterLiters, (v) => 0.4 + Math.min(0.2, v * 0.06))
  addNumber(
    items,
    'mealsPerDay',
    complete.mealsPerDay,
    (v) => 0.55 - Math.min(0.18, Math.abs(v - 3) * 0.06),
  )
  addEnum(items, 'dietPattern', complete.dietPattern, DIET_RATE)
  if (complete.lateNightSnack !== null) {
    items.push(
      evidence('lateNightSnack', complete.lateNightSnack ? 0.42 : 0.54, EVIDENCE_SD.lateNightSnack),
    )
  }
  addEnum(items, 'upcomingEvent', complete.upcomingEvent, EVENT_RATE)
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
