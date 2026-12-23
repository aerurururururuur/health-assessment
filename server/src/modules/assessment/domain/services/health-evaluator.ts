/**
 * @file 健康评估算法（纯领域服务）
 *
 * 零 I/O、零框架依赖：给定完整档案、配置与当前时间，确定性产出评估结果。
 * 每周变化速率 r 视为随机变量：先验 + 每条采集维度的似然观测 → 正态共轭后验
 * → 取后验单侧下分位数作为保守预测速率，并把后验均值与置信带写入逐周曲线。
 * 结果携带算法版本、输入快照、输入指纹、完整解释链与数据完整度，可复算、可审计。
 */

import { z } from 'zod'
import {
  ActivityFrequencySchema,
  AssessmentConfigSchema,
  AssessmentProfileSchema,
  AssessmentResultSchema,
  BayesExplainSchema,
  BayesPriorSchema,
  FeasibilitySchema,
  GenderSchema,
  GoalSchema,
  InputSnapshotSchema,
  type AssessmentConfig,
  type AssessmentProfile,
  type AssessmentResult,
  type BayesPosterior,
  type Feasibility,
  type InputSnapshot,
  type ProjectionPoint,
} from '../schemas/index.js'
import { BAYES_FORMULA, collectEvidence, updatePosterior } from './bayesian-rate.js'
import { computeCompleteness } from './data-completeness.js'
import { FLOW_DEFINITION } from './flow-definition.js'
import { fnv1a, type FingerprintFn } from './fingerprint.js'

const DAY_MS = 24 * 60 * 60 * 1000
const ALGORITHM_VERSION = 'bayes-v2'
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

const WORK_SCHEDULE_FACTOR: Record<string, number> = {
  seated: -0.05,
  mixed: 0,
  on_feet: 0.06,
  shift: -0.02,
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
    const uncertaintyReduction = 1 - posterior.sdKgPerWeek / this.#prior.priorSdKgPerWeek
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
      dataCompleteness: computeCompleteness(complete, evidence.length, uncertaintyReduction),
      feasibility: this.#feasibility(complete, now, weeks),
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

  /** Mifflin-St Jeor 基础代谢 × 活动系数；补充维度只做温和微调，不改变核心公式。 */
  #computeCalories(profile: z.infer<typeof CompleteProfileSchema>): number {
    const basal =
      10 * profile.weightKg +
      6.25 * profile.heightCm -
      5 * profile.age +
      (profile.gender === 'male' ? 5 : -161)
    const schedule =
      profile.workSchedule === null ? 0 : (WORK_SCHEDULE_FACTOR[profile.workSchedule] ?? 0)
    const steps =
      profile.dailySteps === null
        ? 0
        : Math.max(-0.08, Math.min(0.08, (profile.dailySteps - 6000) / 60000))
    const factor = Math.max(
      1.2,
      Math.min(2, ACTIVITY_FACTOR[profile.activityFrequency] + schedule + steps),
    )
    const delta = profile.targetWeightKg - profile.weightKg
    const adjustment = delta < 0 ? -300 : delta > 0 ? 300 : 0
    return Math.max(1200, Math.round(basal * factor + adjustment))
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

  /** 按流程定义的字段顺序固化全部输入，键顺序稳定以保证指纹可复现。 */
  #snapshot(profile: z.infer<typeof CompleteProfileSchema>): InputSnapshot {
    const record: Record<string, unknown> = { ...profile }
    const snapshot: Record<string, unknown> = {}
    for (const step of FLOW_DEFINITION.steps) {
      for (const field of step.fields) {
        snapshot[field.id] = record[field.id] ?? null
      }
    }
    return InputSnapshotSchema.parse(snapshot)
  }

  /** 事件日期只做可行性判定，绝不为了「赶上日期」调高速率。 */
  #feasibility(
    profile: z.infer<typeof CompleteProfileSchema>,
    now: number,
    weeks: number,
  ): Feasibility {
    if (profile.eventDate === null) {
      return FeasibilitySchema.parse({
        eventDate: null,
        weeksToEvent: null,
        weeksNeeded: null,
        feasible: null,
        note: '未提供目标事件日期，不做可行性判定。',
      })
    }
    const weeksToEvent = Math.max(0, Math.floor((profile.eventDate - now) / (7 * DAY_MS)))
    const feasible = weeksToEvent >= weeks
    return FeasibilitySchema.parse({
      eventDate: profile.eventDate,
      weeksToEvent,
      weeksNeeded: weeks,
      feasible,
      note: feasible
        ? `按保守速率预计第 ${weeks} 周达成，事件距今约 ${weeksToEvent} 周，时间充足。`
        : `按保守速率需 ${weeks} 周，事件距今仅 ${weeksToEvent} 周；标记为不可行但不篡改速率估计。`,
    })
  }
}
