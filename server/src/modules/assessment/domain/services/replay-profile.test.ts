/**
 * @file 事件流重放单元测试
 * @author WorkBuddy
 */

import { describe, expect, it } from 'vitest'
import { StepEventSchema, type StepEvent } from '../schemas/index.js'
import { replayProfile } from './replay-profile.js'

const now = 1_800_000_000_000

function event(
  eventId: string,
  version: number,
  step: 'identity' | 'body' | 'activity',
  payload: Record<string, unknown>,
): StepEvent {
  return StepEventSchema.parse({
    eventId,
    sessionId: 's1',
    step,
    payload,
    version,
    receivedAt: now + version,
  })
}

describe('事件流重放', () => {
  it('无事件时产出空档案', () => {
    const profile = replayProfile('s1', [], now)
    expect(profile.gender).toBeNull()
    expect(profile.updatedAt).toBe(now)
  })

  it('按 version 顺序重放，与到达顺序无关', () => {
    const events = [
      event('e3', 3, 'activity', { activityFrequency: 'moderate' }),
      event('e1', 1, 'identity', { gender: 'male', goal: 'lose_weight' }),
      event('e2', 2, 'body', { age: 30, heightCm: 175, weightKg: 80, targetWeightKg: 72 }),
    ]
    const profile = replayProfile('s1', events, now)
    expect(profile).toMatchObject({
      gender: 'male',
      goal: 'lose_weight',
      age: 30,
      heightCm: 175,
      weightKg: 80,
      targetWeightKg: 72,
      activityFrequency: 'moderate',
      updatedAt: now + 3,
    })
  })

  it('重复提交只覆盖本步字段，不抹除其它步骤的值', () => {
    const events = [
      event('e1', 1, 'identity', { gender: 'male', goal: 'lose_weight' }),
      event('e2', 2, 'body', { age: 30, heightCm: 175, weightKg: 80, targetWeightKg: 72 }),
      event('e3', 3, 'identity', { gender: 'female', goal: 'lose_weight' }),
    ]
    const profile = replayProfile('s1', events, now)
    expect(profile.gender).toBe('female')
    expect(profile.weightKg).toBe(80)
  })

  it('未知字段不会污染档案形状', () => {
    const events = [event('e1', 1, 'identity', { gender: 'male', goal: 'maintain', evil: 1 })]
    const profile = replayProfile('s1', events, now)
    expect(profile).not.toHaveProperty('evil')
    expect(profile.goal).toBe('maintain')
  })
})
