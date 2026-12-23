/**
 * @file 测评步骤业务规则校验器
 *
 * 单步形状由 FLOW_DEFINITION 的字段定义生成 Zod 规则（配置即契约），
 * 本校验器只补上跨字段一致性、BMI 边界与目标语义等业务规则。
 */

import { z } from 'zod'
import { InvalidStepError } from '../errors/index.js'
import {
  type AssessmentProfile,
  type AssessmentStep,
  type ConsistencyRule,
  type FieldDefinition,
} from '../schemas/index.js'
import { FLOW_DEFINITION } from '../services/index.js'

/** 校验后的单步增量字段。 */
export type StepFields = Record<string, unknown>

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

/** 由字段定义生成单字段 Zod 规则：展示、校验与推断共用一份元数据。 */
function buildFieldSchema(field: FieldDefinition): z.ZodTypeAny {
  const values = (): [string, ...string[]] => {
    const options = field.options ?? []
    return options.map((option) => option.value) as [string, ...string[]]
  }
  let schema: z.ZodTypeAny
  switch (field.kind) {
    case 'enum':
      schema = z.enum(values())
      break
    case 'number': {
      let number = z.number().finite()
      if (field.min !== undefined) {
        number = number.min(field.min)
      }
      if (field.max !== undefined) {
        number = number.max(field.max)
      }
      schema = field.integer === true ? number.int() : number
      break
    }
    case 'boolean':
      schema = z.boolean()
      break
    case 'multi':
      schema = z.array(z.enum(values())).max(5)
      break
    case 'date':
      schema = z.number().int().positive()
      break
  }
  return field.required ? schema : schema.optional()
}

/** 按一致性规则判断目标方向与目标体重是否相容。 */
function matchesDirection(rule: ConsistencyRule | undefined, delta: number): boolean {
  if (rule === undefined) {
    return true
  }
  return rule.direction === 'below'
    ? delta <= -rule.minGapKg
    : rule.direction === 'above'
      ? delta >= rule.minGapKg
      : Math.abs(delta) <= rule.toleranceKg
}

/** 按步骤定义生成严格形状（拒绝未知字段注入）。 */
function buildStepSchema(step: AssessmentStep): z.ZodObject<Record<string, z.ZodTypeAny>> {
  const definition = FLOW_DEFINITION.steps.find((item) => item.id === step)
  if (definition === undefined) {
    throw new InvalidStepError({ step: ['未知测评步骤'] })
  }
  const shape: Record<string, z.ZodTypeAny> = {}
  for (const field of definition.fields) {
    shape[field.id] = buildFieldSchema(field)
  }
  return z.object(shape).strict()
}

/** 校验分步输入与计算前的完整档案。 */
export class StepValidator {
  /** 按步骤校验输入形状与单步边界。 */
  validateStep(step: AssessmentStep, data: Record<string, unknown>): StepFields {
    const parsed = buildStepSchema(step).safeParse(data)
    if (!parsed.success) {
      throw new InvalidStepError(groupIssues(parsed.error.issues))
    }
    // 单步内的极端 BMI 组合当场拒绝，不必等到评估阶段
    const heightCm = parsed.data['heightCm']
    const weightKg = parsed.data['weightKg']
    if (typeof heightCm === 'number' && typeof weightKg === 'number') {
      this.#assertBmi(heightCm, weightKg)
    }
    return parsed.data
  }

  /** 触发评估前校验核心必填字段与跨字段业务规则。 */
  validateCompleteProfile(profile: AssessmentProfile): void {
    const missing: Record<string, string[]> = {}
    const required = FLOW_DEFINITION.steps
      .filter((step) => step.tier === 'core')
      .flatMap((step) => step.fields.filter((field) => field.required).map((field) => field.id))
    for (const field of required) {
      if (profile[field as keyof AssessmentProfile] === null) {
        missing[field] = ['必填']
      }
    }
    if (Object.keys(missing).length > 0) {
      throw new InvalidStepError(missing, '测评信息不完整')
    }
    this.validateCrossFields(profile)
  }

  /**
   * 校验已填字段之间的业务一致性。
   * 任一步保存后都会调用，因此「目标方向与体重数值冲突」在提交当场就被拒绝，
   * 不会拖到 POST /assessment 才报错（那时前端已进入生成报告态）。
   * 未填字段一律跳过，兼容乱序提交。
   *
   * `step` 为本次提交的步骤。方向冲突只在能修改目标体重的「身体数据」步拒绝：
   * 在「基本信息」步改目标方向时必须允许保存并前进，否则用户到不了修复页面，
   * 形成「让你去第 2 步修、却不让你离开第 1 步」的死循环。
   * 计算前由 validateCompleteProfile（不带 step）做全量兜底，保证矛盾数据不会进入评估。
   */
  validateCrossFields(profile: AssessmentProfile, step?: AssessmentStep): void {
    if (
      profile.age === null ||
      profile.heightCm === null ||
      profile.weightKg === null ||
      profile.targetWeightKg === null
    ) {
      return
    }
    this.#assertBmi(profile.heightCm, profile.weightKg)
    if (step !== undefined && step !== 'body') {
      return
    }
    if (profile.goal === null) {
      return
    }
    const delta = profile.targetWeightKg - profile.weightKg
    if (Math.abs(delta) > profile.weightKg * 0.5) {
      throw new InvalidStepError({
        targetWeightKg: [
          `目标体重与当前体重差距过大：相差 ${Math.abs(delta).toFixed(1)} kg，上限 ${(profile.weightKg * 0.5).toFixed(1)} kg`,
        ],
      })
    }
    const rule = FLOW_DEFINITION.consistency.find(
      (item: ConsistencyRule) => item.goal === profile.goal,
    )
    if (matchesDirection(rule, delta)) {
      return
    }
    // 用户此刻就在「身体数据」步，直接告诉他在当前页改哪个值
    const where = step === undefined ? '' : '请修改下方目标体重，或返回第 1 步调整目标方向。'
    throw new InvalidStepError({
      targetWeightKg: [
        `${where}目标体重与所选健康目标不一致：目标方向「${rule?.label ?? profile.goal}」，当前体重 ${profile.weightKg} kg、目标体重 ${profile.targetWeightKg} kg。${rule?.hint ?? '请让两者方向一致'}`,
      ],
    })
  }

  #assertBmi(heightCm: number, weightKg: number): void {
    const bmi = weightKg / (heightCm / 100) ** 2
    if (bmi < 10 || bmi > 70) {
      throw new InvalidStepError({ heightCm: ['身高体重组合超出合理 BMI 范围'] })
    }
  }
}
