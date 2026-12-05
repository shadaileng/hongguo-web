# BFF 播放结果缓存方案

> **本页信息**
>
> | 项目 | 内容 |
> |------|------|
> | 文档编号 | 12 |
> | 文档版本 | v1.1.3 |
> | 文档状态 | 🏁 已完成 |
> | 最后更新 | 2026-12-05 |
> | 对应功能/内容 | 在 BFF 包装层缓存已解析的播放结果，减少整页刷新后的重复 SDK 解码 |
>
> **变更历史**
>
> | 日期 | 版本 | 说明 |
> |------|:----:|------|
> | 2026-12-05 | v1.1.3 | 白名单新增 `*.bdcgslb.com`（实测 302 跳转的百度 CDN/GLSB 边缘节点），重定向单测改用真实域名形态；全仓 148/148 |
> | 2026-12-05 | v1.1.2 | 修复 CDN `302` 被误判为 502：`redirect: 'manual'` 下最多跟随 3 跳，每跳复核 HTTPS + Host 白名单；越界返回 `REDIRECT_BLOCKED` 且只记录目标主机名；signing 单测 +2，全仓 148/148 |
> | 2026-12-05 | v1.1.1 | 媒体代理失败补安全结构化日志与受控错误码，502 可定位到具体阶段；signing 失败路径单测 +2，全仓 146/146 |
> | 2026-12-01 | v1.1.0 | 实施完成：BFF 播放缓存 45s/64 条，forceRefresh 生效 |
> | 2026-12-01 | v1.0.0 | 初版：设计 BFF 播放结果缓存与失效策略 |
>
> **关联文档**：[原项目移植进度跟踪](../references/02-原项目移植进度跟踪.md) · [播放取源顺序优化方案](./10-播放取源顺序优化方案.md) · [Python 解码 Sidecar 方案](./05-Python解码Sidecar方案.md) · [总体架构与模块划分](../architecture/01-总体架构与模块划分.md) · [本地开发与运行](../guides/01-本地开发与运行.md)

## 1. 背景

- 前端 `usePlayStore` 已按 vid 缓存播放结果，SPA 内重复进入播放页不会重复请求。
- BFF 包装层在整页刷新（store 清空）后仍会重新走 SDK 解码（约 3.3 秒）。
- core 的 `HongguoService` 有 `PLAY_CACHE_TTL_MS = 45s` 缓存，但 BFF 包装层先行返回，未用到该缓存。

## 2. 目标与范围

- **目标**：在 BFF 包装层增加短 TTL 的播放结果缓存，让刷新后的重复请求直接命中，保持错误降级语义不变。
- **不包含**：
  - 持久化缓存（仅进程内存）
  - 修改前端 store 或媒体代理
  - 改变取源顺序

## 3. 设计

### 3.1 缓存键与 TTL

- 键：`${vid}|${quality}`（quality 已规范化为 auto/1080p/720p/540p/480p/360p）
- TTL：45 秒，与 core `PLAY_CACHE_TTL_MS` 一致
- 只缓存成功结果；失败/降级结果不缓存
- `query.forceRefresh === true` 时跳过读取并强制刷新缓存

### 3.2 实现位置

`apps/server/src/signed-playback.ts`：

```ts
interface CachedPlaySource { source: PlaySource; expiresAt: number; }
const playCache = new Map<string, CachedPlaySource>();
```

在 `getPlaySource()` 开头检查缓存；每条成功路径写入；超过 64 条时清理最旧条目。

### 3.3 媒体代理 token

缓存的 `PlaySource.url` 是 `/api/media/<token>`，token 由 media proxy 注册；前端 `PlaySource.expiresAt` 与解密 Buffer 缓存为 5 分钟，长于播放缓存 45 秒，安全。服务端 `sources` Map 本身没有 TTL，进程重启才会丢失 token。缓存命中不重复注册新 token。

媒体代理失败（上游非 200/206、体积超限、密钥无效、解密异常、网络失败）统一返回 502 并输出 `media:error status=502 code=<受控码> token=<8 位哈希> ms=<耗时>`；日志与响应体都不含签名 URL、完整 token 或原始异常文本。

CDN `302` 不再直接判为 502：`redirect: 'manual'` 仍用于阻止自动跨主机跳转，代理手动跟随最多 3 跳，每跳都重新校验 `https:` 与 `MEDIA_HOST` 白名单（`qznovelvod` / `fqnovelvod` / `douyinvod` / `bdcgslb`）。`bdcgslb.com` 是实测签名播放 302 跳转到的百度 CDN/GLSB 边缘域，随机子域形态。越界时返回 `REDIRECT_BLOCKED`，日志附加 `host=<纯主机名>` 便于判断是否需要扩展白名单，绝不带 path/query/token。

## 4. 实施步骤

- [x] 1. 在 BFF 包装层加入播放缓存与 `forceRefresh` 语义
- [x] 2. 验证：首次请求走 SDK，45 秒内第二次请求不再触发解码日志
- [x] 3. 验证：`forceRefresh=1` 会重新解析
- [x] 4. 测试与构建验证
- [x] 5. 文档：本方案改 🏁，同步跟踪表与指南

### 4.1 实施记录（2026-12-01）

- `signed-playback.ts`：按 `vid|quality` 缓存成功播放结果，TTL 45 秒、上限 64 条；`forceRefresh` 跳过读取并刷新
- 真实联调：首次 4315ms → 第二次 0ms → `forceRefresh` 2035ms
- 只缓存成功结果；失败仍按 SDK → V5 → 公开 fallback 降级
- 测试与构建：`pnpm test` 95/95；`typecheck` / `build` 通过
- 2026-12-05 补充：`createMediaProxy({ logger })` 由 `signed-playback.ts` 注入 BFF `warn`；失败码白名单化，误把 fetcher 对象当函数的测试夹具已修正

## 5. 验收标准

- [x] 同一 vid + quality 在 45 秒内第二次 `/api/play` 不再调用 Python 解码器
- [x] `forceRefresh=1` 强制重新解析
- [x] 缓存只存成功结果；失败仍按原链路降级，无 5xx
- [x] `pnpm test` / `typecheck` / `build` / `docs:build` 全绿

## 6. 风险与回退

| 风险 | 处理 |
|------|------|
| 缓存的媒体 token 过期 | token TTL 5 分钟 > 缓存 45 秒；若代理返回 404，前端可 `forceRefresh` |
| 上游片源 URL 提前失效 | 短 TTL + forceRefresh 手动刷新 |
| 内存增长 | Map 上限 64 条，超出清理最旧 |

## 7. 关联文档

- [播放取源顺序优化方案](./10-播放取源顺序优化方案.md)
- [Python 解码 Sidecar 方案](./05-Python解码Sidecar方案.md)
- [原项目移植进度跟踪](../references/02-原项目移植进度跟踪.md)
- [总体架构与模块划分](../architecture/01-总体架构与模块划分.md)
- [本地开发与运行](../guides/01-本地开发与运行.md)
