# 前几集 SDK 取源统一方案

> **本页信息**
>
> | 项目 | 内容 |
> |------|------|
> | 文档编号 | 06 |
> | 文档版本 | v1.1.0 |
> | 文档状态 | 🏁 已完成 |
> | 最后更新 | 2026-11-28 |
> | 对应功能/内容 | 把公开页令牌 vid 映射到 App 数字 vid，让前 5 集也走 Python SDK 解码，统一为 1080p 加密流 |
>
> **变更历史**
>
> | 日期 | 版本 | 说明 |
> |------|:----:|------|
> | 2026-11-28 | v1.1.0 | 实施完成：`appVid` 映射、`findAppVid()`、BFF 数字 vid 调用与真实联调通过 |
> | 2026-11-28 | v1.0.0 | 初版：记录当前前 5 集未走 SDK 的原因、映射设计与回退策略 |
>
> **关联文档**：[Python 解码 Sidecar 方案](./05-Python解码Sidecar方案.md) · [全集分集列表补全方案](./03-全集分集列表补全方案.md) · [总体架构与模块划分](../architecture/01-总体架构与模块划分.md) · [本地开发与运行](../guides/01-本地开发与运行.md) · [核心包 API 参考](../references/01-核心包API参考.md)

## 1. 背景

当前取源链路按 vid 格式分流：

| 集数 | vid 格式 | 取源 |
|------|----------|------|
| 1–5 | 公开页 `v1_*` 令牌 | Node BFF 直接调官网 `fallback-play-info`，360p 明文 |
| 6+ | App 数字 vid | V5 路由失败 → Python SDK 解码 → 1080p HEVC 加密流 |

Python 解码器只接受 1–30 位数字 vid，令牌 vid 会被判为 `INVALID_VID`，所以前 5 集被显式跳过。但详情页同时拿到了公开令牌列表和 App 数字列表，且两者都按 `vid_index` 对齐，因此保留一个「令牌 → App 数字 vid」映射即可让前 5 集也走 SDK，统一清晰度与播放体验。

## 2. 目标与范围

- **目标**：公开集保留 `v1_*` vid 供公开 fallback 使用，同时携带 `appVid`（同集 App 数字 vid）；BFF 播放时优先用 `appVid` 调 Python SDK 解码，失败再回退公开 fallback。
- **不包含**：
  - 修改公开 fallback 接口或官网页面解析
  - 账号登录、付费/DRM 绕过
  - 改变外部片源（dramabox 等）链路

## 3. 设计

1. `Episode` 增加可选 `appVid?: string`。
2. `mergeEpisodeList()` 在按 `vid_index` 合并时，若公开集与 App 集同号但 vid 不同，给公开集写入 `appVid = 该 App 集的 vid`；仅 App 集不需要该字段（它本身就是数字 vid）。
3. core 导出 `findAppVid(detail, vid)`：按当前 vid 找集号并返回其数字 `appVid`；找不到或不合法返回 `null`。
4. BFF `getPlaySource`：
   - 若 `vid` 是数字，直接用它调 Python 解码
   - 若是令牌且有 `seriesId`，用 `base.getDetail(seriesId)`（走 core 缓存）找到 `appVid` 再调解码
   - 令牌走公开 fallback 的路径保留，解码失败时照旧降级
5. `parseSdkPlayResponse(..., decodeVid)` 用的是数字 vid，但返回给前端的 `PlaySource.vid` 保持原始令牌，避免 UI 选集高亮错位。

## 4. 实施步骤

- [x] 1. `packages/core`：扩展 `Episode.appVid`，`mergeEpisodeList()` 写入映射，导出 `findAppVid()`。
- [x] 2. `apps/server`：`signed-playback.ts` 用 `findAppVid()` 把令牌转成数字 vid 后再调用 Python 解码器；错误只记错误码。
- [x] 3. 测试：core 覆盖「公开令牌集带 appVid」「findAppVid 命中/未命中」；现有解锁/播放回退测试保持通过。
- [x] 4. 联调：第 1/6/100/311 集均走 Python 解码并返回 1080p；解码器关闭时前 5 集仍能播 360p。
- [x] 5. 文档：本方案改 🏁，同步指南、API 参考、架构与 README。

### 4.1 实施记录（2026-11-28）

- `Episode` 新增 `appVid?: string`；`mergeEpisodeList()` 按 `vid_index` 给公开令牌集写入 App 数字 vid；core 导出 `findAppVid(detail, vid)`
- BFF `resolveDecodeVid()`：数字 vid 直接用；令牌 vid 通过 `base.getDetail(seriesId)`（core 缓存）拿到 `appVid` 再调 Python 解码器；外部源/无 seriesId 直接跳过
- 真实联调（`7711182077240036377` 第 1 集）：
  - 公开 vid `v1_dnYsWS_sCDzIfAOQre7MChnU8Zs` → `appVid=7711182089948777496`
  - `V5 → EMPTY_RESPONSE → Python 解码 → 1080p bytevc1`，返回 `PlaySource.vid` 仍是令牌（前端高亮不变）
  - 代理拉流解密成功：HTTP 200、5,654,625 字节、头部 `ftyp`
- 单测新增 1 个（core 33、schema 3、signing 49，共 85）

## 5. 验收标准

- [x] 第 1/5 集的 `PlaySource` 来自 Python SDK 解码（日志出现 `Python` 取源成功，且 quality=1080p）。
- [x] 解码失败或 `PYTHON_DECODER_ENABLED=false` 时，第 1–5 集仍走公开 fallback，无 5xx。
- [x] 前端选集高亮 vid 保持令牌不变。
- [x] `pnpm test` / `typecheck` / `build` / `docs:build` 全绿。

## 6. 风险与回退

| 风险 | 处理 |
|------|------|
| `getDetail()` 缓存过期或失败 | 映射失败即跳过 SDK，走公开 fallback |
| App 列表顺序与公开列表不一致 | 只按 `vid_index` 对齐，错号不映射 |
| 数字 vid 解码成功但 CDN 拒绝 | 回退公开 fallback，不影响前 5 集原有播放 |

## 7. 关联文档

- [Python 解码 Sidecar 方案](./05-Python解码Sidecar方案.md)
- [全集分集列表补全方案](./03-全集分集列表补全方案.md)
- [总体架构与模块划分](../architecture/01-总体架构与模块划分.md)
- [本地开发与运行](../guides/01-本地开发与运行.md)
- [核心包 API 参考](../references/01-核心包API参考.md)
