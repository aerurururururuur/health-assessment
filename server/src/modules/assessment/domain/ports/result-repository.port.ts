/**
 * @file 评估结果仓储端口
 * @author WorkBuddy
 */

import type { AssessmentResult } from '../schemas/index.js'

/** 完整评估结果持久化端口，结果只计算并落库一次。 */
export interface ResultRepository {
  findBySessionId(sessionId: string): Promise<AssessmentResult | null>
  save(result: AssessmentResult): Promise<AssessmentResult>
}
