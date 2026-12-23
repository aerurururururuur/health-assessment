/**
 * @file 测评核心流程端到端集成测试（真实 PostgreSQL + HTTP）
 *
 * 覆盖分步保存、进度恢复、乱序/重复/并发、算法落库、服务端脱敏、
 * 支付回调幂等与付费前后差异化返回。仅在配置测试库时运行。
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../index.js'
import { getPool } from '../../modules/assessment/infrastructure/index.js'
import { api, startTestServer, type TestServer } from '../../testkit/http.js'
import {
  disposeTestDatabase,
  getTestDatabaseUrl,
  prepareTestDatabase,
  resetTestDatabase,
} from '../../testkit/pg-test-db.js'

const dbUrl = getTestDatabaseUrl()
const describeWithDb = dbUrl === undefined ? describe.skip : describe

const IDENTITY = { step: 'identity', data: { gender: 'male', goal: 'lose_weight' } }
const BODY = {
  step: 'body',
  data: { age: 30, heightCm: 175, weightKg: 80, targetWeightKg: 72 },
}
const ACTIVITY = { step: 'activity', data: { activityFrequency: 'moderate' } }
const IDENTITY_FULL = {
  step: 'identity',
  data: { gender: 'male', goal: 'lose_weight', experience: 'beginner' },
}
const BODY_FULL = {
  step: 'body',
  data: { age: 30, heightCm: 175, weightKg: 80, targetWeightKg: 72, bodyType: 'average' },
}
const ACTIVITY_FULL = {
  step: 'activity',
  data: { activityFrequency: 'moderate', workSchedule: 'mixed', dailySteps: 8000 },
}
const LIFESTYLE = {
  step: 'lifestyle',
  data: { sleepHours: 7.5, energyLevel: 'high', stressLevel: 'low' },
}
const NUTRITION = {
  step: 'nutrition',
  data: { waterLiters: 2, mealsPerDay: 3, dietPattern: 'balanced', lateNightSnack: false },
}
const GOAL_EVENT = {
  step: 'goalEvent',
  data: { upcomingEvent: 'vacation', targetAreas: ['belly', 'legs'] },
}
const FULL_STEPS = [IDENTITY_FULL, BODY_FULL, ACTIVITY_FULL, LIFESTYLE, NUTRITION, GOAL_EVENT]

/** 断言非会员响应中受保护字段完全不存在（而非为 null）。 */
function expectTeaser(result: Record<string, unknown> | undefined): void {
  expect(result).toMatchObject({
    access: 'teaser',
    requiresSubscription: true,
    bmi: 26.1,
    dailyCalories: 2411,
  })
  expect(result).not.toHaveProperty('projection')
  expect(result).not.toHaveProperty('targetDate')
  expect(result).not.toHaveProperty('weeklyRateKg')
  expect(result).not.toHaveProperty('computedAt')
  expect(result).not.toHaveProperty('explain')
  expect(result).not.toHaveProperty('inputHash')
  expect(result?.['policyVersion']).toBe('field-whitelist-v2')
  expect(result?.['lockedFields']).toContain('projection')
  expect(typeof result?.['upsellMessage']).toBe('string')
}

/** 断言会员响应包含完整预测曲线与日期。 */
function expectFull(result: Record<string, unknown> | undefined): void {
  expect(result).toMatchObject({ access: 'full', requiresSubscription: false, bmi: 26.1 })
  expect(Array.isArray(result?.['projection'])).toBe(true)
  expect((result?.['projection'] as unknown[]).length).toBeGreaterThan(0)
  expect(typeof result?.['targetDate']).toBe('number')
  expect(typeof result?.['weeklyRateKg']).toBe('number')
  expect(result?.['algorithmVersion']).toBe('bayes-v2')
  expect(typeof result?.['inputHash']).toBe('string')
  expect(result?.['explain']).toMatchObject({ algorithmVersion: 'bayes-v2' })
}

describeWithDb('测评全流程（真实 PostgreSQL + HTTP）', () => {
  let server: TestServer

  beforeAll(async () => {
    if (dbUrl === undefined) {
      throw new Error('缺少集成测试数据库连接串')
    }
    await prepareTestDatabase(dbUrl)
    server = await startTestServer(createApp())
  })

  beforeEach(async () => {
    await resetTestDatabase()
  })

  afterAll(async () => {
    await server?.close()
    await disposeTestDatabase()
  })

  /** 创建服务端生成身份的会话。 */
  async function newSession(): Promise<string> {
    const created = await api(server.baseUrl, '/api/assessment/sessions', { method: 'POST' })
    expect(created.status).toBe(201)
    const id = created.body.result?.['id']
    expect(typeof id).toBe('string')
    return id as string
  }

  /** 依次完成全部三步并触发评估。 */
  async function completeAssessment(sessionId: string): Promise<void> {
    for (const step of [IDENTITY, BODY, ACTIVITY]) {
      const res = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
        method: 'POST',
        body: step,
      })
      expect(res.status).toBe(200)
    }
    const computed = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/assessment`, {
      method: 'POST',
    })
    expect(computed.status).toBe(200)
  }

  it('从建档到支付解锁完整结果，端到端闭环且数据库内容一致', async () => {
    const sessionId = await newSession()
    const progress0 = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/progress`)
    expect(progress0.body.result?.['missingSteps']).toEqual(['identity', 'body', 'activity'])

    await completeAssessment(sessionId)

    const teaser = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/result`)
    expect(teaser.status).toBe(200)
    expectTeaser(teaser.body.result)

    // 证明预测曲线确实已落库，脱敏发生在服务端响应投影而非「没算出来」
    const dbResult = await getPool().query(
      'SELECT projection, target_date FROM assessment_results WHERE session_id = $1',
      [sessionId],
    )
    expect(dbResult.rows[0]?.['projection']).toBeTruthy()
    expect(dbResult.rows[0]?.['target_date']).toBeTruthy()

    const payBody = {
      eventId: `evt-${sessionId}`,
      sessionId,
      amountCents: 9900,
      currency: 'CNY',
      status: 'succeeded',
    }
    const paid = await api(server.baseUrl, '/pay', { method: 'POST', body: payBody })
    expect(paid.status).toBe(200)
    expect(paid.body.result?.['replayed']).toBe(false)
    expect(paid.body.result?.['subscription']).toMatchObject({ status: 'active' })

    const full = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/result`)
    expect(full.status).toBe(200)
    expectFull(full.body.result)

    // 相同 eventId 重放：不重复授权，到期时间不变
    const replay = await api(server.baseUrl, '/pay', { method: 'POST', body: payBody })
    expect(replay.body.result?.['replayed']).toBe(true)
    expect(replay.body.result?.['subscription']).toEqual(paid.body.result?.['subscription'])

    // 新 eventId 重复支付同一会话：延长到期时间但不缩短，且保留两条支付流水
    const renewed = await api(server.baseUrl, '/pay', {
      method: 'POST',
      body: { ...payBody, eventId: `evt-2-${sessionId}` },
    })
    expect(renewed.body.result?.['replayed']).toBe(false)
    const events = await getPool().query(
      'SELECT event_id FROM payment_events WHERE session_id = $1',
      [sessionId],
    )
    expect(events.rows.length).toBe(2)
  })

  it('中断后重新进入可恢复已填进度并继续完成', async () => {
    const sessionId = await newSession()
    const saved = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
      method: 'POST',
      body: IDENTITY,
    })
    expect(saved.status).toBe(200)
    expect(saved.body.result?.['session']).toMatchObject({ status: 'in_progress', version: 1 })

    // 模拟关闭页面后重新打开：只靠 sessionId 恢复
    const restored = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/progress`)
    expect(restored.status).toBe(200)
    expect(restored.body.result?.['profile']).toMatchObject({ gender: 'male', goal: 'lose_weight' })
    expect(restored.body.result?.['missingSteps']).toEqual(['body', 'activity'])

    for (const step of [BODY, ACTIVITY]) {
      const res = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
        method: 'POST',
        body: step,
      })
      expect(res.status).toBe(200)
    }
    const computed = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/assessment`, {
      method: 'POST',
    })
    expect(computed.status).toBe(200)
  })

  it('乱序与重复提交不乱数据，评估后禁止再修改进度', async () => {
    const sessionId = await newSession()
    for (const step of [ACTIVITY, BODY, IDENTITY, IDENTITY]) {
      const res = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
        method: 'POST',
        body: step,
      })
      expect(res.status).toBe(200)
    }
    const progress = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/progress`)
    expect(progress.body.result?.['missingSteps']).toEqual([])
    expect(progress.body.result?.['profile']).toMatchObject({
      gender: 'male',
      goal: 'lose_weight',
      age: 30,
      heightCm: 175,
      weightKg: 80,
      targetWeightKg: 72,
      activityFrequency: 'moderate',
    })
    const rows = await getPool().query(
      'SELECT COUNT(*)::int AS count FROM assessment_profiles WHERE session_id = $1',
      [sessionId],
    )
    expect(rows.rows[0]?.['count']).toBe(1)

    const computed = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/assessment`, {
      method: 'POST',
    })
    expect(computed.status).toBe(200)
    const afterComputed = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
      method: 'POST',
      body: IDENTITY,
    })
    expect(afterComputed.status).toBe(409)
    expect(afterComputed.body.code).toBe(40901)
  })

  it('并发更新经乐观锁显式冲突，重试后两步数据均不丢失', async () => {
    const sessionId = await newSession()
    const first = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
      method: 'POST',
      body: IDENTITY,
    })
    expect(first.status).toBe(200)
    const version = (first.body.result?.['session'] as Record<string, unknown>)['version']

    const [a, b] = await Promise.all([
      api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
        method: 'POST',
        body: { ...BODY, expectedVersion: version },
      }),
      api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
        method: 'POST',
        body: { ...ACTIVITY, expectedVersion: version },
      }),
    ])
    const statuses = [a.status, b.status].sort()
    expect(statuses).toEqual([200, 409])
    const loser =
      a.status === 409
        ? { ...BODY, expectedVersion: version }
        : { ...ACTIVITY, expectedVersion: version }
    expect([a, b].find((r) => r.status === 409)?.body.code).toBe(40903)

    const current = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/progress`)
    const latestVersion = (current.body.result?.['session'] as Record<string, unknown>)['version']
    const retried = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
      method: 'POST',
      body: { ...loser, expectedVersion: latestVersion },
    })
    expect(retried.status).toBe(200)

    const finalProgress = await api(
      server.baseUrl,
      `/api/assessment/sessions/${sessionId}/progress`,
    )
    expect(finalProgress.body.result?.['missingSteps']).toEqual([])
    const computed = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/assessment`, {
      method: 'POST',
    })
    expect(computed.status).toBe(200)
  })

  it('挡住非法数值注入、越界输入与非法 sessionId，且不写脏数据', async () => {
    const sessionId = await newSession()
    const invalidBodies: unknown[] = [
      { step: 'body', data: { ...BODY.data, age: '30' } },
      { step: 'body', data: { ...BODY.data, heightCm: -175 } },
      { step: 'body', data: { ...BODY.data, weightKg: 0 } },
      { step: 'body', data: { ...BODY.data, targetWeightKg: 999 } },
      { step: 'body', data: { ...BODY.data, age: 'NaN' } },
      { step: 'body', data: { ...BODY.data, heightCm: '1e3' } },
      { step: 'body', data: { ...BODY.data, weightKg: '70); DROP TABLE assessment_sessions;--' } },
      { step: 'identity', data: { gender: 'unknown', goal: 'lose_weight' } },
      { step: 'activity', data: { activityFrequency: 'active', subscriptionStatus: 'active' } },
      { step: 'body', data: { ...BODY.data, extra: 1 } },
    ]
    for (const body of invalidBodies) {
      const res = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
        method: 'POST',
        body,
      })
      expect(res.status, JSON.stringify(body)).toBe(400)
      expect(res.body.details).toBeTruthy()
    }
    const rows = await getPool().query(
      'SELECT COUNT(*)::int AS count FROM assessment_profiles WHERE session_id = $1',
      [sessionId],
    )
    expect(rows.rows[0]?.['count']).toBe(0)

    const badPath = await api(server.baseUrl, '/api/assessment/sessions/bad..id/progress')
    expect(badPath.status).toBe(400)
    const unknown = await api(server.baseUrl, '/api/assessment/sessions/no-such-session/progress')
    expect(unknown.status).toBe(404)

    // 不能通过分步保存隐式创建自选 sessionId（身份只能由服务端生成）
    const forged = await api(server.baseUrl, '/api/assessment/sessions/forged-session-id/steps', {
      method: 'POST',
      body: IDENTITY,
    })
    expect(forged.status).toBe(404)
  })

  it('订阅过期或退款时自动回落脱敏，非会员无法伪造会员身份', async () => {
    const sessionId = await newSession()
    await completeAssessment(sessionId)
    const payBody = {
      eventId: `evt-${sessionId}`,
      sessionId,
      amountCents: 9900,
      currency: 'CNY',
      status: 'succeeded',
    }
    expect((await api(server.baseUrl, '/pay', { method: 'POST', body: payBody })).status).toBe(200)
    expectFull(
      (await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/result`)).body.result,
    )

    await getPool().query('UPDATE subscriptions SET expires_at = $2 WHERE session_id = $1', [
      sessionId,
      Date.now() - 1000,
    ])
    expectTeaser(
      (await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/result`)).body.result,
    )

    await getPool().query(
      "UPDATE subscriptions SET status = 'refunded', expires_at = $2 WHERE session_id = $1",
      [sessionId, Date.now() + 86400000],
    )
    expectTeaser(
      (await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/result`)).body.result,
    )
  })

  it('未评估、支付金额错误、幂等键串用与未知会话均被显式拒绝', async () => {
    const sessionId = await newSession()
    expect((await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/result`)).status).toBe(
      409,
    )
    expect(
      (
        await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/assessment`, {
          method: 'POST',
        })
      ).status,
    ).toBe(400)

    const wrongAmount = await api(server.baseUrl, '/pay', {
      method: 'POST',
      body: {
        eventId: 'evt-wrong',
        sessionId,
        amountCents: 1,
        currency: 'CNY',
        status: 'succeeded',
      },
    })
    expect(wrongAmount.status).toBe(402)
    expect(wrongAmount.body.code).toBe(40201)

    const missingSession = await api(server.baseUrl, '/pay', {
      method: 'POST',
      body: {
        eventId: 'evt-missing',
        sessionId: 'ghost-session',
        amountCents: 9900,
        currency: 'CNY',
        status: 'succeeded',
      },
    })
    expect(missingSession.status).toBe(404)

    // 未产出评估结果的会话不允许付款，避免付费后仍无结果可看
    const prematurePay = await api(server.baseUrl, '/pay', {
      method: 'POST',
      body: {
        eventId: 'evt-premature',
        sessionId,
        amountCents: 9900,
        currency: 'CNY',
        status: 'succeeded',
      },
    })
    expect(prematurePay.status).toBe(409)
    expect(prematurePay.body.code).toBe(40901)

    await completeAssessment(sessionId)
    const firstPay = await api(server.baseUrl, '/pay', {
      method: 'POST',
      body: {
        eventId: 'evt-shared',
        sessionId,
        amountCents: 9900,
        currency: 'CNY',
        status: 'succeeded',
      },
    })
    expect(firstPay.status).toBe(200)
    const secondSession = await newSession()
    await completeAssessment(secondSession)
    const hijack = await api(server.baseUrl, '/pay', {
      method: 'POST',
      body: {
        eventId: 'evt-shared',
        sessionId: secondSession,
        amountCents: 9900,
        currency: 'CNY',
        status: 'succeeded',
      },
    })
    expect(hijack.status).toBe(402)
  })

  it('事件溯源可重放，流程定义与脱敏策略可自证', async () => {
    const sessionId = await newSession()
    const flow = await api(server.baseUrl, '/api/assessment/flow')
    expect(flow.status).toBe(200)
    expect(flow.body.result?.['version']).toBe('flow-v3')
    expect((flow.body.result?.['steps'] as unknown[]).length).toBe(6)

    const access = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/access`)
    expect(access.status).toBe(200)
    expect(access.body.result?.['lockedFields']).toContain('projection')
    expect(access.body.result).not.toHaveProperty('bmi')

    const empty = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/timeline`)
    expect(empty.body.result?.['consistent']).toBe(true)
    expect((empty.body.result?.['events'] as unknown[]).length).toBe(0)

    for (const step of [IDENTITY, BODY, ACTIVITY]) {
      const res = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
        method: 'POST',
        body: step,
      })
      expect(res.status).toBe(200)
    }
    const timeline = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/timeline`)
    expect(timeline.status).toBe(200)
    expect((timeline.body.result?.['events'] as unknown[]).length).toBe(3)
    expect(timeline.body.result?.['consistent']).toBe(true)
    expect(timeline.body.result?.['replayedProfile']).toMatchObject({
      gender: 'male',
      goal: 'lose_weight',
      age: 30,
      activityFrequency: 'moderate',
    })
    const rows = await getPool().query(
      'SELECT COUNT(*)::int AS count FROM assessment_step_events WHERE session_id = $1',
      [sessionId],
    )
    expect(rows.rows[0]?.['count']).toBe(3)
  })

  it('贝叶斯结果可复现：解释链、输入指纹与置信带确实落库', async () => {
    const sessionId = await newSession()
    await completeAssessment(sessionId)
    const payBody = {
      eventId: `evt-${sessionId}`,
      sessionId,
      amountCents: 9900,
      currency: 'CNY',
      status: 'succeeded',
    }
    expect((await api(server.baseUrl, '/pay', { method: 'POST', body: payBody })).status).toBe(200)
    const full = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/result`)
    expectFull(full.body.result)
    const projection = full.body.result?.['projection'] as Record<string, unknown>[]
    for (const point of projection) {
      expect(Number(point['lowerKg'])).toBeLessThanOrEqual(Number(point['weightKg']))
      expect(Number(point['upperKg'])).toBeGreaterThanOrEqual(Number(point['weightKg']))
    }
    const dbResult = await getPool().query(
      `SELECT algorithm_version, input_snapshot, input_hash, bayes_explain, projection
       FROM assessment_results WHERE session_id = $1`,
      [sessionId],
    )
    const row = dbResult.rows[0]
    expect(row?.['algorithm_version']).toBe('bayes-v2')
    expect(row?.['input_hash']).toBe(full.body.result?.['inputHash'])
    expect(row?.['bayes_explain']).toMatchObject({ algorithmVersion: 'bayes-v2' })
    expect(Object.keys(row?.['input_snapshot'] ?? {}).length).toBe(21)
    expect(row?.['input_snapshot']).toMatchObject({
      gender: 'male',
      goal: 'lose_weight',
      age: 30,
      heightCm: 175,
      weightKg: 80,
      targetWeightKg: 72,
      activityFrequency: 'moderate',
    })
    expect((row?.['projection'] as unknown[]).length).toBeGreaterThan(0)

    const again = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/assessment`, {
      method: 'POST',
    })
    expect(again.body.result?.['inputHash']).toBe(full.body.result?.['inputHash'])
  })

  it('Idempotency-Key 请求级幂等：重放不改状态，换请求体显式冲突', async () => {
    const sessionId = await newSession()
    const key = 'idem-steps-1'
    const first = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
      method: 'POST',
      body: IDENTITY,
      headers: { 'Idempotency-Key': key },
    })
    expect(first.status).toBe(200)
    const replay = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
      method: 'POST',
      body: IDENTITY,
      headers: { 'Idempotency-Key': key },
    })
    expect(replay.status).toBe(200)
    expect(replay.body).toEqual(first.body)
    const progress = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/progress`)
    expect(progress.body.result?.['session']).toMatchObject({ version: 1 })
    expect(progress.body.result?.['allowedTransitions']).toEqual(['computed'])

    const conflict = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
      method: 'POST',
      body: BODY,
      headers: { 'Idempotency-Key': key },
    })
    expect(conflict.status).toBe(409)
    expect(conflict.body.code).toBe(40904)

    await completeAssessment(sessionId)
    const payBody = {
      eventId: `evt-${sessionId}`,
      sessionId,
      amountCents: 9900,
      currency: 'CNY',
      status: 'succeeded',
    }
    const paid = await api(server.baseUrl, '/pay', {
      method: 'POST',
      body: payBody,
      headers: { 'Idempotency-Key': 'idem-pay-1' },
    })
    const paidReplay = await api(server.baseUrl, '/pay', {
      method: 'POST',
      body: payBody,
      headers: { 'Idempotency-Key': 'idem-pay-1' },
    })
    expect(paidReplay.body).toEqual(paid.body)
    const events = await getPool().query(
      'SELECT COUNT(*)::int AS count FROM payment_events WHERE session_id = $1',
      [sessionId],
    )
    expect(events.rows[0]?.['count']).toBe(1)
  })

  it('六步流程由同一份配置驱动：字段元数据、进度与校验规则一致', async () => {
    const sessionId = await newSession()
    const flow = await api(server.baseUrl, '/api/assessment/flow')
    const steps = flow.body.result?.['steps'] as Record<string, unknown>[]
    expect(steps.length).toBe(6)
    expect(steps.flatMap((step) => step['fields'] as unknown[]).length).toBe(21)
    expect(flow.body.result?.['inference']).toMatchObject({ maxEvidenceCount: 17 })
    expect(flow.body.result?.['inference']).toMatchObject({
      excludedFields: ['eventDate', 'targetAreas'],
    })

    const progress = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/progress`)
    expect(progress.body.result?.['flowVersion']).toBe('flow-v3')
    expect(progress.body.result?.['missingEnhancedSteps']).toEqual([
      'lifestyle',
      'nutrition',
      'goalEvent',
    ])

    // 新增维度的边界由服务端按定义校验，前端无法绕过
    const bad = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
      method: 'POST',
      body: { step: 'lifestyle', data: { sleepHours: 99 } },
    })
    expect(bad.status).toBe(400)
    expect(bad.body.details).toHaveProperty('sleepHours')
  })

  it('目标与体重方向冲突在提交当场拒绝，不再等到生成报告时才 400', async () => {
    const sessionId = await newSession()
    expect(
      (
        await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
          method: 'POST',
          body: IDENTITY,
        })
      ).status,
    ).toBe(200)
    const conflict = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
      method: 'POST',
      body: { step: 'body', data: { age: 20, heightCm: 166, weightKg: 55, targetWeightKg: 55 } },
    })
    expect(conflict.status).toBe(400)
    expect(conflict.body.details).toHaveProperty('targetWeightKg')
    const profileRows = await getPool().query(
      'SELECT COUNT(*)::int AS count FROM assessment_profiles WHERE session_id = $1',
      [sessionId],
    )
    expect(profileRows.rows[0]?.['count']).toBe(1)
    const profile = await getPool().query(
      'SELECT weight_kg, goal FROM assessment_profiles WHERE session_id = $1',
      [sessionId],
    )
    expect(profile.rows[0]?.['weight_kg']).toBeNull()
    expect(profile.rows[0]?.['goal']).toBe('lose_weight')
    const events = await getPool().query(
      'SELECT COUNT(*)::int AS count FROM assessment_step_events WHERE session_id = $1',
      [sessionId],
    )
    expect(events.rows[0]?.['count']).toBe(1)
    const progress = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/progress`)
    expect(progress.body.result?.['session']).toMatchObject({ version: 1 })
  })

  it('回退改目标方向必须能前进到第 2 步，冲突只在该步拒绝且可当场修好', async () => {
    const sessionId = await newSession()
    await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
      method: 'POST',
      body: IDENTITY,
    })
    await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
      method: 'POST',
      body: BODY,
    })
    const directionChange = await api(
      server.baseUrl,
      `/api/assessment/sessions/${sessionId}/steps`,
      { method: 'POST', body: { step: 'identity', data: { gender: 'male', goal: 'gain_weight' } } },
    )
    // 关键回归：第 1 步不能因为已存目标体重而 400，否则用户永远到不了修复页面
    expect(directionChange.status).toBe(200)
    expect(directionChange.body.result?.['profile']).toMatchObject({ goal: 'gain_weight' })

    const conflict = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
      method: 'POST',
      body: { step: 'body', data: { ...BODY.data, targetWeightKg: 72 } },
    })
    expect(conflict.status).toBe(400)
    expect(conflict.body.details).toHaveProperty('targetWeightKg')
    const message = (conflict.body.details?.['targetWeightKg'] as string[])[0] ?? ''
    expect(message).toContain('请修改下方目标体重')
    expect(message).toContain('当前体重 80 kg、目标体重 72 kg')

    // 在能修改该字段的这一步改值即可继续，无死循环
    const fixed = await api(server.baseUrl, `/api/assessment/sessions/${sessionId}/steps`, {
      method: 'POST',
      body: { step: 'body', data: { ...BODY.data, targetWeightKg: 88 } },
    })
    expect(fixed.status).toBe(200)

    const flow = await api(server.baseUrl, '/api/assessment/flow')
    const bodyStep = (flow.body.result?.['steps'] as Array<Record<string, unknown>>).find(
      (step) => step['id'] === 'body',
    )
    const fields = bodyStep?.['fields'] as Array<Record<string, unknown>>
    expect(fields.some((field) => field['id'] === 'targetWeightKg')).toBe(true)
    expect((flow.body.result?.['consistency'] as unknown[]).length).toBe(3)
  })

  it('六步完整档案比三步核心档案证据更多、后验更窄、数据完整度更高', async () => {
    const coreId = await newSession()
    const fullId = await newSession()
    await completeAssessment(coreId)
    for (const step of FULL_STEPS) {
      const res = await api(server.baseUrl, `/api/assessment/sessions/${fullId}/steps`, {
        method: 'POST',
        body: step,
      })
      expect(res.status, JSON.stringify(step)).toBe(200)
    }
    expect(
      (
        await api(server.baseUrl, `/api/assessment/sessions/${fullId}/assessment`, {
          method: 'POST',
        })
      ).status,
    ).toBe(200)

    const rows = await getPool().query(
      `SELECT session_id, bayes_explain, input_snapshot FROM assessment_results
       WHERE session_id = ANY($1::text[])`,
      [[coreId, fullId]],
    )
    const core = rows.rows.find((row) => row['session_id'] === coreId)
    const full = rows.rows.find((row) => row['session_id'] === fullId)
    expect(core?.['bayes_explain']['evidence'].length).toBe(5)
    expect(full?.['bayes_explain']['evidence'].length).toBe(17)
    expect(full?.['bayes_explain']['posterior']['sdKgPerWeek']).toBeLessThan(
      core?.['bayes_explain']['posterior']['sdKgPerWeek'],
    )
    expect(full?.['bayes_explain']['dataCompleteness']['uncertaintyReduction']).toBeGreaterThan(
      core?.['bayes_explain']['dataCompleteness']['uncertaintyReduction'],
    )
    expect(core?.['bayes_explain']['dataCompleteness']['collectedFields']).toBe(7)
    expect(full?.['bayes_explain']['dataCompleteness']['collectedFields']).toBe(20)
    expect(full?.['bayes_explain']['dataCompleteness']['missingEnhancedSteps']).toEqual([])
    expect(Object.keys(full?.['input_snapshot'] ?? {}).length).toBe(21)

    const timeline = await api(server.baseUrl, `/api/assessment/sessions/${fullId}/timeline`)
    expect((timeline.body.result?.['events'] as unknown[]).length).toBe(6)
    expect(timeline.body.result?.['consistent']).toBe(true)
  })
})
