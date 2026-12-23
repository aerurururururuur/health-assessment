# 健康测评系统（全栈挑战交付）

[![CI](https://github.com/aerurururururuur/health-assessment/workflows/CI/badge.svg?branch=main)](https://github.com/aerurururururuur/health-assessment/actions/workflows/ci.yml)

**线上链接**：https://health-assessment-75947.app.workbuddy.host/?sharecode=65BCZUQO2O
链接自带 `sharecode`，直接调用 API 时需附上 `?sharecode=65BCZUQO2O`（首次访问会种下 Cookie，之后同源请求自动携带）。

技术栈：Node.js + TypeScript + Express 5 + PostgreSQL(`pg`) + Zod 4 + Vitest；原生 HTML/CSS/JS 单页 funnel 由同一 Express 进程托管。架构为清洁架构四层 + 数据形状单一真实来源（SSOT），见 [AGENTS.md](AGENTS.md)。

---

## 一、启动与演示

要求 Node.js ≥ 20、PostgreSQL ≥ 14。

```bash
cd server
npm install
cp .env.example .env      # 修改 DATABASE_URL 指向测试库
npm run migrate           # 建表（幂等）
npm run seed:demo         # 种入两个演示会话
npm run check             # prettier + tsc + eslint + vitest
npm run dev               # http://localhost:3000
```

打开首页从第一步填到付费弹窗；接口文档 `/docs`，健康检查 `/health`。

| 预置 sessionId | 订阅 | `GET /result` |
|---|---|---|
| `demo-free-session` | `inactive` | `access: "teaser"`，仅基础指标，**无** `projection` / `targetDate` / `weeklyRateKg` |
| `demo-paid-session` | `active`（30 天） | `access: "full"`，含完整逐周曲线与目标日期 —— **即已支付测试 sessionId** |

线上对比页面：`https://health-assessment-75947.app.workbuddy.host/?sharecode=65BCZUQO2O&session=demo-free-session`，把 `session` 换成 `demo-paid-session` 即可看付费后效果。

---

## 二、设计判断（对照参考竞品）

题目给的 BetterMe Quiz Funnel（`betterme-pilates.com/first-page-brand-palette?flow=2117`）是一套配置化漏斗：落地页选年龄 → 49 屏问卷（约 34 道题 + 14 屏信任背书 + 加载页）→ 计算 BMI 档案与"示意曲线" → email / name / progress-graph 门槛 → checkout → signup → 追加销售 → 下载。**营销屏不属于后端基础设施**，真正值得搬到服务端的是它的数据流与不确定性处理方式，于是做了六处自认为更合理的判断：

| 竞品做法 | 我们的判断 | 可验证证据 |
|---|---|---|
| 曲线标注 "non-customized illustration"，用一句免责声明带过不确定性 | 用**贝叶斯共轭更新**把 "results may vary" 变成可计算的后验分布与置信带 | 会员 `GET /result` 的 `explain`、`projection[].lowerKg / upperKg`；`bayesian-rate.test.ts` |
| 问卷答案只用于生成最终计划，过程不可追溯 | append-only 步骤事件 + 可回放时间线 | `GET .../timeline` 的 `consistent`、`assessment_step_events` 表 |
| 结果是一次性黑箱数字 | 算法版本 + 输入快照 + 输入指纹 + 解释链随结果落库，可复算、可审计 | `algorithm_version` / `input_snapshot` / `input_hash` / `bayes_explain` |
| 付费前后靠页面控制显示 | 服务端字段级白名单，并把被锁字段清单写进响应与独立策略接口 | `policyVersion` / `lockedFields`、`GET .../access` |
| 49 屏硬编码流程、采集维度只进营销文案 | 服务端下发 6 步 21 字段的流程定义，字段元数据同时驱动前端渲染、Zod 校验与贝叶斯证据映射 | `GET /api/assessment/flow`、`step.validator.ts` |
| 结果页不解释"为什么是这个数"、数据缺失无感 | 响应把「采集越全越准」量化为证据条数、后验不确定度下降与缺失步骤清单 | `explain.dataCompleteness`、teaser 的 `dataCompleteness` |

**贝叶斯评估算法**：把未知量 r = 每周体重变化速率（kg/周）视为随机变量，先验 r ~ N(0.5, 0.2²)；6 步采集的 21 个字段经派生后最多形成 **17 条**带噪似然观测 xᵢ ~ N(r, σᵢ²)（性别/训练经验/体型/活动作息/日均步数/睡眠/精力/压力/饮水/餐次/饮食模式/夜宵/目标事件等，另有 BMI 分档与目标幅度两条派生观测），正态-正态共轭解析更新：

```
λ_post = λ₀ + Σλᵢ        μ_post = (λ₀μ₀ + Σλᵢxᵢ) / λ_post        σ_post = 1/√λ_post
```

决策取后验单侧下分位数 μ_post − 1.645σ_post（宁可保守也不夸大效果），再限幅到 `[minWeeklyRateKg, maxWeeklyRateKg]` 并封顶 52 周；逐周曲线同时给出保守主预测、后验均值与置信带。先验与证据映射为人群经验启发式、非临床结论，免责声明随 `explain` 返回。**这是与竞品"示意曲线"最关键的分歧：不确定性不是免责声明，而是可计算、可落库、可测试的中间量。**

**为什么"步骤越全，结果越准"不是一句口号**：λ_post = λ₀ + Σλᵢ 随证据条数单调增加，故 σ_post = 1/√λ_post 单调下降。响应中的 `explain.dataCompleteness` 明确给出 `collectedFields / totalFields`、`evidenceCount / maxEvidenceCount` 与 `uncertaintyReduction = 1 − σ_post/σ_prior`，以及尚未填写的增强步骤；只填核心 3 步时 5 条证据，填全 6 步时 17 条证据，后验标准差显著收窄。相应地 `eventDate` 只用于可行性判定、`targetAreas` 只用于计划文案，二者**不进入速率公式**——不为凑数硬塞进后验。

**双层幂等**：`/pay` 的业务级 `eventId` 保证同一订单不重复授权；写接口的 `Idempotency-Key` 请求头 + 请求体指纹保证 HTTP 重放返回首次响应，同 key 换请求体显式返回 `40904`。一个管订单，一个管请求，互补而非重复。

---

## 三、API

成功响应 `{ "code": 0, "message": "ok", "result": ... }`；失败 `{ "code": <5位错误码>, "message": "...", "details"?: {...} }`。

| 方法与路径 | 说明 | 成功 | 主要失败 |
|---|---|---|---|
| `POST /api/assessment/sessions` | 服务端生成随机 `sessionId` | 201 | 500 |
| `GET /api/assessment/sessions/:id/progress` | 恢复进度，返回 `missingSteps` / `missingEnhancedSteps` / `flowVersion` | 200 | 400 / 404 |
| `POST /api/assessment/sessions/:id/steps` | 分步增量保存，字段级合并 + 乐观锁 | 200 | 400 / 404 / 409 |
| `POST /api/assessment/sessions/:id/assessment` | 服务端计算并持久化完整结果 | 200 | 400 / 404 / 409 |
| `GET /api/assessment/sessions/:id/result` | 按订阅状态返回脱敏或完整结果 | 200 | 404 / 409 |
| `GET /api/assessment/sessions/:id/timeline` | 步骤事件流、重放档案与 `consistent` 结论 | 200 | 400 / 404 |
| `GET /api/assessment/sessions/:id/access` | 字段级脱敏策略自证（不含结果数据） | 200 | 400 / 404 |
| `GET /api/assessment/flow` | 6 步 21 字段定义、目标方向一致性规则、条件规则与推断策略（含 `maxEvidenceCount` / `excludedFields`） | 200 | — |
| `POST /pay` | 模拟支付回调，事务内写流水并激活订阅 | 200 | 400 / 402 / 404 / 409 |
| `GET /health`、`GET /docs` | 健康检查、Swagger UI | 200 | — |

写接口（`POST /steps`、`POST /pay`）支持 `Idempotency-Key` 请求头；命中返回缓存响应，同 key 换请求体返回 `40904`。`/progress` 附带 `allowedTransitions`、`stateMachineVersion` 与 `flowVersion`；`/result` 的 teaser 附带 `policyVersion`、`lockedFields` 与脱敏不敏感的 `dataCompleteness` 元信息。跨字段一致性在 `POST /steps` 当场校验，矛盾数据不会拖到 `/assessment` 才报错。

错误码：`40000` 参数不合法、`40001` 步骤业务规则、`40201` 支付校验失败、`40401` 会话不存在、`40901` 状态不允许、`40902` 未评估、`40903` 并发版本冲突、`40904` 幂等键冲突、`50000` 内部错误。

### 可重放 cURL 全流程

```bash
BASE=https://health-assessment-75947.app.workbuddy.host
SC="sharecode=65BCZUQO2O"   # 本地演示：BASE=http://localhost:3000 且 SC=""

SID=$(curl -s -X POST "$BASE/api/assessment/sessions?$SC" | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).result.id")

curl -s -X POST "$BASE/api/assessment/sessions/$SID/steps?$SC" -H 'Content-Type: application/json' -d '{"step":"identity","data":{"gender":"male","goal":"lose_weight"}}'
curl -s -X POST "$BASE/api/assessment/sessions/$SID/steps?$SC" -H 'Content-Type: application/json' -d '{"step":"body","data":{"age":30,"heightCm":175,"weightKg":80,"targetWeightKg":72}}'
curl -s -X POST "$BASE/api/assessment/sessions/$SID/steps?$SC" -H 'Content-Type: application/json' -d '{"step":"activity","data":{"activityFrequency":"moderate"}}'
curl -s -X POST "$BASE/api/assessment/sessions/$SID/steps?$SC" -H 'Content-Type: application/json' -d '{"step":"lifestyle","data":{"sleepHours":7.5,"energyLevel":"high","stressLevel":"low"}}'
curl -s -X POST "$BASE/api/assessment/sessions/$SID/steps?$SC" -H 'Content-Type: application/json' -d '{"step":"nutrition","data":{"waterLiters":2,"mealsPerDay":3,"dietPattern":"balanced","lateNightSnack":false}}'
curl -s -X POST "$BASE/api/assessment/sessions/$SID/steps?$SC" -H 'Content-Type: application/json' -d '{"step":"goalEvent","data":{"upcomingEvent":"vacation","targetAreas":["belly"]}}'

curl -s "$BASE/api/assessment/sessions/$SID/progress?$SC"                    # 中断恢复
curl -s -X POST "$BASE/api/assessment/sessions/$SID/assessment?$SC"         # 服务端评估
curl -s "$BASE/api/assessment/sessions/$SID/result?$SC"                     # 脱敏：无受保护字段
curl -s -X POST "$BASE/pay?$SC" -H 'Content-Type: application/json' \
  -d "{\"eventId\":\"evt-$SID\",\"sessionId\":\"$SID\",\"amountCents\":9900,\"currency\":\"CNY\",\"status\":\"succeeded\"}"
curl -s "$BASE/api/assessment/sessions/$SID/result?$SC"                     # 完整：含 projection / targetDate
```

`eventId` 为幂等键，重复调用返回 `replayed: true` 且不改变到期时间。`POST /pay` 要求会话已评估（否则 409），金额固定 9900 分 = ¥99。

### 设计亮点接口可直接重放

```bash
curl -s "$BASE/api/assessment/flow?$SC" | node -pe \
  "const r=JSON.parse(require('fs').readFileSync(0,'utf8')).result; JSON.stringify({version:r.version,algorithmVersion:r.algorithmVersion,steps:r.steps.length,fields:r.steps.flatMap(s=>s.fields).length,inference:r.inference},null,2)"
curl -s "$BASE/api/assessment/sessions/demo-paid-session/result?$SC" | node -pe \
  "const r=JSON.parse(require('fs').readFileSync(0,'utf8')).result; JSON.stringify({evidenceCount:r.explain.dataCompleteness.evidenceCount,uncertaintyReduction:r.explain.dataCompleteness.uncertaintyReduction,collectedFields:r.explain.dataCompleteness.collectedFields,feasibility:r.explain.feasibility},null,2)"
curl -s "$BASE/api/assessment/sessions/$SID/timeline?$SC"             # 事件流 + 重放一致性
curl -s "$BASE/api/assessment/sessions/$SID/access?$SC"                # 被锁字段清单（不含数据）
curl -s "$BASE/api/assessment/sessions/demo-paid-session/result?$SC" | node -pe \
  "const r=JSON.parse(require('fs').readFileSync(0,'utf8')).result; JSON.stringify({algorithmVersion:r.algorithmVersion,prior:r.explain.prior,posterior:r.explain.posterior,clampedTo:r.explain.decision.clampedTo,firstPoint:r.projection[0]},null,2)"

# 请求级幂等：同一 key 两次调用返回完全相同的响应，version 只递增一次
curl -s -X POST "$BASE/api/assessment/sessions/$SID/steps?$SC" -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: replay-demo-1' -d '{"step":"activity","data":{"activityFrequency":"active"}}'
curl -s -X POST "$BASE/api/assessment/sessions/$SID/steps?$SC" -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: replay-demo-1' -d '{"step":"activity","data":{"activityFrequency":"active"}}'
```

### 付费前后直接对比

```bash
BASE=https://health-assessment-75947.app.workbuddy.host; SC="sharecode=65BCZUQO2O"
curl -s "$BASE/api/assessment/sessions/demo-free-session/result?$SC"
curl -s "$BASE/api/assessment/sessions/demo-paid-session/result?$SC"
```

---

## 四、数据库 Schema 图

表结构唯一真相：[001_init.sql](server/scripts/prod/migrations/001_init.sql) 及增量 [002_innovations.sql](server/scripts/prod/migrations/002_innovations.sql)、[003_idempotency_text.sql](server/scripts/prod/migrations/003_idempotency_text.sql)、[004_extended_flow.sql](server/scripts/prod/migrations/004_extended_flow.sql)。

```mermaid
erDiagram
  ASSESSMENT_SESSIONS ||--o| ASSESSMENT_PROFILES : has
  ASSESSMENT_SESSIONS ||--o| ASSESSMENT_RESULTS : produces
  ASSESSMENT_SESSIONS ||--o| SUBSCRIPTIONS : grants
  ASSESSMENT_SESSIONS ||--o{ PAYMENT_EVENTS : logs
  ASSESSMENT_SESSIONS ||--o{ ASSESSMENT_STEP_EVENTS : replays
  ASSESSMENT_SESSIONS { text id PK  text status  text current_step  int version  bigint created_at  bigint updated_at }
  ASSESSMENT_PROFILES { text session_id PK_FK  text gender  text goal  int age  numeric height_cm  numeric weight_kg  numeric target_weight_kg  text activity_frequency  jsonb extended_data  bigint updated_at }
  ASSESSMENT_RESULTS { text session_id PK_FK  numeric bmi  text bmi_category  int daily_calories  numeric weekly_rate_kg  bigint target_date  jsonb projection  bigint computed_at  text algorithm_version  jsonb input_snapshot  text input_hash  jsonb bayes_explain }
  ASSESSMENT_STEP_EVENTS { text event_id PK  text session_id FK  text step  jsonb payload  int version  bigint received_at }
  SUBSCRIPTIONS { text session_id PK_FK  text status  bigint started_at  bigint expires_at  bigint created_at  bigint updated_at }
  PAYMENT_EVENTS { text event_id PK  text session_id FK  int amount_cents  text currency  text status  bigint created_at }
  IDEMPOTENCY_RECORDS { text key PK  text endpoint  text request_fingerprint  int status_code  jsonb response  bigint created_at }
```

- **状态机 + 乐观锁**：`draft → in_progress → computed`，`version` 条件更新挡并发覆盖；结果只落库一次。
- **字段级合并**：核心列 UPSERT 用 `COALESCE(EXCLUDED.x, 原值)`；14 个扩展维度存 `extended_data JSONB`，以 `原值 || EXCLUDED.扩展` 合并且只写非 null 键，乱序/交错写入不抹掉已填字段。
- **订阅不是布尔值**：`status (inactive/active/expired/refunded) + expires_at`，按当前时间判定，过期自动回落脱敏。
- **金额与时间戳**：整数分 `amount_cents`、Unix 毫秒 `BIGINT`，避免浮点与时区误差。
- **脱敏在服务端**：完整 `projection` 只存一份；非会员响应由 `TeaserResultSchema` 白名单重新构造，受保护字段不进入响应对象。
- **支付原子性**：`payment_events.event_id` 唯一幂等键与 `subscriptions` 在同一事务写入；身份仅由 `POST /sessions` 生成，分步保存不会隐式创建自选 ID。
- **事件溯源**：`assessment_step_events` append-only，按 `version` 重放可精确重建档案；`/timeline` 直接给出 `consistent` 结论，乱序/重复提交不再是"猜最终状态"。
- **结果可复现**：`algorithm_version` + `input_snapshot`（固定键顺序）+ `input_hash`（SHA-256，由组合根注入领域层）+ `bayes_explain` 随结果一行存储；仓储仅在指纹变化时刷新，线上旧数据自动升级而不重复计算。
- **请求级幂等**：`idempotency_records` 以 `key` 为主键，存储 `endpoint + request_fingerprint + 首次响应`；与业务级 `eventId` 分工明确。
- **增量迁移**：`002`–`004` 全部使用 `ADD COLUMN IF NOT EXISTS` / `DROP CONSTRAINT IF EXISTS` 与默认值，兼容已上线且含演示数据的库；`004` 把 `current_step` 与事件 `step` 的 CHECK 从 3 步放宽到 6 步。

---

## 五、测试与质量保障

```bash
cd server
npm test        # 单元 + 架构守卫；无 DATABASE_URL 时集成测试显式跳过
TEST_DATABASE_URL=postgres://.../health_assessment_test npm test   # 全量 57 个用例（含真实 PG HTTP 集成）
npm run check   # prettier + tsc + eslint + vitest 全门禁
```

CI（[.github/workflows/ci.yml](.github/workflows/ci.yml)）自动拉起 `postgres:16`，跑迁移、seed 与全部用例；集成测试内置安全闸，仅当库名含 `test`/`ci` 才允许 TRUNCATE。

| 层级 | 覆盖场景 | 为什么覆盖 |
|---|---|---|
| 架构守卫 | Domain 零框架/IO/上层引用；Application 不碰基础设施；形状只在 `domain/schemas` 定义 | 让 SSOT 与分层成为可执行门禁 |
| 算法单测 | BMI 四区间、三类目标、曲线单调性与终值、后验下分位数与限幅、置信带包含关系、52 周上限、合法极端值、缺失/NaN、确定性、输入指纹对计算输入敏感 | 纯函数边界可精确断言，避免错误医学建议 |
| 贝叶斯专项 | 共轭公式解析解、精度即 `1/σ²`、证据越多后验越窄、后验均值落在观测极值间、运动频率/BMI 分档单调性、21 字段映射为 17 条观测且缺失维度不伪造证据、事件日期不篡改速率 | 公式有闭式解，能精确断言而不只是"看起来合理" |
| 事件重放单测 | 空事件、乱序按 version 重放、重复提交只覆盖本步字段、未知字段不污染形状 | 证明事件流是状态的充分来源 |
| 校验单测 | 字符串数字、`NaN`/`Infinity`、0/负数/越界、未知字段注入、非法枚举、极端 BMI、缺失字段、目标方向与语义冲突、一致性规则报错的数值化文案与跨步定位 | 纯数值 fuzz 抓不到「目标 80kg 却选减脂」，也抓不到「报错指向无法修改的当步」 |
| 实体 / 值对象 | 状态机迁移、版本递增、计算后禁改、订阅过期/退款判定 | 状态一致性是恢复与鉴权的基础 |
| 用例单测 | 非会员白名单键集合精确断言（含 `explain` / `inputHash` 不得出现）、过期回落、支付幂等重放与金额校验 | 固定时钟 + 内存端口快速验证编排 |
| 真实 PG 集成 | 完整 funnel + 支付闭环、DB 有曲线而 API 不给非会员、中断恢复、乱序/重复、并发 409 与重试、10 类非法注入、自选 ID 拒绝、过期/退款回落、金额错误/未评估支付/幂等键串用/未知会话；**新增**：事件时间线重放一致、流程定义/访问策略自证、贝叶斯解释链与置信带落库、输入指纹复算稳定、`Idempotency-Key` 重放与换体冲突；6 步配置驱动定义与校验一致性、目标冲突在提交当场拒绝、六步档案比三步证据更多/后验更窄/完整度更高 | 只有真实 DB + HTTP 才能证明 SQL、事务、乐观锁与序列化层协同正确 |

**暂未覆盖**：① 真实支付网关验签与异步重试（题目为模拟支付，止于金额/币种/状态/幂等键）；② Playwright 浏览器 E2E（前端非评分重点，前端流程经同一 HTTP 接口的集成测试间接验证并人工走查）；③ 并发压测与性能基准（重点在正确性）；④ 数据库故障注入（依赖 PG 自身事务保证）。

---

## 六、AI 使用复盘

**协作方式**：① 让 AI 起草首版表结构，人工补 `version` 乐观锁、`amount_cents` 整数分、`status + expires_at` 复合订阅模型与 `event_id` 幂等键，统一到 `001_init.sql` 作为唯一真相；② 全部类型由 `domain/schemas/` 的 Zod Schema 经 `z.infer` 推导，AI 批量生成 barrel / 控制器 / 路由样板，再用 ESLint 分层规则与架构守卫测试机械拦截越界引用；③ 让 AI 生成边界值清单（0、负数、NaN、Infinity、字符串数字、越界枚举），人工补**语义边界**（目标体重与所选目标冲突、目标差超体重 50%、BMI 组合越界）再展开为参数化用例，集成测试坚持真实 PG 而非全 mock；④ `seed:demo` 复用 `HealthEvaluator` 生成演示结果而非手写假 JSON，保证演示数据与算法演进同步。

**第二轮迭代（贝叶斯 + 工程可观测性）**：先让 AI 解析参考竞品页面的 SSR 配置，还原出 49 屏问卷、条件树与"示意曲线"文案，据此确定"把不确定性从免责声明变成可计算中间量"的方向；再由 AI 起草正态共轭更新函数与 Zod 解释链形状，人工补上**保守下分位数决策**、限幅/52 周封顶、证据噪声的启发式标定与免责声明，并坚持用闭式解单测而非"输出看起来合理"。事件表、幂等表与增量迁移由 AI 生成初稿，人工补 `version` 排序重放、`request_fingerprint` 冲突语义与 `ADD COLUMN IF NOT EXISTS` 的线上兼容；所有新增行为都先写集成测试再落地。

**第三轮迭代（数据全面性与流程引擎）**：人工判断"3 步算不出可信结果"后，让 AI 从竞品 49 屏里挑出真正影响能量消耗与依从性的维度，扩成 6 步 21 字段，并把字段元数据收敛为一份 `FLOW_DEFINITION`：前端渲染、Zod 校验、输入快照与贝叶斯证据映射同源。AI 起草 `extended_data JSONB` 迁移与配置驱动前端，人工补上「增强步骤可选但前端引导」「`eventDate`/`targetAreas` 明确排除在公式外」「`uncertaintyReduction` 量化完整度」「跨字段规则前置到 `POST /steps`」四条判断，并先写"六步比三步后验更窄"的用例再落地。

**第四轮迭代（目标方向与目标体重的一致性）**：上线走查发现「回退第 1 步改目标方向」会因为已存的目标体重触发跨字段 400，而错误字段 `targetWeightKg` 属于第 2 步，前端在当步既看不到该输入框、也不跳转，用户被卡死。人工判断根因是**两个"目标"概念未分离 + 错误字段与当前步骤错配**：把第 1 步的 `goal` 明确为「目标方向」（只定方向）、第 2 步的 `targetWeightKg` 明确为唯一的体重数值目标，并把 3 条一致性规则（减脂至少低 0.1 kg / 增重至少高 0.1 kg / 维持差值 ≤ 2 kg）下发到 `FLOW_DEFINITION.consistency`，服务端校验、报错文案、前端联动提示与提交前预检共用同一份定义。服务端报错改为带数值的可操作文案；前端把字段 id 映射为中文标签、按 `details` 定位到出错字段所在步骤自动跳转，并在「身体数据」步按当前体重实时给出建议范围与输入约束。**关键回归修正**：第一版把跨字段冲突也放在「基本信息」步拒绝，等于「让你去第 2 步修却不让你离开第 1 步」，形成新的死循环；现改为方向变更在第 1 步一律放行，冲突只在能修改目标体重的第 2 步拒绝，计算前再由 `validateCompleteProfile` 全量兜底。新增 2 个用例（配置驱动报错文案、方向变更可前进且冲突只在第 2 步修好）后落地。

**一次明确否决的 AI 方案**：AI 最初把脱敏测试写成 `expect(result.projection).toBeUndefined()`。我否决了它——该断言**无法区分「服务端真做了脱敏」与「结果压根没算出来 / 前端藏了字段 / 序列化漏了」**，实现有 bug 也会假绿。改为两条更强验证：精确断言非会员响应 `Object.keys` 白名单且 `not.toHaveProperty('projection')`，并直接查 `assessment_results.projection` 证明数据库里完整曲线确实存在；测的是「数据存在但被服务端有意识拦截」。同时否决了「`subscription_status` 用 boolean 且信任请求体 `userId`」——无法表达过期/退款且存在越权风险，改为服务端生成 `sessionId` + 状态与到期时间复合判定。第二轮还否决了「直接取后验均值 μ_post 当预测速率」——均值会系统性高估达成速度，与"避免错误医学建议"冲突；改为后验单侧下分位数并在 `explain.decision` 里显式记录 `clampedTo`。

---

## 七、部署

已上线链接即上文地址，0 元：Neon Free（PG 18，新加坡）+ WorkBuddy 应用发布（单端口 HTTP 服务）。连接串仅存于本地 `server/.env`，已被 `.gitignore` 忽略；`neon connection-string --pooled` 取带 `-pooler` 的串，在线上库执行 `npm run migrate` 与 `npm run seed:demo` 后发布，构建命令 `cd server && npm run build && npm start`。备选：[render.com](https://render.com) 用 `render.yaml` Blueprint 重建（需自行填 `DATABASE_URL`，免费层闲置 15 分钟休眠、冷启动 30–60 秒）。
