/**
 * @file 健康评估算法单元测试
 */

import { describe, expect, it } from 'vitest'
import type { AssessmentConfig, AssessmentProfile } from '../schemas/index.js'
import { HealthEvaluator, createEmptyProfile } from './index.js'

const config: AssessmentConfig = {
  subscriptionDays: 30,
  priceCents: 9900,
  currency: 'CNY',
  minWeeklyRateKg: 0.25,
  maxWeeklyRateKg: 1,
  upsellMessage: '解锁完整目标预测曲线',
}

function completeProfile(overrides: Partial<AssessmentProfile> = {}): AssessmentProfile {
  return {
    ...createEmptyProfile('s1', 1_800_000_000_000),
    gender: 'male',
    goal: 'lose_weight',
    age: 30,
    heightCm: 175,
    weightKg: 80,
    targetWeightKg: 72,
    activityFrequency: 'moderate',
    ...overrides,
  }
}

describe('HealthEvaluator', () => {
  const evaluator = new HealthEvaluator(config)
  const now = 1_800_000_000_000

  it('计算 BMI、建议摄入量与预测曲线', () => {
    const result = evaluator.evaluate(completeProfile(), now)
    expect(result.bmi).toBe(26.1)
    expect(result.bmiCategory).toBe('overweight')
    expect(result.dailyCalories).toBeGreaterThan(1200)
    expect(result.targetDate).toBeGreaterThan(now)
    expect(result.projection.length).toBeGreaterThan(0)
    expect(result.projection.at(-1)?.weightKg).toBe(72)
  })

  it('相同输入与时间产出完全一致的确定性结果', () => {
    expect(evaluator.evaluate(completeProfile(), now)).toEqual(
      evaluator.evaluate(completeProfile(), now),
    )
  })

  it('按 BMI 阈值划分四个区间', () => {
    expect(
      evaluator.evaluate(
        completeProfile({ heightCm: 180, weightKg: 55, targetWeightKg: 58, goal: 'gain_weight' }),
        now,
      ).bmiCategory,
    ).toBe('underweight')
    expect(
      evaluator.evaluate(completeProfile({ heightCm: 180, weightKg: 70, targetWeightKg: 69 }), now)
        .bmiCategory,
    ).toBe('normal')
    expect(evaluator.evaluate(completeProfile(), now).bmiCategory).toBe('overweight')
    expect(
      evaluator.evaluate(completeProfile({ heightCm: 170, weightKg: 95, targetWeightKg: 85 }), now)
        .bmiCategory,
    ).toBe('obese')
  })

  it('维持目标时速率为 0、预测曲线与当前体重一致', () => {
    const result = evaluator.evaluate(
      completeProfile({ goal: 'maintain', weightKg: 70, targetWeightKg: 70 }),
      now,
    )
    expect(result.weeklyRateKg).toBe(0)
    expect(result.projection.length).toBe(12)
    expect(result.projection.every((point) => point.weightKg === 70)).toBe(true)
  })

  it('增重目标时曲线单调递增且不超过目标体重', () => {
    const result = evaluator.evaluate(
      completeProfile({ goal: 'gain_weight', weightKg: 60, targetWeightKg: 66 }),
      now,
    )
    expect(result.projection.at(-1)?.weightKg).toBe(66)
    for (let i = 1; i < result.projection.length; i += 1) {
      expect(result.projection[i]!.weightKg).toBeGreaterThanOrEqual(
        result.projection[i - 1]!.weightKg,
      )
    }
    expect(result.projection.at(-1)?.weightKg).toBeLessThanOrEqual(66)
  })

  it('预测速率为后验下分位数并受安全限幅，预测日期不超过 52 周', () => {
    const smallDelta = evaluator.evaluate(
      completeProfile({ weightKg: 75, targetWeightKg: 70 }),
      now,
    )
    expect(smallDelta.weeklyRateKg).toBeGreaterThanOrEqual(config.minWeeklyRateKg)
    expect(smallDelta.weeklyRateKg).toBeLessThanOrEqual(config.maxWeeklyRateKg)
    expect(smallDelta.weeklyRateKg).toBeCloseTo(smallDelta.explain.posterior.lowerBoundKgPerWeek, 3)
    expect(smallDelta.explain.decision.clampedTo).toBe('none')

    const largeDelta = evaluator.evaluate(
      completeProfile({ weightKg: 100, targetWeightKg: 60 }),
      now,
    )
    expect(largeDelta.weeklyRateKg).toBeGreaterThanOrEqual(config.minWeeklyRateKg)
    expect(largeDelta.weeklyRateKg).toBeLessThanOrEqual(config.maxWeeklyRateKg)
    expect(largeDelta.projection.length).toBeLessThanOrEqual(52)
    expect(largeDelta.targetDate - now).toBeLessThanOrEqual(52 * 7 * 24 * 60 * 60 * 1000)
  })

  it('暴露完整贝叶斯解释链与可复现元数据', () => {
    const result = evaluator.evaluate(completeProfile(), now)
    expect(result.algorithmVersion).toBe('bayes-v2')
    expect(result.explain.algorithmVersion).toBe('bayes-v2')
    expect(result.explain.formula).toContain('λ_post')
    expect(result.explain.evidence.length).toBe(5)
    expect(result.explain.evidence.map((item) => item.source)).toEqual([
      'activityFrequency',
      'bmiCategory',
      'age',
      'goalMagnitude',
      'gender',
    ])
    expect(result.explain.posterior.precision).toBeGreaterThan(result.explain.prior.precision)
    expect(result.explain.posterior.sdKgPerWeek).toBeLessThan(result.explain.prior.sdKgPerWeek)
    expect(result.explain.decision.disclaimer).toContain('非临床结论')
    expect(result.inputSnapshot).toMatchObject({
      gender: 'male',
      goal: 'lose_weight',
      age: 30,
      heightCm: 175,
      weightKg: 80,
      targetWeightKg: 72,
      activityFrequency: 'moderate',
    })
    expect(Object.keys(result.inputSnapshot).length).toBe(21)
    expect(result.inputHash).toMatch(/^[0-9a-f]{8}$/)
  })

  it('补充维度越多，证据条数越多且后验不确定度越低', () => {
    const core = evaluator.evaluate(completeProfile(), now)
    const partial = evaluator.evaluate(
      completeProfile({ sleepHours: 7.5, energyLevel: 'high', stressLevel: 'low' }),
      now,
    )
    const full = evaluator.evaluate(
      completeProfile({
        experience: 'beginner',
        bodyType: 'average',
        workSchedule: 'mixed',
        dailySteps: 8000,
        sleepHours: 7.5,
        energyLevel: 'high',
        stressLevel: 'low',
        waterLiters: 2,
        mealsPerDay: 3,
        dietPattern: 'balanced',
        lateNightSnack: false,
        upcomingEvent: 'vacation',
        eventDate: now + 60 * 24 * 60 * 60 * 1000,
        targetAreas: ['belly'],
      }),
      now,
    )
    expect(core.explain.evidence.length).toBe(5)
    expect(partial.explain.evidence.length).toBe(8)
    expect(full.explain.evidence.length).toBe(17)
    expect(full.explain.posterior.sdKgPerWeek).toBeLessThan(partial.explain.posterior.sdKgPerWeek)
    expect(partial.explain.posterior.sdKgPerWeek).toBeLessThan(core.explain.posterior.sdKgPerWeek)
    expect(full.explain.dataCompleteness.uncertaintyReduction).toBeGreaterThan(
      core.explain.dataCompleteness.uncertaintyReduction,
    )
    expect(core.explain.dataCompleteness.collectedFields).toBe(7)
    expect(full.explain.dataCompleteness.collectedFields).toBe(21)
    expect(core.explain.dataCompleteness.missingEnhancedSteps).toEqual([
      'lifestyle',
      'nutrition',
      'goalEvent',
    ])
    expect(full.explain.dataCompleteness.missingEnhancedSteps).toEqual([])
    // 事件日期与目标部位不参与速率推断
    expect(full.explain.evidence.map((item) => item.source)).not.toContain('eventDate')
    expect(full.explain.evidence.map((item) => item.source)).not.toContain('targetAreas')
  })

  it('事件日期只做可行性判定，不为赶日期调高速率', () => {
    const withDate = evaluator.evaluate(
      completeProfile({ eventDate: now + 7 * 24 * 60 * 60 * 1000 }),
      now,
    )
    const withoutDate = evaluator.evaluate(completeProfile(), now)
    expect(withDate.explain.feasibility.feasible).toBe(false)
    expect(withDate.weeklyRateKg).toBe(withoutDate.weeklyRateKg)
    expect(withDate.projection.length).toBe(withoutDate.projection.length)
  })

  it('输入指纹对计算输入敏感，但对会话标识与时间戳不敏感', () => {
    const base = evaluator.evaluate(completeProfile(), now)
    const same = evaluator.evaluate(
      completeProfile({ sessionId: 'other', updatedAt: now + 1 }),
      now,
    )
    const changed = evaluator.evaluate(completeProfile({ weightKg: 81 }), now)
    expect(same.inputHash).toBe(base.inputHash)
    expect(changed.inputHash).not.toBe(base.inputHash)
  })

  it('置信带始终包住主曲线与后验均值曲线，且终值收敛到目标体重', () => {
    for (const profile of [
      completeProfile(),
      completeProfile({ goal: 'gain_weight', weightKg: 60, targetWeightKg: 66 }),
      completeProfile({ goal: 'maintain', weightKg: 70, targetWeightKg: 70 }),
    ]) {
      const result = evaluator.evaluate(profile, now)
      for (const point of result.projection) {
        expect(point.lowerKg).toBeLessThanOrEqual(point.weightKg)
        expect(point.upperKg).toBeGreaterThanOrEqual(point.weightKg)
        expect(point.lowerKg).toBeLessThanOrEqual(point.expectedKg)
        expect(point.upperKg).toBeGreaterThanOrEqual(point.expectedKg)
      }
      expect(result.projection.at(-1)?.weightKg).toBe(profile.targetWeightKg)
    }
  })

  it('极端允许边界仍产出有限且合法的结果', () => {
    const result = evaluator.evaluate(
      completeProfile({
        age: 100,
        heightCm: 100,
        weightKg: 25,
        targetWeightKg: 30,
        goal: 'gain_weight',
      }),
      now,
    )
    expect(Number.isFinite(result.bmi)).toBe(true)
    expect(Number.isFinite(result.dailyCalories)).toBe(true)
    expect(result.dailyCalories).toBeGreaterThanOrEqual(1200)
    expect(result.targetDate).toBeGreaterThan(now)
  })

  it('档案字段缺失或非法时拒绝评估', () => {
    expect(() => evaluator.evaluate(createEmptyProfile('s2', now), now)).toThrow()
    expect(() => evaluator.evaluate(completeProfile({ age: null }), now)).toThrow()
    expect(() => evaluator.evaluate(completeProfile({ weightKg: Number.NaN }), now)).toThrow()
  })
})
