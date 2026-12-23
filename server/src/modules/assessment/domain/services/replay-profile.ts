/**
 * @file 事件流重放（纯领域服务）
 * @author WorkBuddy
 *
 * 把 append-only 步骤事件按 version 顺序重放，重建档案快照；
 * 与当前档案比对即可证明「最终状态确实由可追溯的事件流产生」。
 */

import {
  AssessmentProfileSchema,
  type AssessmentProfile,
  type StepEvent,
} from '../schemas/index.js'
import { createEmptyProfile } from './profile-factory.js'

/** 从事件流重建档案；无事件时返回空档案。 */
export function replayProfile(
  sessionId: string,
  events: StepEvent[],
  now: number,
): AssessmentProfile {
  const state: Record<string, unknown> = { ...createEmptyProfile(sessionId, now) }
  const ordered = [...events].sort(
    (a, b) =>
      a.version - b.version || a.receivedAt - b.receivedAt || a.eventId.localeCompare(b.eventId),
  )
  for (const event of ordered) {
    for (const [field, value] of Object.entries(event.payload)) {
      state[field] = value
    }
    state['updatedAt'] = event.receivedAt
  }
  return AssessmentProfileSchema.parse(state)
}
