# 红果短剧 Web

> 把 [hongguo-drama](https://github.com/jackotom/hongguo-drama) 桌面端 `src/native/` 的核心逻辑，重写成可独立运行的 **Schema 驱动** Web 应用。
>
> Vue 3 · Pinia · Vue Router · Tailwind CSS · TypeScript · pnpm workspaces · Express BFF · Python SDK sidecar

## 这是什么

上游是一个 Electron 客户端，真正有价值的业务逻辑集中在 `src/native/`：目录抓取、搜索、分集解析、播放地址解析、请求防护。本项目**不移植 UI 和 Electron 外壳**，只把“拿到数据”和“拿到可播放地址”这两件事重写为不含运行时依赖的纯逻辑，再用一份可序列化的页面描述（schema）驱动整个界面。

播放能力由三层链路保证：**Python SDK 解码（全集 / 1080p）→ V5 签名路由 → 公开 fallback（360p）**，任一层失败自动降级；前端只拿到 `/api/media/:token` 这类不透明代理地址。

```text
packages/core       @hongguo/core      领域逻辑（端口 + providers + 服务编排）
packages/schema     @hongguo/schema    页面描述（9 份页面 schema）
packages/signing    @hongguo/signing   Node-only 设备注册、V5 签名、解密与媒体代理
packages/client     @hongguo/client    BFF REST 客户端
apps/server         @hongguo/server    Express BFF（缓存 / 限流 / SSRF 防护）
apps/web            @hongguo/web       Vue 3 应用（SchemaRenderer + 组件库）
services/python-decoder                 Python SDK 解码 sidecar（stdio JSON 行，不监听端口）
scripts                                 启动 / 停止 / 检查 / 验收脚本
modelscope                               魔搭创空间专用 Dockerfile / ms_deploy.json
docs                                     VitePress 文档（方案 / 架构 / 指南 / 参考）
```

协作约定与安全边界见 [AGENTS.md](./AGENTS.md)。

## 快速开始

要求 Node.js ≥ 22.5、pnpm ≥ 11。

```bash
pnpm install
pnpm run dev
```

打开 <http://localhost:5173/>。Vite 会把 `/api/*` 代理到本地 BFF（`http://localhost:8787`）。启动器会自动准备 Python 解码环境（venv）并注入 `PYTHON_BIN`，无需手动干预。

### 单进程生产模式

```bash
pnpm run build
pnpm run start
```

打开 <http://localhost:8787/>。BFF 直接托管 `apps/web/dist`，同源无 CORS；Python sidecar 仍通过 stdio 调用，不监听端口。

### Docker 部署

要求 Docker + Docker Compose v2：

```bash
docker compose up -d --build
```

打开 <http://localhost:8787/>。单镜像内 BFF 托管前端静态资源与 `/api/*`，只暴露 `8787`；SQLite 缓存与设备材料持久化在 `hongguo-data` 卷。端口、镜像标签与解码开关见 `.env.example`，完整说明见 [Docker 部署与 Compose 管理](./docs/guides/02-Docker部署与compose管理.md)。

### ModelScope 创空间部署

参考 [24 号方案](./docs/plans/24-ModelScope创空间部署方案.md)，可将同一单镜像发布到魔搭 Docker 创空间：固定监听 `7860`，Web 与 `/api/*` 同源，状态落在 `/mnt/workspace`（`cache.sqlite`、`user.sqlite`、`community.sqlite`、`python-decoder`）。

```bash
cp .env.modelscope.example .env.modelscope
# 生成 AUTH_SECRET：openssl rand -hex 32
# 填入 MODEL_SCOPE_TOKEN / MODEL_SCOPE_USERNAME / AUTH_SECRET 等
pnpm run deploy:modelscope -- --dry-run   # 离线自检，不调用 API、不推送
pnpm run deploy:modelscope                # 创建/复用创空间、设置 Secrets、推送 master
```

发布由 `scripts/deploy-modelscope.mjs` 完成，敏感值只经魔搭 Secrets API 注入且日志全程脱敏；GitHub Actions 也会在 `main` 分支相关路径变化时自动发布。线上部署与验收待执行，详见 [guides/02 §11](./docs/guides/02-Docker部署与compose管理.md)。

### 其他脚本

| 命令 | 说明 |
|------|------|
| `pnpm run build:packages` | 仅构建 packages（改了 `packages/*` 源码后必做，否则 web 读到旧 `dist`） |
| `pnpm run build` | packages + 服务端类型检查 + web 生产构建 |
| `pnpm test` | 全仓单测：`core 49 + schema 9 + signing 55 = 113`（需先构建 packages） |
| `pnpm run typecheck` | 全仓类型检查 |
| `pnpm stop` / `pnpm run stop:dry` | 停止本项目所有服务 / 只列出将被停止的进程 |
| `pnpm run check:decoder` | 只检查 / 准备 Python 解码环境 |
| `pnpm run check:port` | 静态核对原项目移植进度（不启动服务） |
| `pnpm run verify:e2e` | 端到端验收（搜索 / 详情 / 续作 / SDK / 解密 / 取源耗时） |
| `pnpm check:signed` | 逐路由诊断签名链路（不打印 URL / 身份 / 密钥） |
| `pnpm check:signed:curl` | 用 curl 重放签名请求做 HTTP 栈对照 |
| `pnpm run docs:dev` / `docs:build` / `docs:preview` | 文档站预览 / 构建 / 本地预览构建产物 |
| `pnpm run docker:up` / `docker:down` / `docker:logs` | Compose 构建启动 / 停止并保留数据卷 / 查看日志 |
| `pnpm run deploy:modelscope` | 发布到魔搭创空间；追加 `-- --dry-run` 做离线自检 |

> **注意**：仓库不读取 `.env` 文件，改 `.env` 不会影响本地运行行为；环境变量需要直接注入进程（或用 Compose 插值）。相关开关见 [配置说明](#配置)。

## 功能

| 页面 | 路由 | 说明 |
|------|------|------|
| 发现 | `/` | 5 个 tab（近期上新默认 / 热播总榜 / 真人短剧 / 漫剧 / AI 短剧），切 tab 不闪骨架 |
| 分类列表 | `/catalog?category=` | 4 个分类按 `?page=` 分页；近期上新全量展示 |
| 搜索 | `/search?q=&page=` | 关键词搜索、分页、空态与搜索联想；官网失败自动降级 App 签名搜索 |
| 详情 | `/detail/:id` | 封面、简介、标签、免费集数、选集网格（超 5 行折叠）、找续作 |
| 播放 | `/play/:id/:vid` | `<video>` 播放、30 集区间选集、倍速（0.75×–2×）、网页全屏、音量/进度记忆、自动连播 + 下一集预加载 |
| 我的 | `/library` | 本地收藏与追剧更新检查（仅存浏览器，不依赖账号） |
| 历史 | `/history` | 按今天 / 昨天 / 更早时间轴展示观看记录，单条移除、跳回详情 |
| 设置 | `/settings` | 线路模式、片源平台（红果 / DramaBox / ReelShort / 河马 / 西饭）、清晰度、BFF 地址、主题 |
| Schema 编辑器 | `/editor` | 编辑 / 校验页面 schema，本地覆盖优先；可加载 `/api/schemas` |

全局能力：请求加载指示（顶部进度条 + 右下角胶囊）、KeepAlive 路由缓存（LRU 8，5 分钟 TTL、激活感知）、Toast 反馈、BFF ETag + `Cache-Control` 条件请求。

## 核心设计

### 1. 端口与适配器

`@hongguo/core` 只依赖抽象端口，Node 与浏览器复用同一个 `HongguoService`：

```ts
interface HttpClient { request<T>(init: HttpRequestInit): Promise<HttpResponse<T>> }
interface CachePort  { get, set, delete, clear }
interface Clock      { now(): number }
interface Logger     { debug, info, warn, error }
interface CryptoPort { randomBytes, md5, sm3 }
```

`@hongguo/core/node` 使用 `redirect: 'manual'` 阻断重定向 SSRF；`@hongguo/core/browser` 剥离浏览器受限请求头。

### 2. Schema 驱动

页面结构、绑定、条件、循环、事件全部是数据：

```ts
{
  type: 'drama-card',
  repeat: { over: '$data.rankings.items', as: 'item' },
  props: { item: '$item' },
  on: { open: { type: 'navigate', to: '/detail/{$item.seriesId}' } },
}
```

`SchemaRenderer` 负责 `when → repeat → props → on → slots` 的递归渲染；`registry.ts` 把 `type` 映射到 Vue 组件；`data-sources.ts` 把命名数据源映射到 Pinia store。9 份页面 schema 定义在 `packages/schema/src/pages.ts`，文档版本 `SCHEMA_VERSION = 1.3.0`。远程 / 编辑器 schema 必须先通过 `validatePageSchema()` 校验，危险节点类型会被拒绝。

### 3. 播放取源与容错

| 层级 | 路径 | 说明 |
|------|------|------|
| ① Python SDK | BFF → stdio sidecar → 官方 SDK | 全剧集、1080p HEVC；SDK 材料首次使用时从官网动态下载并按 hash 校验，失败降级 |
| ② V5 签名 | BFF → 签名 App 路由 | 兼容 `video_list` 对象 / 数组两种响应形态 |
| ③ 公开 fallback | BFF → 公开接口 | 360p，兜底可用 |

- 成功结果在 BFF 缓存 45 秒；`/api/media/:token` 提供 Range 解密代理，前端拿不到完整媒体 URL。
- 官网公开页只给前 5 集令牌 ID（`v1_*`），全集列表由签名 App 分集接口按 `vid_index` 合并；`locked` 只取自上游 `disable_play`。
- 签名链路与 Python 解码默认开启，仅显式 `SIGNED_PLAYBACK_ENABLED=false` / `PYTHON_DECODER_ENABLED=false` 关闭；失败一律降级，不抛 5xx。
- 前端另有「直连模式」（浏览器 → 上游）作为能力演示，上游无 CORS 头，实际不可用。

### 4. 配置

| 变量 | 默认值 | 作用 |
|------|--------|------|
| `PORT` / `HOST` | `8787` / `0.0.0.0` | BFF 监听地址 |
| `ALLOWED_ORIGINS` | 空（允许全部） | CORS 白名单，逗号分隔 |
| `CACHE_DB` | 空（内存） | 非空时启用 SQLite 缓存 |
| `SIGNED_PLAYBACK_ENABLED` | `true` | 显式 `0` / `false` 关闭签名链路 |
| `PYTHON_DECODER_ENABLED` | `true` | 显式 `0` / `false` 关闭 SDK 解码 |
| `LOG_LEVEL` | `info` | `debug` / `info` / `warn` / `error`，ISO 时间戳 |
| `PYTHON_BIN` | `python` | sidecar 解释器路径 |
| `PYTHON_DECODER_CACHE_DIR` | 系统临时目录 | SDK 材料缓存 |
| `VITE_API_BASE` | 空（同源相对路径） | Web 端 BFF 地址 |

## 数据来源

只访问官网公开可访问的页面与接口：

| 能力 | 上游 |
|------|------|
| 分类 | `GET /category/{type}?page=N` |
| 榜单 | `GET /rank/{board}?page=N` |
| 搜索 | `GET /api/search/result?aid=8662&query=&page=` |
| 详情 | `GET /player/{seriesId}` / `GET /detail?series_id=` |
| 播放 fallback | `POST /api/video/protected/fallback-play-info` |
| 全集 / 签名取源 | App 签名接口与官方 SDK（仅 BFF 侧） |

页面数据来自服务端渲染的 `_ROUTER_DATA` 内联 JSON，解析方式为花括号匹配 + `JSON.parse`，**绝不执行远程脚本**。

## 安全

- **SSRF**：公网 URL 判定（拒绝 loopback / 私网 / 链路本地 / 凭据）+ Host 白名单 `hongguoduanju.com` + 不自动跟随重定向。
- **片源校验**：仅接受 https、公网、Host ∈ `{qznovelvod|fqnovelvod|douyinvod}.com`，并校验过期时间。
- **体积上限**：目录页 8MB、JSON 2MB、片源载荷 64KB；`express.json` 限制 32KB。
- **限流**：BFF 默认 180 次/分钟/IP（媒体代理路由不计入）。
- **响应头**：关闭 `x-powered-by`，设置 `nosniff` 与 `no-referrer`。
- **密钥边界**：设备身份、签名头、Cookie、完整媒体 URL 不写日志、不下发前端；日志只记错误码 / 阶段。

## 已知限制

| 限制 | 说明 |
|------|------|
| 清晰度切换待完善 | 档位选择已贯通取源参数，但播放中无缝切换尚未实现 |
| 浏览器 HEVC 支持 | 1080p HEVC 依赖浏览器解码能力；Web 端未移植桌面端 H.264 转码通道 |
| 部分集仅预览 | 官网对未解锁集只提供短预览 |
| 无账号态 | 不登录，无法访问已购内容 |
| 直连模式不可用 | 上游无 CORS 头 |
| 缓存作用域 | 默认内存缓存，进程重启失效；设置 `CACHE_DB` 可启用本地 SQLite |
| 桌面端周边未移植 | 下载、FFmpeg、弹幕、自动更新、安装包不在范围内 |

## 文档

完整文档索引见 [docs/README.md](./docs/README.md)，可用 `pnpm run docs:dev` 本地预览文档站。

| 文档 | 说明 |
|------|------|
| [重构方案](docs/plans/01-红果短剧Web重构方案.md) | 背景、范围、模块拆分、实施步骤、验收 |
| [总体架构](docs/architecture/01-总体架构与模块划分.md) | 分层、端口、运行时管线、部署与扩展点 |
| [本地开发](docs/guides/01-本地开发与运行.md) | 安装、双模式、扩展步骤、排障 |
| [Docker 部署](docs/guides/02-Docker部署与compose管理.md) | 单镜像构建、compose 编排、数据卷与日志 |
| [API 参考](docs/references/01-核心包API参考.md) | 导出面、REST 契约、上游字段 |
| [移植进度跟踪](docs/references/02-原项目移植进度跟踪.md) | 原项目能力逐项状态，`pnpm run check:port` 可核对 |
| [浏览器播放验收清单](docs/references/03-浏览器播放验收清单.md) | 真实剧集播放验证步骤 |
| [项目交付状态报告](docs/references/04-项目交付状态报告.md) | 六项验证结果与交付状态 |

## 许可证与归属

本项目派生自 [hongguo-drama](https://github.com/jackotom/hongguo-drama)（GPL-3.0-only）的 `src/native/`，因此整体以 **GPL-3.0-only** 发布，详见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)。

本项目与上游项目无隶属关系。「红果短剧」及相关商标归其权利方所有。

**本项目不存储、不转发、不分发任何视频内容**，仅在运行时解析公开可访问的 URL，仅供个人学习研究使用。请勿用于批量抓取、商业分发或绕过付费内容。
