# 单一真实来源（SSOT）

每个数据概念只有一份定义，永不产生「分叉」或「各自维护的版本」。

## 规则

- 数据形状唯一真理源是 `domain/schemas/` 的 Zod Schema，类型 `z.infer` 推导，禁止手写 `interface`/`type` 定义数据形状。
- 跨边界数据进领域/应用层前必须 `.parse()`，禁止 `as` 绕过。
- 对外转换走唯一管道，消费者只读产物。
- 修改走实体业务方法，持久化走仓储接口。
- Schema 定义形状，业务规则由 Validator 承担；领域内数据一律包装成类（实体 / 值对象）。

## 反例

```ts
export interface User { id: string }
export type UserInfo = { id: string }
```

## 正例

```ts
export const UserSchema = z.object({ id: z.string() })
export type User = z.infer<typeof UserSchema>
const user = UserSchema.parse(raw)
```
