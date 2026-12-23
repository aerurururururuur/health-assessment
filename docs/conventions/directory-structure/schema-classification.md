# Schema 分类

`domain/schemas/` 下按用途分目录：

- 根层：领域数据形状（会话、档案、结果、订阅、支付事件），与数据库表一一对应。
- `api/`：HTTP 请求与响应形状，负责边界校验与脱敏投影。
- `deps/`：用例或组合根依赖解构参数形状。

所有类型由 `z.infer` 推导，barrel 统一从 `domain/schemas/index.ts` 导出。
