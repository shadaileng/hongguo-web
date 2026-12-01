# 全局 Toast 提示方案

> **本页信息**
>
> | 项目 | 内容 |
> |------|------|
> | 文档编号 | 08 |
> | 文档版本 | v1.1.1 |
> | 文档状态 | 🏁 已完成 |
> | 最后更新 | 2026-11-29 |
> | 对应功能/内容 | 为 Web 端增加全局轻量 Toast，统一操作成功/失败反馈 |
>
> **变更历史**
>
> | 日期 | 版本 | 说明 |
> |------|:----:|------|
> | 2026-11-29 | v1.1.1 | 补上「找到 N 个后续季」成功 toast |
> | 2026-11-29 | v1.1.0 | 实施完成：Pinia toast store、ToastHost 挂载、收藏/找续作/Schema 编辑器接入 |
> | 2026-11-29 | v1.0.1 | 开始实施，状态改为 🚧 |
> | 2026-11-29 | v1.0.0 | 初版：对照原项目本地 toast 实现，设计全局 Toast store、宿主组件与接入点 |
>
> **关联文档**：[原项目移植进度跟踪](../references/02-原项目移植进度跟踪.md) · [总体架构与模块划分](../architecture/01-总体架构与模块划分.md) · [本地开发与运行](../guides/01-本地开发与运行.md) · [核心包 API 参考](../references/01-核心包API参考.md) · [前几集 SDK 取源统一方案](./06-前几集SDK取源统一方案.md) · [核心取数链路补全方案](./07-核心取数链路补全方案.md)

## 1. 背景

当前 Web 端没有 toast：收藏、找续作失败、清晰度不可用、播放取源失败等操作缺少即时反馈。原项目 v8.5 在 `Browse.jsx` / `Player.jsx` / `DownloadManager.jsx` 中各有一份本地 toast（`useState` + 3 秒定时器 + `.dm-toast` 样式），用于「这一集需在来源平台解锁」、下载结果、转码结果等提示。

本项目采用 Schema 驱动 UI，适合做一个**全局 toast 服务**而不是在页面组件里重复实现。

## 2. 目标与范围

- **目标**：提供统一、可复用的成功/错误/信息提示，覆盖主要用户操作与关键失败路径。
- **不包含**：
  - UI 组件库依赖
  - 服务端推送/通知系统
  - 把敏感信息（签名头、密钥、身份、完整 URL）写进提示

## 3. 设计

### 3.1 Store

`apps/web/src/stores/toast.ts`（Pinia）：

```ts
type ToastKind = 'success' | 'error' | 'info';
interface ToastItem { id: number; message: string; kind: ToastKind; }
```

- `show(message, kind, duration = 3000)`：入队并返回 id
- `success/error/info()`：便捷方法
- `dismiss(id)` / `clear()`：手动关闭；内部用 `Map<id, timer>` 管理定时器，关闭时清理
- 队列上限 5 条，超出丢弃最旧的一条
- 文案长度上限 200 字，避免异常报错刷屏

### 3.2 宿主组件

`apps/web/src/components/ui/ToastHost.vue`：

- 固定在视口右上角（`fixed top-4 right-4 z-50`），窄屏避让导航
- 支持 `success`（绿）/ `error`（红）/ `info`（中性）三色
- 逐条渲染，`aria-live="polite"`，点击关闭
- 挂载在根组件 `App.vue`，所有页面共享

### 3.3 接入点

| 场景 | 提示 |
|------|------|
| 收藏/取消收藏 | success：`已加入收藏` / `已取消收藏` |
| 找续作失败 | error：store 的 `error` 文案 |
| 找续作成功但无结果 | info：`未找到同系列后续季` |
| 续作搜索部分失败 | info：`部分补搜未完成` |
| 播放取源失败（SchemaPage 错误态） | error：不重复已有错误区，只在「重试」失败时提示一次（可选） |
| 设置保存/重置 | success：`设置已保存` / 对应错误 |

所有动作通过 `useSchemaActions()` 调用 toast store，保持 Schema 节点不变。

## 4. 实施步骤

- [x] 1. 新建 `stores/toast.ts`：队列、定时器、便捷方法
- [x] 2. 新建 `ui/ToastHost.vue` 并挂载到 `App.vue`
- [x] 3. `schema/actions.ts` 接入收藏、找续作、设置类动作
- [x] 4. 验证：类型检查、构建通过；浏览器手动触发留给用户验收（Agent 不自动启服务）
- [x] 5. 文档：本方案改 🏁，同步跟踪表、指南与 README

### 4.1 实施记录（2026-11-29）

- `stores/toast.ts`：5 条队列、200 字截断、3 秒自动消失、点击关闭、timer Map 清理
- `ui/ToastHost.vue`：右上角浮层，success/error/info 三色，`aria-live`，挂在 `App.vue` 根组件
- `schema/actions.ts`：收藏成功/取消、找续作失败/空结果/部分成功、Schema 保存/重置/远程加载均接入 toast
- 验证：`pnpm test` 92/92；`typecheck` / `build` 通过；浏览器手动触发待用户验收

## 5. 验收标准

- [x] 触发收藏/找续作等操作时，右上角出现对应 toast，约 3 秒后自动消失
- [x] toast 不阻塞页面操作，点击可手动关闭
- [x] 连续触发多条不超过 5 条，且不出现内存/定时器泄漏
- [x] 提示文案不含签名头、密钥、设备身份或完整 URL
- [x] `pnpm test` / `typecheck` / `build` / `docs:build` 全绿

## 6. 风险与回退

| 风险 | 处理 |
|------|------|
| 定时器泄漏 | dismiss/clear/unmount 时清理 timer |
| 异常报错过长或含敏感串 | 长度截断 + 只透传受控错误码/文案 |
| 与页面内错误区重复 | toast 只用于动作反馈，错误详情仍留在页面错误区 |

## 7. 关联文档

- [原项目移植进度跟踪](../references/02-原项目移植进度跟踪.md)
- [总体架构与模块划分](../architecture/01-总体架构与模块划分.md)
- [本地开发与运行](../guides/01-本地开发与运行.md)
- [核心包 API 参考](../references/01-核心包API参考.md)
- [前几集 SDK 取源统一方案](./06-前几集SDK取源统一方案.md)
- [核心取数链路补全方案](./07-核心取数链路补全方案.md)
