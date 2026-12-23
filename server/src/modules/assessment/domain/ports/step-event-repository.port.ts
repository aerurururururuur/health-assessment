/**
 * @file 步骤事件仓储端口
 * @author WorkBuddy
 */

import type { StepEvent } from '../schemas/index.js'

/** append-only 事件流，只追加与查询，不提供更新或删除。 */
export interface StepEventRepository {
  append(event: StepEvent): Promise<void>
  findBySessionId(sessionId: string): Promise<StepEvent[]>
}
