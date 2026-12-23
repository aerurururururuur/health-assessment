/**
 * @file 测评档案仓储端口
 * @author WorkBuddy
 */

import type { AssessmentProfile } from '../schemas/index.js'

/** 分步档案持久化端口，保存时只覆盖本步字段。 */
export interface ProfileRepository {
  findBySessionId(sessionId: string): Promise<AssessmentProfile | null>
  save(profile: AssessmentProfile): Promise<AssessmentProfile>
}
