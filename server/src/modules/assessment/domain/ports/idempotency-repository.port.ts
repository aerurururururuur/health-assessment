/**
 * @file 幂等记录仓储端口
 * @author WorkBuddy
 */

import type { IdempotencyRecord } from '../schemas/index.js'

/** 写接口的请求级幂等存储；命中时直接回放缓存响应。 */
export interface IdempotencyRepository {
  findByKey(key: string): Promise<IdempotencyRecord | null>
  save(record: IdempotencyRecord): Promise<IdempotencyRecord | null>
}
