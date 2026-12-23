# 数据库 Schema

> 表结构的唯一真相是 [scripts/prod/migrations/](../../scripts/prod/migrations/001_init.sql)；本页说明关系与不变量。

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

## 关系与不变量

- `assessment_sessions.id` 是匿名身份主键，由服务端生成；所有子表通过 `session_id` 外键级联。
- `version` 支撑分步保存的乐观锁，避免并发更新互相覆盖。
- `assessment_results.projection` 存完整预测曲线；非会员脱敏发生在应用层白名单投影，不另建一张「脱敏结果表」，保证数据只有一份。
- `payment_events.event_id` 是幂等键；回调与订阅激活须在同一事务内完成。
