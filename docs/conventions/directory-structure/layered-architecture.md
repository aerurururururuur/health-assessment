# 分层

模块按四层组织：表现层 → 应用层 → 领域层 ← 基础设施层。

## 规则

- 领域层：实体、值对象、schema、领域服务、端口；可以 import zod，零其他框架依赖、零 I/O。
- 应用层：用例编排、事务、权限，不直接调 DB/网络。
- 表现层：HTTP 控制器、CLI，零业务逻辑。
- 基础设施层：DB 实现、API 客户端。

## 反例

```ts
// 领域层 import 了数据库驱动
import { getPool } from '../../infrastructure/pg-pool.js'
```

## 正例

```ts
// domain/ports/session-repository.port.ts
export interface SessionRepository {
  findById(id: string): Promise<AssessmentSession | null>
}
```

每个模块根放 `compose.ts`（组合根）与 `index.ts`（barrel）。
