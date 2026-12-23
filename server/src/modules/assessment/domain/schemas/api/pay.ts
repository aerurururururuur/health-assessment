/**
 * @file 模拟支付回调 API 形状
 * @author WorkBuddy
 */

import { z } from 'zod'
import { SubscriptionSchema } from '../assessment.js'

/** 支付回调请求；eventId 作为幂等键。 */
export const PayRequestSchema = z
  .object({
    eventId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, 'eventId 格式不合法'),
    sessionId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, 'sessionId 格式不合法'),
    amountCents: z.number().int().nonnegative(),
    currency: z.literal('CNY'),
    status: z.literal('succeeded'),
  })
  .strict()
export type PayRequest = z.infer<typeof PayRequestSchema>

/** 支付回调响应形状。 */
export const PayResponseSchema = z.object({
  sessionId: z.string(),
  subscription: SubscriptionSchema,
  replayed: z.boolean(),
})
export type PayResponse = z.infer<typeof PayResponseSchema>
