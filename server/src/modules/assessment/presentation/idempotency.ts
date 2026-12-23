/**
 * @file 写接口统一幂等（presentation 层 HTTP 语义）
 * @author WorkBuddy
 *
 * Idempotency-Key + 请求体指纹：命中则返回首次响应，换请求体复用同一 key 显式冲突，
 * 与 /pay 的业务级 eventId 幂等互补（一个管请求重放，一个管订单结算）。
 */

import { z } from 'zod'
import type { TimeProvider } from '../../shared/domain/ports/index.js'
import { ok } from '../../shared/presentation/index.js'
import { IdempotencyConflictError } from '../domain/errors/index.js'
import type { IdempotencyRepository } from '../domain/ports/index.js'
import { IdempotencyRecordSchema } from '../domain/schemas/index.js'

/** 幂等上下文：仓储、时钟与指纹函数均由组合根注入。 */
export interface IdempotencyContext {
  repository: IdempotencyRepository
  timeProvider: TimeProvider
  fingerprint: (value: string) => string
}

/** 一次用例执行的结果。 */
export interface IdempotencyRunResult {
  statusCode: number
  result: unknown
}

/** 幂等键形状，拒绝空白与超长输入。 */
const KeySchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, 'Idempotency-Key 格式不合法')

/** 包覆一次写操作：无 key 时直接执行；有 key 时先查后写。 */
export async function withIdempotency(
  ctx: IdempotencyContext,
  key: string | undefined,
  endpoint: string,
  body: unknown,
  run: () => Promise<IdempotencyRunResult>,
): Promise<{ statusCode: number; body: unknown }> {
  if (key === undefined) {
    const out = await run()
    return { statusCode: out.statusCode, body: ok(out.result) }
  }
  const parsedKey = KeySchema.parse(key)
  const fingerprint = ctx.fingerprint(JSON.stringify({ endpoint, body }))
  const existing = await ctx.repository.findByKey(parsedKey)
  if (existing !== null) {
    if (existing.endpoint !== endpoint || existing.requestFingerprint !== fingerprint) {
      throw new IdempotencyConflictError()
    }
    return { statusCode: existing.statusCode, body: existing.response }
  }
  const out = await run()
  const payload = ok(out.result)
  const saved = await ctx.repository.save(
    IdempotencyRecordSchema.parse({
      key: parsedKey,
      endpoint,
      requestFingerprint: fingerprint,
      statusCode: out.statusCode,
      response: payload,
      createdAt: ctx.timeProvider.now(),
    }),
  )
  if (saved === null) {
    const raced = await ctx.repository.findByKey(parsedKey)
    if (raced !== null) {
      if (raced.endpoint !== endpoint || raced.requestFingerprint !== fingerprint) {
        throw new IdempotencyConflictError()
      }
      return { statusCode: raced.statusCode, body: raced.response }
    }
  }
  return { statusCode: out.statusCode, body: payload }
}
