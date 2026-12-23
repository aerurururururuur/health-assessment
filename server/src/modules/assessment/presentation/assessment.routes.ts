/**
 * @file 测评模块路由与 OpenAPI 定义
 * @author WorkBuddy
 */

import { Router } from 'express'
import type { AssessmentController } from './assessment.controller.js'

/** 创建测评主路由（挂载于 /api/assessment）。 */
export function createAssessmentRouter(controller: AssessmentController): Router {
  const router = Router()

  /**
   * @openapi
   * /api/assessment/sessions:
   *   post:
   *     tags: [Assessment]
   *     summary: 创建会话，由服务端生成随机 sessionId
   *     responses:
   *       201:
   *         description: 草稿会话已创建
   */
  router.post('/sessions', (req, res, next) => controller.createSession(req, res, next))

  /**
   * @openapi
   * /api/assessment/sessions/{sessionId}/steps:
   *   post:
   *     tags: [Assessment]
   *     summary: 分步保存测评进度
   *     parameters:
   *       - in: path
   *         name: sessionId
   *         required: true
   *         schema: { type: string }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [step, data]
   *             properties:
   *               step: { type: string, enum: [identity, body, activity] }
   *               data: { type: object, additionalProperties: true }
   *               expectedVersion: { type: integer, minimum: 0 }
   *     responses:
   *       200:
   *         description: 保存成功，返回合并后的会话与档案
   *       400:
   *         description: 字段或业务规则校验失败
   *       409:
   *         description: 版本冲突或状态不允许
   */
  router.post('/sessions/:sessionId/steps', (req, res, next) => controller.saveStep(req, res, next))

  /**
   * @openapi
   * /api/assessment/sessions/{sessionId}/progress:
   *   get:
   *     tags: [Assessment]
   *     summary: 恢复测评进度
   *     responses:
   *       200:
   *         description: 已填数据与未完成步骤
   *       404:
   *         description: 会话不存在
   */
  router.get('/sessions/:sessionId/progress', (req, res, next) =>
    controller.getProgress(req, res, next),
  )

  /**
   * @openapi
   * /api/assessment/sessions/{sessionId}/assessment:
   *   post:
   *     tags: [Assessment]
   *     summary: 触发服务端健康评估
   *     responses:
   *       200:
   *         description: 完整评估结果已落库
   *       400:
   *         description: 档案不完整或跨字段规则不通过
   */
  router.post('/sessions/:sessionId/assessment', (req, res, next) =>
    controller.computeResult(req, res, next),
  )

  /**
   * @openapi
   * /api/assessment/sessions/{sessionId}/result:
   *   get:
   *     tags: [Assessment]
   *     summary: 结果页差异化返回
   *     responses:
   *       200:
   *         description: 非会员返回 teaser 白名单，会员返回完整结果
   *       409:
   *         description: 尚未完成评估
   */
  router.get('/sessions/:sessionId/result', (req, res, next) =>
    controller.getResult(req, res, next),
  )

  /**
   * @openapi
   * /api/assessment/sessions/{sessionId}/timeline:
   *   get:
   *     tags: [Assessment]
   *     summary: 步骤事件时间线与重放一致性证明
   *     responses:
   *       200:
   *         description: 事件流、重放档案与 consistent 结论
   */
  router.get('/sessions/:sessionId/timeline', (req, res, next) =>
    controller.getTimeline(req, res, next),
  )

  /**
   * @openapi
   * /api/assessment/sessions/{sessionId}/access:
   *   get:
   *     tags: [Assessment]
   *     summary: 字段级脱敏策略自证（不含结果数据）
   *     responses:
   *       200:
   *         description: 白名单字段与被锁字段清单
   */
  router.get('/sessions/:sessionId/access', (req, res, next) =>
    controller.getAccessPolicy(req, res, next),
  )

  /**
   * @openapi
   * /api/assessment/flow:
   *   get:
   *     tags: [Assessment]
   *     summary: 服务端下发的测评流程定义与条件规则
   *     responses:
   *       200:
   *         description: 步骤、字段与条件规则
   */
  router.get('/flow', (req, res, next) => controller.getFlow(req, res, next))

  return router
}

/** 创建模拟支付回调路由（挂载于 /pay）。 */
export function createPayRouter(controller: AssessmentController): Router {
  const router = Router()

  /**
   * @openapi
   * /pay:
   *   post:
   *     tags: [Payment]
   *     summary: 模拟支付回调，激活订阅
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [eventId, sessionId, amountCents, currency, status]
   *             properties:
   *               eventId: { type: string }
   *               sessionId: { type: string }
   *               amountCents: { type: integer, minimum: 0 }
   *               currency: { type: string, enum: [CNY] }
   *               status: { type: string, enum: [succeeded] }
   *     responses:
   *       200:
   *         description: 订阅已激活；相同 eventId 重放不重复授权
   *       402:
   *         description: 金额、币种或状态校验失败
   */
  router.post('/', (req, res, next) => controller.pay(req, res, next))

  return router
}
