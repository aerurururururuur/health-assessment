/**
 * @file 测评模块 HTTP 控制器
 * @author WorkBuddy
 *
 * 只做参数解析、幂等包覆、用例转交与统一响应输出，不承载任何业务规则。
 */

import type { NextFunction, Request, Response } from 'express'
import { ok } from '../../shared/presentation/index.js'
import type {
  ComputeResultUseCase,
  CreateSessionUseCase,
  GetAccessPolicyUseCase,
  GetFlowUseCase,
  GetProgressUseCase,
  GetResultUseCase,
  GetTimelineUseCase,
  PayUseCase,
  SaveStepUseCase,
} from '../application/index.js'
import { SessionIdParamsSchema } from '../domain/schemas/index.js'
import { withIdempotency, type IdempotencyContext } from './idempotency.js'

/** 控制器依赖集合。 */
export interface AssessmentControllerDeps {
  createSession: CreateSessionUseCase
  saveStep: SaveStepUseCase
  getProgress: GetProgressUseCase
  computeResult: ComputeResultUseCase
  getResult: GetResultUseCase
  getTimeline: GetTimelineUseCase
  getAccessPolicy: GetAccessPolicyUseCase
  getFlow: GetFlowUseCase
  pay: PayUseCase
  idempotency: IdempotencyContext
}

/** 将测评 HTTP 请求转交给应用用例。 */
export class AssessmentController {
  readonly #deps: AssessmentControllerDeps

  constructor(deps: AssessmentControllerDeps) {
    this.#deps = deps
  }

  /** 创建由服务端生成身份的新会话。 */
  async createSession(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      res.status(201).json(ok(await this.#deps.createSession.execute()))
    } catch (error) {
      next(error)
    }
  }

  /** 保存一步进度（支持 Idempotency-Key 请求级重放）。 */
  async saveStep(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { sessionId } = SessionIdParamsSchema.parse(req.params)
      const out = await withIdempotency(
        this.#deps.idempotency,
        req.get('Idempotency-Key'),
        `POST /api/assessment/sessions/${sessionId}/steps`,
        req.body,
        async () => ({
          statusCode: 200,
          result: await this.#deps.saveStep.execute(sessionId, req.body),
        }),
      )
      res.status(out.statusCode).json(out.body)
    } catch (error) {
      next(error)
    }
  }

  /** 恢复已有进度。 */
  async getProgress(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { sessionId } = SessionIdParamsSchema.parse(req.params)
      res.json(ok(await this.#deps.getProgress.execute(sessionId)))
    } catch (error) {
      next(error)
    }
  }

  /** 触发服务端健康评估。 */
  async computeResult(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { sessionId } = SessionIdParamsSchema.parse(req.params)
      res.json(ok(await this.#deps.computeResult.execute(sessionId)))
    } catch (error) {
      next(error)
    }
  }

  /** 按订阅状态返回结果页数据。 */
  async getResult(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { sessionId } = SessionIdParamsSchema.parse(req.params)
      res.json(ok(await this.#deps.getResult.execute(sessionId)))
    } catch (error) {
      next(error)
    }
  }

  /** 返回步骤事件时间线与重放一致性结论。 */
  async getTimeline(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { sessionId } = SessionIdParamsSchema.parse(req.params)
      res.json(ok(await this.#deps.getTimeline.execute(sessionId)))
    } catch (error) {
      next(error)
    }
  }

  /** 返回字段级访问策略，不含任何结果数据。 */
  async getAccessPolicy(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { sessionId } = SessionIdParamsSchema.parse(req.params)
      res.json(ok(await this.#deps.getAccessPolicy.execute(sessionId)))
    } catch (error) {
      next(error)
    }
  }

  /** 返回服务端流程定义。 */
  async getFlow(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      res.json(ok(this.#deps.getFlow.execute()))
    } catch (error) {
      next(error)
    }
  }

  /** 处理模拟支付回调（支持 Idempotency-Key 请求级重放）。 */
  async pay(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const out = await withIdempotency(
        this.#deps.idempotency,
        req.get('Idempotency-Key'),
        'POST /pay',
        req.body,
        async () => ({ statusCode: 200, result: await this.#deps.pay.execute(req.body) }),
      )
      res.status(out.statusCode).json(out.body)
    } catch (error) {
      next(error)
    }
  }
}
