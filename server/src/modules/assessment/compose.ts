/**
 * @file 测评模块组合根
 * @author WorkBuddy
 *
 * 唯一允许同时引用四层的地方：把 PostgreSQL 实现装配到领域端口，
 * 再注入用例与控制器；业务层始终只认端口。
 */

import type { IdGenerator, TimeProvider } from '../shared/domain/ports/index.js'
import {
  ComputeResultUseCase,
  CreateSessionUseCase,
  GetProgressUseCase,
  GetResultUseCase,
  PayUseCase,
  SaveStepUseCase,
} from './application/index.js'
import { AssessmentConfigSchema } from './domain/schemas/index.js'
import { HealthEvaluator } from './domain/services/index.js'
import { StepValidator } from './domain/validators/index.js'
import {
  PgPaymentSettlement,
  PgProfileRepository,
  PgResultRepository,
  PgSessionRepository,
  PgSubscriptionRepository,
} from './infrastructure/index.js'
import {
  AssessmentController,
  createAssessmentRouter,
  createPayRouter,
} from './presentation/index.js'

/** 测评模块向应用组合根暴露的能力。 */
export interface AssessmentModule {
  assessmentRouter: ReturnType<typeof createAssessmentRouter>
  payRouter: ReturnType<typeof createPayRouter>
}

/** 组装测评模块的全部依赖、用例、控制器和路由。 */
export function createAssessmentModule(
  config: unknown,
  timeProvider: TimeProvider,
  idGenerator: IdGenerator,
): AssessmentModule {
  const evaluatedConfig = AssessmentConfigSchema.parse(config)
  const sessionRepository = new PgSessionRepository()
  const profileRepository = new PgProfileRepository()
  const resultRepository = new PgResultRepository()
  const subscriptionRepository = new PgSubscriptionRepository()
  const settlement = new PgPaymentSettlement()
  const validator = new StepValidator()
  const evaluator = new HealthEvaluator(evaluatedConfig)

  const controller = new AssessmentController({
    createSession: new CreateSessionUseCase({ sessionRepository, idGenerator, timeProvider }),
    saveStep: new SaveStepUseCase({
      sessionRepository,
      profileRepository,
      validator,
      timeProvider,
    }),
    getProgress: new GetProgressUseCase({ sessionRepository, profileRepository, timeProvider }),
    computeResult: new ComputeResultUseCase({
      sessionRepository,
      profileRepository,
      resultRepository,
      validator,
      evaluator,
      timeProvider,
    }),
    getResult: new GetResultUseCase({
      sessionRepository,
      resultRepository,
      subscriptionRepository,
      timeProvider,
      config: evaluatedConfig,
    }),
    pay: new PayUseCase({
      sessionRepository,
      settlement,
      timeProvider,
      config: evaluatedConfig,
    }),
  })

  return {
    assessmentRouter: createAssessmentRouter(controller),
    payRouter: createPayRouter(controller),
  }
}
