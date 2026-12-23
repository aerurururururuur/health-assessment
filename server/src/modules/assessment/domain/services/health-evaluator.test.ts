/**
 * @file 健康评估算法单元测试
 * @author WorkBuddy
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

  it('预测速率被限制在安全区间，预测日期不超过 52 周', () => {
    const smallDelta = evaluator.evaluate(
      completeProfile({ weightKg: 75, targetWeightKg: 70 }),
      now,
    )
    expect(smallDelta.weeklyRateKg).toBe(config.minWeeklyRateKg)
    expect(smallDelta.projection.length).toBe(20)

    const largeDelta = evaluator.evaluate(
      completeProfile({ weightKg: 100, targetWeightKg: 60 }),
      now,
    )
    expect(largeDelta.weeklyRateKg).toBeGreaterThanOrEqual(config.minWeeklyRateKg)
    expect(largeDelta.weeklyRateKg).toBeLessThanOrEqual(config.maxWeeklyRateKg)
    expect(largeDelta.projection.length).toBeLessThanOrEqual(52)
    expect(largeDelta.targetDate - now).toBeLessThanOrEqual(52 * 7 * 24 * 60 * 60 * 1000)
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
