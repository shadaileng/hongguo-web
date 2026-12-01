# App 签名搜索方案

> **本页信息**
>
> | 项目 | 内容 |
> |------|------|
> | 文档编号 | 09 |
> | 文档版本 | v1.1.0 |
> | 文档状态 | 🏁 已完成 |
> | 最后更新 | 2026-11-29 |
> | 对应功能/内容 | 把原项目 App 签名搜索（`search/tab/v`）移植到 BFF，作为官网搜索失败时的兜底 |
>
> **变更历史**
>
> | 日期 | 版本 | 说明 |
> |------|:----:|------|
> | 2026-11-29 | v1.1.0 | 实施完成：签名原语移植、搜索请求/解析、BFF 降级，真实联调通过 |
> | 2026-11-29 | v1.0.1 | 开始实施，状态改为 🚧 |
> | 2026-11-29 | v1.0.0 | 初版：实测确认本环境可用，设计签名构造、响应解析与 BFF 接入 |
>
> **关联文档**：[原项目移植进度跟踪](../references/02-原项目移植进度跟踪.md) · [搜索容错与上游故障兜底](./02-搜索容错与上游故障兜底.md) · [总体架构与模块划分](../architecture/01-总体架构与模块划分.md) · [本地开发与运行](../guides/01-本地开发与运行.md) · [核心包 API 参考](../references/01-核心包API参考.md)

## 1. 背景与实测依据

- 跟踪表中 `App 签名搜索` 是核心取数链路最后一个 ❌。
- 用原项目 v8.5 的 `hongguo-app-search.js` + `playback-device.js` 从本机直连实测：
  ```text
  searchApp('全球死考') → success, 6 条结果, 首条「全球死考：刚下刑场你让我去考试一季」
  ```
  说明本环境可用，可以移植。
- 官网搜索目前稳定且有 502 重试，但 App 搜索能作为额外兜底，并在某些剧上提供更全的分季结果。

## 2. 目标与范围

- **目标**：在 `@hongguo/signing` 中实现 App 签名搜索请求与响应解析；BFF 在官网搜索失败时自动降级到它。
- **不包含**：
  - 替换官网搜索为主路径（避免增加上游压力）
  - DOM 嗅探（Electron 专属，按设计排除）
  - 任何账号/登录态搜索

## 3. 原项目实现拆解

来源：`app-source.js`（签名原语）与 `hongguo-app-search.js`（协议/解析）。

1. **设备身份**：复用匿名设备注册（`device_id` / `iid` / `cdid`）
2. **设备 profile**：7.2.2.32，固定 29 个设备字段，顺序参与签名
3. **请求参数**：`query` / `count=20` / `tab_type=11` / `offset` / `ts` / `_rticket`，可选 `search_id` / `passback` 游标
4. **签名头**：
   - `x-argus` / `x-ladon`：`signPlayer()`（本项目已有）
   - `x-gorgon`：RC4 + 位变换，帧头 `8404`
   - `x-helios`：已有内部实现，需导出
   - `x-medusa`：基于完整设备证明的 protobuf + digest，branch 0
5. **branch 选择**：调整 `_rticket` 直到 `branchOf(url, body, ts) === 0`
6. **响应解析**：`search_tabs` 中 `tab_type=11` 的 tab，遍历 cell，过滤无 `video_data` 的广告/推荐位，输出 `series_id` / `title` / `cover` / `episode_cnt` 与分页游标

## 4. 本项目设计

### 4.1 签名包

新增 `packages/signing/src/search.ts`：

```ts
export interface SearchRequest { url: string; init: SignedHttpInit; }
export function buildSignedSearchRequest(input: {
  keyword: string; page: number; identity: PlaybackIdentity; now: number;
  cursor?: { searchId?: string; passback?: string; nextOffset?: number };
}): SearchRequest;

export interface AppSearchResult {
  items: DramaSummary[]; // 复用 core types（type-only 依赖）
  nextOffset: number | null;
  searchId: string;
  passback: string;
}
export function parseAppSearchResponse(payload: unknown, page: number): AppSearchResult;
export function createSignedSearchClient(options): { search(keyword, page): Promise<AppSearchResult> };
```

需要把 v5.ts 的 `helios` 导出，并在 signature.ts 中以可复用方式暴露 `pythonUrlEncode` / `xGorgon` / `buildMedusa` 所需的 protobuf 原语（避免重复实现）。

### 4.2 BFF 接入

- `HongguoService` 增加可选 `searchPort`（与 `episodeListPort` 同模式），或直接在 `signed-playback.ts` 包装层覆盖 `search`
- 采用包装层方案：`getSearch()` 先 `base.search()`；若失败（`retryable` 或 `format`）再调用 App 搜索，映射为 `SearchResult`
- 错误映射：App 搜索失败不抛 5xx，返回官网搜索的原始错误；仅日志记错误码
- `/api/config` 可增加 `appSearch: true` 状态（可选）

### 4.3 安全约束

- 签名材料/设备身份只留在 BFF；日志只记错误码
- Host 白名单新增 `api5-normal-sinfonlinea.fqnovel.com`
- 请求体上限、URL 长度上限、branch 尝试上限 128 次
- 搜索词限制 1–200 字，页码 1–50

## 5. 实施步骤

- [x] 1. 从原项目抓取一组真实请求/响应作为离线向量（不入库敏感头，只入库合成向量）
- [x] 2. 移植 `pythonUrlEncode` / `xGorgon` / `buildMedusa` / `branchOf`，导出 `helios`
- [x] 3. 实现 `buildSignedSearchRequest()`；以真实端点应答作为端到端校验（未做原项目逐字节对比）
- [x] 4. 实现 `parseAppSearchResponse()` 与 `createSignedSearchClient()`
- [x] 5. BFF 包装层接入降级（官网搜索失败才调用 App 搜索）；`/api/config` 状态沿用 `signedPlayback`
- [x] 6. 测试：签名向量、响应解析、降级行为、错误映射
- [x] 7. 真实联调：关键词「全球死考」得到 ≥ 5 条结果；官网搜索失败时自动兜底
- [x] 8. 文档：本方案改 🏁，同步跟踪表、指南、API 参考与 README

### 5.1 实施记录（2026-11-29）

- `signing/src/search-crypto.ts`：从原项目 v8.5 移植 Gorgon/Medusa/hashF13/AesV3/branchOf 等协议原语（GPL-3.0 同源）
- `signing/src/search.ts`：`buildSignedSearchRequest()`、`parseAppSearchResponse()`、`createSignedSearchClient()`
- BFF：`wrap().search()` 先走官网，失败后调 App 搜索；App 也失败则保留官网原始错误，不抛 5xx
- 真实联调：`client.search('全球死考')` → 6 条结果，首条「全球死考：刚下刑场你让我去考试一季」；BFF 降级探针中官网抛错后仍返回 6 条
- 单测新增 3 个（signing 52 个）；`pnpm test` 95/95；`typecheck` / `build` 通过

## 6. 验收标准

- [x] App 签名搜索能返回与实测一致的结果（关键词「全球死考」≥ 5 条）
- [x] 官网搜索被强制失败时，`/api/search` 仍 200 并返回 App 搜索结果
- [x] App 搜索失败时保留官网原始错误，无 5xx，无敏感信息入日志
- [x] `pnpm test` / `typecheck` / `build` / `docs:build` 全绿

## 7. 风险与回退

| 风险 | 处理 |
|------|------|
| Medusa/Gorgon 移植字节不一致 | 步骤 1 的离线向量门槛；不一致则停止，保持官网搜索单路径 |
| 上游签名规则再变化 | 签名集中在 signing 包，便于替换；失败自动降级 |
| 请求量增加 | 只在官网搜索失败时调用，不设为主路径 |
| 许可证 | SIG 相关实现来自 GPL-3.0 原项目，本项目同为 GPL-3.0，补 NOTICE 说明 |

## 8. 关联文档

- [原项目移植进度跟踪](../references/02-原项目移植进度跟踪.md)
- [搜索容错与上游故障兜底](./02-搜索容错与上游故障兜底.md)
- [总体架构与模块划分](../architecture/01-总体架构与模块划分.md)
- [本地开发与运行](../guides/01-本地开发与运行.md)
- [核心包 API 参考](../references/01-核心包API参考.md)
