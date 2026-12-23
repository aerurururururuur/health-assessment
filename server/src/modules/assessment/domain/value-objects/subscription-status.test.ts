/**
 * @file 订阅状态值对象单元测试
 * @author WorkBuddy
 */

import { describe, expect, it } from 'vitest'
import { SubscriptionStatusValue } from './subscription-status.js'

describe('SubscriptionStatusValue', () => {
  const now = 1_800_000_000_000

  it('仅 active 且未过期时有效', () => {
    expect(new SubscriptionStatusValue('active', now + 1).isActive(now)).toBe(true)
    expect(new SubscriptionStatusValue('active', now).isActive(now)).toBe(false)
    expect(new SubscriptionStatusValue('active', null).isActive(now)).toBe(false)
    expect(new SubscriptionStatusValue('inactive', now + 1000).isActive(now)).toBe(false)
    expect(new SubscriptionStatusValue('expired', now + 1000).isActive(now)).toBe(false)
    expect(new SubscriptionStatusValue('refunded', now + 1000).isActive(now)).toBe(false)
  })

  it('读取时按当前时间把过期 active 收敛为 expired', () => {
    expect(new SubscriptionStatusValue('active', now - 1).resolved(now)).toBe('expired')
    expect(new SubscriptionStatusValue('active', now + 1000).resolved(now)).toBe('active')
    expect(new SubscriptionStatusValue('refunded', now + 1000).resolved(now)).toBe('refunded')
  })
})
