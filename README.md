# 红果短剧 Web

> 把 [hongguo-drama](https://github.com/jackotom/hongguo-drama) 桌面端 `src/native/` 的核心逻辑，重写成可独立运行的 **Schema 驱动** Web 应用。
>
> Vue 3 · Pinia · Vue Router · Tailwind CSS · TypeScript · pnpm workspaces

## 这是什么

上游是一个 Electron 客户端，真正有价值的业务逻辑集中在 `src/native/`：目录抓取、搜索、分集解析、播放地址解析、请求防护。本项目**不移植 UI 和 Electron 外壳**，只把"拿到数据"和"拿到可播放地址"这两件事重写为不含运行时依赖的纯逻辑，再用一份可序列化的页面描述（schema）驱动整个界面。

```text
packages/core     @hongguo/core      领域逻辑（端口 + 解析器 + 服务编排）
packages/schema   @hongguo/schema    页面描述（5 份页面 schema）
packages/client   @hongguo/client    BFF REST 客户端
packages/signing  @hongguo/signing   Node-only 签名播放（Phase 2，BFF 专用）
apps/server       @hongguo/server    Express BFF（缓存 / 限流 / SSRF 防护）
apps/web          @hongguo/web       Vue 3 应用（SchemaRenderer + 组件库）
```

## 快速开始

要求 Node.js ≥ 22.5、pnpm ≥ 11。

```bash
pnpm install
pnpm run dev
```

打开 <http://localhost:5173/>。Vite 会把 `/api/*` 代理到本地 BFF（`http://localhost:8787`）。

### 单进程生产模式

```bash
pnpm run build
pnpm run start
```

打开 <http://localhost:8787/>。BFF 会直接托管 `apps/web/dist`，同源无 CORS。

### Docker 部署

要求 Docker + Docker Compose v2：

```bash
docker compose up -d --build
```

打开 <http://localhost:8787/>。单镜像内 BFF 托管前端静态资源，并以 stdio 拉起 Python 解码 sidecar（不监听端口），只暴露 `8787`；SQLite 缓存与设备材料持久化在 `hongguo-data` 卷。端口、镜像标签与解码开关见 `.env.example`，完整说明见 [Docker 部署与 Compose 管理](./docs/guides/02-Docker部署与compose管理.md)。

### 其他脚本

| 命令 | 说明 |
|------|------|
| `pnpm run build` | 构建 packages + 服务端类型检查 + web 生产构建 |
| `pnpm test` | 运行全仓单元测试（core 43 + schema 9 + signing 55） |
| `pnpm run typecheck` | 全仓类型检查 |
| `pnpm run docs:dev` | 本地预览文档站 |
| `pnpm run docs:build` | 构建文档站 |
| `pnpm run docker:up` | Docker Compose 构建并后台启动 |
| `pnpm run docker:down` | 停止并删除容器（保留数据卷） |
| `pnpm check:signed` | 逐路由诊断签名链路（不打印 URL/身份/密钥） |
| `pnpm check:signed:curl` | 用 curl 重放签名请求做 HTTP 栈对照 |

> 修改 `packages/*` 源码后需要 `pnpm run build:packages`，否则 web 读到的是旧 `dist`。

## 功能

| 页面 | 路由 | 说明 |
|------|------|------|
| 发现 | `/` | 热播榜单 + 真人 + 漫剧 + AI，四个分区并行加载 |
| 搜索 | `/search?q=&page=` | 关键词搜索，分页，空态 |
| 详情 | `/detail/:id` | 封面、简介、标签、免费集数、选集网格 |
| 播放 | `/play/:id/:vid` | `<video>` 播放、倍速选择（0.75×–2×）、当前集高亮、刷新片源 |
| 设置 | `/settings` | 线路模式、片源平台（红果/DramaBox/ReelShort/河马/西饭）、BFF 地址、自动播放、清晰度（待完善）、主题 |
| 我的 | `/library` | 本地收藏与观看历史（仅存浏览器，不依赖账号） |
| Schema 编辑器 | `/editor` | 编辑/校验页面 schema，本地覆盖优先；可加载 `/api/schemas` |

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

`SchemaRenderer` 负责 `when → repeat → props → on → slots` 的递归渲染；`registry.ts` 把 `type` 映射到 Vue 组件；`data-sources.ts` 把命名数据源映射到 Pinia store。新增页面通常只需要改 `packages/schema/src/pages.ts`。

### 3. 双模式

| 模式 | 路径 | 说明 |
|------|------|------|
| BFF（默认） | 浏览器 → `/api/*` → Node → 上游 | 规避 CORS，带缓存与防护 |
| 直连 | 浏览器 → 上游 | 上游不返回 CORS 头，实际会被拦截，仅作能力演示 |

两模式都实现 `HongguoApi`，UI 无感知。

Phase 2 的签名链路（签名播放 + App 分集列表补全）仅存在于 BFF 端，默认开启；只有需要关闭时才用 `SIGNED_PLAYBACK_ENABLED=false pnpm run start`。失败自动降级到上表的公开路径；签名向量与密钥不下发前端。仓库不读取 `.env` 文件，改 `.env` 不会影响运行行为。

全集播放依赖的 Python 解码 sidecar（不监听端口，由 BFF 通过 stdio 调用）已集成进启动器：`pnpm dev` / `pnpm start` 会自动准备 venv 并注入 `PYTHON_BIN`，跨平台一键启动；`pnpm stop` 一键停止本项目所有服务（BFF/Vite/tsx/Python sidecar），`pnpm run check:decoder` 只检查环境。详见 [本地开发与运行](docs/guides/01-本地开发与运行.md)。

## 数据来源

只访问官网公开可访问的页面与接口：

| 能力 | 上游 |
|------|------|
| 分类 | `GET /category/{type}?page=N` |
| 榜单 | `GET /rank/{board}?page=N` |
| 搜索 | `GET /api/search/result?aid=8662&query=&page=` |
| 详情 | `GET /player/{seriesId}` / `GET /detail?series_id=` |
| 播放 | `POST /api/video/protected/fallback-play-info` |

页面数据来自服务端渲染的 `_ROUTER_DATA` 内联 JSON，解析方式为花括号匹配 + `JSON.parse`，**绝不执行远程脚本**。

## 安全

- **SSRF**：公网 URL 判定（拒绝 loopback / 私网 / 链路本地 / 凭据）+ Host 白名单 `hongguoduanju.com` + 不自动跟随重定向。
- **片源校验**：仅接受 https、公网、Host ∈ `{qznovelvod|fqnovelvod|douyinvod}.com`，并校验过期时间。
- **体积上限**：目录页 8MB、JSON 2MB、片源载荷 64KB。
- **限流**：BFF 默认 180 次/分钟/IP。
- **响应头**：关闭 `x-powered-by`，设置 `nosniff` 与 `no-referrer`。

## 已知限制

| 限制 | 说明 |
|------|------|
| 仅 360p | 公开 fallback 接口只返回 360p；高清需签名链路（Phase 2） |
| 部分集仅预览 | 官网对未解锁集只提供短预览 |
| 无账号态 | 不登录，无法访问已购内容 |
| 直连模式不可用 | 上游无 CORS 头 |
| 内存缓存 | 进程重启失效，多实例不共享 |

## 文档

| 文档 | 说明 |
|------|------|
| [重构方案](docs/plans/01-红果短剧Web重构方案.md) | 背景、范围、模块拆分、实施步骤、验收 |
| [总体架构](docs/architecture/01-总体架构与模块划分.md) | 分层、端口、运行时管线、部署与扩展点 |
| [本地开发](docs/guides/01-本地开发与运行.md) | 安装、双模式、扩展步骤、排障 |
| [API 参考](docs/references/01-核心包API参考.md) | 导出面、REST 契约、上游字段 |

```bash
pnpm run docs:dev    # 文档站预览
```

## 许可证与归属

本项目派生自 [hongguo-drama](https://github.com/jackotom/hongguo-drama)（GPL-3.0-only）的 `src/native/`，因此整体以 **GPL-3.0-only** 发布，详见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)。

本项目与上游项目无隶属关系。「红果短剧」及相关商标归其权利方所有。

**本项目不存储、不转发、不分发任何视频内容**，仅在运行时解析公开可访问的 URL，仅供个人学习研究使用。请勿用于批量抓取、商业分发或绕过付费内容。
