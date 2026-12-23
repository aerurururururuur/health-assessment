/**
 * @file 测评模块 HTTP 控制器
 * @author WorkBuddy
 *
 * 只做参数解析、用例转交与统一响应输出，不承载任何业务规则。
 */

import type { NextFunction, Request, Response } from 'express'
import { ok } from '../../shared/presentation/index.js'
import type {
  ComputeResultUseCase,
  CreateSessionUseCase,
  GetProgressUseCase,
  GetResultUseCase,
  PayUseCase,
  SaveStepUseCase,
} from '../application/index.js'
import { SessionIdParamsSchema } from '../domain/schemas/index.js'

/** 控制器依赖集合。 */
export interface AssessmentControllerDeps {
  createSession: CreateSessionUseCase
  saveStep: SaveStepUseCase
  getProgress: GetProgressUseCase
  computeResult: ComputeResultUseCase
  getResult: GetResultUseCase
  pay: PayUseCase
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

  /** 保存一步进度。 */
  async saveStep(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { sessionId } = SessionIdParamsSchema.parse(req.params)
      res.json(ok(await this.#deps.saveStep.execute(sessionId, req.body)))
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

  /** 处理模拟支付回调。 */
  async pay(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      res.json(ok(await this.#deps.pay.execute(req.body)))
    } catch (error) {
      next(error)
    }
  }
}
