/**
 * @file 健康评估算法（纯领域服务）
 * @author WorkBuddy
 *
 * 零 I/O、零框架依赖：给定完整档案、配置与当前时间，确定性产出评估结果。
 *
 * 与常见「拍一个固定周速率」的做法不同，本实现把每周变化速率 r 视为随机变量：
 * 先验 + 多条协变量似然观测 → 正态共轭后验 → 取后验单侧下分位数作为保守预测速率，
 * 并把后验均值与置信带一并写入逐周曲线。结果携带算法版本、输入快照、输入指纹与
 * 完整解释链，可复算、可审计；速率仍被限幅在配置的安全区间并封顶 52 周。
 */

import { z } from 'zod'
import {
  ActivityFrequencySchema,
  AssessmentConfigSchema,
  AssessmentProfileSchema,
  AssessmentResultSchema,
  BayesExplainSchema,
  BayesPriorSchema,
  GenderSchema,
  GoalSchema,
  InputSnapshotSchema,
  type AssessmentConfig,
  type AssessmentProfile,
  type AssessmentResult,
  type BayesPosterior,
  type InputSnapshot,
  type ProjectionPoint,
} from '../schemas/index.js'
import { BAYES_FORMULA, collectEvidence, updatePosterior } from './bayesian-rate.js'
import { fnv1a, type FingerprintFn } from './fingerprint.js'

const DAY_MS = 24 * 60 * 60 * 1000
const ALGORITHM_VERSION = 'bayes-v1'
const DISCLAIMER =
  '先验与证据映射为人群经验启发式，非临床结论；曲线为统计预测，个体差异较大，请咨询医师。'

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

function round(value: number, digits: number): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

/** 计算 BMI、建议摄入量、后验速率与带置信带的预测曲线。 */
export class HealthEvaluator {
  readonly #config: AssessmentConfig
  readonly #prior: z.infer<typeof BayesPriorSchema>
  readonly #fingerprint: FingerprintFn

  constructor(config: AssessmentConfig, fingerprint: FingerprintFn = fnv1a) {
    this.#config = AssessmentConfigSchema.parse(config)
    this.#prior = BayesPriorSchema.parse(this.#config.bayes ?? {})
    this.#fingerprint = fingerprint
  }

  /** 对已通过 StepValidator 的完整档案执行评估。 */
  evaluate(profile: AssessmentProfile, now: number): AssessmentResult {
    const complete = CompleteProfileSchema.parse(profile)
    const bmi = this.#computeBmi(complete.heightCm, complete.weightKg)
    const bmiCategory = this.#classifyBmi(bmi)
    const dailyCalories = this.#computeCalories(complete)
    const evidence = collectEvidence(complete, bmiCategory)
    const posterior = updatePosterior(this.#prior, evidence)
    const delta = complete.targetWeightKg - complete.weightKg
    const decision = this.#decideRate(posterior.lowerBoundKgPerWeek, delta)
    const weeklyRateKg = decision.rate
    const weeks = this.#computeWeeks(complete.weightKg, complete.targetWeightKg, weeklyRateKg)
    const targetDate = now + weeks * 7 * DAY_MS
    const rates = this.#computeRates(weeklyRateKg, posterior, delta)
    const projection = this.#buildProjection(
      complete.weightKg,
      complete.targetWeightKg,
      weeks,
      rates,
    )
    const inputSnapshot = this.#snapshot(complete)
    const inputHash = this.#fingerprint(JSON.stringify(inputSnapshot))
    const explain = BayesExplainSchema.parse({
      algorithmVersion: ALGORITHM_VERSION,
      formula: BAYES_FORMULA,
      prior: {
        meanKgPerWeek: this.#prior.priorMeanKgPerWeek,
        sdKgPerWeek: this.#prior.priorSdKgPerWeek,
        precision: 1 / this.#prior.priorSdKgPerWeek ** 2,
      },
      evidence,
      posterior,
      decision: {
        confidenceLevel: 0.9,
        conservativeRateKgPerWeek: weeklyRateKg,
        clampedTo: decision.clampedTo,
        maxProjectionWeeks: this.#prior.maxProjectionWeeks,
        disclaimer: DISCLAIMER,
      },
    })

    return AssessmentResultSchema.parse({
      sessionId: complete.sessionId,
      bmi,
      bmiCategory,
      dailyCalories,
      weeklyRateKg,
      targetDate,
      projection,
      computedAt: now,
      algorithmVersion: ALGORITHM_VERSION,
      inputSnapshot,
      inputHash,
      explain,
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

  /** 后验下分位数 → 保守速率；维持目标时速率与曲线均为 0。 */
  #decideRate(
    lowerBound: number,
    delta: number,
  ): { rate: number; clampedTo: 'min' | 'max' | 'none' } {
    if (Math.abs(delta) < 1e-9) {
      return { rate: 0, clampedTo: 'none' }
    }
    if (lowerBound < this.#config.minWeeklyRateKg) {
      return { rate: this.#config.minWeeklyRateKg, clampedTo: 'min' }
    }
    if (lowerBound > this.#config.maxWeeklyRateKg) {
      return { rate: this.#config.maxWeeklyRateKg, clampedTo: 'max' }
    }
    return { rate: round(lowerBound, 4), clampedTo: 'none' }
  }

  #computeWeeks(weightKg: number, targetWeightKg: number, weeklyRateKg: number): number {
    const delta = Math.abs(targetWeightKg - weightKg)
    if (delta === 0 || weeklyRateKg === 0) {
      return 12
    }
    return Math.max(1, Math.min(this.#prior.maxProjectionWeeks, Math.ceil(delta / weeklyRateKg)))
  }

  /** 由后验分布推导主曲线、期望曲线与置信带所使用的三个速率。 */
  #computeRates(
    conservative: number,
    posterior: BayesPosterior,
    delta: number,
  ): { conservative: number; mean: number; upper: number } {
    const flat = Math.abs(delta) < 1e-9
    const clampRate = (value: number): number =>
      Math.max(this.#config.minWeeklyRateKg, Math.min(this.#config.maxWeeklyRateKg, value))
    return {
      conservative,
      mean: flat ? 0 : clampRate(posterior.meanKgPerWeek),
      upper: flat
        ? 0
        : clampRate(posterior.meanKgPerWeek + this.#prior.confidenceZ * posterior.sdKgPerWeek),
    }
  }

  /** 主曲线用保守速率；置信带上下界由后验均值 ± z·σ 推得。 */
  #buildProjection(
    weightKg: number,
    targetWeightKg: number,
    weeks: number,
    rates: { conservative: number; mean: number; upper: number },
  ): ProjectionPoint[] {
    const sign = targetWeightKg >= weightKg ? 1 : -1
    const at = (rate: number, week: number): number => {
      const candidate = weightKg + sign * rate * week
      return sign > 0 ? Math.min(targetWeightKg, candidate) : Math.max(targetWeightKg, candidate)
    }
    const points: ProjectionPoint[] = []
    for (let week = 1; week <= weeks; week += 1) {
      const conservative = round(at(rates.conservative, week), 1)
      const expected = round(at(rates.mean, week), 1)
      const fast = round(at(rates.upper, week), 1)
      points.push({
        week,
        weightKg: conservative,
        expectedKg: expected,
        lowerKg: Math.min(conservative, fast),
        upperKg: Math.max(conservative, fast),
      })
    }
    return points
  }

  /** 只固化参与计算的字段，键顺序固定以保证指纹稳定；不含会话与时间戳。 */
  #snapshot(profile: z.infer<typeof CompleteProfileSchema>): InputSnapshot {
    return InputSnapshotSchema.parse({
      gender: profile.gender,
      goal: profile.goal,
      age: profile.age,
      heightCm: profile.heightCm,
      weightKg: profile.weightKg,
      targetWeightKg: profile.targetWeightKg,
      activityFrequency: profile.activityFrequency,
    })
  }
}
