# 漫游日记（威海）— 10 分钟复现指南

单城市（威海）行程规划 PC Web 应用：管理行程与按天行程项，并在已关联景点的行程项行内提供“仅依据已核验景区政策资料”的问答。技术栈为 Astro 7（`output: 'server'` + `@astrojs/node`）、Node 内置 `node:sqlite`、本地 JSON 向量索引 + 硅基流动 `BAAI/bge-m3` + DeepSeek 兼容对话模型。

> 所有命令均在应用工程目录 **`roamday/roamday-weihai/`** 下执行（不是项目根目录，否则 pnpm 会报 `ERR_PNPM_NO_IMPORTER_MANIFEST_FOUND`）。

## 一键脚本（Windows 首选，先看这里）

项目根目录（与 `README.md` 同级）提供两个批处理脚本，可一键完成初始化与启动，**推荐优先使用**：

| 脚本 | 作用 |
|---|---|
| `setup.bat` | 缺少依赖时自动执行 `pnpm.cmd install`，随后执行 `pnpm.cmd setup`：生成 `.env`（不覆盖已有文件），并检查 Node 版本、问答 Key、语料与索引、测试文件是否齐全 |
| `start.bat` | 先执行 `setup.bat` 完成初始化与自检，再直接启动开发服务 <http://localhost:4321> |

在解压后的项目根目录（`22524272608-冯松昊-漫游日记（威海）/`）执行，或直接双击：

```powershell
.\setup.bat
.\start.bat
```

> 脚本启动后若 `.env` 中尚未填写 `SILICONFLOW_API_KEY` 与 `DEEPSEEK_API_KEY`，行程 CRUD 与页面仍可正常使用，政策问答会按设计显示“服务不可用”并降级；如需体验完整问答，请先在生成的 `.env` 中填入 Key 再重新运行 `start.bat`。以下第 1–7 步为不使用脚本时的手动命令流程。

## 1. 环境要求

| 项 | 要求 |
|---|---|
| Node.js | `>= 22.23.4`（`package.json` 的 `engines`；需要内置 `node:sqlite` 与原生 TS 脚本支持） |
| pnpm | 可用即可（用于执行 `package.json` 脚本；Windows PowerShell 下统一使用 `pnpm.cmd`，避免 `pnpm.ps1` 执行策略问题） |
| 操作系统 | Windows / macOS / Linux；本指南命令在 Windows PowerShell 7 与跨平台 shell 均可执行 |
| 网络 | 运行问答或重建索引时需要访问硅基流动与 DeepSeek 接口；离线测试不需要外网 |
| 浏览器 | 现代 PC 浏览器（推荐 Chromium/Edge），视口建议 1366×768 及以上 |

将提交 ZIP 解压后，进入解压得到的项目根目录 `22524272608-冯松昊-漫游日记（威海）/`，其目录结构如下：

```text
22524272608-冯松昊-漫游日记（威海）/
├── docs/                         # 01–08 交付文档与 versions/v1.0、v1.1
├── report/                       # 报告正文草稿
├── 冯松昊22524272608_期末.docx    # 期末报告（Word）
├── README.md                     # 本文件（10 分钟复现指南）
├── setup.bat / start.bat         # 一键初始化与启动脚本
└── roamday/
    ├── roamday-weihai/           # 应用工程（下文命令均在此执行）
    ├── knowledge/                # sources.json、sources/*.md、index/index.json
    └── evidence/                 # S01–S08 运行证据截图
```

> 以下所有命令均先进入解压后的项目根目录 `22524272608-冯松昊-漫游日记（威海）/`，再按步骤中的相对路径执行（例如 `cd roamday/roamday-weihai`）。

## 2. 10 分钟复现步骤

### 第 1 步：进入工程目录并安装依赖

```powershell
cd roamday/roamday-weihai
pnpm.cmd install
```

### 第 2 步：初始化配置并自检（推荐脚本方式）

```powershell
pnpm.cmd setup
```

`scripts/setup.mjs` 会一次性完成以下检查与初始化，避免手工逐项配置：

- 校验 Node.js 版本是否满足 `>= 22.23.4`；
- 若 `.env` 不存在，按 `.env.example` 自动生成 `.env`（已存在则保持不变，不会覆盖已有配置）；
- 检查 `SILICONFLOW_API_KEY`、`DEEPSEEK_API_KEY` 是否已填写（只报告是否配置，不打印密钥内容）；
- 校验 `roamday/knowledge/sources.json` 与 `roamday/knowledge/index/index.json` 是否存在且结构有效；
- 检查自动化测试文件是否齐全，并输出下一步命令。

> 说明：未填写 Key 时脚本不会判定初始化失败，应用仍可启动并正常使用行程 CRUD，政策问答按设计降级为“服务不可用”。

如不使用脚本，也可手动复制配置文件：

```powershell
# Windows PowerShell
Copy-Item .env.example .env
# macOS / Linux
# cp .env.example .env
```

> 说明：包内 `pnpm-workspace.yaml` 已声明 `minimumReleaseAgeExclude`（放行 `astro@7.5.5` 与 `@astrojs/runtime@0.1.7`），使用 pnpm 12 的供应链发布时间校验时不会阻断安装；请保留该文件与 `pnpm-lock.yaml`。

然后编辑 `.env`，至少填写两个 Key（不要在文档、截图、提交记录中写入真实密钥）：

- `SILICONFLOW_API_KEY`：硅基流动向量服务 Key（`kb:ingest` 与问答检索需要）
- `DEEPSEEK_API_KEY`：DeepSeek 兼容对话模型 Key（问答生成需要）

其余变量（`SILICONFLOW_BASE_URL`、`EMBEDDING_MODEL`、`DEEPSEEK_BASE_URL`、`DEEPSEEK_MODEL`、`KB_TOP_K`、`KB_MIN_SCORE`）在 `.env.example` 中已有默认值，可按需修改。可选变量 `ROAMDAY_DB_PATH`（默认 `data/roamday.db`）、`KB_DIR`（默认自动向上查找 `roamday/knowledge`）用于隔离测试数据。`.env` 已被 `.gitignore` 忽略。

### 第 3 步：准备知识库索引

先检查当前索引是否存在且有效：

```powershell
pnpm.cmd kb:check
```

提交包内已包含 `roamday/knowledge/sources.json`、`roamday/knowledge/sources/*.md` 与 `roamday/knowledge/index/index.json`，`kb:check` 实测输出为：`active 来源数：4`、`切片数：22`、`模型：BAAI/bge-m3`、`向量维度：1024`（`kb:check` 要求 `.env` 中 `SILICONFLOW_API_KEY` 非空，未填写时会在校验索引前提示缺少 Key）。

***全新克隆或索引缺失时***（`knowledge/index/` 被 `.gitignore` 忽略）需重建索引；该步骤需要 `.env` 中有效的 `SILICONFLOW_API_KEY`，会消耗硅基流动向量额度：

```powershell
pnpm.cmd kb:ingest
```

> 本轮交付只做了 `pnpm.cmd kb:check`，未重新执行 `pnpm.cmd kb:ingest`（未验证本轮重跑）。若你已有可用索引，可跳过 `kb:ingest` 直接启动。

### 第 4 步：启动开发服务

```powershell
pnpm.cmd dev
```

默认地址 <http://localhost:4321>。首次访问时会在 `roamday/roamday-weihai/data/roamday.db` 自动建表（`trips`、`itinerary_items`）。按 `Ctrl+C` 停止；若以 `astro dev --background` 后台启动，可用 `pnpm.cmd astro dev stop` 停止。

快速走查主流程：

1. 打开 `/trips`：空库显示“还没有任何行程”和“新建第一个行程”；有数据时显示行程卡片。
2. 打开 `/trips/new`：空标题提交应显示“行程标题不能为空”；填合法标题、起止日期、行程预算后回到 `/trips/:id?created=1`。
3. 在 `/trips/:id` 底部“添加行程项”选择景点“刘公岛”、填写日期与费用；该行程项行出现“问漫游向导”按钮。
4. 点击“问漫游向导”，提问 `刘公岛景区门票多少钱？`：先显示“检索中…”，随后出现带引用卡与原文引文的回答（需 `.env` 两个 Key 有效且索引存在）。
5. 提问 `明天刘公岛会不会因大风停航？`：显示“无依据拒答”；清空任一 Key 并重启后提问：显示“服务不可用”和“重试”，期间行程 CRUD 仍可用。
6. 在 `/trips/:id/edit` 点击“删除行程”：出现含行程项数量与“此操作不可恢复”的确认框；确认后回到 `/trips?deleted=1`，旧地址 `/trips/:id` 返回 404 并显示“行程不存在”。

### 第 5 步：构建生产产物

```powershell
pnpm.cmd build
```

实测（2026-12-30 复核）：Astro 7.5.5 `output: "server"`、`@astrojs/node` 构建成功，产物输出到 `roamday/roamday-weihai/dist/`。本地预览可使用 `pnpm.cmd preview` 或 `node dist/server/entry.mjs`。

### 第 6 步：运行自动化测试

```powershell
pnpm.cmd test
```

实际脚本为 `node --test --test-concurrency=1 tests/*.test.mjs`，共 6 个测试文件；本轮复核结果：`tests 28 / pass 28 / fail 0 / cancelled 0 / skipped 0`，耗时约 6.7s。测试使用临时数据库与本地模拟上游，不访问外网，不写入 `data/roamday.db`。

> 运行前请先停止占用 4321 的开发服务（`pnpm.cmd astro dev stop`），否则 Astro 可能因开发服务锁导致测试启动失败。

### 第 7 步：核对数据库

```powershell
pnpm.cmd db:check
```

输出本地 SQLite（默认 `data/roamday.db`）中的行程/行程项计数、每条行程的 `item_count` 与 `total_cost_cents`、每条行程项明细。本轮实测输出 trips 6、itinerary_items 12。若数据库尚未创建，脚本会提示“数据库尚未创建”，先启动应用或调用 `/api/trips` 即可建表。

## 3. 命令清单（与 `package.json` 一致）

| 命令 | 实际脚本 | 说明 |
|---|---|---|
| `pnpm.cmd dev` | `astro dev` | 启动开发服务（默认 4321） |
| `pnpm.cmd build` | `astro build` | 生产构建到 `dist/` |
| `pnpm.cmd preview` | `astro preview` | 预览构建产物 |
| `pnpm.cmd setup` | `node scripts/setup.mjs` | 初始化自检：生成 `.env`、检查 Key/语料/索引/测试并输出下一步指引 |
| `pnpm.cmd db:check` | `node scripts/db-check.mjs` | 输出数据库计数、合计与明细 |
| `pnpm.cmd kb:ingest` | `node --env-file-if-exists=.env scripts/kb-ingest.ts` | 按 `sources.json` 重建向量索引（需 Key） |
| `pnpm.cmd kb:check` | `node --env-file-if-exists=.env scripts/kb-check.ts` | 校验清单与索引一致性 |
| `pnpm.cmd test` | `node --test --test-concurrency=1 tests/*.test.mjs` | 运行全部离线自动化测试 |
| `pnpm.cmd astro` | `astro` | Astro CLI 透传；`pnpm.cmd astro dev stop` 可停止后台开发服务 |

## 4. 常见错误与处理

| 现象 | 原因 | 处理 |
|---|---|---|
| `ERR_PNPM_NO_IMPORTER_MANIFEST_FOUND` / `Command "db:check" not found` | 在仓库根目录执行了 pnpm 命令 | 先 `cd roamday/roamday-weihai` 再执行 |
| `pnpm.cmd test` 启动失败或提示端口/进程被占用 | Astro 开发服务仍在运行并持有锁 | 先 `pnpm.cmd astro dev stop`，再执行 `pnpm.cmd test` |
| 页面显示“服务不可用 / 政策问答暂时不可用” | `.env` 缺少 `SILICONFLOW_API_KEY` 或 `DEEPSEEK_API_KEY`，或索引缺失/损坏，或上游超时/校验失败 | 检查 `.env` 两个 Key 是否为空（不要打印真实值）；执行 `pnpm.cmd kb:check`，缺失则 `pnpm.cmd kb:ingest`；补全后重启 `pnpm.cmd dev`，页面可点“重试”。问答不可用不影响行程 CRUD |
| `pnpm.cmd kb:ingest` 报缺少 Key 或请求失败 | 未填 `SILICONFLOW_API_KEY`、网络不可达或额度不足 | 补齐 Key/网络后重试；或直接使用已有 `roamday/knowledge/index/index.json` |
| `pnpm.cmd kb:check` 报索引缺失/不一致 | `knowledge/index/index.json` 被删除、维度或字段不符 | 执行 `pnpm.cmd kb:ingest` 重建（需 Key） |
| `pnpm.cmd db:check` 提示“数据库尚未创建” | 首次运行尚未访问页面/接口，库文件未建 | 先 `pnpm.cmd dev` 并打开首页/`/trips`，或调用 `/api/trips` 后再检查 |
| 页面能打开但 4321 被占用 | 已有开发服务或其它进程占用端口 | 停止已有服务（`pnpm.cmd astro dev stop`）或改用 `pnpm.cmd astro dev --host 127.0.0.1 --port 4322` |
| Node 版本过低/无法使用 `node:sqlite` | Node < 22.23.4 | 升级 Node 到 `>= 22.23.4` 后重试 |
| Windows 下 `cp` 命令不可用 | PowerShell 无 `cp` 别名语义差异 | 使用 `Copy-Item .env.example .env` |

## 5. 文档与证据入口

- 产品需求：[docs/01-产品需求文档.md](docs/01-产品需求文档.md)（v1.1）
- 技术架构：[docs/02-技术架构文档.md](docs/02-技术架构文档.md)（v1.1）
- 任务规划：[docs/03-任务实施规划.md](docs/03-任务实施规划.md)（v1.1）
- 测试用例与记录：[docs/05-测试用例.md](docs/05-测试用例.md)、[docs/06-测试记录.md](docs/06-测试记录.md)
- 评审门禁：[docs/07-评审门禁记录.md](docs/07-评审门禁记录.md)
- 证据索引：[docs/08-证据索引.md](docs/08-证据索引.md)
- 报告草稿：[report/报告正文草稿.md](report/报告正文草稿.md)
- 运行截图：`roamday/evidence/`（实际存在文件见 `docs/08-证据索引.md`）
