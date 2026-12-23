# 健康测评服务端

Node.js + TypeScript + Express 5 + PostgreSQL + Zod 4。架构规范见 [../AGENTS.md](../AGENTS.md)，完整 API、测试矩阵与部署说明见 [../README.md](../README.md)。

## 启动

```bash
npm install
cp .env.example .env      # 修改 DATABASE_URL
npm run migrate           # 应用 SQL 迁移（幂等）
npm run seed:demo         # 种入 demo-free-session / demo-paid-session
npm run dev               # http://localhost:3000（同时托管 ../web 前端）
```

生产启动：`npm run build && npm run migrate && npm start`。健康检查 `GET /health`，Swagger UI `GET /docs`。

## 质量门禁

```bash
npm run check   # prettier + tsc --noEmit + eslint + vitest
npm test        # 仅测试（配置 DATABASE_URL 后自动启用真实 PG 集成测试）
```

集成测试内置安全闸：仅允许数据库名包含 `test` 或 `ci` 的库执行 `TRUNCATE`。

## 分层与目录

```
src/
├── index.ts                       应用组合根（静态前端、Swagger、路由、错误中间件）
├── modules/
│   ├── assessment/
│   │   ├── domain/                schemas（唯一真理源）、entities、value-objects、validators、services、ports、errors
│   │   ├── application/           用例：建档、分步保存、进度恢复、评估计算、结果鉴权、时间线、访问策略、流程定义、支付
│   │   ├── infrastructure/        pgPool + 6 个仓储 + 事务化支付结算（扩展维度存 extended_data JSONB）
│   │   ├── presentation/          控制器、路由与 OpenAPI 注释
│   │   └── compose.ts             模块组合根（唯一装配四层处）
│   └── shared/                    统一响应、错误中间件、时钟与 ID 生成端口
├── testkit/                       固定时钟、HTTP 辅助、PG 测试库辅助
└── tests/
    ├── architecture/              分层与 SSOT 守卫
    └── integration/               真实 PostgreSQL + HTTP 全流程集成测试
scripts/prod/
├── migrate.ts                     顺序 SQL 迁移执行器
├── migrations/001_init.sql        5 张核心表
├── migrations/002_innovations.sql 结果可复现字段、步骤事件、幂等记录（增量、幂等）
├── migrations/003_idempotency_text.sql 幂等响应改 TEXT 存储，保证重放字节一致
├── migrations/004_extended_flow.sql extended_data 列 + 6 步 CHECK 约束（增量、幂等）
└── seed.ts                        6 步完整演示档案与事件流播种（幂等）
```

## API 一览

| 方法与路径 | 说明 | 用例 |
|---|---|---|
| `POST /api/assessment/sessions` | 服务端生成随机 sessionId | CreateSessionUseCase |
| `POST /api/assessment/sessions/:sessionId/steps` | 分步保存增量数据 | SaveStepUseCase |
| `GET /api/assessment/sessions/:sessionId/progress` | 进度恢复 | GetProgressUseCase |
| `POST /api/assessment/sessions/:sessionId/assessment` | 触发评估计算 | ComputeResultUseCase |
| `GET /api/assessment/sessions/:sessionId/result` | 按订阅状态差异化返回 | GetResultUseCase |
| `GET /api/assessment/sessions/:sessionId/timeline` | 步骤事件时间线与重放一致性 | GetTimelineUseCase |
| `GET /api/assessment/sessions/:sessionId/access` | 字段级脱敏策略自证（不含数据） | GetAccessPolicyUseCase |
| `GET /api/assessment/flow` | 6 步 21 字段定义、目标方向一致性规则、条件规则与推断策略 | GetFlowUseCase |
| `POST /pay` | 模拟支付回调（事务 + 业务/请求双层幂等） | PayUseCase |

响应统一信封 `{ code, message, result }`，失败 `{ code, message, details? }`。完整 cURL、错误码与设计判断见 [根 README](../README.md)。
