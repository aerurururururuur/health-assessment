/**
 * @file 步骤校验器单元测试
 */

import { describe, expect, it } from 'vitest'
import { InvalidStepError } from '../errors/index.js'
import { AssessmentProfileSchema, type AssessmentProfile } from '../schemas/index.js'
import { StepValidator } from './step.validator.js'

const validBody = { age: 30, heightCm: 175, weightKg: 80, targetWeightKg: 72 }

function fullProfile(overrides: Partial<AssessmentProfile> = {}): AssessmentProfile {
  return AssessmentProfileSchema.parse({
    sessionId: 's1',
    gender: 'male',
    goal: 'lose_weight',
    age: 30,
    heightCm: 175,
    weightKg: 80,
    targetWeightKg: 72,
    activityFrequency: 'moderate',
    updatedAt: 1,
    ...overrides,
  })
}

describe('StepValidator', () => {
  const validator = new StepValidator()

  it('接受合法的三步数据', () => {
    expect(() =>
      validator.validateStep('identity', { gender: 'male', goal: 'lose_weight' }),
    ).not.toThrow()
    expect(() => validator.validateStep('body', validBody)).not.toThrow()
    expect(() =>
      validator.validateStep('activity', { activityFrequency: 'very_active' }),
    ).not.toThrow()
    expect(() => validator.validateCompleteProfile(fullProfile())).not.toThrow()
  })

  it('拒绝字符串数字、布尔值与未知字段注入', () => {
    const injections: Record<string, unknown>[] = [
      { ...validBody, age: '25' },
      { ...validBody, heightCm: '175' },
      { ...validBody, weightKg: '0x50' },
      { ...validBody, age: true },
      { ...validBody, injection: 'DROP TABLE' },
      { ...validBody, subscriptionStatus: 'active' },
    ]
    for (const data of injections) {
      expect(() => validator.validateStep('body', data), JSON.stringify(data)).toThrow(
        InvalidStepError,
      )
    }
  })

  it('拒绝 0、负数、NaN、Infinity 及越界数值', () => {
    const invalidBodies: Record<string, unknown>[] = [
      { ...validBody, age: 0 },
      { ...validBody, age: -5 },
      { ...validBody, age: 101 },
      { ...validBody, age: 30.5 },
      { ...validBody, heightCm: 0 },
      { ...validBody, heightCm: -175 },
      { ...validBody, heightCm: 99 },
      { ...validBody, heightCm: 251 },
      { ...validBody, weightKg: Number.NaN },
      { ...validBody, weightKg: Number.POSITIVE_INFINITY },
      { ...validBody, weightKg: 24 },
      { ...validBody, weightKg: 301 },
      { ...validBody, targetWeightKg: Number.NEGATIVE_INFINITY },
      { ...validBody, targetWeightKg: 400 },
    ]
    for (const data of invalidBodies) {
      expect(() => validator.validateStep('body', data), JSON.stringify(data)).toThrow(
        InvalidStepError,
      )
    }
  })

  it('拒绝极端 BMI 组合与非法枚举', () => {
    expect(() =>
      validator.validateStep('body', { ...validBody, heightCm: 100, weightKg: 300 }),
    ).toThrow(InvalidStepError)
    expect(() =>
      validator.validateStep('identity', { gender: 'other', goal: 'lose_weight' }),
    ).toThrow(InvalidStepError)
    expect(() => validator.validateStep('activity', { activityFrequency: 'sometimes' })).toThrow(
      InvalidStepError,
    )
  })

  it('拒绝缺失字段的完整性校验', () => {
    expect(() => validator.validateCompleteProfile(fullProfile({ age: null }))).toThrow(
      InvalidStepError,
    )
    expect(() =>
      validator.validateCompleteProfile(fullProfile({ activityFrequency: null })),
    ).toThrow(InvalidStepError)
  })

  it('拒绝目标体重与所选目标语义冲突或差距过大', () => {
    expect(() =>
      validator.validateCompleteProfile(fullProfile({ goal: 'lose_weight', targetWeightKg: 80 })),
    ).toThrow(InvalidStepError)
    expect(() =>
      validator.validateCompleteProfile(fullProfile({ goal: 'gain_weight', targetWeightKg: 70 })),
    ).toThrow(InvalidStepError)
    expect(() =>
      validator.validateCompleteProfile(fullProfile({ goal: 'maintain', targetWeightKg: 90 })),
    ).toThrow(InvalidStepError)
    expect(() =>
      validator.validateCompleteProfile(fullProfile({ goal: 'lose_weight', targetWeightKg: 30 })),
    ).toThrow(InvalidStepError)
    expect(() =>
      validator.validateCompleteProfile(fullProfile({ goal: 'maintain', targetWeightKg: 79 })),
    ).not.toThrow()
    expect(() =>
      validator.validateCompleteProfile(fullProfile({ goal: 'gain_weight', targetWeightKg: 84 })),
    ).not.toThrow()
  })

  it('一致性规则由 /flow 配置驱动，报错给出数值与修正方向', () => {
    const conflict = (profile: AssessmentProfile, step?: 'identity' | 'body'): string => {
      try {
        validator.validateCrossFields(profile, step)
      } catch (error) {
        expect(error).toBeInstanceOf(InvalidStepError)
        return error instanceof InvalidStepError
          ? (error.details?.['targetWeightKg']?.[0] ?? '')
          : ''
      }
      return ''
    }
    const message = conflict(fullProfile({ goal: 'lose_weight', targetWeightKg: 80 }), 'body')
    expect(message).toContain('目标方向「减脂」')
    expect(message).toContain('当前体重 80 kg、目标体重 80 kg')
    expect(message).toContain('低于当前体重至少 0.1 kg')
    // 非「身体数据」步绝不拒绝：否则用户被要求去第 2 步修，却走不出第 1 步
    expect(conflict(fullProfile({ goal: 'gain_weight', targetWeightKg: 72 }), 'identity')).toBe('')
    expect(conflict(fullProfile({ goal: 'gain_weight', targetWeightKg: 72 }), 'body')).toContain(
      '请修改下方目标体重',
    )
    expect(conflict(fullProfile({ goal: 'gain_weight', targetWeightKg: 72 }))).not.toContain(
      '请修改下方目标体重',
    )
    expect(conflict(fullProfile({ goal: 'maintain', targetWeightKg: 72 }), 'body')).toContain(
      '差值不超过 2 kg',
    )
    expect(conflict(fullProfile({ goal: 'lose_weight', targetWeightKg: 30 }), 'body')).toContain(
      '差距过大',
    )
    expect(conflict(fullProfile(), 'body')).toBe('')
  })
})
