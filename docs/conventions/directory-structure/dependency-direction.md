# 依赖方向不可逆

依赖只允许从外向内，基础设施层通过实现领域端口被组合根注入。

| 层 | 可 import | 禁止 import |
|---|---|---|
| domain | zod、同层 | express、pg、node:*、application、infrastructure |
| application | domain（端口、实体、Schema） | express、pg、infrastructure |
| presentation | application、domain/schemas | infrastructure |
| infrastructure | domain（端口、Schema） | application、presentation |

组合根 `compose.ts` 是唯一允许同时引用四层的地方。守卫见 `server/src/tests/architecture/`。
