# Schema 是数据形状唯一真理源

所有跨边界数据形状先在 `domain/schemas/` 定义 Zod Schema，类型用 `z.infer` 推导：

```ts
export const SessionSchema = z.object({ id: z.string() })
export type Session = z.infer<typeof SessionSchema>
```

禁止手写 `interface`/`type` 描述数据形状，禁止在 API、DB、文档里各维护一份结构。端口 `interface` 描述的是行为契约，不属于数据形状。
