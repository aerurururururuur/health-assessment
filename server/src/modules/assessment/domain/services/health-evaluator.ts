/**
 * @file 健康评估算法（纯领域服务）
 * @author WorkBuddy
 *
 * 零 I/O、零框架依赖：给定完整档案、配置与当前时间，确定性产出评估结果。
 * 预测速率被限制在配置区间内，避免生成医学上不合理的目标日期。
 */

import { z } from 'zod'
import {
  ActivityFrequencySchema,
  AssessmentConfigSchema,
  AssessmentProfileSchema,
  AssessmentResultSchema,
  GenderSchema,
  GoalSchema,
  type AssessmentConfig,
  type AssessmentProfile,
  type AssessmentResult,
  type ProjectionPoint,
} from '../schemas/index.js'

const DAY_MS = 24 * 60 * 60 * 1000
const MAX_PROJECTION_WEEKS = 52

const CompleteProfileSchema = AssessmentProfileSchema.extend({
  gender: GenderSchema,
  goal: GoalSchema,
  age: z.number().int(),
  heightCm: z.number().finite(),
  weightKg: z.number().finite(),
  targetWeightKg: z.number().finite(),
  activityFrequency: ActivityFrequencySchema,
})

const ACTIVITY_FACTOR: Record<z.infer<typeof ActivityFrequencySchema>, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
}

/** 计算 BMI、建议摄入量与目标预测曲线。 */
export class HealthEvaluator {
  readonly #config: AssessmentConfig

  constructor(config: AssessmentConfig) {
    this.#config = AssessmentConfigSchema.parse(config)
  }

  /** 对已通过 StepValidator 的完整档案执行评估。 */
  evaluate(profile: AssessmentProfile, now: number): AssessmentResult {
    const complete = CompleteProfileSchema.parse(profile)
    const bmi = this.#computeBmi(complete.heightCm, complete.weightKg)
    const bmiCategory = this.#classifyBmi(bmi)
    const dailyCalories = this.#computeCalories(complete)
    const weeklyRateKg = this.#computeWeeklyRate(complete)
    const weeks = this.#computeWeeks(complete.weightKg, complete.targetWeightKg, weeklyRateKg)
    const targetDate = now + weeks * 7 * DAY_MS
    const projection = this.#buildProjection(
      complete.weightKg,
      complete.targetWeightKg,
      weeklyRateKg,
      weeks,
    )

    return AssessmentResultSchema.parse({
      sessionId: complete.sessionId,
      bmi,
      bmiCategory,
      dailyCalories,
      weeklyRateKg,
      targetDate,
      projection,
      computedAt: now,
    })
  }

  #computeBmi(heightCm: number, weightKg: number): number {
    const heightM = heightCm / 100
    return Math.round((weightKg / (heightM * heightM)) * 10) / 10
  }

  #classifyBmi(bmi: number): AssessmentResult['bmiCategory'] {
    if (bmi < 18.5) {
      return 'underweight'
    }
    if (bmi < 25) {
      return 'normal'
    }
    if (bmi < 30) {
      return 'overweight'
    }
    return 'obese'
  }

  #computeCalories(profile: z.infer<typeof CompleteProfileSchema>): number {
    const basal =
      10 * profile.weightKg +
      6.25 * profile.heightCm -
      5 * profile.age +
      (profile.gender === 'male' ? 5 : -161)
    const delta = profile.targetWeightKg - profile.weightKg
    const adjustment = delta < 0 ? -300 : delta > 0 ? 300 : 0
    return Math.max(
      1200,
      Math.round(basal * ACTIVITY_FACTOR[profile.activityFrequency] + adjustment),
    )
  }

  #computeWeeklyRate(profile: z.infer<typeof CompleteProfileSchema>): number {
    const delta = Math.abs(profile.targetWeightKg - profile.weightKg)
    if (delta === 0) {
      return 0
    }
    const raw = delta / MAX_PROJECTION_WEEKS
    return Math.max(this.#config.minWeeklyRateKg, Math.min(this.#config.maxWeeklyRateKg, raw))
  }

  #computeWeeks(weightKg: number, targetWeightKg: number, weeklyRateKg: number): number {
    const delta = Math.abs(targetWeightKg - weightKg)
    if (delta === 0 || weeklyRateKg === 0) {
      return 12
    }
    return Math.max(1, Math.min(MAX_PROJECTION_WEEKS, Math.ceil(delta / weeklyRateKg)))
  }

  #buildProjection(
    weightKg: number,
    targetWeightKg: number,
    weeklyRateKg: number,
    weeks: number,
  ): ProjectionPoint[] {
    const points: ProjectionPoint[] = []
    const sign = targetWeightKg >= weightKg ? 1 : -1
    for (let week = 1; week <= weeks; week += 1) {
      const candidate = weightKg + sign * weeklyRateKg * week
      const reached =
        sign > 0 ? Math.min(targetWeightKg, candidate) : Math.max(targetWeightKg, candidate)
      points.push({ week, weightKg: Math.round(reached * 10) / 10 })
    }
    return points
  }
}
