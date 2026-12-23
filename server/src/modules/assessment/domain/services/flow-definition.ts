/**
 * @file 测评流程定义（领域常量）
 * @author WorkBuddy
 *
 * 参考竞品把 funnel 做成配置的做法，把步骤、字段与条件规则收敛为服务端 SSOT，
 * 前端按定义渲染，新增步骤不必改接口。条件是声明式的，便于后续扩展为服务端分支引擎。
 */

import { FlowDefinitionSchema, type FlowDefinition } from '../schemas/index.js'

/** 当前流程版本与步骤定义。 */
export const FLOW_DEFINITION: FlowDefinition = FlowDefinitionSchema.parse({
  version: 'flow-v2',
  algorithmVersion: 'bayes-v1',
  steps: [
    { id: 'identity', order: 1, title: '性别与主要目标', fields: ['gender', 'goal'] },
    {
      id: 'body',
      order: 2,
      title: '身体数据',
      fields: ['age', 'heightCm', 'weightKg', 'targetWeightKg'],
    },
    { id: 'activity', order: 3, title: '运动频率', fields: ['activityFrequency'] },
  ],
  conditions: [
    { when: 'goal = maintain', then: '速率与置信带收敛为 0，仅给维持型计划' },
    { when: '|targetWeightKg - weightKg| / weightKg > 0.5', then: '拒绝：目标差过大' },
    { when: 'goal 与目标体重方向不一致', then: '拒绝：目标语义冲突' },
    { when: 'bmiCategory in (overweight, obese)', then: '速率先验证据上移，仍受安全限幅约束' },
    { when: 'weeklyRateKg 触及上限或 52 周上限', then: '记录 clamped 决策并封顶预测周数' },
  ],
})
