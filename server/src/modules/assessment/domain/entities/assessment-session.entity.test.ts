/**
 * @file 会话实体状态机单元测试
 * @author WorkBuddy
 */

import { describe, expect, it } from 'vitest'
import { InvalidSessionStateError } from '../errors/index.js'
import { AssessmentSessionEntity } from './assessment-session.entity.js'

describe('AssessmentSessionEntity', () => {
  it('从 draft 开始，每次步骤保存递增版本并进入 in_progress', () => {
    const entity = AssessmentSessionEntity.create('s1', 1000)
    expect(entity.toSnapshot()).toMatchObject({ status: 'draft', currentStep: null, version: 0 })
    expect(entity.versionMatches(0)).toBe(true)

    entity.applyStep('identity', 2000)
    expect(entity.toSnapshot()).toMatchObject({
      status: 'in_progress',
      currentStep: 'identity',
      version: 1,
      createdAt: 1000,
      updatedAt: 2000,
    })
    expect(entity.versionMatches(0)).toBe(false)
    expect(entity.versionMatches(1)).toBe(true)
  })

  it('markComputed 后禁止再次改进度或重复计算', () => {
    const entity = AssessmentSessionEntity.create('s2', 1000)
    entity.applyStep('activity', 2000)
    entity.markComputed(3000)
    expect(entity.toSnapshot()).toMatchObject({ status: 'computed', version: 2 })
    expect(() => entity.applyStep('identity', 4000)).toThrow(InvalidSessionStateError)
    expect(() => entity.markComputed(4000)).toThrow(InvalidSessionStateError)
  })
})
