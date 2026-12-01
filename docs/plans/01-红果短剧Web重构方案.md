# 红果短剧 Web 重构方案

> **本页信息**
>
> | 项目 | 内容 |
> |------|------|
> | 文档编号 | 01 |
> | 文档版本 | v1.5.3 |
> | 文档状态 | 🏁 已完成 |
> | 最后更新 | 2026-11-27 |
> | 对应功能/内容 | 将 `hongguo-drama` 桌面端 `src/native/` 的核心能力重构为 Schema 驱动的 Vue 3 Web 应用（Phase 1–5 完成） |
>
> **变更历史**
>
> | 日期 | 版本 | 说明 |
> |------|:----:|------|
> | 2026-11-28 | v1.5.3 | 清晰度切换由 🟡 转为 ✅：SDK 解码稳定后补全 6 档选择并真实联调通过 |
> | 2026-11-27 | v1.5.2 | 实施记录补充：2026-11-27 起签名链路（播放 + 分集补全）默认开启，显式 `SIGNED_PLAYBACK_ENABLED=false` 才关闭 |
> | 2026-11-27 | v1.5.1 | 记录包体积优化：外部源动态导入、浏览器窄入口，初始 JS 降至 176.6KB |
> | 2026-11-27 | v1.5.0 | 实施 Phase 5：Schema 版本化/校验、本地覆盖与可视化编辑器、BFF `/api/schemas`；测试 58 个 |
> | 2026-11-27 | v1.4.0 | 实施 Phase 4：SQLite 持久化缓存、本地收藏/历史与「我的」页；测试增至 55 个 |
> | 2026-11-26 | v1.3.0 | 实施 Phase 3：四个外部公开源适配、设置页源切换、BFF/客户端链路与 5 个解析测试 |
> | 2026-11-26 | v1.2.0 | 清晰度切换标记 🟡 待完善并跳过；补齐第 8 条旧版 API 兜底路由与业务码细分；测试增至 48 个 |
> | 2026-11-26 | v1.1.9 | 补充 DPlayer 播放器选型调研结论与决策记录 |
> | 2026-11-26 | v1.1.8 | 补齐偏好路由记忆；设置页增加「公开片源固定 360p」提示；测试增至 46 个 |
> | 2026-11-26 | v1.1.7 | 补齐设备身份轮换（单次调用轮换一次 + 30s 冷却 + 1s 节流），新增 4 个离线测试 |
> | 2026-11-26 | v1.1.6 | 新增 §11.6「原项目容错机制对照」：上游 7 路由重试、设备身份轮换与多级降级的实现差异 |
> | 2026-11-26 | v1.1.5 | 记录 curl 重放对照实验：200/0 字节与 Node 侧一致，排除 HTTP 栈/TLS 指纹问题 |
> | 2026-11-25 | v1.1.4 | M2 代理骨架完成：`/api/media/:token` Range 解密代理、清晰度参数贯通、3 个端到端测试 |
> | 2026-11-25 | v1.1.3 | M2 离线核心完成：`spade_a` 密钥推导、CENC-AES-CTR 解密、moov 重建与清晰度选择；新增 8 个测试 |
> | 2026-11-25 | v1.1.2 | 补齐上游 7 条签名路由、空响应重试与字符串 `video_model` 解析；记录上游原始代码对照实验结果 |
> | 2026-11-25 | v1.1.1 | M1 工作包 1–3 落地：`@hongguo/signing` 包、BFF 签名开关与自动降级、21 个离线签名测试 |
> | 2026-11-25 | v1.1.0 | 新增 §11「Phase 2 细化方案」：设备身份、双签名引擎、签名请求层、多清晰度/解密、UI 与验收拆解 |
> | 2026-11-24 | v1.0.2 | 依赖管理切换为 pnpm：实施步骤、验收命令与单测数量同步 |
> | 2026-11-24 | v1.0.1 | 联调修复：布尔绑定被字符串化、受限分集错误提示、播放器排版、Tailwind 扫描 schema 包 |
> | 2026-11-24 | v1.0.0 | 初版：完成能力盘点、模块拆分、Schema 设计与 9 步实施方案 |
>
> **关联文档**：[总体架构与模块划分](../architecture/01-总体架构与模块划分.md) · [本地开发与运行](../guides/01-本地开发与运行.md) · [核心包 API 参考](../references/01-核心包API参考.md)

## 1. 背景

上游 `hongguo-drama` 是一个基于 Electron 的桌面客户端，其真正的业务价值几乎全部集中在 `src/native/` 目录：目录抓取、搜索、分集解析、播放地址解析、请求防护、加密工具。而 UI 层（Electron 窗口、IPC、下载器、账号体系）与业务逻辑高度耦合，无法直接复用到 Web。

原项目的 `src/native/` 有几个典型特征：

| 特征 | 具体表现 | 对重构的影响 |
|------|----------|--------------|
| 强运行时依赖 | 直接 `require('electron')`、`require('axios')`、`node:crypto` | 无法在浏览器运行，必须先抽象 |
| 全局模块状态 | 模块级 `Map` 缓存、`pendingRequests` | 不可测试、无法多实例 |
| 隐式输入输出 | 函数直接读环境、写全局 | 需要收敛为显式参数与返回值 |
| 大文件混合职责 | `hongguo.js` 单文件同时做 API 调用、解密、页面解析 | 需要按职责切分 |
| 反爬与安全逻辑夹在业务里 | SSRF 守卫、重定向限制、Host 白名单 | 必须保留，且不能削弱 |

因此本方案的核心判断是：**不要移植 UI，也不要移植 Electron 外壳，只把 `src/native/` 里"拿到数据"和"拿到可播放地址"这两件事，重写成不依赖运行时的纯逻辑**。UI 则交给一份可序列化的页面描述（Schema）来驱动，使"界面"成为配置而不是代码。

### 重构前后的对照

```text
重构前（Electron）                          重构后（本仓库）
┌──────────────────────────────┐            ┌──────────────────────────────────┐
│ Electron 主进程               │            │ apps/web  (Vue3+Pinia+Tailwind)  │
│  ├─ IPC / 窗口 / 下载器       │            │   └─ SchemaRenderer              │
│  ├─ 账号 / 更新 / 公告        │            │        ↑ schema (JSON/TS)        │
│  └─ src/native/*.js  ← 业务   │            ├──────────────────────────────────┤
│        ↑ axios / electron     │            │ packages/core  ← 业务（无运行时依赖）│
└──────────────────────────────┘            │   ports: Http/Cache/Clock/...    │
                                            ├───────────────┬──────────────────┤
                                            │ apps/server   │ browser adapters │
                                            │ (Node BFF)    │ (fetch)          │
                                            └───────────────┴──────────────────┘
```

## 2. 目标与范围

### 2.1 目标

1. **逻辑可复用**：`@hongguo/core` 同时能在 Node 与浏览器中运行，不出现 `require('electron')`、`node:crypto` 等硬依赖。
2. **UI 数据驱动**：发现、搜索、详情、播放、设置五个页面的结构、绑定、条件、循环、事件全部来自 schema；新增页面时主要修改数据文件。
3. **核心解耦**：每个核心能力（目录、搜索、分集、播放）可单独导入、单独测试。
4. **双模式运行**：既可以通过 Node BFF 规避 CORS 与签名问题，也可以让浏览器直连上游。
5. **合规**：完整保留 GPL-3.0 许可证与上游归属，明确不存储、不转发视频内容。

### 2.2 不包含（本期）

| 不做的内容 | 原因 |
|------------|------|
| 账号登录、收藏、观看历史 | 上游私有登录态不纳入；Phase 4 已实现**本地**收藏/历史（不依赖账号），登录仍不做 |
| V5 / SDK 签名播放链路（`api5-normal-*`、`/reading/...`） | MVP 不启用；Phase 2 已实现签名与设备身份，但线上接口返回空响应，默认关闭 |
| MP4 解密（`decryptMp4Buffer`） | MVP 公开 Web 路径返回明文 MP4；Phase 2 已实现解密算法与 Range 代理，待真实片源验证 |
| 清晰度切换（auto / 1080p / 720p / 540p / 480p / 360p） | ✅ 已完善：SDK 解码稳定后设置页可选 6 档，`quality` 参数贯通 BFF，`selectPlayOption()` 不静默降级；2026-11-28 真实联调 1080p/720p/auto 均正确 |
| 下载器、任务队列、播放列表同步 | 桌面端能力，与 Web MVP 无直接关系 |
| 第三方源适配（dramabox / reelshort / hema / xifan / custom） | 属于多源扩展，留作 Phase 3 |
| 漫画阅读（`comic` 分类） | 图文内容，不参与视频播放，仅返回"不支持"提示 |

> 签名链路与解密能力在 `@hongguo/core` 中保留了 `CryptoPort`（`md5` / `sm3` / `randomBytes`）作为扩展点，但 MVP 不调用。

## 3. 上游能力盘点

对 `src/native/` 逐个文件归类，明确"值得移植 / 仅参考 / 直接丢弃"。

| 上游文件 | 能力 | 处置 |
|----------|------|------|
| `catalog.js` | 分类页、榜单页解析，`_ROUTER_DATA` 读取，公共元数据归一 | ✅ 移植到 `providers/catalog.ts` |
| `hongguo-search.js` | `/api/search/result` 调用与结果归一 | ✅ 移植到 `providers/search.ts` |
| `hongguo.js`（分集部分） | `player` 页 `vid_list` 解析 | ✅ 移植到 `providers/episodes.ts` |
| `hongguo.js`（播放部分） | fallback 接口 + JSON-LD `VideoObject` 解析 | ✅ 移植到 `providers/play.ts` |
| `hongguo.js`（签名部分） | App API 签名、SM3、公钥协商 | ⏸ 留 `CryptoPort`，本期不实现 |
| `hongguo.js`（解密部分） | CENC MP4 解密 | ⏸ 公开 Web 路径为明文，不移植 |
| `web-media-guard.js` | SSRF 守卫、DNS 固定、Host 白名单 | ✅ 移植为 `util/url.ts` + Node 适配器 `redirect:'manual'` |
| `sm3.js` | 纯 JS SM3 | ✅ 移植到 `crypto/sm3.ts` |
| `download-quality.js` | 清晰度归一 | 🔁 简化为固定 `360p` 标签 |
| `app-source.js`、`account-*.js`、`app-update*.js`、`atomic-json.js` | 应用内数据、账号、更新 | ❌ 丢弃 |
| `dramabox.js`、`reelshort.js`、`hema.js`、`xifan.js`、`custom-source.js` | 第三方源 | ❌ 本期丢弃（Phase 3） |

### 3.1 实际验证过的接口形态

以下形态均在联调中实测确认，是 `@hongguo/core` 解析器的直接依据：

| 能力 | 请求 | 数据位置 | 实测结果 |
|------|------|----------|----------|
| 分类 | `GET /category/{type}[/{genre}]?page=N` | `_ROUTER_DATA.loaderData['category_$']` | `recommendList` 24 条，`pagination.total=800` |
| 榜单 | `GET /rank/{board}?page=N` | `mergeLoaderData` 脚本参数 `rank_{board}/page` | 20 条，含 `rank` 与 `heatText` |
| 搜索 | `GET /api/search/result?aid=8662&query=&page=` | JSON `searchList[].video_data` | 10 条 / 页，`totalCount`、`totalPages` |
| 详情 | `GET /player/{seriesId}` 或 `/detail?series_id=` | `_ROUTER_DATA.loaderData['player_(series_id)/page'].seriesDetail` | `vid_list` 71 条，`accessible_episode_cnt=5` |
| 播放 | `POST /api/video/protected/fallback-play-info {item_id}` | `main_url` + `url_expire` | 360p MP4，`video/mp4`，支持 `Range` |

> 关键安全结论：视频 CDN（`qznovelvod.com`）支持 `Range` 与直链播放；官网本身**不返回 CORS 头**，因此浏览器直连只能拿到 CORS 错误，BFF 是默认路径。

## 4. 总体设计

### 4.1 分层

```text
┌─────────────────────────────────────────────────────────────┐
│ L4  UI 层        apps/web                                   │
│     Vue 3 / Pinia / Vue Router / Tailwind                   │
│     SchemaRenderer · 组件注册表 · 数据源注册表 · 动作分发     │
├─────────────────────────────────────────────────────────────┤
│ L3  描述层       packages/schema                            │
│     页面 schema、节点类型、绑定/条件/循环/动作的纯数据定义     │
├─────────────────────────────────────────────────────────────┤
│ L2  应用层       HongguoApi（接口）                          │
│     HongguoService（Node/Browser 共用） · BffClient（HTTP）   │
├─────────────────────────────────────────────────────────────┤
│ L1  领域层       packages/core/providers                    │
│     catalog · search · episodes · play  （纯函数解析）        │
├─────────────────────────────────────────────────────────────┤
│ L0  基础层       ports + adapters                           │
│     HttpClient · CachePort · Clock · Logger · CryptoPort    │
└─────────────────────────────────────────────────────────────┘
```

依赖方向严格单向：**L4 → L3 → L2 → L1 → L0**。`providers` 不导入 `service`，`service` 不导入 UI，`schema` 不导入 `core`（只描述形状，不引用实现）。

### 4.2 双模式

同一份 `HongguoService`，通过注入不同的 `HttpClient` 得到两种运行方式：

```text
模式 A：BFF（默认）
  Browser ──/api/*──> Express BFF ──fetch(manual redirect)──> hongguoduanju.com
                      · 缓存 · 限流 · SSRF 白名单 · 错误映射 · 静态托管 dist

模式 B：纯前端直连
  Browser ──fetch──> hongguoduanju.com
            （受上游 CORS 限制；仅演示"可切换"，不是推荐路径）
```

切换只需要 `settings.mode` 一个字段：`getApi()` 依据它返回 `BffClient` 或 `createBrowserHongguoClient()`。**UI 完全不知道当前处于哪条链路**，因为二者都实现 `HongguoApi`。

### 4.3 端口与适配器

| 端口 | 用途 | Node 适配器 | 浏览器适配器 |
|------|------|-------------|--------------|
| `HttpClient` | 唯一出网点 | `createNodeHttpClient`：`redirect:'manual'` + Host 白名单 | `createBrowserHttpClient`：剥离受限请求头 |
| `CachePort` | TTL 缓存 | `createMemoryCache` | 同左（内存） |
| `Clock` | 可注入时间 | `Date.now` | 同左 |
| `Logger` | 可注入日志 | `createConsoleLogger` | `silentLogger` / console |
| `CryptoPort` | 签名扩展点 | `node:crypto` + 纯 JS SM3 | WebCrypto + 纯 JS MD5/SM3 |

这样测试时可以用假端口完全离线：给一个返回固定 HTML 的 `HttpClient`，就能断言整条解析链路。

## 5. 核心模块拆分

### 5.1 `@hongguo/core`

```text
packages/core/src/
├── api.ts                 # HongguoApi 接口（四操作契约）
├── types.ts               # DramaSummary / CatalogResult / DramaDetail / PlaySource ...
├── ports.ts               # HttpClient / CachePort / Clock / Logger / CryptoPort
├── errors.ts              # HongguoError + kind 枚举（input/timeout/upstream/...）
├── constants.ts           # 站点、UA、TTL、分类/榜单枚举
├── service.ts             # HongguoService：编排 providers + 缓存 + 错误
├── cache.ts               # TTL + FIFO 淘汰的内存缓存
├── logger.ts              # console / silent logger
├── http/fetch-client.ts   # fetch 实现，超时、体积上限、Host 白名单、重定向策略
├── crypto/{md5,sm3,hex}.ts# 纯 JS 摘要（供 CryptoPort 使用）
├── util/
│   ├── router-data.ts     # _ROUTER_DATA 花括号匹配解析（不执行脚本）
│   ├── text.ts            # HTML 实体、URL 清理、类型守卫
│   └── url.ts             # SSRF 判定、seriesId/vid 归一
├── providers/
│   ├── catalog.ts         # 分类页 + 榜单页解析
│   ├── search.ts          # 搜索响应解析
│   ├── episodes.ts        # player 页 vid_list 解析
│   └── play.ts            # fallback 载荷 + JSON-LD 解析
├── index.ts               # 运行时无关出口
├── node.ts                # Node 入口（crypto + manual redirect）
└── browser.ts             # 浏览器入口（WebCrypto + 受限头剥离）
```

**边界原则**

- `providers/*` 全部是**纯函数**：输入 `string | unknown`，输出领域对象或抛 `HongguoError`。
- `service.ts` 是唯一有状态的地方（缓存），也是唯一做"重试/降级"编排的地方。
- `node.ts` / `browser.ts` 只负责组装适配器，不写业务。

### 5.2 `@hongguo/schema`

```text
packages/schema/src/
├── types.ts    # SchemaNode / PageSchema / 条件 / 循环 / 动作
├── pages.ts    # home / search / detail / play / settings 五份 schema
├── shell.ts    # appNav
└── index.ts
```

`pages.ts` 是这个项目的"路由配置 + 页面模板 + 交互定义"三合一文件。改文案、改布局、加轮播、改分页参数，都在这里完成，**不需要动 Vue 组件**。

### 5.3 `packages/client`

`BffClient` 把 `HongguoApi` 映射为 REST：

| 方法 | HTTP | 备注 |
|------|------|------|
| `listCatalog` | `GET /api/catalog?category&genre&page&refresh` | `refresh=1` 强制绕过缓存 |
| `search` | `GET /api/search?q&page&refresh` | 关键词 URL 编码 |
| `getDetail` | `GET /api/detail/:seriesId?refresh` | ID 校验交给服务端 |
| `getPlaySource` | `GET /api/play?vid&seriesId&refresh` | 缺 `vid` 直接 400 |

错误统一转成 `HongguoError`，保留 `kind` 与 HTTP 状态，前端可据此区分"输入错误 / 上游错误 / 仅预览"。

### 5.4 `apps/server`

Express BFF，职责边界清晰：

1. **输入校验**：缺少 `q` / `vid` 直接 400，不透传到上游。
2. **限流**：内存滑窗，默认 180 次/分钟/IP。
3. **安全响应头**：`nosniff`、`no-referrer`、关闭 `x-powered-by`。
4. **错误映射**：`input/blocked → 400`，`not-found → 404`，`preview-only → 409`，`timeout → 504`，其余 `502`。
5. **静态托管**：若 `apps/web/dist` 存在，直接托管并提供 SPA 回退。
6. **SSRF 防护**：Host 白名单 `hongguoduanju.com` + `redirect:'manual'`，不跟随跳转。

> BFF 不缓存视频字节，只缓存解析结果（目录 120s / 搜索 60s / 详情 60s / 片源 45s），且片源带 `expiresAt`。

### 5.5 `apps/web`

```text
apps/web/src/
├── components/
│   ├── SchemaRenderer.ts   # 递归渲染：when → repeat → props → on → slots
│   ├── SchemaPage.vue      # 装配 page data / ctx / dispatch / 加载态 / 错误态
│   └── ui/*.vue            # 22 个无业务组件
├── schema/
│   ├── runtime.ts          # getPath / resolveValue / 条件求值
│   ├── data-sources.ts     # 命名数据源 → Pinia store
│   ├── actions.ts          # navigate / search / set / refresh / back
│   ├── registry.ts         # type → 组件
│   └── use-page-data.ts    # 并发加载 + 竞态 token + optional
├── stores/                 # settings / catalog / search / detail / play
├── services/client.ts      # 双模式 Api 工厂
├── router/index.ts         # 5 条路由，全部指向 SchemaPage
└── App.vue                 # 外壳：导航 + 页脚
```

## 6. Schema 驱动设计

### 6.1 节点模型

```ts
interface SchemaNode {
  type: string;                       // 组件注册表 key
  props?: Record<string, SchemaValue>;// 值可以是绑定表达式
  bind?: string;                      // 整节点绑定（预留）
  when?: Condition | Condition[];      // 条件渲染（AND）
  repeat?: { over: string; as: string; indexAs?: string };
  slots?: Record<string, SchemaNode | SchemaNode[]>;
  children?: SchemaNode[];
  on?: Record<string, SchemaAction | SchemaAction[]>;
  class?: string;
}
```

### 6.2 绑定语法

| 写法 | 语义 | 示例 |
|------|------|------|
| `$data.detail.title` | 取原始值（保持类型） | `props: { text: '$data.detail.title' }` |
| `{$event.value}` | **整串只有一个插值**时保留原始类型 | `on: { change: { type: 'set', key: 'dark', value: '{$event.value}' } }` |
| `第 {$event.index} 集` | 混合文本时按字符串插值 | `props: { text: '第 {$data.episode.index} 集' }` |
| `/detail/{$item.seriesId}` | 字符串插值 | `to: '/play/{$data.detail.seriesId}/{$event.vid}'` |
| 递归解析 | 数组/对象内的绑定自动展开 | `options: [...]`、`query: {...}` |

解析规则在 `runtime.ts`：以 `$` 开头视为整值绑定；整串只含一个 `{$...}` 时同样保留原始类型（布尔/数字不被字符串化）；含其他字符时按插值拼接；其余按字面量处理。

> 这条规则是联调时修掉的真实缺陷：早期实现会把 `false` 变成 `"false"`，导致「深色主题」开关写入后仍被判定为真。

### 6.3 条件与循环

```ts
// 条件：只有当免费集数 > 0 时才显示徽章
{ type: 'badge', props: { text: '免费 {$data.detail.webAccessibleEpisodes} 集' },
  when: { path: 'data.detail.webAccessibleEpisodes', op: 'truthy' } }

// 循环：每个 item 渲染一张卡片
{ type: 'drama-card',
  repeat: { over: '$data.rankings.items', as: 'item' },
  props: { item: '$item' },
  on: { open: { type: 'navigate', to: '/detail/{$item.seriesId}' } } }
```

支持的操作符：`eq / neq / gt / gte / lt / lte / truthy / falsy / includes / empty / notEmpty`。

### 6.4 数据源

页面通过 `data: PageDataSource[]` 声明依赖，运行器并发加载并按 `id` 注入 `$data.<id>`：

| 数据源 id | 参数 | 返回 | 对应 store |
|-----------|------|------|-----------|
| `catalog.list` | `category / genre / page` | `CatalogResult` | `catalog` |
| `search.query` | `q / page` | `SearchResult \| null` | `search` |
| `detail.episodes` | `seriesId` | `DramaDetail` | `detail` |
| `detail.episodeAt` | `seriesId / vid` | 当前集序号与可播状态 | `detail` |
| `play.source` | `seriesId / vid` | `PlaySource` | `play` |
| `settings.read` | — | 设置快照 | `settings` |

`optional: true` 的数据源失败时返回 `null` 而不阻断页面——首页四个目录区块都用了这个开关，任一榜单挂了其余照常显示。

### 6.5 动作

| 类型 | 行为 |
|------|------|
| `navigate` | `router.push({ path, query })`，支持插值 |
| `search` | 从事件值取关键词，跳 `/search?q=` |
| `play` | 由 `seriesId + vid` 跳播放页 |
| `set` | 写入设置仓库（`key` 支持点路径），并持久化 + 应用主题 |
| `refresh` | 重新执行当前页所有数据源 |
| `back` | 浏览器后退 |

### 6.6 五个页面

| 页面 | 路由 | 数据源 | 结构要点 |
|------|------|--------|----------|
| 发现 | `/` | 4 × `catalog.list`（榜单 + 真人 + 漫剧 + AI） | Hero + 搜索框 + 4 个横向分区 |
| 搜索 | `/search` | `search.query`（`optional`） | 由 `?q=&page=` 驱动，空查询不请求 |
| 详情 | `/detail/:id` | `detail.episodes` | 封面 + 标题 + 标签 + 免费集数 + 选集网格 + 简介 |
| 播放 | `/play/:id/:vid` | `detail.episodes` + `detail.episodeAt` + `play.source` | `<video>` + 当前集徽章 + 清晰度/来源 + 选集高亮 |
| 设置 | `/settings` | `settings.read` | 模式/地址/自动播放/清晰度/主题 |

> 播放页用 `detail.episodeAt` 计算出**集号**，而不是直接展示 `vid`——这是首轮联调后修掉的一个真实缺陷（徽章曾显示 19 位数字）。

## 7. 数据契约

`@hongguo/core/types.ts` 是三层共用的唯一真相：

```ts
interface DramaSummary {
  seriesId: string; title: string; cover: string;
  episodeCount: number; tags: string[];
  episodeLabel: string;
  completionStatus: 'completed' | 'ongoing' | 'unknown';
  publishedAt: number | null; rank: number | null; heat: string;
  url: string;
}

interface DramaDetail {
  seriesId: string; title: string; cover: string;
  intro: string; tags: string[];
  episodeLabel: string; total: number;
  webAccessibleEpisodes: number | null;
  episodes: Episode[];            // index 从 1 开始，vid 去重
  source: 'web' | 'app' | 'unknown';
}

interface PlaySource {
  url: string; vid: string;
  quality: string;                // '360p' | 'source'
  width: number | null; height: number | null;
  codec: string;
  source: 'web' | 'app' | 'sdk';
  userAgent: string | null; referer: string | null;
  expiresAt: number | null;       // 毫秒时间戳
}
```

**不变量（解析器必须保证）**

1. `seriesId` / `vid` 必须是纯数字串，长度 1–30。
2. `vid_list` 顺序即集数顺序，重复或非法立即抛 `format` 错误。
3. 详情页的 `series_id` 必须与请求一致，防止拿到推荐位数据。
4. `PlaySource.url` 必须是 https、无凭据、公网可达、且 Host 属于视频 CDN 白名单。
5. 已过期（`expiresAt <= now + 5s`）的片源视为无效。

## 8. 实施步骤

| 步骤 | 内容 | 产出 | 状态 |
|:----:|------|------|:----:|
| 1 | 盘点 `src/native`，划分移植/丢弃/延后 | 第 3 节能力表 | 🏁 |
| 2 | 建 pnpm workspace 与包边界 | 根 `package.json`、`pnpm-workspace.yaml`、`tsconfig.base.json` | 🏁 |
| 3 | 抽端口 + 适配器，移植 4 个 provider | `@hongguo/core`，8 个单测 | 🏁 |
| 4 | 定义 schema 类型与五份页面 | `@hongguo/schema` | 🏁 |
| 5 | 实现 BFF 与 BFF 客户端 | `apps/server`、`@hongguo/client` | 🏁 |
| 6 | 实现 SchemaRenderer + 组件注册表 + 运行时 | `apps/web` 渲染管线 | 🏁 |
| 7 | 打通五个页面，修复集号等缺陷 | 可交互 UI | 🏁 |
| 8 | 构建 + 真实上游联调（目录/搜索/详情/播放） | 截图与接口实测记录 | 🏁 |
| 9 | 文档、许可证、归属说明 | `docs/`、`LICENSE`、`NOTICE`、`README` | 🏁 |

### 关键决策记录

| 决策 | 选项 | 结论与理由 |
|------|------|-----------|
| 播放路径 | Web 公开路径 vs App 签名链 | 选 Web：无需设备指纹，360p 明文 MP4 可直接 `<video>` |
| 播放器实现 | 原生 `<video>` vs DPlayer vs ArtPlayer | 选原生：片源为单清晰度明文 MP4，无弹幕/字幕/HLS 数据，DPlayer 优势用不上；包体与维护成本反增 |
| 部署形态 | 纯前端 vs BFF vs 双模式 | 选双模式：BFF 解决 CORS/防护，直连保留"零后端"演示能力 |
| UI 驱动方式 | 手写页面 vs Schema | 选 Schema：直接满足"UI 全部数据驱动"的硬要求 |
| 仓库结构 | 单包 vs monorepo | 选 monorepo：core 可被 CLI/未来 App 复用 |
| 许可证 | MIT vs GPL-3.0 | 必须 GPL-3.0：派生自 GPL-3.0 的 `src/native/` |

**DPlayer 调研数据（2026-11-25）**：`dplayer@1.27.1` 最后发布于 2023-01，UMD 入口、无内置类型，min.js 297KB（gzip 58KB），固定依赖 `axios@1.2.3`（OSV 多条告警）；`dplayer-lite@1.27.28` 最后发布于 2024-04、带类型、gzip 38KB。对照 `artplayer@5.4.0`（2026-03，ESM + 类型，活跃维护）与 `vidstack`/`video.js`/`xgplayer`，前者更适合作为备选。DPlayer 的主打能力（弹幕、HLS/FLV/DASH、多清晰度、字幕）在当前数据中均不存在，引入只会让 web JS 包（当前 gzip 约 60KB）接近翻倍。结论：保持原生 `<video>`；若未来真需要播放器库，优先 ArtPlayer，并对播放页做动态导入，避免影响发现/搜索页。

## 9. 验收标准

| 编号 | 标准 | 验证方式 | 结果 |
|:----:|------|----------|:----:|
| A1 | `pnpm run build` 全链路通过 | 本地执行 | ✅ |
| A2 | `pnpm test` 全绿 | 58 个单测（core 15 + schema 3 + signing 40） | ✅ |
| A3 | 目录接口返回真实条目 | `/api/catalog?category=hot-drama` → 20 条 | ✅ |
| A4 | 搜索返回真实条目与总数 | `/api/search?q=红果` → 10 条 | ✅ |
| A5 | 详情返回完整分集与免费集数 | `/api/detail/7704577081954274328` → 71 集 / 5 免费 | ✅ |
| A6 | 片源可播放 | HTTP 206 `video/mp4`，支持 Range | ✅ |
| A7 | 五个页面均渲染真实数据 | 无头 Chrome 截图（明/暗双主题） | ✅ |
| A8 | 未注册组件有可见降级 | `UnknownBlock` | ✅ |
| A9 | 直连模式失败有明确提示 | 错误页按 `mode` + `errorKind` 分支文案 | ✅ |
| A10 | GPL-3.0 完整保留 | `LICENSE` + `NOTICE` + 页脚 | ✅ |
| A11 | 设置项真实生效并持久化 | CDP 点击开关 → `data-theme` 变化 + `localStorage` 写入 | ✅ |
| A12 | 受限分集给出准确提示 | fallback 403 → 409 + 「暂未开放公开片源」 | ✅ |
| A13 | 移动端无横向溢出 | 390px 视口下五页 `scrollWidth == clientWidth` | ✅ |
| A14 | 搜索分页可用 | 点击「下一页」→ `?page=2` 且结果变化 | ✅ |

## 10. 风险与对策

| 风险 | 影响 | 对策 |
|------|------|------|
| 上游字段/接口变更 | 解析失败 | 解析器对缺失字段一律抛 `format` 并置 `fallback`；`getDetail` 在 `/player` 失败后自动回退 `/detail` |
| 官网无 CORS | 直连模式不可用 | 默认 BFF；错误页按模式给出针对性文案 |
| 片源短时效 | 播放中断 | 缓存 45s + 校验 `expiresAt`；"刷新片源"按钮强制 `refresh=1` |
| SSRF / 内网探测 | 安全风险 | Host 白名单 + 公网 URL 判定 + `redirect:'manual'` |
| 版权与合规 | 法律风险 | 不存储/不转发视频；仅运行时解析公开 URL；GPL-3.0 + NOTICE 归属 |
| 免费集数限制 | 部分集仅有预览 | 详情页标注免费集数；`preview-only` 映射为 409 并在 UI 提示 |
| Schema 过度抽象导致复杂页面难写 | 可维护性下降 | 保留 `SchemaPage.vue` 作为"逃生舱"，复杂交互可局部手写 |

## 11. Phase 2 细化方案（签名播放）

> 状态：🚧 进行中（工作包 1–3 已实现并通过离线向量验证；工作包 4 的密钥推导、CENC 解密与清晰度选择已离线实现；线上签名接口返回 200/0 字节，待继续联调）。本节是对「后续规划」中 Phase 2 的展开，依据上游 `src/native/` 的实际实现整理；签名、设备身份与解密逻辑**只在 Node BFF 运行**。

### 11.1 目标与边界

| 项目 | 内容 |
|------|------|
| 目标 | 突破公开 fallback 的 360p 限制，拿到签名接口返回的多档清晰度与更完整片源 |
| 运行形态 | 仅 BFF；浏览器直连模式不接入签名链路（密钥与设备身份不可下发到前端） |
| 上游依据 | `playback-v5.js`、`playback-signature.js`、`playback-device.js`、`app-source.js`、`hongguo.js`、`download-quality.js` |
| 默认开关 | `SIGNED_PLAYBACK_ENABLED=false`，灰度开启；签名失败自动降级到现有公开 fallback |
| 合规基线 | 不存储/不转发视频字节；仅解析公开可访问接口；GPL-3.0 归属保留 |

### 11.2 关键依赖与现实约束

| 难点 | 上游实现 | 对本项目的影响 |
|------|----------|----------------|
| 设备身份不可伪造 | `playback-device.js`：`ttEncrypt` + `device_register` 得到 `device_id/iid/cdid` | 需先注册并维护进程级状态；身份与签名不得出现在日志或前端 |
| 两套签名器 | `playback-v5.js`（`signPlaybackV5`）与 `playback-signature.js`（`signPlayer`，Argus/Ladon/Simon） | 不同端点使用不同签名器，需按端点分派 |
| 加密片源 | `hongguo.js`：`spade_a → AES Key`、`decryptMp4Buffer` | 上游是整文件内存解密，Web 需改为 MSE 分片解密或 BFF Range 解密代理 |
| SDK 路径依赖原生二进制 | `sdk-playback.js` spawn helper（`--videos` / `--cache`） | 纯 Node BFF 无法复用，不纳入本节范围 |

### 11.3 工作包拆解

| 序号 | 工作包 | 主要改动 | 验收点 |
|:----:|--------|----------|--------|
| 1 | 设备身份层 | 实现 `ttEncrypt` + `/service/2/device_register/?tt_data=a...` 注册，缓存 `device_id/iid/cdid`；配置注入，禁止日志打印身份 | 注册成功后可稳定取得三项身份；重启/过期可重新注册；错误信息不含身份值 |
| 2 | 签名引擎移植 | `signPlaybackV5`：F13 哈希、carrier 分组密码、Medusa protobuf、Helios 变换、`_rticket` 在 1024 个候选中挑选、gzip body 参与签名、5 个签名 header；`signPlayer`：Argus/Ladon/Simon | 移植上游合成向量 `signing-v5-f13.json`（32 组）、`signing-v5-carrier.json`（4 组），离线测试全绿且不连真实上游 |
| 3 | 签名请求层 | 端点 `player/v1`、`reading.snssdk.com/.../preload/v1`、`video_tab/...`、`multi_video_model/v1`；固定 gzip body 与 App UA；Host 白名单扩展至 `api5-normal-sinfonlineb/sinfonlinea.fqnovel.com`、`reading.snssdk.com`、`log5-applog-lf.fqnovel.com` | 签名请求返回多档片源；失败自动降级到公开 fallback；保留 `redirect:'manual'`、体积上限与 SSRF 防护 |
| 4 | 多清晰度与解密 | 解析 `video_model` 的多档 URL + `spade_a` + codec；加密流走 MSE 分片解密或 BFF Range 代理；`quality.ts` 选择逻辑已实现 | 🔴/🟡 解密与代理已实现并通过离线测试；**清晰度切换特性本期跳过，标记 🟡 待完善**（无真实片源可验证，设置页已提示） |
| 5 | UI 适配 | `VideoPlayer.vue` 支持 HLS/加密流；复用 `refresh` 动作；新增 `signed-unavailable` / `device-blocked` 错误分支 | 🟡 仅保留错误分支设计；**清晰度切换 UI 不实施** |
| 6 | 配置、归属与文档 | `SIGNED_PLAYBACK_ENABLED` 默认关闭；身份文件不入库；签名常量仅存服务端；补 `NOTICE` 中 `N3urda/hongguoTV` 的 GPL-3.0 归属；同步架构/指南文档 | 前端产物无密钥与身份；`pnpm build` / `pnpm test` / `pnpm docs:build` 全通过 |

> **实施记录（2026-11-25）**：工作包 1–3 已落地在新增包 `packages/signing`（`@hongguo/signing`，Node-only）；BFF 通过 `SIGNED_PLAYBACK_ENABLED` 开关启用，默认关闭，任何签名失败自动回退公开片源。签名请求按上游顺序实现 **7 条路由**（preload、video_tab、player_b、player_a、两个 model 域名、legacy Argus/Ladon），空响应按上游策略重试一次，并兼容 `data['1004']` / `video_model_data` 及字符串形式的 `video_model`。离线测试共 **22 个**（上游合成向量逐字节一致）。
>
> **配置变更（2026-11-27）**：上述「默认关闭」为 Phase 2 历史状态。现签名链路（播放 + 分集列表补全）已改为**默认开启**，只有显式设置 `SIGNED_PLAYBACK_ENABLED=false` 才关闭；详见 [全集分集列表补全方案](./03-全集分集列表补全方案.md)。
>
> **线上结论**：设备注册实测成功；7 条签名路由均返回 HTTP 200 / 0 字节。用**上游原始 `app-source.js` 在同一环境、同一 vid** 做对照实验，同样得到 `EMPTY_RESPONSE`；再用 **curl 重放同一条已签名请求**（不同 HTTP 栈/TLS 指纹）仍为 200/0 字节。因此可排除本项目移植、签名实现与 Node HTTP 栈的问题——阻塞来自上游网关/网络环境。故**尚未拿到签名片源**，M1 线上联调需换网络环境或等待上游恢复后再验证（`pnpm check:signed` / `pnpm check:signed:curl` 可快速复测）。
>
> **M2 进展（2026-11-25）**：工作包 4 的密钥与解密部分已完成，新增 `content-key.ts`（`spade_a → 16 字节 AES Key`、CENC AES-CTR sample 解密）、`mp4.ts`（box 解析、CENC 样本解密、moov 重建与 `stco` 偏移修正）、`quality.ts`（`auto/1080p/720p` 归一与不降级选择）。`media-proxy.ts` 提供 Range 解密代理骨架：注册签名片源返回不透明 token，`GET /api/media/:token` 支持完整/Range 响应并从解密缓存切片；CDN URL 与密钥不下发浏览器。清晰度参数已从设置页贯通到 BFF（`/api/play?quality=`）。上述能力共 33 个签名包测试通过（含 3 个代理端到端测试）。**尚未做**：浏览器侧 MSE 分片播放（当前代理为整文件解密+缓存，128MB 上限）、真实片源下的端到端验证。

> 签名向量来自 `N3urda/hongguoTV` 的 GPL-3.0-only 合成测试数据（无用户身份、会话或真实媒体 URL），与本项目许可证兼容；移植后须保留归属。

### 11.4 实施顺序与里程碑

1. **M1 — 能拿到签名片源**：工作包 1 → 2 → 3。以离线签名向量为准，不依赖线上接口可用性。**当前状态：代码完成、离线全绿；线上签名接口返回空响应，联调未完成。**
2. **M2 — 能播高清/加密片源**：工作包 4 的密钥推导、CENC 解密、Range 代理已实现；**清晰度切换特性跳过，标记 🟡 待完善**；浏览器 MSE 分片播放与真实片源端到端验证未做。
3. 每个工作包独立可回滚；默认开关关闭时，现有 MVP 行为完全不变（已实测 `/api/play` 正常返回公开 360p 片源）。
4. **清晰度切换标记 🟡 待完善、本期跳过**：`quality.ts` 的选择逻辑与 `?quality=` 参数链路保留，但不再投入 UI/播放链路；设置页已明确提示当前固定 360p。

### 11.5 不在 Phase 2 范围

- SDK 原生 helper 链路（`sdk-playback.js`，需随应用分发二进制）
- 账号登录、已购内容、观看历史（Phase 4）
- 弹幕、第三方源适配（Phase 3 / 更晚）
- Schema 可视化编辑器（Phase 5）

> 与 [总体架构与模块划分](../architecture/01-总体架构与模块划分.md) §11「扩展点」一致：结构性变化落在 provider 与注册表，页面与组件逻辑保持稳定。

### 11.6 原项目容错机制对照

上游 `hongguo-drama` 并非"解决"了空响应，而是把它当成常见 transient 错误，通过重试、换身份、多级降级来容错。对照如下：

| 机制 | 上游实现 | 本项目现状 |
|------|----------|------------|
| 签名路由 | 7 条签名候选 + 1 条旧版 API 兜底：preload → video_tab → player_b → player_a → 两个 model 域名 → legacy → `api_preload` | ✅ 已按相同顺序实现（8 条） |
| 空响应重试 | 每条路由最多 2 次，`EMPTY_RESPONSE` 后等 250ms；成功后记住 `preferredPlaybackRoute` | ✅ 已实现，含偏好路由记忆（成功路由下次优先，测试验证短路） |
| 业务码 | `code !== 0` 判 `BUSINESS_REJECTED`（含 110001 特殊分支） | ✅ 已实现：非零业务码短路路由，并立即轮换身份 |
| 设备身份轮换 | 连续空响应累计 2 轮且距上次重置 ≥30s → `resetPlaybackDevice()` 重新注册；请求间节流 1s 避免注册风暴 | ✅ 已实现：单次调用内轮换 1 次（需 ≥30s），跨调用累计 2 轮后轮换；1s 节流与串行队列；4 个离线测试 |
| 多级降级 | SDK helper → App 签名 API → 官网 fallback → 旧 `apiCall` preload → 再试 Web | ✅ 8 路由中已含旧版 `api_preload` 兜底 + 签名失败→公开 fallback；SDK helper 与 Web 二次兜底不在范围 |
| 加密片源 | `spade_a → deriveKey → decryptMp4File` 下载整文件解密到本地，ByteVC2 交 ffmpeg `-decryption_key` | ✅ 算法层已实现；用 BFF 整文件解密 + Range 代理替代 Electron 本地文件链路 |
| 公开路径校验 | fallback 接口优先；`_ROUTER_DATA` 严格核对 vid/series_id；JSON-LD 必须绑定当前播放器；`protectedPlayback` → 仅预览 | ✅ `@hongguo/core` 已实现同类校验与 `preview-only` 映射 |

**结论**：上游同样会在本环境得到 `EMPTY_RESPONSE`（已用原始 `app-source.js` 与 curl 重放双重对照），它靠降级维持可用，而非绕过网关。

**已完成的差距**：设备身份轮换、偏好路由记忆、业务码细分与旧版 `api_preload` 兜底均已按上游语义移植，剩余差异仅 SDK helper（依赖原生二进制）与 Web 二次兜底。

### 11.7 Phase 3 外部源适配（已实现）

按 §12 后续规划，Phase 3 的多源适配已落地。四个外部源均为**公开页面/API**，无账号、无签名密钥：

| 源 | ID 前缀 | 数据来源 | 播放地址 |
|----|---------|----------|----------|
| DramaBox | `dramabox:` | 英文 SSR `__NEXT_DATA__`（`/browse`、`/search`、`/drama/{id}`） | 官方 `dramaboxdb.com` 未加密 MP4 |
| ReelShort | `reelshort:` | 官网 SSR `__NEXT_DATA__`（首页书架、`/search`、`/movie/...`、`/episodes/...`） | 官方 HTTPS 直链 |
| 河马 | `hema:` | `kuaikaw.cn` SSR + `/seo/video/6007` JSON | `mp4720p` / `mp4` |
| 西饭 | `xifan:` | `xifan-api-cn.youlishipin.com` JSON API | `playUrl` |

实现要点：
- `@hongguo/core` 新增 `providers/external.ts`：统一的 `ExternalProvider` 接口（catalog/search/detail/play 请求构造 + 解析），`HongguoService` 按 `query.source` 或 ID 前缀分派
- 类型扩展：`SourceId`、`DramaDetail.source`、`PlaySource.source` 纳入外部源；锁定集以 `preview-only` 抛出明确提示
- Host 白名单扩展至四个官方域名，沿用 `HttpClient` 的 SSRF/体积防护与 `redirect:'manual'`
- Schema 设置页新增「片源平台」选择（红果/DramaBox/ReelShort/河马/西饭），参数经 `settings.source` 贯通 catalog/search/detail/play 数据源
- BFF 路由与 `BffClient` 透传 `?source=`；5 个离线解析测试覆盖四源的目录/搜索/详情/播放与锁定态

> 外部源均为公开内容，不绕过付费；锁定集只给出官方平台提示。生产可用性受各官网地区限制影响。

> **包体积优化（2026-11-27）**：`HongguoService` 按前缀动态 `import('./providers/external.js')`，`@hongguo/core/browser` 改为窄入口（不再 `export * from './index.js'`），`@hongguo/client` 仅从 `@hongguo/core/error` 运行时导入 `HongguoError`。外部源 16.3KB（gzip 4.9KB）成为按需 chunk，初始 JS 从 191KB 降到 176.6KB（gzip 68.2 → 64.9KB）。

### 11.8 Phase 4 持久化与本地资料库（已实现）

按 §12 后续规划实施，但因 §2.2 约束**不接入上游私有登录态**：

| 能力 | 实现 | 边界 |
|------|------|------|
| 服务端持久化缓存 | `@hongguo/core/node` 的 `createSqliteCache()`，基于 Node 内置 `node:sqlite`，实现 `CachePort`（TTL、get/set/delete/clear） | BFF 通过 `CACHE_DB` 启用，留空仍用内存缓存；关闭时释放句柄 |
| 本地收藏 | web `library` store，写入 `localStorage`，详情页「收藏」按钮经 schema `favorite` 动作切换 | 不上传、不跨设备同步 |
| 观看历史 | 进入播放页时由 `play.source` 数据源记录 seriesId/标题/封面，最多 30 条 | 本地持久化，可清空 |
| 「我的」页 | `libraryPage` schema + `/library` 路由 + `library.read` 数据源，两个 `cardGrid` 展示收藏与历史 | 复用现有 `drama-card`/`empty` 组件，无新增 UI 组件 |

新增 2 个 SQLite 缓存离线测试（TTL 过期、跨句柄持久化）。

### 11.9 Phase 5 Schema 版本化与编辑器（已实现）

| 能力 | 实现 |
|------|------|
| 版本与校验 | `@hongguo/schema` 新增 `SCHEMA_VERSION`、`validatePageSchema()`、`validateSchemaDocument()`；拒绝 `script`/`iframe` 等危险节点，限制深度/数量 |
| 本地覆盖 | web `schema-editor` store 持久化到 `localStorage`（`hongguo.schema.v1`），`resolvePageSchema()` 优先读取覆盖；保存前做结构校验 |
| 可视化编辑器 | `/editor` 页面 + `code-editor` 组件：选择页面、编辑 JSON、保存覆盖/恢复内置、打开预览、加载远程文档 |
| 远程下发 | BFF `GET /api/schemas` 返回 `{version, pages}`，编辑器可加载并校验同源或可信来源的文档 |
| 动作扩展 | `select-schema` / `draft-schema` / `save-schema` / `reset-schema` / `load-schema-remote` |

安全边界：schema 只作为数据解析，不执行脚本；远程文档有 256KB 上限与结构校验，失败不覆盖现有配置。CDP 端到端验证：修改首页标题 JSON → 保存 → 首页标题即时更新。

## 12. 后续规划

| 阶段 | 内容 | 状态 |
|------|------|:----:|
| Phase 2 | 见 §11 细化方案（M1 就绪、M2 解密/代理就绪；清晰度 🟡 待完善） | 🚧 |
| Phase 3 | 多源适配（dramabox / reelshort / hema / xifan）见 §11.7 | 🏁 |
| Phase 4 | 本地收藏/历史 + SQLite 持久化缓存见 §11.8（登录态不做） | 🏁 |
| Phase 5 | Schema 版本化/校验、本地覆盖与可视化编辑器见 §11.9 | 🏁 |

## 13. 关联文档

- [总体架构与模块划分](../architecture/01-总体架构与模块划分.md) —— 分层、端口、部署拓扑
- [本地开发与运行](../guides/01-本地开发与运行.md) —— 安装、双模式、排障
- [核心包 API 参考](../references/01-核心包API参考.md) —— 函数签名、REST 接口、上游字段
