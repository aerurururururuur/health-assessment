# 数据库迁移

按文件名升序执行 `*.sql`，执行记录保存在 `schema_migrations` 表，重复运行安全（0 pending）。

```bash
npm run migrate
```

新增结构变更时新建 `NNN_description.sql`，不要修改已应用的迁移文件。CI 在全新空库上跑全链条，暴露顺序缺陷。
