# 投递材料目录

| 文件 | 用途 |
|---|---|
| `【姓名】_全栈挑战_20261223.md` | 主投递文档，按题目命名格式；独立可读，含全部 5 类交付物 |
| `邮件正文.txt` | 可直接复制进邮件的收件人、主题与正文 |

## 投递前必做

1. 把两处「【姓名】」替换为本人姓名：**主文档文件名**、**主文档标题与落款**、**邮件主题与落款**。
2. 四个收件人都要发：`jin@arkon-tech.com`、`bin@arkon-tech.com`、`joey@arkon-tech.com`、`rip@arkon-tech.com`。
3. 邮件里给出的线上链接必须带 `?sharecode=65BCZUQO2O`，裸域名会 403。
4. 别在演示会话上直接调 `/pay`：`demo-free-session` 被支付后会变成已付费，破坏付费前后对比；完整 cURL 用新建会话的 `SID`。

## 内容与验收状态

- 线上链接：https://health-assessment-75947.app.workbuddy.host/?sharecode=65BCZUQO2O （funnel + 模拟支付全流程已验收）
- 仓库：https://github.com/aerurururururuur/health-assessment.git （`main`）
- 已支付测试 sessionId：`demo-paid-session`；脱敏对照 `demo-free-session`
- 测试：55/55 通过，`npm test` / `npm run check`；CI 徽章见仓库 README 顶部
- 主文档第二节为「设计判断（对照参考竞品）」：6 步 21 字段配置驱动流程、17 条证据的贝叶斯共轭速率推断与数据完整度量化、事件溯源、结果可复现、双层幂等与字段级脱敏自证，均附线上可重放证据
- 主文档各章节对应题目「五、交付物」1–5 项，末节为投递清单
