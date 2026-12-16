# AGENTS.md — 红果短剧 Web 项目协作约定

本文件供 AI Agent 与开发者阅读。操作前先读这里，尤其是「硬性规则」。

## 1. 项目定位

- 这是 `jackotom/hongguo-drama`（GPL-3.0-only）的 **Web 形态重新实现**，不是 Electron 桌面端的 1:1 移植。
- 目标：用 Schema 驱动的 Vue 3 Web 应用 + Node BFF，复刻「搜索 → 详情 → 选集 → 播放」主链路。
- 不移植 Electron/桌面端周边（下载、FFmpeg、弹幕、自动更新、安装包）。
- 本项目自建用户模块，支持账号密码 / TOTP 二选一登录；不接入上游账号，不使用付费绕过或 DRM 绕过能力；只访问官方公开接口与匿名设备身份。
- 当前版本 `0.26.0`；Schema 文档版本 `SCHEMA_VERSION = '1.6.0'`。

## 2. 技术栈与目录

```text
packages/core       @hongguo/core        框架无关的解析核心（端口 + providers + service 编排）
packages/schema     @hongguo/schema       12 份页面 Schema、动作、节点注册表、版本校验
packages/signing    @hongguo/signing      Node-only 设备注册、V5 签名、解密与媒体代理
packages/client     @hongguo/client       浏览器/BFF REST 客户端（BffClient）
apps/server         @hongguo/server       Express BFF（/api/*，缓存 / 限流 / SSRF 防护；`src/community/` 为独立社区模块）
apps/web            @hongguo/web          Vue 3 + Vite + Pinia + Tailwind 前端
services/python-decoder                   Python SDK 解码 sidecar（stdio JSON 行，不监听端口）
scripts                                   启动/停止/检查/验收脚本（.mjs）
modelscope                                 魔搭创空间专用 Dockerfile / ms_deploy.json
docs                                       VitePress 文档（docs-manage 规范管理）
Dockerfile / docker-compose.yml           单镜像部署与 compose 编排（见 docs/guides/02）
```

Node ≥ 22.5，pnpm ≥ 11（`packageManager: pnpm@12.15.0`），TypeScript strict + ESM + NodeNext，测试用 `node:test` + `tsx`。

## 3. 常用命令

```bash
pnpm dev              # 一键开发：准备 Python 环境 + BFF(8787) + Web(5173)
pnpm start            # 一键生产：BFF 托管 apps/web/dist（8787）
pnpm stop             # 停止本项目所有服务（BFF/Vite/tsx/Python sidecar）
pnpm run stop:dry     # 只列出将被停止的进程

pnpm run build:packages  # 仅构建 packages/*（修改 packages 源码后必须执行）
pnpm run build           # packages + server 类型检查 + web 构建
pnpm test                # 全仓单测：core 62 + schema 16 + signing 69 + server 4 + web 14 = 165
pnpm run typecheck       # 全仓类型检查
pnpm run check:port      # 静态核对原项目移植进度（不启动服务）
pnpm run check:decoder   # 仅检查/准备 Python 解码环境
pnpm run check:degradation # 后端故障注入检测（内存 stub SDK/V5/公开全挂，不启动服务）
pnpm run verify:e2e      # 端到端验收（搜索/详情/续作/SDK/解密/取源耗时）
pnpm run check:signed    # 逐路由诊断 V5 签名链路（不打印 URL/身份/密钥）
pnpm run docs:dev / docs:build / docs:preview

pnpm run docker:up    # docker compose up -d --build
pnpm run docker:down  # 停止并删除容器，保留 hongguo-data 卷
pnpm run docker:logs
pnpm run deploy:modelscope           # 推送到魔搭创空间（需 MODEL_SCOPE_* / AUTH_SECRET）
pnpm run deploy:modelscope -- --dry-run  # 仅离线自检，不调用 API、不推送
```

- 端口：BFF `8787`，Web `5173`；魔搭创空间固定 `7860`。Python sidecar 不监听端口。
- `pnpm test` 依赖各包的 `dist`（signing 测试从 `@hongguo/core/dist` 导入）；**新 clone 或未构建时先 `pnpm run build:packages`**，否则会报 `ERR_MODULE_NOT_FOUND`。

## 4. 架构边界

### 4.1 端口与适配器

- `core` 只依赖端口（`src/ports.ts`）：`HttpClient`、`CachePort`、`Clock`、`Logger`、`CryptoPort`；不依赖 Node/浏览器 API。
- Node 适配器在 `src/node.ts`（`redirect: 'manual'` 阻断重定向 SSRF），浏览器适配器在 `src/browser.ts`（剥离受限头）。
- 主入口 `src/index.ts` 保持窄导出，避免把 core 全量打进 web bundle；新增端口/适配器要同步 `index.ts` 与 `types.ts`。
- 新 provider 放 `packages/core/src/providers/`，只在 `service.ts` 中按 `source` 分派；外部源保持动态导入。

### 4.2 Schema 运行时

- `packages/schema/src/pages.ts` 定义 8 个页面：`home`、`catalog`、`search`、`detail`、`play`、`library`、`editor`、`settings`；`/history` 重定向到 `/library?tab=history`。
- `apps/web` 的所有路由都复用 `SchemaPage.vue`，通过 `props.schemaId` 选择 schema；`App.vue` 用 `<KeepAlive :max="8">` 按路由名缓存。
- 渲染管线：`when → repeat → props → on → slots`；`registry.ts` 把节点 `type` 映射到 Vue 组件；`data-sources.ts` 把命名数据源映射到 Pinia store。新增页面通常只改 `pages.ts`。
- 远程/编辑器的 schema 必须先经 `validatePageSchema()` / `validateSchemaDocument()` 校验；危险节点类型（`script`/`iframe`/`v-html` 等）被拒绝。

### 4.3 BFF 取源链路

- `apps/server/src/app.ts` 创建 Express app：`await createApp(options)` 返回 `{ app, api, pythonDecoder, user }`（异步等待用户库迁移）。`api = signed.wrap(baseApi)`。
- `/api/*` 路由（只读或幂等查询）：
  - 基础设施：`/api/health`、`/api/config`、`/api/schemas`、`/api/media/:token`（Range 解密代理，先于限流注册）
  - 数据路由：`/api/catalog`、`/api/search`、`/api/detail/:seriesId`、`/api/new-releases`、`/api/suggest`、`/api/series/search`、`/api/series/sequels/:seriesId`、`/api/series/plan/:seriesId`、`POST /api/series/related`、`/api/play`
  - 数据路由挂 `Cache-Control: public, max-age=30, stale-while-revalidate=300`；ETag 中间件对 JSON 生成 SHA-1 强 ETag，`If-None-Match` 命中返回 304。
  - 社区路由（独立模块，默认关闭）：`/.well-known/hongguo-node`、`/api/community/nodeinfo|instances|peers|ingest|feed`；私有共享设置 `/api/me/community-share/*` 走会话 + CSRF + `no-store`。社区模块不 import `user/`，只经 `community-bridge.ts` 获取身份与收藏/历史只读流。
- 私有路由：`/api/auth/*`（注册、密码/TOTP 登录、TOTP 绑定、登出、当前用户）、`/api/me/library`、`/api/admin/users`、`DELETE /api/admin/users/:id`、`/api/admin/migrations`、`POST /api/admin/migrations/run`、`/api/admin/users/:id/library`，统一 `no-store`、跳过 ETag、会话 + CSRF 保护。
  - 用户库 Schema 由 `umzug` 调度：`apps/server/src/migrations.ts` 提供基于 `schema_migrations` 的自定义存储与单事务包装，启动时按 ID 升序执行 `apps/server/src/user/migrations.ts`；失败回滚并抛出带 `migrationId` 的 `MigrationError`。
- 播放取源顺序：**Python SDK 解码 → V5 签名路由 → 公开 fallback**；SDK 关闭时退回 V5 优先。成功结果缓存 45 秒（key `vid|quality`，LRU 64），任一失败自动降级，不抛 5xx。
- 搜索链路：官网公开搜索失败 → App 签名搜索；两者皆失败才抛错。近期上新失败返回 `[]`。
- 全集列表：签名 App `POST /novel/player/video_detail/v1/` 由 `episodeListPort` 注入 core，与公开前 5 集按 `vid_index` 合并。
- 相关源码：`apps/server/src/signed-playback.ts`（`createSignedPlaybackBridge`）、`apps/server/src/python-decoder.ts`（`createPythonDecoder`，spawn `decode_service.py`）。

### 4.4 Python sidecar

- `services/python-decoder/decode_service.py` 是 stdio JSON 行包装，协议实现在 `resolve_cli.py`（`serve()` / `SdkSession`）；不监听端口。
- 材料（`.so` / config）来自官方 APK 且 hash 固定；cache 在系统临时目录，可用 `PYTHON_DECODER_CACHE_DIR` 覆盖。
- 材料 hash 校验失败一律降级公开片源；venv 由 `scripts/ensure-python-decoder.mjs` 幂等准备。

## 5. 配置与环境变量

- BFF 启动时加载 `.env`（内置轻量解析，无 dotenv 依赖）：从当前目录向上逐级查找，直到 `pnpm-workspace.yaml` 所在工作区根；**显式 `process.env` 优先，`.env` 仅填充缺失键**。Docker/ModelScope 仍以注入的环境变量/Secrets 为准；Vite 侧 `VITE_*` 仍由 Vite 自身加载。
- `apps/server/src/index.ts` 与 `app.ts` 读取：
  - `PORT` = `8787`、`HOST` = `0.0.0.0`、`ALLOWED_ORIGINS` = 空（逗号分隔）
  - `CACHE_DB` = 空（内存缓存；非空则 SQLite）；`USER_DB` 默认 `/data/user.sqlite`（Docker）或 `data/user.sqlite`（本地），存用户与收藏/历史
  - `AUTH_ENABLED` / `ALLOW_REGISTRATION` 默认 `true`；`AUTH_SECRET` 为空时只启用账号密码登录，TOTP 绑定与登录不可用
  - `SIGNED_PLAYBACK_ENABLED` / `PYTHON_DECODER_ENABLED` / `PLAY_RETRY_ENABLED` 默认 `true`，仅显式 `0`/`false` 关闭（`PLAY_RETRY_ENABLED` 控制播放链路全部失败后的整链重试）
  - `LOG_LEVEL` = `info`（`debug`/`info`/`warn`/`error`，ISO 时间戳）
  - `PYTHON_BIN` = 未设则 `python`；`PYTHON_DECODER_CACHE_DIR` 见 4.4
- 社区：`COMMUNITY_ENABLED` 默认 `false`；`COMMUNITY_DB` 默认 `/data/community.sqlite` 或 `data/community.sqlite`；`COMMUNITY_SEEDS` 逗号分隔 HTTPS 种子；`COMMUNITY_TRACKERS` / `COMMUNITY_TRACKERS_URL` 配置静态或动态 tracker 列表；`COMMUNITY_BASE_URL` 对外 HTTPS 地址；`COMMUNITY_INSTANCE_ID` 可选。除 `COMMUNITY_DB` / `COMMUNITY_INSTANCE_ID` / `AUTH_SECRET` 外均可由 `community.sqlite` 持久化并在管理员后台热更新；用户级共享私钥与实例 announce 私钥用 `AUTH_SECRET` 加密，未配置时共享与签名 announce 不可用。
- Web：`VITE_API_BASE` 默认空字符串（相对路径 / 同源）；设置页 `apiBase` 可覆盖。
- Docker：额外有 `HOST_PORT`、`IMAGE_TAG`、`TZ`、`APT_MIRROR`、`PIP_MIRROR`；数据落在 `hongguo-data` 卷（`/data/cache.sqlite`、`/data/python-decoder`）。
- ModelScope：创空间固定 `7860`，数据落 `/mnt/workspace`（`cache.sqlite`、`user.sqlite`、`python-decoder`）；`AUTH_SECRET` 等敏感项经 Secrets API 注入，配置模板见 `.env.modelscope.example`（[24 号方案](./docs/plans/24-ModelScope创空间部署方案.md)）。

## 6. 硬性规则（必须遵守）

### 6.1 服务与进程

1. **Agent 不得自动启动常驻服务**（dev server、BFF、Vite、Python sidecar 等）。只有用户明确要求时才启动。
2. 测试过程中如果必须启动进程，**测试结束后必须清理**：用 `pnpm stop` 或 `pnpm run stop:dry` 确认无残留。
3. 启动前若端口被占，先让用户确认或执行 `pnpm stop`，不要直接杀无关进程。
4. `pnpm stop` 只清理本项目路径/端口/包名匹配的进程，不要扩大匹配范围误杀其他项目。

### 6.2 文档（docs-manage）

1. 创建/更新 `docs/` 下任何 Markdown 前，**先加载 `docs-manage` skill**。
2. 方案类文档放 `docs/plans/`，持续维护文档放 `docs/architecture|guides|references/`。
3. 文档必须包含「本页信息 / 变更历史 / 关联文档」；每次更新追加变更历史并提升版本号。
4. 新增文档必须同步 `docs/README.md`（目录树 + 一览 + 执行进度）和 `docs/.vitepress/config.mts`；VitePress 配置后缀是 **`.mts`**，不是 `.ts`。
5. 方案生命周期：📋 待执行 → 🚧 进行中 → 🏁 已完成（或 ⏳ 已归档）。
6. 长期跟踪文档：`docs/references/02-原项目移植进度跟踪.md`；校验命令 `pnpm run check:port`。
7. 修改功能后，同步更新 `docs/references/02-原项目移植进度跟踪.md` 与相关方案文档（含 `docs/README.md` 版本关联表）。
8. 侧边栏校验命令：`python .codebuddy/skills/docs-manage/scripts/sync_sidebar.py`（docs-manage skill 自带脚本，无遗漏输出 `[ok]`；`--append` 仅用于自动追加后人工复核分组）。

### 6.3 安全与边界

- 设备身份、签名头、密钥、Cookie 内容、完整媒体 URL **不得写入日志或下发前端脚本**。会话仅经 httpOnly Cookie 传递，前端只拿 CSRF token。日志只记错误码/阶段。
- 用户密码用 `scrypt` 加盐哈希；TOTP 密钥用 `AUTH_SECRET` 做 AES-256-GCM 加密；动态码单次消费；私有接口 `no-store` 且跳过 ETag；写接口校验 CSRF 与归属。
- 所有外部请求走 Host 白名单、`redirect: 'manual'`、响应体积上限；SSRF 防护不可关闭。
- 前端只能拿到 `/api/media/:token` 这类不透明代理地址。
- Python sidecar 只用 stdio，不开网络监听；设备材料按 hash 校验，失败一律降级公开片源。
- 不引入 Electron 依赖；不把 Node-only 代码（`@hongguo/signing`）打进 web 包。
- 页面数据来自服务端渲染的 `_ROUTER_DATA` 内联 JSON，用花括号匹配 + `JSON.parse` 提取，**绝不执行远程脚本**。

### 6.4 代码约定

- 测试文件命名 `*.test.ts`，放对应包的 `test/`，用 `node:assert/strict` + `node:test`。
- 不写「只证明夹具自己正确」的测试；上游响应形状变化时必须用实抓原文做夹具。
- 偏好/设置写入 Pinia store 并持久化到 `localStorage`；新字段要先在 `sanitize()` 中做类型收窄。
- 播放体验相关改动（预加载、连播、倍速、音量、进度、全屏）优先在 schema + Pinia 层实现，避免在 `VideoPlayer` 内堆叠特例。

## 7. 关键实现事实

- 官网公开页 `vid_list` 已改为令牌 ID（`v1_*`）且客人态只给前 5 集；`episode_cnt` 只是总集数标注，解析为 `announcedTotal`。
- `series_id` / `vid` 是 19 位数字，JSON 解析前必须用 `preserveLargeIntegers()` 转字符串，否则丢精度。
- `locked` 只取自上游 `disable_play`，**不因为「不在公开前 5 集」就锁住**。
- 公开令牌集带 `appVid`（同集 App 数字 vid），`findAppVid()` 做映射，使前 5 集也走 SDK 解码。
- V5 签名 preload 路由返回的 `video_model` 是 JSON 字符串、内层 `video_list` 可能是数组（360p–1080p 五档 + `spade_a`）；`parseSignedPlayResponse()` 同时兼容对象与数组两种形态。
- 真实剧集 `7711182077240036377` 第 1/6/100/311 集均可解析 1080p HEVC 并经媒体代理解密播放。
- 清晰度档位 `auto/1080p/720p/540p/480p/360p` 已贯通到取源参数且不静默降级；播放中无缝切换仍属待完善。
- 自建用户模块（账号密码 / TOTP 二选一登录、服务端收藏/历史同步、管理员后台）已纳入范围；上游账号、付费、DRM 绕过仍不在范围内。详见 `docs/plans/21-用户模块与多端同步方案.md` 与 `docs/references/02-原项目移植进度跟踪.md`。
- 社区模块（[26 号方案](./docs/plans/26-社区发现与共享模块方案.md)）默认关闭：多种子 HTTPS Gossip 发现 + 用户授权发布收藏/历史；社区身份为 `instanceId + subjectId`，不含原始用户名；不提供跨实例 SQLite 查询。

## 8. 排障入口

| 现象 | 先看 |
|---|---|
| `pnpm test` 报 `ERR_MODULE_NOT_FOUND` | 先 `pnpm run build:packages`，再 `pnpm test` |
| 播放中上游全挂、播放器消失 | `pnpm run check:degradation`；`play:stale-fallback` 日志；`docs/plans/23` 3.1 / 3.5 |
| 详情只有 5 集 | `/api/config` 的 `signedPlayback` 是否为 true；`detail:episode-list-merged` 日志 |
| 第 6 集起播不了 | `/api/config` 的 `pythonDecoder`；日志中的 `PYTHON_DECODER_*` / `EMPTY_RESPONSE` |
| 签名路由解析出 0 个 option | `parseSignedPlayResponse` 对 `video_model` 字符串 / `video_list` 数组的兼容；`LOG_LEVEL=debug` 的 `play:bridge-*` |
| Python 环境异常 | `pnpm run check:decoder`；`services/python-decoder/.venv` |
| 服务残留 | `pnpm run stop:dry` → `pnpm stop` |
| Docker 部署异常 | `pnpm run docker:logs`；`docs/guides/02-Docker部署与compose管理.md` |
| 魔搭部署异常 | `pnpm run deploy:modelscope -- --dry-run`；创空间 build/run 日志；`docs/guides/02` §11 |
| 文档构建失败 | `docs/.vitepress/config.mts` 链接与文件是否一致 |
| 移植进度问题 | `pnpm run check:port` + `docs/references/02-原项目移植进度跟踪.md` |

更多排障见 `docs/guides/01-本地开发与运行.md`。

## 9. 当前状态快照（2026-12-16）

- 版本 `0.34.0`，Schema `1.7.0`，文档版本关联 v1.124.0。
- 测试 **210/210**（core 65 + schema 17 + signing 69 + server 14 + web 45，构建后）。
- 核心取数链路 ~96%，播放签名/容错/清晰度 ~90%，原项目整体功能面 ~30–40%。
- 已完成：13 页 Schema 路由（含独立注册页与社区页）、首页 5 tab + 分类列表、搜索联想、全集分集、续作查找、播放页 30 集区间选集、自动连播 + 下一集预加载、倍速/音量/进度记忆、网页全屏、「我的」页收藏/历史双 tab 时间轴、追剧更新、全局 Toast 与加载指示、KeepAlive + BFF ETag 缓存、Docker 单镜像部署、账号密码 / TOTP 二选一登录、服务端收藏/历史同步、管理员后台与用户库 Schema 迁移管理、上游全链路故障播放降级与后端故障注入检测、ModelScope 创空间部署产物（7860 / Secrets / `/mnt/workspace`）、独立社区模块、动态 trackerlist / 每实例 rendezvous、实例签名 announce 与用户授权发布/撤销。
- 明确待完善：播放中无缝清晰度切换（`docs/plans/01` 步骤 10 仍为 🚧）、`docs/plans/16` 收尾步骤待执行、双浏览器人工同步验收待用户确认、ModelScope 线上部署与验收待执行（[24 号方案](./docs/plans/24-ModelScope创空间部署方案.md)）、社区线上 trackerlist/种子配置与双实例公网发现验收待执行（[26 号方案](./docs/plans/26-社区发现与共享模块方案.md)）。
