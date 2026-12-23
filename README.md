# 健康测评系统（全栈挑战交付）

[![CI](https://github.com/aerurururururuur/health-assessment/workflows/CI/badge.svg?branch=main)](https://github.com/aerurururururuur/health-assessment/actions/workflows/ci.yml)

把一次看似简单的健康测评，做成从数据库建模、分步持久化、服务端评估、订阅鉴权到幂等支付回调的完整工程闭环，并用自动化测试证明每一步都成立。

- **后端**：Node.js + TypeScript + Express 5 + PostgreSQL（`pg`）+ Zod 4
- **前端**：原生 HTML/CSS/JS 单页 funnel，由同一 Express 进程托管（单端口、零构建依赖）
- **测试**：Vitest（单元测试 + 架构守卫 + 真实 PostgreSQL HTTP 集成测试），GitHub Actions 自动运行
- **架构**：清洁架构四层 + 数据形状单一真实来源（SSOT），详见 [AGENTS.md](AGENTS.md) 与 [docs/conventions/](docs/conventions/README.md)

> **线上链接**：https://health-assessment-75947.app.workbuddy.host/?sharecode=65BCZUQO2O （公网可访问，已预置 `demo-free-session` / `demo-paid-session`；链接自带 `sharecode`，直接调用 API 时需附上，见下文）

---

## 一、5 分钟本地演示

要求：Node.js ≥ 20、PostgreSQL ≥ 14。

```bash
cd server
npm install
cp .env.example .env          # 修改 DATABASE_URL 指向你的测试库
npm run migrate               # 建表（幂等）
npm run seed:demo             # 种入 demo-free-session / demo-paid-session
npm run check                 # prettier + tsc + eslint + vitest 全门禁
npm run dev                   # http://localhost:3000
```

打开 `http://localhost:3000` 从第一步填到付费弹窗；接口文档在 `/docs`；健康检查在 `/health`。

### 预置的两个演示会话

| sessionId | 订阅状态 | `GET /result` 返回 |
|---|---|---|
| `demo-free-session` | `inactive` | `access: "teaser"`，仅基础指标，**不包含** `projection` / `targetDate` / `weeklyRateKg` |
| `demo-paid-session` | `active`（30 天） | `access: "full"`，含完整逐周预测曲线与目标日期 |

直接访问 `http://localhost:3000/?session=demo-free-session` 与 `http://localhost:3000/?session=demo-paid-session` 可对比页面效果。

---

## 二、API 文档

所有成功响应统一为 `{ "code": 0, "message": "ok", "result": ... }`；失败为 `{ "code": <5位错误码>, "message": "...", "details"?: {...} }`。

| 方法与路径 | 说明 | 成功状态 | 主要失败 |
|---|---|---|---|
| `POST /api/assessment/sessions` | 服务端生成随机 `sessionId` 并创建草稿会话 | 201 | 500 |
| `GET /api/assessment/sessions/:sessionId/progress` | 恢复已填进度，返回 `missingSteps` | 200 | 400（ID 格式）/ 404 |
| `POST /api/assessment/sessions/:sessionId/steps` | 分步增量保存，字段级合并 + 乐观锁 | 200 | 400 / 409（版本冲突或已计算） |
| `POST /api/assessment/sessions/:sessionId/assessment` | 触发服务端计算并持久化完整结果 | 200 | 400（档案不完整）/ 404 / 409 |
| `GET /api/assessment/sessions/:sessionId/result` | 按订阅状态返回脱敏或完整结果 | 200 | 404 / 409（未评估） |
| `POST /pay` | 模拟支付回调，事务内写流水并激活订阅 | 200 | 400 / 402（金额不符、幂等键串用）/ 404 |
| `GET /health` | 健康检查 | 200 | — |
| `GET /docs` | Swagger UI | 200 | — |

### 可重放 cURL 全流程

```bash
BASE=https://health-assessment-75947.app.workbuddy.host
SC="sharecode=65BCZUQO2O"   # 线上分享链接自带；本地演示时设 BASE=http://localhost:3000 且 SC=""

# 1. 创建会话（身份由服务端生成，请求体不能指定 sessionId）
SID=$(curl -s -X POST "$BASE/api/assessment/sessions?$SC" | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).result.id")

# 2. 分步保存（可乱序；带 expectedVersion 可启用乐观锁）
curl -s -X POST "$BASE/api/assessment/sessions/$SID/steps?$SC" -H 'Content-Type: application/json' \
  -d '{"step":"identity","data":{"gender":"male","goal":"lose_weight"}}'
curl -s -X POST "$BASE/api/assessment/sessions/$SID/steps?$SC" -H 'Content-Type: application/json' \
  -d '{"step":"body","data":{"age":30,"heightCm":175,"weightKg":80,"targetWeightKg":72}}'
curl -s -X POST "$BASE/api/assessment/sessions/$SID/steps?$SC" -H 'Content-Type: application/json' \
  -d '{"step":"activity","data":{"activityFrequency":"moderate"}}'

# 3. 中断恢复
curl -s "$BASE/api/assessment/sessions/$SID/progress?$SC"

# 4. 服务端评估计算
curl -s -X POST "$BASE/api/assessment/sessions/$SID/assessment?$SC"

# 5. 非会员结果（脱敏：无 projection / targetDate / weeklyRateKg）
curl -s "$BASE/api/assessment/sessions/$SID/result?$SC"

# 6. 模拟支付回调（eventId 为幂等键，金额 9900 分 = ¥99）
curl -s -X POST "$BASE/pay?$SC" -H 'Content-Type: application/json' \
  -d "{\"eventId\":\"evt-$SID\",\"sessionId\":\"$SID\",\"amountCents\":9900,\"currency\":\"CNY\",\"status\":\"succeeded\"}"

# 7. 会员结果（完整）
curl -s "$BASE/api/assessment/sessions/$SID/result?$SC"
```

### 已支付测试 sessionId 的对比调用

```bash
BASE=https://health-assessment-75947.app.workbuddy.host
SC="sharecode=65BCZUQO2O"

# 未付费：只包含 sessionId / bmi / bmiCategory / dailyCalories / access / requiresSubscription / upsellMessage
curl -s "$BASE/api/assessment/sessions/demo-free-session/result?$SC"

# 已付费：额外包含 weeklyRateKg / targetDate / projection / computedAt
curl -s "$BASE/api/assessment/sessions/demo-paid-session/result?$SC"
```

错误码：`40000` 参数不合法、`40001` 步骤业务规则、`40201` 支付校验失败、`40401` 会话不存在、`40901` 状态不允许、`40902` 未评估、`40903` 并发版本冲突、`50100` 未实现能力。

---

## 三、数据库 Schema 图

表结构唯一真相是 [001_init.sql](server/scripts/prod/migrations/001_init.sql)。

```mermaid
erDiagram
  ASSESSMENT_SESSIONS ||--o| ASSESSMENT_PROFILES : "has"
  ASSESSMENT_SESSIONS ||--o| ASSESSMENT_RESULTS : "produces"
  ASSESSMENT_SESSIONS ||--o| SUBSCRIPTIONS : "grants"
  ASSESSMENT_SESSIONS ||--o{ PAYMENT_EVENTS : "logs"

  ASSESSMENT_SESSIONS {
    text id PK
    text status
    text current_step
    int version
    bigint created_at
    bigint updated_at
  }
  ASSESSMENT_PROFILES {
    text session_id PK,FK
    text gender
    text goal
    int age
    numeric height_cm
    numeric weight_kg
    numeric target_weight_kg
    text activity_frequency
    bigint updated_at
  }
  ASSESSMENT_RESULTS {
    text session_id PK,FK
    numeric bmi
    text bmi_category
    int daily_calories
    numeric weekly_rate_kg
    bigint target_date
    jsonb projection
    bigint computed_at
  }
  SUBSCRIPTIONS {
    text session_id PK,FK
    text status
    bigint started_at
    bigint expires_at
    bigint created_at
    bigint updated_at
  }
  PAYMENT_EVENTS {
    text event_id PK
    text session_id FK
    int amount_cents
    text currency
    text status
    bigint created_at
  }
```

设计要点：

- **状态机 + 乐观锁**：`draft → in_progress → computed`，`version` 条件更新挡住并发覆盖；完整结果只计算落库一次。
- **字段级合并**：档案 UPSERT 使用 `COALESCE(EXCLUDED.x, 原值)`，避免乱序或交错写入把已填字段抹成 `null`。
- **订阅不是布尔值**：`status (inactive/active/expired/refunded) + expires_at`，有效性由 `SubscriptionStatusValue` 按当前时间判定，过期自动回落脱敏。
- **金额与时间戳**：金额用整数分 `amount_cents`，时间统一 Unix 毫秒 `BIGINT`，避免时区与浮点误差。
- **脱敏只有一份数据**：完整 `projection` 存于 `assessment_results`，不另建脱敏表；非会员响应由 `TeaserResultSchema` 白名单在服务端重新构造，受保护字段不进入响应对象。
- **支付闭环原子性**：`payment_events.event_id` 作为唯一幂等键，与 `subscriptions` 在同一数据库事务内写入；同 `eventId` 重放返回原订阅且不延长/缩短到期日。

---

## 四、自动化测试：覆盖范围与取舍

一键运行：

```bash
cd server
npm test                       # 单元 + 架构守卫；若未配置 DATABASE_URL，集成测试显式跳过
DATABASE_URL=postgres://.../health_assessment_test npm test   # 全量 34 个用例（含真实 PG 集成）
npm run check                  # prettier + tsc + eslint + vitest
```

CI（[.github/workflows/ci.yml](.github/workflows/ci.yml)）自动拉起 `postgres:16` 服务，运行迁移、seed 与全部 34 个用例。**集成测试内置安全闸**：只有数据库名包含 `test` 或 `ci` 才允许 `TRUNCATE`，防止误清空演示库。

| 层级 | 文件 | 覆盖场景 | 为什么覆盖 |
|---|---|---|---|
| 架构守卫 | `src/tests/architecture/layer-dependency.test.ts` | Domain 零框架/IO/上层引用；Application 不碰基础设施；数据形状只在 `domain/schemas` 定义 | 让「单一真实来源」与分层不可逆成为可执行的门禁，而非口头约定 |
| 算法单测 | `domain/services/health-evaluator.test.ts` | BMI 四区间、维持/增重/减脂、曲线单调性与终值、速率限幅与 52 周上限、合法极端值、缺失/NaN 拒绝、确定性 | 算法是纯函数，边界可精确断言；避免错误医学建议（如超快减重速率） |
| 校验单测 | `domain/validators/step.validator.test.ts` | 字符串数字、`NaN`/`Infinity`、0/负数/越界、未知字段注入、非法枚举、极端 BMI、缺失字段、目标方向与减脂/增重语义冲突 | 纯数值 fuzz 抓不到「目标 80kg 却选减脂」这类语义越界 |
| 实体/值对象 | `domain/entities/...test.ts`、`domain/value-objects/...test.ts` | 状态机迁移、版本号递增、计算后禁改、订阅过期/退款判定 | 状态一致性是进度恢复与鉴权的基础 |
| 用例单测 | `application/get-result.usecase.test.ts`、`pay.usecase.test.ts` | 非会员白名单键集合精确断言、过期回落、支付幂等重放与金额校验 | 用固定时钟与内存端口快速验证业务编排 |
| 真实 PG 集成 | `src/tests/integration/assessment-flow.test.ts` | 完整 funnel + 支付闭环、DB 中确有曲线而 API 不给非会员、中断恢复、乱序/重复提交、并发乐观锁 409 与重试、10 类非法注入、过期/退款回落、金额错误/幂等键串用/未知会话 | 只有真实数据库 + HTTP 才能证明 SQL、事务、乐观锁与序列化层协同正确 |

**暂时未覆盖及原因**：

1. **真实第三方支付网关回调签名与验签**：题目明确为模拟支付，校验范围止于金额、币种、状态与幂等键；接入真实渠道时需增加签名校验与异步回调重试队列。
2. **浏览器端 E2E（Playwright）**：前端不是评分重点，且会显著增加 CI 时长与浏览器依赖；前端流程通过同一 HTTP 接口的集成测试间接验证，并做了人工完整走查。
3. **多用户并发压测 / 性能基准**：本题数据集为单会话级，重点在正确性与一致性；未引入 k6/JMeter 压测。
4. **数据库故障注入（断连、主从切换）**：依赖 PostgreSQL 自身事务保证，未模拟网络分区。

---

## 五、AI 使用复盘

**怎么与 AI 协作**：

1. **数据库建模**：让 AI 起草第一版表结构后，人工补上 `version` 乐观锁、`amount_cents` 整数分、`status + expires_at` 复合订阅模型与 `payment_events.event_id` 幂等键，并把表名/列名统一到 `001_init.sql` 作为唯一真相。
2. **类型与 Schema**：全部数据结构由 `domain/schemas/` 的 Zod Schema 定义，类型一律 `z.infer` 推导；利用 AI 批量生成各层 barrel、控制器与路由样板，再用 ESLint 分层规则与架构守卫测试机械拦截越界引用。
3. **测试矩阵**：让 AI 生成「边界值清单」（0、负数、NaN、Infinity、字符串数字、越界枚举），人工补充**语义边界**（目标体重与所选目标冲突、目标差超过体重 50%、BMI 组合越界），并由 AI 展开成参数化用例；集成测试则坚持用真实 PostgreSQL 而非全 mock，以验证 SQL 与事务行为。
4. **Mock 数据与演示**：`seed:demo` 复用领域服务 `HealthEvaluator` 生成真实一致的演示结果，而不是手写假 JSON，保证演示数据与算法演进同步。

**一次我判断不对、明确否决的 AI 方案**：

AI 最初给出的脱敏测试只断言：

```ts
expect(result.projection).toBeUndefined()
```

我否决了它。原因：这个断言**无法区分「服务端真的做了脱敏」与「结果压根没算出来 / 字段被前端藏了 / 序列化时漏掉了」**，甚至可能因为实现 bug 让测试假绿。我把它改成两条更强的验证：一是精确断言非会员响应 `Object.keys` 白名单且 `not.toHaveProperty('projection')`，二是直接查询 `assessment_results.projection` 证明数据库里完整曲线确实存在。这样测试证的是「数据存在但被服务端有意识地拦截」，而不是「没有数据」。

同时否决了 AI 建议的「把 `subscription_status` 建模为 boolean 并信任请求体 `userId`」——既无法表达过期/退款，也带来越权改他人订阅的风险，最终改为服务端生成 `sessionId` + 状态与到期时间复合判定。

---

## 六、0 元上线（公网可访问链接）

**已上线**：https://health-assessment-75947.app.workbuddy.host/?sharecode=65BCZUQO2O ，全程 0 元，不需要信用卡与域名。

实际采用 **Neon Free（PostgreSQL）+ WorkBuddy 应用发布（单端口 HTTP 服务）**：

1. Neon 控制台创建免费 Postgres（区域 `aws-ap-southeast-1`，PG 18），用 `neon connection-string --pooled` 取带 `-pooler` 的连接串（`sslmode=require`）。
   - 连接串只写入本地 `server/.env` 的 `DATABASE_URL`，该文件已被 `.gitignore` 忽略，**不入库、不出现在文档里**；`server/.env.example` 只保留占位符。
   - 控制台给出的连接向导（`neon login` / `neon init ... --services postgres` / `neon deploy`）是把连接串写进本地 `.env` 的**可选**流程；本项目用 `pg` 直连、只需一个 `DATABASE_URL`，无需执行 `neon deploy`。
2. 在**线上库**执行 `npm run migrate` 与 `npm run seed:demo`，建 6 张表并种入两个演示会话（脚本幂等）。
3. 发布整个仓库目录，`installCmd` 为 `cd server && npm install`、`startCmd` 为 `cd server && npm run build && npm start`；服务读取 `PORT` 环境变量，`web/` 与编译产物 `dist/` 的相对路径由 `../../web` 解析。
4. 线上验收：无痕窗口从第一步走到付费弹窗 → 调 `/pay` → 对比 `GET /result`；用 `?session=demo-free-session` 与 `?session=demo-paid-session` 复核差异化返回；`demo-paid-session` 即已支付的测试 sessionId。

**备选方案**：`render.yaml` 支持在 [render.com](https://render.com) 用 Blueprint 一键重建（构建命令已含 build / migrate / seed），适合需要自定义域名或自行托管时使用。

免费层说明：Neon 闲置休眠、请求时自动唤醒；Render 免费 Web Service 闲置 15 分钟休眠、首次访问有约 30–60 秒冷启动。**不要选 Supabase Free**（闲置一周暂停项目需手动恢复）或 **Render 免费 Postgres**（30 天后过期）。提交前用不同网络各点开一次完整跑一遍。

---

## 目录索引

- [server/README.md](server/README.md) —— 服务端启动、分层与门禁
- [server/docs/schema/README.md](server/docs/schema/README.md) —— 表关系与不变量
- [server/src/tests/README.md](server/src/tests/README.md) —— 测试布局
- [AGENTS.md](AGENTS.md) —— 工程铁律与改动自检
