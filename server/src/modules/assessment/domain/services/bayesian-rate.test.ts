/**
 * @file 贝叶斯共轭更新与证据映射单元测试
 */

import { describe, expect, it } from 'vitest'
import { BayesPriorSchema, type AssessmentProfile, type BayesEvidence } from '../schemas/index.js'
import { BAYES_FORMULA, collectEvidence, updatePosterior } from './bayesian-rate.js'
import { createEmptyProfile } from './profile-factory.js'

const prior = BayesPriorSchema.parse({})

function profile(overrides: Partial<AssessmentProfile> = {}): AssessmentProfile {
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

describe('贝叶斯速率推断', () => {
  it('共轭公式精确成立：λ_post = λ₀ + Σλᵢ，μ_post 为精度加权平均', () => {
    const evidence = [
      { source: 'a', observationKgPerWeek: 0.4, sdKgPerWeek: 0.2, precision: 25 },
      { source: 'b', observationKgPerWeek: 0.8, sdKgPerWeek: 0.4, precision: 6.25 },
    ]
    const posterior = updatePosterior(prior, evidence)
    const lambda0 = 1 / prior.priorSdKgPerWeek ** 2
    expect(posterior.precision).toBeCloseTo(lambda0 + 31.25, 10)
    expect(posterior.meanKgPerWeek).toBeCloseTo(
      (lambda0 * prior.priorMeanKgPerWeek + 25 * 0.4 + 6.25 * 0.8) / (lambda0 + 31.25),
      10,
    )
    expect(posterior.sdKgPerWeek).toBeCloseTo(Math.sqrt(1 / posterior.precision), 10)
    expect(posterior.lowerBoundKgPerWeek).toBeCloseTo(
      posterior.meanKgPerWeek - prior.confidenceZ * posterior.sdKgPerWeek,
      10,
    )
    expect(BAYES_FORMULA).toContain('μ_post')
  })

  it('证据越多后验越确定，且均值落在证据观测的极值之间', () => {
    const observations = [0.2, 0.6, 1.0]
    const make = (n: number): BayesEvidence[] =>
      observations.slice(0, n).map((value, index) => ({
        source: `e${index}`,
        observationKgPerWeek: value,
        sdKgPerWeek: 0.25,
        precision: 16,
      }))
    const one = updatePosterior(prior, make(1))
    const three = updatePosterior(prior, make(3))
    expect(three.sdKgPerWeek).toBeLessThan(one.sdKgPerWeek)
    expect(three.precision).toBeGreaterThan(one.precision)
    expect(three.meanKgPerWeek).toBeGreaterThan(0.2)
    expect(three.meanKgPerWeek).toBeLessThan(1.0)
  })

  it('档案映射产出 5 条证据，精度恒等于 1/σ²', () => {
    const evidence = collectEvidence(profile(), 'overweight')
    expect(evidence.length).toBe(5)
    for (const item of evidence) {
      expect(item.precision).toBeCloseTo(1 / item.sdKgPerWeek ** 2, 10)
      expect(Number.isFinite(item.observationKgPerWeek)).toBe(true)
    }
  })

  it('运动频率与 BMI 分档对速率观测单调不减', () => {
    const low = collectEvidence(profile({ activityFrequency: 'sedentary' }), 'normal')[0]!
    const high = collectEvidence(profile({ activityFrequency: 'very_active' }), 'normal')[0]!
    expect(high.observationKgPerWeek).toBeGreaterThan(low.observationKgPerWeek)
    const normal = collectEvidence(profile(), 'normal')[1]!
    const obese = collectEvidence(profile(), 'obese')[1]!
    expect(obese.observationKgPerWeek).toBeGreaterThan(normal.observationKgPerWeek)
  })

  it('21 个采集字段最多产出 17 条观测，缺失维度不伪造证据', () => {
    const full = collectEvidence(
      profile({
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
        eventDate: 1_800_000_000_000,
        targetAreas: ['belly'],
      }),
      'overweight',
    )
    expect(full.length).toBe(17)
    expect(full.map((item) => item.source)).toEqual([
      'activityFrequency',
      'bmiCategory',
      'age',
      'goalMagnitude',
      'gender',
      'experience',
      'bodyType',
      'workSchedule',
      'dailySteps',
      'sleepHours',
      'energyLevel',
      'stressLevel',
      'waterLiters',
      'mealsPerDay',
      'dietPattern',
      'lateNightSnack',
      'upcomingEvent',
    ])
    expect(updatePosterior(prior, full).sdKgPerWeek).toBeLessThan(
      updatePosterior(prior, collectEvidence(profile(), 'overweight')).sdKgPerWeek,
    )
  })

  it('后验下分位数高于先验下分位数时说明证据整体上调了预测', () => {
    const posterior = updatePosterior(prior, collectEvidence(profile(), 'obese'))
    const priorLower = prior.priorMeanKgPerWeek - prior.confidenceZ * prior.priorSdKgPerWeek
    expect(posterior.lowerBoundKgPerWeek).toBeGreaterThan(priorLower)
    expect(posterior.lowerBoundKgPerWeek).toBeGreaterThan(0)
  })
})
