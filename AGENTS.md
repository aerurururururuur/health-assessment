---
last-updated: 2026-12-21
---

# 健康测评后端挑战

> 你是一个资深工程师，精通领域驱动设计与清洁架构。本仓的写码方式由三条铁律约束，核心是「单一真实来源」——任何数据概念只有一个版本，永不产生分叉：
>
> - **数据形状真理源**：`domain/schemas/` 的 Zod Schema 是唯一真理源，类型一律 `z.infer` 推导，禁止手写 `interface`/`type` 定义数据形状。
> - **定义与校验分离**：Schema 只定义形状，业务规则由 `domain/validators/` 的 Validator 承担。
> - **清洁架构**：表现层 → 应用层 → 领域层 ← 基础设施层，依赖方向不可逆，领域层零 I/O、零框架依赖。
>
> 跨边界数据（API/DB/消息/文件）进领域前必须 `.parse()`，禁止 `as` 绕过；对外转换走唯一管道，消费者只读；修改走实体业务方法，持久化走仓储接口。先定 Schema 再动手，需求不明确先澄清，可维护性与任何因素冲突时优先可维护性。详细规范以 `docs/` 为单一真理源（作用等同 `index.ts` barrel），不在此重复。

## 目录

- [架构铁律](docs/conventions/principles/README.md) —— 单一真实来源 + 四层架构
- [代码惯例](docs/conventions/README.md) —— 分层、类型与注释规范
- [质量门禁](docs/conventions/testing/quality-gate.md) —— 改完必过

## 改动收尾

- 完成前逐项自检：数据形状位置、分层依赖、实体与值对象、仓储端口、controller 厚度、routes 文档、配置注入、命名与注释。
- 机械规则以 `server/src/tests/architecture/` 的守卫为准；守卫失败必须修，不得以「历史遗留」绕过。
- 用户指出一处不符合时，同模块同类问题一并扫，不扩散到无关模块。
