# 四层架构

表现层（presentation）→ 应用层（application）→ 领域层（domain）← 基础设施层（infrastructure）。

- **领域层**：实体、值对象、Schema、领域服务、Validator、端口。可 import `zod`，零其他框架依赖、零 I/O。
- **应用层**：用例编排、事务、权限，不直接调 DB/网络，只依赖端口。
- **表现层**：HTTP 控制器、路由、中间件，零业务逻辑。
- **基础设施层**：DB 实现、外部 API 客户端，实现领域端口。

依赖方向不可逆，由 `server/.eslintrc.cjs` 与 `server/src/tests/architecture/` 守卫强制。
