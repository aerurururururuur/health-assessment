/**
 * @file 测评核心数据形状（唯一真理源）
 *
 * 所有数值字段拒绝字符串强制转换，避免 `"180"`、`"0x10"`、`NaN` 等
 * 经隐式转换绕过业务边界；时间戳统一为 Unix 毫秒整数。
 */

import { z } from 'zod'
import { BayesExplainSchema } from './bayes.js'

/** 测评步骤标识；顺序与含义由 FLOW_DEFINITION 定义，此处只约束取值集合。 */
export const AssessmentStepSchema = z.enum([
  'identity',
  'body',
  'activity',
  'lifestyle',
  'nutrition',
  'goalEvent',
])
export type AssessmentStep = z.infer<typeof AssessmentStepSchema>

/** 测评会话状态机。 */
export const AssessmentStatusSchema = z.enum(['draft', 'in_progress', 'computed'])
export type AssessmentStatus = z.infer<typeof AssessmentStatusSchema>

/** 性别枚举。 */
export const GenderSchema = z.enum(['male', 'female'])
export type Gender = z.infer<typeof GenderSchema>

/** 健康目标枚举。 */
export const GoalSchema = z.enum(['lose_weight', 'gain_weight', 'maintain'])
export type Goal = z.infer<typeof GoalSchema>

/** 运动频率枚举。 */
export const ActivityFrequencySchema = z.enum([
  'sedentary',
  'light',
  'moderate',
  'active',
  'very_active',
])
export type ActivityFrequency = z.infer<typeof ActivityFrequencySchema>

/** 训练经验。 */
export const ExperienceSchema = z.enum(['none', 'beginner', 'intermediate', 'advanced'])
/** 体型自评。 */
export const BodyTypeSchema = z.enum(['lean', 'average', 'curvy', 'athletic'])
/** 工作作息（非运动性活动消耗）。 */
export const WorkScheduleSchema = z.enum(['seated', 'mixed', 'on_feet', 'shift'])
/** 精力水平。 */
export const EnergyLevelSchema = z.enum(['low', 'medium', 'high'])
/** 压力水平。 */
export const StressLevelSchema = z.enum(['low', 'medium', 'high'])
/** 饮食模式。 */
export const DietPatternSchema = z.enum([
  'balanced',
  'high_protein',
  'low_carb',
  'vegetarian',
  'irregular',
])
/** 近期重要事件。 */
export const UpcomingEventSchema = z.enum(['none', 'wedding', 'vacation', 'competition', 'other'])
/** 关注的身体部位（多选，不参与速率推断）。 */
export const TargetAreaSchema = z.enum(['belly', 'arms', 'legs', 'glutes', 'back'])

/** 订阅状态。 */
export const SubscriptionStatusSchema = z.enum(['inactive', 'active', 'expired', 'refunded'])
export type SubscriptionStatus = z.infer<typeof SubscriptionStatusSchema>

/** 测评会话表形状，`version` 用于乐观锁。 */
export const AssessmentSessionSchema = z.object({
  id: z.string(),
  status: AssessmentStatusSchema,
  currentStep: AssessmentStepSchema.nullable(),
  version: z.number().int().nonnegative(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
})
export type AssessmentSession = z.infer<typeof AssessmentSessionSchema>

/**
 * 分步增量档案形状；未填字段为 null。
 * 核心 7 个字段以显式列存储，扩展维度存于 extended_data JSONB；
 * 对外始终是这一个扁平快照，避免调用方感知存储差异。
 */
export const AssessmentProfileSchema = z.object({
  sessionId: z.string(),
  gender: GenderSchema.nullable(),
  goal: GoalSchema.nullable(),
  age: z.number().int().nullable(),
  heightCm: z.number().finite().nullable(),
  weightKg: z.number().finite().nullable(),
  targetWeightKg: z.number().finite().nullable(),
  activityFrequency: ActivityFrequencySchema.nullable(),
  experience: ExperienceSchema.nullable().default(null),
  bodyType: BodyTypeSchema.nullable().default(null),
  workSchedule: WorkScheduleSchema.nullable().default(null),
  dailySteps: z.number().int().nullable().default(null),
  sleepHours: z.number().finite().nullable().default(null),
  energyLevel: EnergyLevelSchema.nullable().default(null),
  stressLevel: StressLevelSchema.nullable().default(null),
  waterLiters: z.number().finite().nullable().default(null),
  mealsPerDay: z.number().int().nullable().default(null),
  dietPattern: DietPatternSchema.nullable().default(null),
  lateNightSnack: z.boolean().nullable().default(null),
  upcomingEvent: UpcomingEventSchema.nullable().default(null),
  eventDate: z.number().int().nullable().default(null),
  targetAreas: z.array(TargetAreaSchema).nullable().default(null),
  updatedAt: z.number().int(),
})
export type AssessmentProfile = z.infer<typeof AssessmentProfileSchema>

/** 扩展维度的字段名集合，仓储据此拆分/合并 extended_data。 */
export const EXTENDED_PROFILE_FIELDS = [
  'experience',
  'bodyType',
  'workSchedule',
  'dailySteps',
  'sleepHours',
  'energyLevel',
  'stressLevel',
  'waterLiters',
  'mealsPerDay',
  'dietPattern',
  'lateNightSnack',
  'upcomingEvent',
  'eventDate',
  'targetAreas',
] as const satisfies readonly (keyof AssessmentProfile)[]
export type ExtendedProfileField = (typeof EXTENDED_PROFILE_FIELDS)[number]

/** 预测曲线单点：主曲线为后验保守速率，另带后验均值与置信带。 */
export const ProjectionPointSchema = z.object({
  week: z.number().int().positive(),
  weightKg: z.number().finite(),
  expectedKg: z.number().finite(),
  lowerKg: z.number().finite(),
  upperKg: z.number().finite(),
})
export type ProjectionPoint = z.infer<typeof ProjectionPointSchema>

/** 参与计算的输入快照，按固定键顺序序列化后生成指纹。 */
export const InputSnapshotSchema = z.record(
  z.string(),
  z.union([z.number(), z.string(), z.boolean(), z.null(), z.array(z.string())]),
)
export type InputSnapshot = z.infer<typeof InputSnapshotSchema>

/** 完整评估结果形状（含受保护字段），可复现：版本 + 输入快照 + 指纹 + 解释链。 */
export const AssessmentResultSchema = z.object({
  sessionId: z.string(),
  bmi: z.number().finite(),
  bmiCategory: z.enum(['underweight', 'normal', 'overweight', 'obese']),
  dailyCalories: z.number().int().positive(),
  weeklyRateKg: z.number().finite(),
  targetDate: z.number().int(),
  projection: z.array(ProjectionPointSchema),
  computedAt: z.number().int(),
  algorithmVersion: z.string(),
  inputSnapshot: InputSnapshotSchema,
  inputHash: z.string(),
  explain: BayesExplainSchema,
})
export type AssessmentResult = z.infer<typeof AssessmentResultSchema>

/** 订阅信息表形状。 */
export const SubscriptionSchema = z.object({
  sessionId: z.string(),
  status: SubscriptionStatusSchema,
  startedAt: z.number().int().nullable(),
  expiresAt: z.number().int().nullable(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
})
export type Subscription = z.infer<typeof SubscriptionSchema>

/** 支付事件流水表形状，以 `eventId` 保证回调幂等。 */
export const PaymentEventSchema = z.object({
  eventId: z.string(),
  sessionId: z.string(),
  amountCents: z.number().int().nonnegative(),
  currency: z.string(),
  status: z.enum(['succeeded', 'failed']),
  createdAt: z.number().int(),
})
export type PaymentEvent = z.infer<typeof PaymentEventSchema>
