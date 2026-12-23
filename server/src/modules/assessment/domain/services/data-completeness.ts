/**
 * @file 数据完整度量化（纯领域服务）
 *
 * 回答「为什么采集更多维度能算得更准」：把每步填写情况、证据条数与
 * 后验不确定度下降幅度一起写进结果，而不是只给一个看起来更精细的数字。
 */

import {
  DataCompletenessSchema,
  type AssessmentProfile,
  type DataCompleteness,
} from '../schemas/index.js'
import { FLOW_DEFINITION } from './flow-definition.js'

/** 统计已填字段、已完成步骤与缺失的增强步骤。 */
export function computeCompleteness(
  profile: AssessmentProfile,
  evidenceCount: number,
  uncertaintyReduction: number,
): DataCompleteness {
  const record: Record<string, unknown> = { ...profile }
  const filled = (id: string): boolean => record[id] !== null && record[id] !== undefined
  const allFields = FLOW_DEFINITION.steps.flatMap((step) => step.fields)
  const collectedFields = allFields.filter((field) => filled(field.id)).length
  const answeredSteps = FLOW_DEFINITION.steps.filter((step) =>
    step.fields.some((field) => filled(field.id)),
  ).length
  const missingEnhancedSteps = FLOW_DEFINITION.steps
    .filter((step) => step.tier === 'enhanced' && !step.fields.some((field) => filled(field.id)))
    .map((step) => step.id)
  const maxEvidenceCount = FLOW_DEFINITION.inference.maxEvidenceCount
  const note =
    `已采集 ${collectedFields}/${allFields.length} 个字段、完成 ${answeredSteps}/${FLOW_DEFINITION.steps.length} 步，` +
    `形成 ${evidenceCount}/${maxEvidenceCount} 条似然观测；后验标准差较先验下降 ` +
    `${(uncertaintyReduction * 100).toFixed(1)}%。补充维度可继续收窄置信带。`
  return DataCompletenessSchema.parse({
    answeredSteps,
    totalSteps: FLOW_DEFINITION.steps.length,
    collectedFields,
    totalFields: allFields.length,
    evidenceCount,
    maxEvidenceCount,
    uncertaintyReduction,
    missingEnhancedSteps,
    note,
  })
}
