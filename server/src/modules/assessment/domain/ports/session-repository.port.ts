/**
 * @file 测评会话仓储端口
 */

import type { AssessmentSession } from '../schemas/index.js'

/** 测评会话持久化端口，`save` 通过 expectedVersion 实施乐观锁。 */
export interface SessionRepository {
  findById(id: string): Promise<AssessmentSession | null>
  save(session: AssessmentSession, expectedVersion: number | null): Promise<AssessmentSession>
}
