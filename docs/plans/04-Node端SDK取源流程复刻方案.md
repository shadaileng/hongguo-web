# Node 端 SDK 取源流程复刻方案

> **本页信息**
>
> | 项目 | 内容 |
> |------|------|
> | 文档编号 | 04 |
> | 文档版本 | v1.0.2 |
> | 文档状态 | ⏳ 已归档 |
> | 最后更新 | 2026-11-28 |
> | 对应功能/内容 | 在 BFF（Node）中复刻官方 SDK 的设备/材料/bootstrap/ARM64 digest 流程，替代平台绑定的 SDK 可执行文件，恢复全集播放 |
>
> **变更历史**
>
> | 日期 | 版本 | 说明 |
> |------|:----:|------|
> | 2026-11-28 | v1.0.2 | 可行性门槛未通过：WASM Unicorn 不支持该 SDK 镜像所需的线程能力，且唯一可用绑定为 GPL-2.0-only，方案归档 |
> | 2026-11-28 | v1.0.1 | 开始实施，状态改为 🚧；先执行 digest 向量可行性门槛 |
> | 2026-11-28 | v1.0.0 | 初版：记录 SDK helper 的实测结论、五阶段流程、Node 复刻设计、验收标准与风险 |
>
> **关联文档**：[全集分集列表补全方案](./03-全集分集列表补全方案.md) · [总体架构与模块划分](../architecture/01-总体架构与模块划分.md) · [本地开发与运行](../guides/01-本地开发与运行.md) · [核心包 API 参考](../references/01-核心包API参考.md)

## 1. 背景与实测依据

详情页已能拿到全集（`video_detail/v1`），但第 6 集起用我们现有的 V5 签名路由取源时，上游统一返回 `HTTP 200 + 0 字节`。对照实验结论：

| 尝试 | 结果 |
|------|------|
| `@hongguo/signing` 的 7 条签名路由 | 全部 `EMPTY_RESPONSE` |
| 原项目 `app-source.js` 在这里跑 | 同样空包 |
| `openhongguo` WASM SDK | `ANONYMOUS_LIMITED` |
| 官方 v8.5 release 里的 SDK 执行文件 | ✅ 第 1/6/100/311 集全部拿到 1080p HEVC |

该执行文件就是 [原项目 issue #206](https://github.com/jackotom/hongguo-drama/issues/206) 提到的、自建包容易漏掉的平台相关二进制。它**不绕过登录、付费或 DRM**，只是把官方 App 的真实签名流程本地跑了一遍。

它的 CLI 阶段输出揭示了完整链路：

```text
cfg-check → cache-lock → registration → assets → materials → bootstrap-prepare
→ digest-1 … digest-14 → playback-send → 成功
```

我们缺的不是接口地址，而是：**从官方 APK 取出的真实 `.so`、SDK session token，以及用 ARM64 模拟器执行该 `.so` 得到的 digest**。自研的 `signPlaybackV5()` 字段与算法细节和官方 SDK 不一致，服务端以空包静默拒绝。

## 1.1 可行性门槛结果（2026-11-28，未通过）

按步骤 1 执行了门槛验证：

- ✅ 从官方 SDK helper 实抓到 3 组 digest 向量（`payload`、`mode`、`seconds`、`prefix`），材料哈希与预期一致：`libmetasec_ml.so` = `c6831ab2…e3`，`sdk-app-config.encoded` = `584a0118…55`
- ✅ 用 `@alexaltea/unicorn-js`（2.1.4）在 Node 里按 Python `SdkDigestCore` 的映射、ELF 加载、重定位、import hook、寄存器与停止边界完整移植了模拟器原型
- ❌ 启动该 SDK 镜像的 digest 入口时，WASM 运行时直接中止：
  ```text
  qemu: qemu_thread_create: Not supported
  Aborted()
  ```
  该构建缺少 `qemu_thread_create` 所需的线程能力；简单指令可跑，但这个镜像不行。更换 single-architecture 变体与全架构变体结果相同。
- ❌ 许可证冲突：npm 上唯一可用的 Unicorn JS 绑定 `@alexaltea/unicorn-js` 是 **GPL-2.0-only**（LICENSE 为 GNU GPL v2，无 “or later”），本项目为 **GPL-3.0-only**，两者不可直接组合分发。

**结论**：按方案 §6 的约定，门槛不通过即停止，不继续步骤 2–9。方案归档为 ⏳。现有实现（公开 5 集 + 全集列表 + 明确的取源失败提示）保持不变。若以后要解决全集播放，只能回到两条路：

1. 接受平台绑定的官方 SDK 执行文件（Windows/macOS，需处理许可证归属与部署）
2. 在 BFF 中以子进程方式调用 Python vendor 源码（需目标机器安装 Python 与依赖，不是纯 Node 方案）

## 2. 目标与范围

- **目标**：新增 Node-only 的 SDK 取源实现，不依赖平台可执行文件（Windows exe / macOS binary），在 BFF 中作为签名路由失败后的下一道门，使全集可播。
- **不包含**：
  - 账号登录、已购内容、付费/DRM 绕过。
  - 把 SDK 材料、密钥、设备身份下发前端或写入仓库。
  - 修改 `@hongguo/core` 的公开 Web 解析链路。

## 3. 关键设计

### 3.1 流程拆解（对应 CLI 阶段）

| 阶段 | 要做的事 | 复用/新增 |
|------|----------|-----------|
| registration | 注册匿名设备，拿 `device_id/iid/cdid` + 注册 Cookie | 复用 `@hongguo/signing` 的 `createPlaybackDevice`；扩展 requester 暴露 `Set-Cookie` |
| assets | 用 HTTP Range 从固定 APK URL 只取 `libmetasec_ml.so`（4,501,136 B，SHA256 固定）与 `sdk-app-config.encoded`（304 B） | 新增，Hash 白名单校验，缓存到进程内存/可选缓存目录 |
| materials | 解密 app config，取 `sign_key` / `common_key` | 新增 |
| bootstrap-prepare | 向 `mssdk.zijieapi.com/sdi/get_token` 用完整设备证明换 SDK token | 新增，session 按设备身份缓存 |
| digest-N | 用 ARM64 模拟器执行 `.so` 的 digest 函数，得到 16B 前缀，再按 `SM3(query)+MD5(gzip body)+ts` 封装 `x-medusa` 等头 | 新增，核心难点 |
| playback-send | POST `multi_video_model/player/v1`，完整 27 字段 query（含 `klink_egdi`、`device_level=4`），签名字节与实际 gzip body 完全一致 | 新增 |

### 3.2 包边界

- 新增 `packages/sdk-playback`（Node-only，ESM）：导出 `createSdkPlaybackResolver()`，返回 `{ resolve(vid, seriesId): Promise<PlaySource | null> }`。
- `@hongguo/core` 不变；BFF 在 `withSignedPlayback` 的 `getPlaySource` 中按 `公开签名路由 → SDK 取源 → 公开 fallback` 顺序尝试。
- 所有签名材料、session、身份只存在于 BFF 进程；前端只见 `/api/media/:token` 代理地址。

### 3.3 安全约束

1. 材料只从固定 HTTPS URL 按 Range 取，SHA256 与长度双重校验，不匹配即失败。
2. `.so` / config / session / token 不写入仓库，不打印到日志；日志只记阶段与错误码。
3. Host 白名单：`lf9-apk.ugapk.cn`、`mssdk.zijieapi.com`、`api5-normal-sinfonlineb.fqnovel.com`、`log5-applog-lf.fqnovel.com`。
4. 响应体大小、下载字节数、模拟执行时间与指令数均设硬上限。
5. 失败降级：任何阶段失败都不抛给前端，继续走原有公开 fallback；不重试风暴、不轮换身份风暴。

## 4. 实施步骤

- [ ] 1. **可行性门槛（先做）**：验证 JS/WASM 版 ARM64 模拟器能否加载该 `.so` 并产出与官方 helper 一致的 digest。用 helper 实抓一组 `query/body/ts → digest` 向量作为离线对照；若无法产出一致结果，停止实施并回滚到「平台二进制」路线。
- [ ] 2. 新建 `packages/sdk-playback` 包（package.json / tsconfig / index.ts / test），加入 pnpm workspace 与根构建脚本。
- [ ] 3. 实现 `assets`：固定 URL + Range 下载、长度/SHA256 校验、内存缓存；实现 `materials` 配置解密。
- [ ] 4. 扩展 `@hongguo/signing` 的设备 requester，保留注册 `Set-Cookie`；实现 `bootstrap` session 获取与缓存（按设备身份绑定，失败有退避）。
- [ ] 5. 实现 `digest` 与请求签名：`digest_v5`、`gorgon_v5`、完整字段顺序、`x-khronos/x-helios/x-medusa/x-ss-stub`，gzip body 一次生成同时用于签名与发送。
- [ ] 6. 实现响应解析：`data['1004'][vid].video_model`（字符串需二次 JSON.parse）、`video_list` 数组、明文/Base64/`key_seed` 地址、CENC 元数据；映射到 `PlaySource`，加密流复用现有 media proxy 解密。
- [ ] 7. BFF 接入：`apps/server/src/signed-playback.ts` 增加 SDK resolver 作为第二道门；`/api/config` 暴露状态；错误只记错误码。
- [ ] 8. 测试：离线 digest 向量、配置解码、请求字节一致性、响应解析、空响应降级、session 缓存；真实网络联调作为**人工验收**（不进 CI）。
- [ ] 9. 文档：完成后本方案状态改 🏁，同步指南排障、API 参考 §12.6、架构扩展点与 README 版本关联。

## 5. 验收标准

- [ ] 不依赖任何平台可执行文件，`SIGNED_PLAYBACK_ENABLED` 开启时 `7711182077240036377` 的第 1/6/100/311 集均可解析出播放地址。
- [ ] 解析结果与 v8.5 SDK helper 对照：相同 vid 得到相同清晰度/编码（1080p HEVC）与可播放 URL。
- [ ] 任一阶段失败时，详情页与播放页仍可用，降级为公开前 5 集，无 5xx，无身份/密钥泄漏。
- [ ] `pnpm test`、`pnpm run typecheck`、`pnpm run build`、`pnpm run docs:build` 全绿。
- [ ] 人工验收记录：剧集、集号、清晰度、编解码、是否加密（不打印签名头、密钥、身份或完整 URL）。

## 6. 风险与回退

| 风险 | 处理 |
|------|------|
| JS/WASM ARM64 模拟器不可用或 digest 向量不一致 | 步骤 1 即门槛；不通过则停止，保留现状或改用平台二进制 |
| 官方 APK URL / 文件哈希变化 | 白名单拒绝并降级；更新需人工核对来源与哈希 |
| SDK session 端点风控 | 按设备绑定缓存 + 退避；失败直接降级，不换号风暴 |
| 上游接口再次变更 | 签名流程集中在单一包，便于替换；公开 fallback 始终兜底 |
| 许可证/归属 | SDK 材料运行时从官方 APK 获取，不入库；新增 NOTICE 说明来源与 GPL-3.0 兼容性 |

## 7. 关联文档

- [全集分集列表补全方案](./03-全集分集列表补全方案.md)
- [搜索容错与上游故障兜底](./02-搜索容错与上游故障兜底.md)
- [总体架构与模块划分](../architecture/01-总体架构与模块划分.md)
- [本地开发与运行](../guides/01-本地开发与运行.md)
- [核心包 API 参考](../references/01-核心包API参考.md)
