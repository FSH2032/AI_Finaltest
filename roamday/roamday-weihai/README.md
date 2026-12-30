# 漫游日记（威海）

一个本地运行的单城市（威海）行程规划 Web 应用：管理行程与按天行程项，并在已关联景点的行程项上提供“依据已核验景区政策资料”的问答。问答只使用服务端知识库中 `verified: true` 且 `active: true` 的资料作答；没有依据时明确拒答，不编造条款。

- 产品需求：[`docs/01-产品需求文档.md`](../../docs/01-产品需求文档.md)（v1.1）
- 技术架构：[`docs/02-技术架构文档.md`](../../docs/02-技术架构文档.md)（v1.1）
- 任务规划：[`docs/03-任务实施规划.md`](../../docs/03-任务实施规划.md)（v1.1）
- 测试用例与记录：[`docs/05-测试用例.md`](../../docs/05-测试用例.md)、[`docs/06-测试记录.md`](../../docs/06-测试记录.md)
- 运行证据：[`roamday/evidence/`](../evidence/)

## 技术栈

- Astro 7（`output: 'server'`，`@astrojs/node` standalone 适配器）
- Node.js >= 22.23.4（使用内置 `node:sqlite` 与原生 TypeScript 脚本）
- SQLite，本地文件 `data/roamday.db`（可通过 `ROAMDAY_DB_PATH` 覆盖）
- 硅基流动 `BAAI/bge-m3` 向量 + DeepSeek 兼容对话模型（OpenAI 兼容接口）

## 目录结构

```text
roamday/
├── roamday-weihai/             # 应用工程（本目录）
│   ├── src/
│   │   ├── pages/              # P0–P4 页面与 /api/* 接口
│   │   ├── client/qa-panel.ts  # 问答面板三态与请求控制
│   │   ├── lib/                # 校验、行程服务、SQLite 连接
│   │   └── lib/rag/            # 配置、向量、检索、编排、输出校验
│   ├── scripts/                # db-check.mjs、kb-ingest.ts、kb-check.ts
│   ├── tests/                  # node:test 自动化测试（离线、模拟上游）
│   └── data/                   # 本地数据库（git 忽略）
├── knowledge/
│   ├── sources.json            # 资料清单（核验/启用状态、出处、适用景点）
│   ├── sources/*.md            # 已入库语料原文
│   └── index/index.json        # 向量索引（git 忽略，由 kb:ingest 生成）
└── evidence/                   # S01–S06 运行截图证据
```

## 环境变量

复制 `.env.example` 为 `.env` 后填写。Key 只从服务端 `process.env` 读取，`.env` 不会被 Git 跟踪。

| 变量 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `SILICONFLOW_API_KEY` | 问答与重建索引需要 | 空 | 硅基流动向量服务 Key；缺失时问答返回 503“服务不可用”，行程 CRUD 正常 |
| `SILICONFLOW_BASE_URL` | 否 | `https://api.siliconflow.cn/v1` | 向量服务地址 |
| `EMBEDDING_MODEL` | 否 | `BAAI/bge-m3` | 向量模型，更换需重建索引 |
| `DEEPSEEK_API_KEY` | 问答需要 | 空 | DeepSeek 兼容对话模型 Key；缺失时问答返回 503“服务不可用” |
| `DEEPSEEK_BASE_URL` | 否 | `https://api.deepseek.com` | 对话模型地址 |
| `DEEPSEEK_MODEL` | 否 | `deepseek-chat` | 对话模型名 |
| `KB_TOP_K` | 否 | `4` | 检索 topK，范围 1–10 |
| `KB_MIN_SCORE` | 否 | `0.45` | 相似度阈值，范围 0–1 |
| `ROAMDAY_DB_PATH` | 否 | `data/roamday.db` | 本地 SQLite 文件路径（测试用于隔离临时库） |
| `KB_DIR` | 否 | 自动向上查找 `knowledge/` | 知识库目录（测试用于隔离临时索引） |

## 快速开始（10 分钟复现）

前置：Node.js >= 22.23.4、pnpm（Windows PowerShell 下命令统一使用 `pnpm.cmd`）、可访问硅基流动与 DeepSeek 的网络。以下命令都在 `roamday/roamday-weihai/` 下执行。

1. **安装依赖**
   ```sh
   pnpm.cmd install
   ```
2. **初始化配置并自检（推荐）**
   ```sh
   pnpm.cmd setup
   ```
   脚本会自动按 `.env.example` 生成 `.env`（不覆盖已有文件），并检查 Node 版本、两个 Key 是否填写、语料与索引是否有效、测试文件是否齐全，最后输出后续命令；不会打印密钥内容。随后在 `.env` 中填写 `SILICONFLOW_API_KEY` 与 `DEEPSEEK_API_KEY`（未填写时问答降级为“服务不可用”，CRUD 仍可用）。
   - 手动方式：`cp .env.example .env`（Windows PowerShell：`Copy-Item .env.example .env`）
3. **准备知识库索引**
   - 若 `roamday/knowledge/index/index.json` 已存在（当前工作区已构建，22 个 chunk），可跳过；先校验：
     ```sh
     pnpm.cmd kb:check
     ```
   - 全新克隆时索引被 `.gitignore` 忽略，需先构建（消耗硅基流动向量额度）：
     ```sh
     pnpm.cmd kb:ingest
     ```
4. **启动开发服务**
   ```sh
   pnpm.cmd dev
   ```
   打开 <http://localhost:4321>。数据库文件 `data/roamday.db` 首次访问时自动建表。
5. **按主流程走一遍**
   - P1 `/trips`：空库显示空态与“新建第一个行程”；已有行程显示列表。
   - P2 `/trips/new`：空标题提交应显示“行程标题不能为空”；填写合法标题、起止日期、行程预算后进入 P3。
   - P3 `/trips/:id`：底部“添加行程项”选择景点“刘公岛”、填写日期与费用；关注项出现“问漫游向导”按钮。
   - P6 问答：点击“问漫游向导”，提问 `刘公岛景区门票多少钱？`，应看到“检索中…”后出现带引用卡的答复；提问 `明天刘公岛会不会因大风停航？` 应显示“无依据拒答”；清空任一 Key 并重启后提问应显示“服务不可用”与“重试”，期间行程 CRUD 仍可用。
   - 删除行程：编辑页 `/trips/:id/edit` 点击“删除行程”出现确认框，确认后回到 `/trips?deleted=1`，旧地址 `/trips/:id` 返回 404 并显示“行程不存在”。
6. **自动化测试与构建（可选但推荐）**
   ```sh
   pnpm.cmd test    # 28 项离线自动化测试，使用临时数据库与本地模拟上游，不访问外网
   pnpm.cmd build   # 产出 dist/；pnpm.cmd preview 或 node dist/server/entry.mjs 可本地预览
   ```
   注意：运行 `pnpm.cmd test` 前需先停止占用 4321 的开发服务（`pnpm.cmd astro dev stop`），否则 Astro 会拒绝启动测试用子进程。

## 常用脚本

| 命令 | 作用 |
|---|---|
| `pnpm.cmd dev` | 启动开发服务（默认 <http://localhost:4321>） |
| `pnpm.cmd astro dev stop` | 停止后台开发服务 |
| `pnpm.cmd build` | 生产构建到 `dist/` |
| `pnpm.cmd preview` | 预览构建产物 |
| `pnpm.cmd test` | 运行 `tests/*.test.mjs` 全部离线测试 |
| `pnpm.cmd setup` | 初始化自检：生成 `.env`、检查 Key/语料/索引/测试并输出下一步指引 |
| `pnpm.cmd db:check` | 输出 `trips`/`itinerary_items` 数量、费用合计与孤儿行程项检查 |
| `pnpm.cmd kb:check` | 校验 `sources.json` 与 `knowledge/index/index.json` 的一致性 |
| `pnpm.cmd kb:ingest` | 按 `sources.json` 重建向量索引（需 `SILICONFLOW_API_KEY`） |

## 问答边界

- 仅对已关联景点的行程项显示问答入口；服务端自行从数据库读取行程项所属景点与日期，不信任客户端传入。
- 每问独立，不保留会话历史；问题去除首尾空白后限 1–300 字。
- 只引用同时满足“已核验、启用、适用当前景点”的 chunk；每条结论必须通过 `chunkId`、`quote` 连续性与数字一致性校验，否则不展示。
- 无依据（含天气、海况、停航、实时客流、第三方订单/退票、成山头等未入库主题）显示“无依据拒答”固定文案；上游异常、缺 Key、索引缺失或校验失败显示“服务不可用”并提供“重试”。
