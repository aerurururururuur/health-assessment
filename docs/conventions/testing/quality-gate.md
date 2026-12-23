# 质量门禁

门禁按子项目跑，根目录 npm 脚本全部 `exit 1`。

```bash
cd server
npx prettier --check 'src/**/*.ts' 'scripts/**/*.ts'
npx tsc --noEmit
npm run lint
npm test
npm run check   # 串联上述四项
```

## 门禁分层

| 层 | 时机 | 内容 |
|---|---|---|
| L1 | pre-commit | lint-staged + prettier |
| L2 | pre-push | `cd server && npm run check` |
| L3 | CI | 门禁全量 + 空库迁移验证 |

## 测试分层

- `src/modules/**/domain/**/*.test.ts` —— 纯算法、Validator、实体单测，零 I/O。
- `src/modules/**/application/**/*.test.ts` —— 用例编排，使用内存端口替身。
- `src/tests/architecture/` —— 分层依赖与 Schema 真理源守卫，失败必须修，不得绕过。
