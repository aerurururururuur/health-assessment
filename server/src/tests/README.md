# 测试布局

- `src/tests/architecture/` —— 分层依赖与单一真实来源守卫，失败必须修。
- `src/modules/**/domain/**/*.test.ts` —— 算法、Validator、实体与值对象单测，零 I/O。
- `src/modules/**/application/**/*.test.ts` —— 用例编排单测，使用固定时钟与内存端口替身。
- `src/tests/integration/assessment-flow.test.ts` —— 真实 PostgreSQL + HTTP 端到端集成测试（需配置 `DATABASE_URL` 或 `TEST_DATABASE_URL`；仅允许 `test|ci` 库）。

一键运行：`cd server && npm test`（未配置数据库时集成测试显式跳过，其余照跑）；全量：`DATABASE_URL=postgres://.../health_assessment_test npm test`；完整门禁：`npm run check`。
