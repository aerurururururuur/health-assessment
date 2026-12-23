/**
 * @file 测评步骤业务规则校验器
 * @author WorkBuddy
 *
 * Schema 只描述形状；本校验器承担数值边界、跨字段一致性与乱序提交时的完整性规则。
 */

import { z } from 'zod'
import { InvalidStepError } from '../errors/index.js'
import {
  ActivityFrequencySchema,
  GenderSchema,
  GoalSchema,
  type AssessmentProfile,
  type AssessmentStep,
} from '../schemas/index.js'

/** identity 步骤字段形状。 */
export const IdentityFieldsSchema = z.object({ gender: GenderSchema, goal: GoalSchema }).strict()
/** body 步骤字段形状；严格数字类型拒绝字符串注入。 */
export const BodyFieldsSchema = z
  .object({
    age: z.number().int().min(14).max(100),
    heightCm: z.number().finite().min(100).max(250),
    weightKg: z.number().finite().min(25).max(300),
    targetWeightKg: z.number().finite().min(25).max(300),
  })
  .strict()
/** activity 步骤字段形状。 */
export const ActivityFieldsSchema = z
  .object({ activityFrequency: ActivityFrequencySchema })
  .strict()

export type IdentityFields = z.infer<typeof IdentityFieldsSchema>
export type BodyFields = z.infer<typeof BodyFieldsSchema>
export type ActivityFields = z.infer<typeof ActivityFieldsSchema>
export type StepFields = IdentityFields | BodyFields | ActivityFields

/** 将 Zod 问题列表转为按字段分组的错误详情。 */
function groupIssues(issues: z.ZodError['issues']): Record<string, string[]> {
  const details: Record<string, string[]> = {}
  for (const issue of issues) {
    const key = issue.path.join('.') || '_'
    const existing = details[key] ?? []
    existing.push(issue.message)
    details[key] = existing
  }
  return details
}

/** 校验分步输入与计算前的完整档案。 */
export class StepValidator {
  /** 按步骤校验输入形状与单步边界。 */
  validateStep(step: AssessmentStep, data: Record<string, unknown>): StepFields {
    if (step === 'body') {
      const body = this.#parseFields(BodyFieldsSchema, data)
      this.#validateBodyValues(body)
      return body
    }
    if (step === 'identity') {
      return this.#parseFields(IdentityFieldsSchema, data)
    }
    return this.#parseFields(ActivityFieldsSchema, data)
  }

  /** 触发评估前校验所有必填字段与跨字段业务规则。 */
  validateCompleteProfile(profile: AssessmentProfile): void {
    const missing: Record<string, string[]> = {}
    const required = [
      'gender',
      'goal',
      'age',
      'heightCm',
      'weightKg',
      'targetWeightKg',
      'activityFrequency',
    ] as const
    for (const field of required) {
      if (profile[field] === null) {
        missing[field] = ['必填']
      }
    }
    if (Object.keys(missing).length > 0) {
      throw new InvalidStepError(missing, '测评信息不完整')
    }
    const body: BodyFields = {
      age: profile.age ?? 0,
      heightCm: profile.heightCm ?? 0,
      weightKg: profile.weightKg ?? 0,
      targetWeightKg: profile.targetWeightKg ?? 0,
    }
    this.#validateBodyValues(body)
    this.#validateGoalConsistency(profile.goal ?? 'maintain', body.weightKg, body.targetWeightKg)
  }

  #parseFields<T extends z.ZodType>(schema: T, data: Record<string, unknown>): z.infer<T> {
    const parsed = schema.safeParse(data)
    if (!parsed.success) {
      throw new InvalidStepError(groupIssues(parsed.error.issues))
    }
    return parsed.data
  }

  #validateBodyValues(body: BodyFields): void {
    const bmi = body.weightKg / (body.heightCm / 100) ** 2
    if (bmi < 10 || bmi > 70) {
      throw new InvalidStepError({ heightCm: ['身高体重组合超出合理 BMI 范围'] })
    }
  }

  #validateGoalConsistency(
    goal: z.infer<typeof GoalSchema>,
    weightKg: number,
    targetWeightKg: number,
  ): void {
    const delta = targetWeightKg - weightKg
    if (Math.abs(delta) > weightKg * 0.5) {
      throw new InvalidStepError({ targetWeightKg: ['目标体重与当前体重差距过大'] })
    }
    const valid =
      goal === 'lose_weight' ? delta < 0 : goal === 'gain_weight' ? delta > 0 : Math.abs(delta) <= 2
    if (!valid) {
      throw new InvalidStepError({ targetWeightKg: ['目标体重与所选健康目标不一致'] })
    }
  }
}
