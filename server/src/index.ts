/**
 * @file 应用组合根与 HTTP 入口
 * @author WorkBuddy
 */

import 'dotenv/config'
import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import cors from 'cors'
import express from 'express'
import swaggerJsdoc from 'swagger-jsdoc'
import swaggerUi from 'swagger-ui-express'
import { createAssessmentModule } from './modules/assessment/compose.js'
import { errorMiddleware, ok } from './modules/shared/index.js'

/** 评估与订阅参数集中注入，不散落在用例中。 */
export const APP_CONFIG = {
  subscriptionDays: 30,
  priceCents: 9900,
  currency: 'CNY',
  minWeeklyRateKg: 0.25,
  maxWeeklyRateKg: 1,
  upsellMessage: '解锁完整目标预测曲线与每周计划',
}

/** SHA-256 输入指纹；领域层只认函数类型，具体哈希实现由组合根注入。 */
export const INPUT_FINGERPRINT = (value: string): string =>
  createHash('sha256').update(value).digest('hex')

const WEB_ROOT = path.resolve(import.meta.dirname, '../../web')

/** 组装 Express 应用，供启动与集成测试共用。 */
export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  const clock = { now: () => Date.now() }
  const idGenerator = { generate: randomUUID }
  const assessment = createAssessmentModule(APP_CONFIG, clock, idGenerator, INPUT_FINGERPRINT)

  app.use(cors())
  app.use(express.json({ limit: '16kb' }))
  app.get('/health', (_req, res) => {
    res.json(ok({ status: 'ok' }))
  })
  app.use('/api/assessment', assessment.assessmentRouter)
  app.use('/pay', assessment.payRouter)

  // dev 走 src/*.routes.ts，生产走 dist/*.routes.js；glob 只接受 POSIX 分隔符
  const presentationDir = path
    .join(import.meta.dirname, 'modules/assessment/presentation')
    .replaceAll(path.sep, '/')
  const openapi = swaggerJsdoc({
    definition: {
      openapi: '3.0.3',
      info: { title: '健康测评后端 API', version: '1.0.0' },
    },
    apis: [`${presentationDir}/*.routes.ts`, `${presentationDir}/*.routes.js`],
  })
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi))

  app.use(express.static(WEB_ROOT, { index: 'index.html' }))
  app.get(/^(?!\/api\/|\/pay|\/docs|\/health).*/, (_req, res) => {
    res.sendFile(path.join(WEB_ROOT, 'index.html'))
  })
  app.use(errorMiddleware)
  return app
}

const entryPath = process.argv[1]
if (entryPath !== undefined && import.meta.url === pathToFileURL(path.resolve(entryPath)).href) {
  const port = Number(process.env['PORT'] ?? 3000)
  createApp().listen(port, () => {
    console.info(`health-assessment server listening on http://localhost:${port}`)
  })
}
