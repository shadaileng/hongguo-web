# 核心包 API 参考

> **本页信息**
>
> | 项目 | 内容 |
> |------|------|
> | 文档编号 | 01 |
> | 文档版本 | v1.0.32 |
> | 文档状态 | 🚧 进行中 |
> | 最后更新 | 2026-12-16 |
> | 对应功能/内容 | `@hongguo/core` 导出面、`@hongguo/schema` 类型、BFF REST 契约、上游字段映射 |
>
> **变更历史**
>
> | 日期 | 版本 | 说明 |
> |------|:----:|------|
> | 2026-12-16 | v1.0.32 | §11.9 新增 tracker announce/scrape 接口与动态 trackerlist 配置字段（[26 号方案](../plans/26-社区发现与共享模块方案.md)） |
> | 2026-12-16 | v1.0.31 | §11.9 新增管理员社区配置读写接口；§9.3 新增 `save-community-config` 动作（[26 号方案](../plans/26-社区发现与共享模块方案.md)） |
> | 2026-12-15 | v1.0.30 | §11.9 新增社区发现、授权发布、签名接收与撤销 REST 契约；§9.3 新增社区共享动作（[26 号方案](../plans/26-社区发现与共享模块方案.md)） |
> | 2026-12-14 | v1.0.29 | §11.8 `localHash` 覆盖 `version`/`since` 回退路径；`unchanged` 响应写回云端游标（[25 号方案](../plans/25-收藏历史同步不丢失方案.md)） |
> | 2026-12-14 | v1.0.28 | §11.8 `/api/me/library` 增加 `localHash` 参数，只有云端 hash 与本地快照 hash 都一致才返回 `unchanged`（[25 号方案](../plans/25-收藏历史同步不丢失方案.md)） |
> | 2026-12-14 | v1.0.27 | §11.8 `/api/me/library` 增加 `hash` + `serverSeq` 拉取、`baseHash` 上行与 `deviceSeq` 响应；保留 `version`/`since` 回退（[25 号方案](../plans/25-收藏历史同步不丢失方案.md)） |
> | 2026-12-14 | v1.0.26 | §11.8 `/api/me/library` 增加全局 `version` 参数与 `unchanged` 响应，POST 返回递增后的 `version`，条目带 `revision`（[25 号方案](../plans/25-收藏历史同步不丢失方案.md)） |
> | 2026-12-13 | v1.0.25 | §11.8 `/api/me/library` 增加 `events=1` 增量拉取与 `events[].seq` 幂等写入，冲突条目返回 `conflict`（[25 号方案](../plans/25-收藏历史同步不丢失方案.md)） |
> | 2026-12-08 | v1.0.24 | §9.3 新增 `admin-delete-user` 动作；§11.8 新增 `DELETE /api/admin/users/:id`（[21 号方案](../plans/21-用户模块与多端同步方案.md)） |
> | 2026-12-08 | v1.0.23 | §9.3 动作类型新增 `register`，对齐独立注册页（[21 号方案](../plans/21-用户模块与多端同步方案.md)） |
> | 2026-12-07 | v1.0.22 | §11.8 新增管理员迁移状态/执行接口与 `migration-failed` 错误（[22 号方案](../plans/22-数据库迁移管理方案.md)） |
> | 2026-12-07 | v1.0.21 | §11.8 新增用户模块 REST 契约（账号密码 / TOTP、云端收藏历史与管理员接口，[21 号方案](../plans/21-用户模块与多端同步方案.md)） |
> | 2026-12-07 | v1.0.20 | §9.3 动作类型对齐当前实现，新增 `remove-favorite`（我的页双 tab 时间轴，[20 号方案](../plans/20-历史与收藏统一时间轴方案.md)） |
> | 2026-12-05 | v1.0.19 | §3/§10 补充 `listSeriesPlan()` 与 `GET /api/series/plan/:seriesId`：官方系列季列表 |
> | 2026-12-05 | v1.0.18 | §3 补充 `seriesBaseMatches()`：同系列标题允许省略副标题（前缀变体），修复短标题续集被漏掉 |
> | 2026-12-05 | v1.0.17 | §3 补充 `seriesStatusBadge()`：`series_status > 1` 映射为「预约」徽章，`1` / `0` / 未知值不显示 |
> | 2026-12-05 | v1.0.16 | §3/§10 补充官方同系列字段查询：`fetchSeriesFields()`、`POST /api/series/related` 与 `SeriesFields*` 类型 |
> | 2026-12-02 | v1.0.15 | §5/§6 补充 `Logger` 级别与时间戳选项（`LogLevel`、`LOG_LEVELS`、`ConsoleLoggerOptions`、`parseLogLevel`）；BFF 新增 `LOG_LEVEL` 环境变量 |
> | 2026-11-29 | v1.0.14 | §12.3 补充 App 签名搜索兜底 |
> | 2026-11-29 | v1.0.13 | 新增续作接口与 `DramaDetail.social` / `seasonGroupId` / `recommendations` |
> | 2026-11-28 | v1.0.12 | `quality` 参数支持 6 档；`PlayQuery` 与设置页同步 |
> | 2026-11-28 | v1.0.11 | 关联长期跟踪文档「原项目移植进度跟踪」 |
> | 2026-11-28 | v1.0.10 | §12.6/§12.4 补充 `appVid` 映射与 `findAppVid()`，前 5 集也走 SDK 解码 |
> | 2026-11-28 | v1.0.9 | §12.6 补充 Python 解码 sidecar、`parseSdkPlayResponse` 与 `PYTHON_BIN` 配置 |
> | 2026-11-28 | v1.0.8 | 标注 SDK 取源复刻方案已归档（可行性门槛未通过） |
> | 2026-11-28 | v1.0.7 | §12.6 修正 `locked` 语义为上游 `disable_play`，补充 SDK 取源复刻方案引用 |
> | 2026-11-27 | v1.0.6 | §12.6 更新为签名链路默认开启、显式关闭方式与 `.env` 不自动读取的说明 |
> | 2026-11-27 | v1.0.5 | §12.4/§12.6 补充已实施的签名分集补全、`episodeListPort` 与 `locked` 字段 |
> | 2026-11-27 | v1.0.4 | §12.4 补充客人态只返回 5 集的字段证据与补全方案引用 |
> | 2026-11-27 | v1.0.3 | §12.4 补充 `vid_list` 令牌化 ID 与 `isValidVid` 校验规则 |
> | 2026-11-27 | v1.0.2 | §12.3 更新为已实现的重试与错误透出行为（408/429/5xx/4xx 分类） |
> | 2026-11-27 | v1.0.1 | §12.3 补充搜索接口的 502 / `code` 错误形态与容错方案引用 |
> | 2026-11-24 | v1.0.0 | 初版：core/schema/client 导出面、REST 接口、上游字段与错误码 |
>
> **关联文档**：[总体架构与模块划分](../architecture/01-总体架构与模块划分.md) · [本地开发与运行](../guides/01-本地开发与运行.md) · [红果短剧 Web 重构方案](../plans/01-红果短剧Web重构方案.md) · [搜索容错与上游故障兜底](../plans/02-搜索容错与上游故障兜底.md) · [全集分集列表补全方案（已实施）](../plans/03-全集分集列表补全方案.md) · [Node 端 SDK 取源流程复刻方案（已归档）](../plans/04-Node端SDK取源流程复刻方案.md) · [Python 解码 Sidecar 方案（已实施）](../plans/05-Python解码Sidecar方案.md) · [前几集 SDK 取源统一方案（已实施）](../plans/06-前几集SDK取源统一方案.md) · [原项目移植进度跟踪](./02-原项目移植进度跟踪.md) · [App 签名搜索方案（已实施）](../plans/09-App签名搜索方案.md)

## 1. `@hongguo/core` 导出总览

三个入口：

| 入口 | 说明 |
|------|------|
| `@hongguo/core` | 运行时无关：类型、端口、解析器、`HongguoService`、纯 JS 摘要 |
| `@hongguo/core/node` | 上述全部 + Node 适配器（`manual` 重定向、`node:crypto`） |
| `@hongguo/core/browser` | 上述全部 + 浏览器适配器（剥离受限头、WebCrypto） |

## 2. 领域类型

```ts
import type {
  DramaSummary, CatalogResult, SearchResult,
  Episode, DramaDetail, PlaySource, PlaySourceKind,
  CatalogQuery, SearchQuery, DetailQuery, PlayQuery,
  Genre, CompletionStatus,
} from '@hongguo/core';
```

| 类型 | 字段 |
|------|------|
| `DramaSummary` | `seriesId, title, cover, episodeCount, tags, episodeLabel, completionStatus, publishedAt, rank, heat, url` |
| `CatalogResult` | `items, page, total, totalPages, genres, pageTitle, sourceUrl, unsupported, emptyMessage` |
| `SearchResult` | `items, keyword, page, total, totalPages, hasMore` |
| `Episode` | `vid, index, title, seriesId, seriesTitle, cover, webAvailable` |
| `DramaDetail` | `seriesId, title, cover, intro, tags, episodeLabel, announcedTotal, total, webAccessibleEpisodes, episodes, source` + 可选 `social` / `seasonGroupId` / `recommendations` |
| `PlaySource` | `url, vid, quality, width, height, codec, source, userAgent, referer, expiresAt` |

### 2.1 查询参数

```ts
interface CatalogQuery { category?: string; genre?: string; page?: number; forceRefresh?: boolean }
interface SearchQuery  { page?: number; forceRefresh?: boolean }
interface DetailQuery  { forceRefresh?: boolean }
interface PlayQuery    { vid: string; seriesId?: string; forceRefresh?: boolean }
```

`forceRefresh: true` 会同时跳过 Pinia 缓存（前端）与 core TTL 缓存（服务端）。

## 3. `HongguoApi` 契约

```ts
interface HongguoApi {
  listCatalog(query?: CatalogQuery): Promise<CatalogResult>;
  search(keyword: string, query?: SearchQuery): Promise<SearchResult>;
  getDetail(seriesId: string, query?: DetailQuery): Promise<DramaDetail>;
  getPlaySource(query: PlayQuery): Promise<PlaySource>;
  // Optional capabilities: present on the signed BFF / BffClient.
  fetchSeriesFields?(query: SeriesFieldsQuery): Promise<SeriesFieldsResult>;
  listSeriesPlan?(seriesId: string): Promise<SeriesFieldsResult>;
}
```

`HongguoService` 与 `BffClient` 都实现该接口，因此 UI 可以无感切换两种线路。

`SeriesFieldsQuery` 为 `{ seriesId, candidateIds }`；`SeriesFieldsResult` 为 `{ success, items, partial, error? }`，其中 `SeriesFieldsEntry` 包含 `seriesId` 与可选的 `title`（官方 `series_title`）、`cover`、`episodeCount`、`seriesStatus`。`applySeriesFields()` 只把这些值写入候选的 `displayTitle` / `displayCover` / `episodeCount` / `seriesStatus`，分组仍用搜索标题 `title`。

`seriesStatusBadge(status?: number | null): string | null` 把官方状态映射为卡片徽章：`1`（已验证的已上线）返回 `null`，大于 `1` 的未上线状态返回 `'预约'`，`0` / 未知值返回 `null`。Web 的 `DramaCard` 通过 `badge` 字段在封面右上角渲染；预约态精确枚举拿到真实样本后可只改此函数。

`seriesBaseMatches(a: string, b: string): boolean` 判断两个归一化标题是否属于同一系列：完全相等，或互为前缀且较短者不少于 4 个字符（如 `减肥系男神` 与 `减肥系男神减一斤一份惊喜第三季`）。`filterSequels()` 与 `groupRelatedSeries()` 均使用它，避免省略副标题的季被漏掉。

## 4. `HongguoService`

### 4.1 构造

```ts
new HongguoService({
  http,                    // 必填：HttpClient
  cache?,                  // CachePort，默认内存 TTL 缓存
  clock?,                  // Clock，默认 Date.now
  logger?,                 // Logger，默认 silentLogger
  siteOrigin?,             // 默认 https://hongguoduanju.com
  requestTimeoutMs?,       // 默认 12000
  catalogTtlMs?,           // 默认 120000
  searchTtlMs?,            // 默认 60000
  detailTtlMs?,            // 默认 60000
  playTtlMs?,              // 默认 45000
})
```

### 4.2 方法

| 方法 | 行为 | 抛错 |
|------|------|------|
| `listCatalog(query)` | 组装 URL → 取 HTML → 按分类/榜单分派解析 → 缓存 | `input`（非法分类/题材）、`format`（结构异常）、`timeout`、`upstream` |
| `search(keyword, query)` | 关键词 NFKC + trim，长度 1–200；调用搜索接口 → 归一 | `input`（空/超长）、`format`、`upstream` |
| `getDetail(seriesId, query)` | 先试 `/player/{id}`，失败回退 `/detail?series_id=` | `input`（非法 ID）、`format`、`upstream` |
| `getPlaySource(query)` | ① fallback 接口 → ② JSON-LD；命中即缓存 | `input`（非法 vid）、`preview-only`、`not-found` |
| `clearCache()` | 清空全部缓存 | — |

### 4.3 播放解析顺序

```text
1. POST /api/video/protected/fallback-play-info  { item_id: vid }
     → 校验 StatusCode === 0
     → main_url 必须 https、公网、Host ∈ {qznovelvod|fqnovelvod|douyinvod}.com
     → url_expire 换算为毫秒，已过期或剩余 < 5s 视为无效
     → 返回 quality='360p', width=360, height=640

2. GET /player/{seriesId}/{vid}  →  解析 JSON-LD VideoObject.contentUrl
     → 页面 protectedPlayback === true 时抛 preview-only（不继续猜）
     → contentUrl 必须与当前 vid/seriesId 匹配，防止拿到推荐位
     → 返回 quality='source', 宽高未知

3. 全部失败 → HongguoError('not-found')
```

## 5. 端口

```ts
interface HttpClient { request<T>(init: HttpRequestInit): Promise<HttpResponse<T>> }

interface HttpRequestInit {
  url: string;
  method?: 'GET' | 'POST' | 'HEAD';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  responseType?: 'text' | 'json';
  maxBytes?: number;
  redirect?: 'follow' | 'error' | 'manual';
}

interface HttpResponse<T> { status: number; url: string; headers: Record<string, string>; data: T }

interface CachePort {
  get<T>(key: string): T | undefined;
  set<T>(key: string, value: T, ttlMs: number): void;
  delete(key: string): void;
  clear(): void;
}

interface Clock { now(): number }

interface Logger {
  debug(message: string, ...args: unknown[]): void;
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
}

type LogLevel = 'debug' | 'info' | 'warn' | 'error';
const LOG_LEVELS: readonly LogLevel[];            // ['debug','info','warn','error']
function parseLogLevel(value: string | undefined, fallback?: LogLevel): LogLevel;
// 大小写不敏感（`DEBUG`/`Info` 均可）；空白/非法值回落 fallback（默认 'info'）。

interface ConsoleLoggerOptions {
  level?: LogLevel;                    // 最低打印级别，默认 'info'
  timestamp?: 'iso' | 'local' | 'none'; // 时间戳前缀，默认不带
  // 'iso'    → 2026-12-02T04:21:31.297Z
  // 'local'  → 2026-12-02 04:21:31.297Z（UTC 格式、本地语义保留 T→空格）
  // 'none'   → 无时间戳
}

interface CryptoPort {
  randomBytes(size: number): Uint8Array;
  md5(data: string | Uint8Array): string;   // 小写 hex
  sm3(data: string | Uint8Array): string;   // 小写 hex
}
```

## 6. 工厂函数

### 6.1 通用

```ts
createFetchHttpClient(options?: {
  fetchImpl?: typeof fetch;
  allowedHosts?: string[] | ((hostname: string) => boolean);
  timeoutMs?: number;
  stripBrowserForbiddenHeaders?: boolean;
  defaultRedirect?: 'follow' | 'error' | 'manual';
}): HttpClient

createMemoryCache(now?: () => number, limit = 256): CachePort
createConsoleLogger(prefix?: string, options?: ConsoleLoggerOptions): Logger
silentLogger: Logger
```

BFF（`apps/server`）用法：`LOG_LEVEL` 环境变量控制级别，`iso` 时间戳自动开启。

```bash
LOG_LEVEL=debug pnpm start   # 显示 debug/info/warn/error
LOG_LEVEL=warn  pnpm start   # 只显示 warn/error（排障最小输出）
```

日志行形如：`2026-12-02T04:21:31.297Z [bff] detail:fetch https://...`

### 6.2 Node 入口

```ts
import {
  createNodeHongguoClient, createNodeHttpClient, createNodeCrypto,
} from '@hongguo/core/node';

const api = createNodeHongguoClient({
  logger: createConsoleLogger('[bff]'),
  allowedHosts: ['hongguoduanju.com'],
});
```

| 工厂 | 特性 |
|------|------|
| `createNodeHttpClient` | 默认 Host 白名单 `hongguoduanju.com`；`redirect: 'manual'` |
| `createNodeCrypto` | `md5` 用 `node:crypto`；`sm3` 用纯 JS（OpenSSL 可能未启用） |
| `createNodeHongguoClient` | 组合上述两者，返回 `HongguoService` |

### 6.3 浏览器入口

```ts
import { createBrowserHongguoClient, createWebCrypto } from '@hongguo/core/browser';

const api = createBrowserHongguoClient();
```

| 工厂 | 特性 |
|------|------|
| `createBrowserHttpClient` | 剥离 `user-agent`/`referer`/`cookie`/`origin` 等受限头 |
| `createWebCrypto` | `randomBytes` 用 WebCrypto；`md5`/`sm3` 用纯 JS |
| `createBrowserHongguoClient` | 组合两者 |

> 浏览器模式的成败取决于上游是否返回 CORS 头；当前上游不返回，因此该模式仅作能力演示。

## 7. 解析器（纯函数）

### 7.1 目录

```ts
buildCatalogUrl(options?: { category?: string; genre?: string; page?: number }):
  { url: string; ranking: boolean; category: string; page: number }

parseCatalogPage(html, category, page, sourceUrl, now?): CatalogResult
parseRankingPage(html, category, page, sourceUrl, now?): CatalogResult
parseCatalogByKind(html, { category, page, sourceUrl, ranking }, now?): CatalogResult
```

| 函数 | 数据位置 | 说明 |
|------|----------|------|
| `parseCatalogPage` | `_ROUTER_DATA.loaderData['category_$']` | 读 `recommendList`、`selectorList`、`pagination`；`comic` 分类返回 `unsupported` |
| `parseRankingPage` | `mergeLoaderData` 脚本参数 | 优先解析 `rankList`，失败时回退到 `<article>` DOM 文本 |

### 7.2 搜索

```ts
buildSearchUrl(keyword: string, page: number): string
parseSearchResponse(payload: unknown): ParsedSearch   // { items, total, totalPages, page, hasMore }
toSearchResult(parsed, keyword): SearchResult
normalizeKeyword(value: unknown): string              // NFKC + trim
```

### 7.3 分集

```ts
parseEpisodeListHtml(html: string, seriesId: string): DramaDetail
```

校验链：`seriesDetail.series_id === seriesId`、`data.series_id`（若有）一致、`vid_list` 为纯数字且不重复、非空。任一不满足即抛 `format`。

### 7.4 播放

```ts
interface PlayParseContext { vid: string; seriesId?: string; siteOrigin?: string; now?: number }

parseFallbackPlayPayload(payload: unknown, context: PlayParseContext): PlaySource | null
parseVideoObjectPlaySource(html: string, context: PlayParseContext): PlaySource | null
isProtectedPlayerPage(html: string): boolean
```

### 7.5 页面数据与文本

```ts
readRouterData(html: string): RouterData            // 花括号匹配 + JSON.parse，不执行脚本
loaderDataOf(router): Record<string, unknown>
findCategoryLoader(router, category): Record<string, any> | undefined
findPlayerLoader(router): Record<string, any> | undefined

decodeHtml(value): string
stripTags(value): string
cleanText(value): string
cleanUrl(value): string
safeCover(value): string
normalizeVideoUrl(raw): string
firstNonEmpty(...values): string
isRecord(value): value is Record<string, any>
toInteger(value, fallback?): number
asArray(value): unknown[]
```

### 7.6 URL 与安全

```ts
isPublicMediaUrl(value: unknown): boolean    // 拒绝 loopback/私网/链路本地/凭据/非 http(s)
isHttpsPublicUrl(value: unknown): boolean
seriesIdFromShareUrl(value: string): string  // 裸 ID / 分享链接 / 页面文本
normalizeSeriesId(value: unknown): string    // ^\d{1,30}$ 或 ''
normalizeVid(value: unknown): string
```

私有网段判定覆盖：`0/8`、`10/8`、`100.64/10`、`127/8`、`169.254/16`、`172.16/12`、`192.168/16`、`192.0/24`、`198.18/15`、`224+`、IPv6 `::`、`::1`、`fc00::/7`、`fe80::/10`、IPv4-mapped。

### 7.7 摘要

```ts
md5(input: string | Uint8Array): Uint8Array
sm3(input: string | Uint8Array): Uint8Array
toHex(bytes: Uint8Array): string
```

纯 JS 实现，浏览器与 Node 结果一致；用于 `CryptoPort` 与未来签名链路。

## 8. 错误模型

```ts
type HongguoErrorKind =
  | 'input' | 'timeout' | 'upstream' | 'format'
  | 'blocked' | 'not-found' | 'preview-only';

class HongguoError extends Error {
  kind: HongguoErrorKind;
  status?: number;
  retryable: boolean;   // 默认 timeout / upstream 为 true
  fallback: boolean;    // 结构异常时为 true，提示可尝试降级
}

toHongguoError(error: unknown, fallbackMessage?: string): HongguoError
```

| kind | 典型来源 | BFF 状态码 |
|------|----------|:----------:|
| `input` | 参数缺失/非法 | 400 |
| `blocked` | SSRF 规则 | 400 |
| `not-found` | 分集为空/无片源 | 404 |
| `preview-only` | 仅预览 | 409 |
| `timeout` | 超时 | 504 |
| `upstream` | 网络/5xx | 502 |
| `format` | 上游结构变化 | 502 |

## 9. `@hongguo/schema`

### 9.1 节点

```ts
interface SchemaNode {
  type: string;
  id?: string;
  props?: Record<string, SchemaValue>;
  bind?: string;
  when?: SchemaCondition | SchemaCondition[];
  repeat?: { over: string; as: string; indexAs?: string };
  slots?: Record<string, SchemaNode | SchemaNode[]>;
  children?: SchemaNode[];
  on?: Record<string, SchemaAction | SchemaAction[]>;
  class?: string;
}
```

### 9.2 条件

```ts
type SchemaConditionOp =
  | 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte'
  | 'truthy' | 'falsy' | 'includes' | 'empty' | 'notEmpty';

interface SchemaCondition { path: string; op?: SchemaConditionOp; value?: SchemaValue }
```

多个条件是 **AND** 关系。`path` 可省略前导 `$`。

### 9.3 动作

```ts
type SchemaActionType =
  | 'navigate' | 'search' | 'play' | 'set' | 'refresh' | 'back'
  | 'favorite' | 'find-sequels' | 'play-next'
  | 'remove-history' | 'remove-favorite' | 'check-updates'
  | 'select-schema' | 'draft-schema' | 'save-schema' | 'reset-schema'
  | 'load-schema-remote' | 'toggle-fullscreen'
  | 'set-auth' | 'register' | 'login' | 'logout' | 'sync-library'
  | 'totp-setup' | 'totp-enable' | 'totp-disable' | 'admin-remove' | 'admin-delete-user' | 'run-migrations'
  | 'community-consent' | 'community-alias' | 'community-revoke' | 'save-community-config';

interface SchemaAction {
  type: SchemaActionType;
  to?: string;                          // 支持 {$binding} 插值
  query?: Record<string, SchemaValue>;
  key?: string;                         // set：设置键（支持点路径）
  value?: SchemaValue;
  event?: string;
  method?: 'password' | 'totp';          // login：二选一登录方式
}
```

### 9.4 页面

```ts
interface PageDataSource {
  id: string;
  source: string;
  params?: Record<string, SchemaValue>;
  when?: SchemaCondition | SchemaCondition[];
  optional?: boolean;
}

interface PageSchema {
  id: string;
  route: string;
  title: string;
  description?: string;
  data: PageDataSource[];
  layout: SchemaNode;
  meta?: Record<string, SchemaValue>;
}
```

### 9.5 导出

```ts
import { pageSchemas, getPageSchema, appNav } from '@hongguo/schema';
import { homePage, searchPage, detailPage, playPage, settingsPage } from '@hongguo/schema';
```

| 导出 | 内容 |
|------|------|
| `pageSchemas` | 五份 schema 的数组 |
| `getPageSchema(id)` | 按 `id` 或 `route` 查找 |
| `appNav` | `[{ label: '发现', to: '/' }, ...]` |

### 9.6 数据源键

| 键 | 参数 | 返回 |
|----|------|------|
| `catalog.list` | `category, genre, page, forceRefresh` | `CatalogResult` |
| `search.query` | `q, page` | `SearchResult \| null` |
| `detail.episodes` | `seriesId` | `DramaDetail` |
| `detail.episodeAt` | `seriesId, vid` | `{ index, title, total, webAvailable }` |
| `play.source` | `seriesId, vid, forceRefresh` | `PlaySource` |
| `settings.read` | — | 设置快照 |

## 10. `@hongguo/client`（BFF REST）

```ts
import { BffClient, createBffClient } from '@hongguo/client';

const api = createBffClient({ baseUrl: 'http://localhost:8787', timeoutMs: 20_000 });
```

| 方法 | 请求 |
|------|------|
| `listCatalog` | `GET /api/catalog?category&genre&page&refresh` |
| `search` | `GET /api/search?q&page&refresh` |
| `getDetail` | `GET /api/detail/:seriesId?refresh` |
| `getPlaySource` | `GET /api/play?vid&seriesId&refresh` |
| `searchSeries` | `GET /api/series/search?q&afterSeason&refresh` |
| `findSequels` | `GET /api/series/sequels/:seriesId?title&refresh` |
| `fetchSeriesFields` | `POST /api/series/related`（body: `{ seriesId, candidateIds }`） |
| `listSeriesPlan` | `GET /api/series/plan/:seriesId` |

`refresh` 取值为 `1` 或省略。非 2xx 响应会被转换为带 `kind` 的 `HongguoError`，`retryable` 在 `5xx` 或 `429` 时为 `true`。

## 11. BFF REST 契约

### 11.1 `GET /api/health`

```json
{ "ok": true, "mode": "bff", "time": "2026-11-24T10:43:49.596Z" }
```

### 11.2 `GET /api/config`

```json
{
  "mode": "bff",
  "site": "hongguoduanju.com",
  "categories": ["real-drama", "comic-drama", "ai-drama"],
  "rankings": ["hot-drama", "hot-real-drama", "hot-comic-drama", "hot-ai-drama"]
}
```

### 11.3 `GET /api/catalog`

| 参数 | 默认 | 说明 |
|------|------|------|
| `category` | `real-drama` | 分类或榜单 slug |
| `genre` | 空 | 题材 slug（仅分类页有效） |
| `page` | `1` | 页码 |
| `refresh` | — | `1`/`true` 强制刷新 |

响应：`CatalogResult`。

### 11.4 `GET /api/search`

| 参数 | 必填 | 说明 |
|------|:----:|------|
| `q` | ✅ | 关键词，缺失返回 400 |
| `page` | — | 默认 1 |
| `refresh` | — | 强制刷新 |

响应：`SearchResult`。

### 11.5 `GET /api/detail/:seriesId`

响应：`DramaDetail`。`seriesId` 必须为 1–30 位数字。

### 11.6 `GET /api/play`

| 参数 | 必填 | 说明 |
|------|:----:|------|
| `vid` | ✅ | 分集视频 ID，缺失返回 400 |
| `seriesId` | — | 提供后可启用 JSON-LD 兜底 |
| `refresh` | — | 强制刷新 |

响应示例：

```json
{
  "url": "https://v3-hgweb.qznovelvod.com/.../video/tos/cn/...?a=8662&...",
  "vid": "7704580213098679358",
  "quality": "360p",
  "width": 360,
  "height": 640,
  "codec": "h264",
  "source": "web",
  "userAgent": "Mozilla/5.0 ...",
  "referer": "https://hongguoduanju.com/",
  "expiresAt": 1795518963000
}
```

### 11.7 错误响应

```json
{ "error": { "message": "缺少搜索关键词 q", "kind": "input", "retryable": false } }
```

### 11.8 用户模块 REST 契约

私有路由（`/api/auth/*`、`/api/me/*`、`/api/admin/*`）统一：

- `Cache-Control: no-store`，跳过 ETag 中间件。
- 会话通过 `hg_session` httpOnly Cookie 传递；写操作需要 `x-csrf-token` 请求头。
- 错误响应为 `{ error: { message, kind } }`，常见 `kind`：`input`、`unauthorized`、`forbidden`、`csrf`、`conflict`、`rate-limited`、`config`、`not-found`、`migration-failed`（后者附带 `migrationId`）。

| 方法 | 路由 | 请求体 / 参数 | 成功响应 |
|------|------|---------------|----------|
| POST | `/api/auth/register` | `{ username, password }` | `{ user, csrfToken }` |
| POST | `/api/auth/login/password` | `{ username, password }` | `{ user, csrfToken }` |
| POST | `/api/auth/login/totp` | `{ username, code }` | `{ user, csrfToken }` |
| POST | `/api/auth/logout` | — | `{ ok: true }` |
| GET | `/api/auth/me` | — | `{ user, csrfToken, totp }` |
| POST | `/api/auth/totp/setup` | — | `{ secret, uri }` |
| POST | `/api/auth/totp/enable` | `{ code }` | `{ ok: true }` |
| POST | `/api/auth/totp/disable` | — | `{ ok: true }` |
| GET | `/api/me/library` | `hash`、`localHash`、`serverSeq`、`version`、`since`、`deviceId` | `{ unchanged, hash, serverSeq, version, items, events, serverTime }` |
| POST | `/api/me/library` | `{ deviceId, items, events, baseHash }` | `{ ok, deviceSeq, serverSeq, hash, version, serverTime }` |
| GET | `/api/admin/users` | — | `{ items }` |
| DELETE | `/api/admin/users/:id` | `id` + CSRF | `{ ok: true }` |
| GET | `/api/admin/migrations` | — | `{ current, applied, pending }` |
| POST | `/api/admin/migrations/run` | — + CSRF | `{ applied, skipped }` |
| GET | `/.well-known/hongguo-node` | — | `{ links }` |
| GET | `/api/community/nodeinfo` | — | `{ instanceId, publicKey, version, schemaVersion, capabilities }` |
| GET | `/api/community/instances` | — | `{ self, items }` |
| GET | `/api/community/peers` | — | `{ self, peers }` |
| POST | `/api/community/peers` | `{ self, peers }` | `{ ok, added }` |
| POST | `/api/community/tracker/announce` | `{ announce }` | `{ accepted, rejected }` |
| GET | `/api/community/tracker/peers` | `swarm` | `{ swarm, records }` |
| POST | `/api/community/ingest` | `{ records }` | `{ accepted, rejected }` |
| GET | `/api/community/feed` | `dataset`、`limit` | `{ items }` |
| GET | `/api/me/community-share` | 登录 + CSRF | `{ available, enabled, alias, items }` |
| POST | `/api/me/community-share/consent` | `{ dataset, enabled, scope, alias }` + CSRF | 共享设置 |
| POST | `/api/me/community-share/alias` | `{ alias }` + CSRF | `{ ok: true }` |
| POST | `/api/me/community-share/selection` | `{ dataset, seriesIds }` + CSRF | `{ ok, count }` |
| POST | `/api/me/community-share/revoke` | `{ dataset }` + CSRF | 共享设置 |
| GET | `/api/admin/community-config` | 管理员 | `{ enabled, seeds, publicBaseUrl, ... }` |
| POST | `/api/admin/community-config` | 配置字段 + 管理员 + CSRF | 规范化后的运行时配置 |
| GET | `/api/admin/users/:id/library` | `id` | `{ items }` |
| DELETE | `/api/admin/users/:id/library/:kind/:seriesId` | `id`、`kind`、`seriesId` + CSRF | `{ ok: true }` |

`user` 形如 `{ id, username, role: 'user' | 'admin', totpEnabled }`。`items` 中的 `kind` 为 `favorite` / `history`，`payload` 为 JSON 字符串，`deletedAt` 非 `null` 表示墓碑删除；`conflict: true` 表示短窗口内存在多端不同版本，`revision` 为该条记录的单调递增修订号。`hash` 为规范化快照的 MD5 内容摘要；`localHash` 为客户端自己计算的本地快照 hash。只有两者都与服务端 `currentHash` 一致时才返回 `unchanged: true` 和空 `items`；任一不同则返回全量最新快照和新 hash，覆盖本地分叉。`serverSeq` 为按用户递增的事件序号，可用于后续事件增量拉取；`deviceSeq` 为本地设备的幂等序号。不带 `hash` 的请求继续按 `version` 或 `since` 回退。`events` 元素形如 `{ seq, serverSeq, kind, seriesId, payload, deletedAt, clientUpdatedAt }`，服务端按 `(deviceId, seq)` 幂等去重并保留多版本。首个注册用户自动成为 `admin`。详见 [用户模块与多端同步方案](../plans/21-用户模块与多端同步方案.md) 与 [收藏历史同步不丢失方案](../plans/25-收藏历史同步不丢失方案.md)。

## 12. 上游契约

> 以下为实测形态，属**未公开接口**，可能随上游变更。解析器对缺失字段一律抛 `format`，便于快速发现变化。

### 12.1 分类页

```http
GET https://hongguoduanju.com/category/{type}[/{genre}]?page=N
```

关键结构：

```text
_ROUTER_DATA.loaderData["category_$"]
├─ categoryRoute.contentType      // 用于确认分类匹配
├─ recommendList[]                // 条目
│   ├─ series_id, series_name, series_cover
│   ├─ episode_cnt, episode_right_text
│   ├─ tags[], first_visible_time
├─ selectorList[].items[]         // 题材筛选项
│   ├─ selector_item_id, show_name
└─ pagination                     // { total, pageNum, pageSize, totalPages }
```

### 12.2 榜单页

```http
GET https://hongguoduanju.com/rank/{board}?page=N
```

数据来自 `<script data-fn-name="mergeLoaderData">` 的属性参数，解析 `args[0] === 'rank_{board}/page'`，再从 `routerDataFnArgs[0]` 取 JSON。条目含 `seriesId, title, cover, rank, heatText, tags, episodeVids`。缺失时回退到 `<article>` DOM。

### 12.3 搜索

```http
GET https://hongguoduanju.com/api/search/result?aid=8662&query={kw}&page=N
```

```json
{
  "searchList": [{ "name": "...", "video_data": { "series_id": "...", "series_title": "...", "episode_cnt": 47 } }],
  "totalCount": 139, "pageNum": 1, "totalPages": 14, "hasMore": true
}
```

上游也可能返回 HTTP 502 且 body 为 `{"code":"upstream_unavailable","message":"Search is temporarily unavailable.","failure_reason":"resource_response_failed"}`。`requestJson()` 现在会提取 `message` / `code` 并按状态分类：408 → `timeout`、429 / 5xx → `upstream`（可重试）、4xx → `format`（`fallback: true`）；`search()` 对可重试错误自动重试 1 次（间隔 400ms，总预算 `requestTimeoutMs`）。详见 [搜索容错与上游故障兜底](../plans/02-搜索容错与上游故障兜底.md)。

BFF 在官网搜索重试仍失败时，会调用 App 签名搜索 `GET https://api5-normal-sinfonlinea.fqnovel.com/reading/bookapi/search/tab/v`（`tab_type=11`，Gorgon/Medusa 等签名头由 `@hongguo/signing` 生成），并把结果映射为同一 `SearchResult`；App 搜索也失败时保留官网原始错误。详见 [App 签名搜索方案](../plans/09-App签名搜索方案.md)。

### 12.4 详情 / 播放页

```http
GET https://hongguoduanju.com/player/{seriesId}
GET https://hongguoduanju.com/detail?series_id={seriesId}
```

```text
_ROUTER_DATA.loaderData["player_(series_id)/page"]   // 或 detail_page
├─ series_id
├─ protectedPlayback?: true      // 仅预览标记
├─ seriesDetail
│   ├─ series_id, series_name, series_cover, series_intro, tags[]
│   ├─ episode_cnt, accessible_episode_cnt, episode_right_text
│   └─ vid_list[]                // 下标 i → 第 i+1 集；纯数字或令牌 ID（v1_*）
└─ publicVideoSeo                // { available, itemId, durationSeconds, width, height }
```

`vid_list` 当前两种格式共存：旧版纯数字（如 `7704580200943602750`）与新版令牌（如 `v1_UtF-tMv0ZQOLc6pG6Ac46pILong`）。`isValidVid()` / `normalizeVid()` 同时接受两者并拒绝其他字符；`getPlaySource()` 仍把 vid 以 `item_id` 提交给公开兜底接口。

官网客人态（页面配置 `visible_episode_cnt.val=5`、`pcPlaybackAuthState=guest`）的 `vid_list` 只返回 5 集。`series_episode_info.episode_cnt` 是总集数标注，解析后单独暴露为 `DramaDetail.announcedTotal`，不直接当作 `total`。要拿到全集需走 App 签名详情接口（见 §12.6）；补全实现见 [全集分集列表补全方案](../plans/03-全集分集列表补全方案.md)。

### 12.5 播放兜底

```http
POST https://hongguoduanju.com/api/video/protected/fallback-play-info
Content-Type: application/json

{ "item_id": "7704580213098679358" }
```

```json
{
  "main_url": "https://v3-hgweb.qznovelvod.com/.../....mp4?...&mime_type=video_mp4",
  "url_expire": 1795518963,
  "server_time": 1795515821,
  "base_resp": { "StatusCode": 0 }
}
```

`url_expire` 为**秒**级时间戳；`@hongguo/core` 会转换为毫秒并做提前 5 秒的失效判定。

### 12.6 签名分集列表补全

```http
POST https://api5-normal-sinfonlineb.fqnovel.com/novel/player/video_detail/v1/
POST https://api5-normal-sinfonlineb.fqnovel.com/novel/player/multi_video_detail/preload/v1   # 备用，响应嵌套在 data[seriesId].video_data
```

`@hongguo/signing` 的 `createSignedEpisodeListClient().fetchEpisodeList(seriesId)` 注册匿名设备后用 V5 签名请求上述路由，解析 `data.video_data.video_list`。`series_id` / `vid` 是 19 位数字，`preserveLargeIntegers()` 会在 `JSON.parse` 前把它们转成精确字符串。响应必须 `code === 0`、剧集 ID 一致、列表非空且长度不小于 `episode_cnt`，否则报错并返回可降级结果。

`HongguoService` 的可选 `episodeListPort` 会在公开列表短于 `announcedTotal` 时调用该客户端；`mergeEpisodeList()` 按 `vid_index` 对齐：

- 前 N 个公开集保留 `v1_*` 令牌，`webAvailable=true`；
- 其余集使用 App 数字 vid，`webAvailable=false`，`locked` 直接取自上游 `disable_play`，只有真正被上游标记的集才在 UI 显示 🔒；
- 公开令牌集额外带 `appVid`（同集 App 数字 vid），BFF 用 `findAppVid()` 把令牌换成数字 vid 调 SDK 解码，前 5 集也能拿到 1080p；前端仍用原令牌保持选集高亮；
- 两方都没有的集号不会补位，`total` 反映真实合并数量；
- 任何签名失败只记录错误码并保留公开 5 集，不抛给前端。

BFF 默认注入该端口（签名链路默认开启），只有显式 `SIGNED_PLAYBACK_ENABLED=false` 才关闭；浏览器直连模式不注入。仓库不读取 `.env` 文件，改 `.env` 不会影响运行行为。实测 `7711182077240036377` 返回 311 集（首集 `v1_*` 令牌、末集数字 vid）。

> 播放链路补充：V5 签名路由被上游软拦截（`200 + 0 字节`）时，BFF 会调用 Python 解码 sidecar（官方 SDK 摘要协议，stdio JSON 行）解析 `video_list` 数组模型；`@hongguo/signing` 的 `parseSdkPlayResponse()` 将其转成播放选项，`encrypt_info.spade_a` 交给现有 media proxy 解密。配置见 `PYTHON_DECODER_ENABLED` / `PYTHON_BIN`，设计见 [Python 解码 Sidecar 方案](../plans/05-Python解码Sidecar方案.md)。

> `PlayQuery.quality` 支持 `auto / 1080p / 720p / 540p / 480p / 360p`。`auto` 选最高可用档；显式指定时 `selectPlayOption()` 只返回满足该档的最小档位，不静默降级，找不到时由 BFF 回退公开 fallback（360p）。设置页与 API 参数一致。

## 13. 最小使用示例

```ts
// Node
import { createNodeHongguoClient, createConsoleLogger } from '@hongguo/core/node';

const api = createNodeHongguoClient({ logger: createConsoleLogger('[demo]') });

const catalog = await api.listCatalog({ category: 'hot-drama' });
const search = await api.search('红果');
const detail = await api.getDetail(catalog.items[0]!.seriesId);
const play = await api.getPlaySource({ vid: detail.episodes[0]!.vid, seriesId: detail.seriesId });

console.log(play.url, play.expiresAt);
```

```ts
// 测试：注入假 HttpClient，完全离线
import { HongguoService } from '@hongguo/core';

const api = new HongguoService({
  http: {
    async request({ url }) {
      return { status: 200, url, headers: {}, data: '<script>window._ROUTER_DATA = {...}</script>' };
    },
  },
});
```

## 14. 关联文档

- [总体架构与模块划分](../architecture/01-总体架构与模块划分.md) —— 分层与端口设计
- [本地开发与运行](../guides/01-本地开发与运行.md) —— 构建、启动与排障
- [红果短剧 Web 重构方案](../plans/01-红果短剧Web重构方案.md) —— 范围与决策
