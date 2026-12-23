/**
 * @file 空白测评档案工厂
 * @author WorkBuddy
 */

import { AssessmentProfileSchema, type AssessmentProfile } from '../schemas/index.js'

/** 为尚未保存档案的会话构造全空档案快照。 */
export function createEmptyProfile(sessionId: string, now: number): AssessmentProfile {
  return AssessmentProfileSchema.parse({
    sessionId,
    gender: null,
    goal: null,
    age: null,
    heightCm: null,
    weightKg: null,
    targetWeightKg: null,
    activityFrequency: null,
    updatedAt: now,
  })
}
