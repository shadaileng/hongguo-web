# Python 解码 Sidecar 方案

> **本页信息**
>
> | 项目 | 内容 |
> |------|------|
> | 文档编号 | 05 |
> | 文档版本 | v1.1.3 |
> | 文档状态 | 🏁 已完成 |
> | 最后更新 | 2026-11-28 |
> | 对应功能/内容 | BFF 旁挂一个 Python 解码服务，用官方 SDK 摘要协议解析全集播放地址 |
>
> **变更历史**
>
> | 日期 | 版本 | 说明 |
> |------|:----:|------|
> | 2026-11-28 | v1.1.3 | 修复停止残留：清理 concurrently/pnpm/cmd 父进程；启动器去掉 shell 警告；令牌 vid 跳过解码器 |
> | 2026-11-28 | v1.1.2 | 新增 `pnpm stop` / `pnpm run stop:dry`：按 PID 文件 + 端口 + 进程特征精准清理，避免服务残留 |
> | 2026-11-28 | v1.1.1 | 新增跨平台一键启动器 `pnpm dev` / `pnpm start`（自动准备 Python venv 并注入 `PYTHON_BIN`） |
> | 2026-11-28 | v1.1.0 | 实施完成：sidecar、Node 客户端、签名包解析器、BFF 接入与真实联调通过 |
> | 2026-11-28 | v1.0.0 | 初版：基于 SDK 实测与 Node/WASM 可行性门槛失败结论，设计 Python sidecar 方案 |
>
> **关联文档**：[Node 端 SDK 取源流程复刻方案（已归档）](./04-Node端SDK取源流程复刻方案.md) · [全集分集列表补全方案](./03-全集分集列表补全方案.md) · [总体架构与模块划分](../architecture/01-总体架构与模块划分.md) · [本地开发与运行](../guides/01-本地开发与运行.md) · [核心包 API 参考](../references/01-核心包API参考.md)

## 1. 背景

- [方案 04](./04-Node端SDK取源流程复刻方案.md) 的 Node/WASM 路线因 `qemu_thread_create: Not supported` 与 GPL-2.0-only 许可证冲突而归档。
- 实测证明：官方 v8.5 release 中的 `hongguo-sdk-playback` 执行文件能让 `7711182077240036377` 的第 1/6/100/311 集全部解析出 1080p HEVC；其 Python vendor 源码（`resolve_cli.py` + `phone_account/`）在本机 Python 3.11 + unicorn 2.1.4 下同样可用。
- 该源码的 `--serve` 模式是 **stdin/stdout 的 JSON 行协议**：请求 `{"id","video","contentType"}`，响应 `{"id","ok","model","userAgent"}`，天然适合做 sidecar。

## 2. 目标与范围

- **目标**：在当前项目新增独立的 Python 解码服务目录；BFF 在签名路由失败后调用它解析播放模型，经现有解密代理返回可播地址，使第 6 集起可播。
- **不包含**：
  - 登录、付费、DRM 绕过；仅使用匿名设备与官方公开接口
  - 把 Python 依赖打进前端产物；sidecar 只在 Node BFF 侧运行
  - Windows/macOS 平台二进制；使用源码 + Python 运行时，跨平台

## 3. 设计

### 3.1 目录

```text
services/python-decoder/
├── decode_service.py      # 入口：参数校验 + 调用 resolve_cli.serve()
├── resolve_cli.py         # 上游 vendor 源码（GPL-3.0）
├── phone_account/         # 上游 vendor 模块（GPL-3.0）
├── requirements.txt       # unicorn==2.1.4 / requests==2.34.2 / pycryptodome==4.6.0
├── setup.ps1 / setup.sh   # 创建 venv 并安装依赖
└── README.md
```

### 3.2 协议

请求（每行一个 JSON）：

```json
{"id": 1, "cmd": "decode", "video": "7711182090640837694", "contentType": "1004"}
```

响应：

```json
{"id": 1, "ok": true, "model": { "...": "..." }, "userAgent": "com.phoenix.read/..."}
```

`ping` / `quit` 沿用 vendor 实现；Node 侧按 `id` 匹配请求与响应，超时 25 秒，进程退出后重启下一次调用。

### 3.3 Node 侧集成

- 新增 `apps/server/src/python-decoder.ts`：`PythonDecoder` 负责 spawn、stdin 写、stdout 行解析、超时、退出清理；日志只记错误码与阶段，不打印模型/身份/密钥。
- `apps/server/src/signed-playback.ts`：`getPlaySource` 顺序改为 `签名路由 → Python 解码 → 公开 fallback`；模型经 `parseSdkPlayResponse()`（新增于 `@hongguo/signing`，支持 `video_list` 数组与 `encrypt_info.spade_a`）转成 `SignedPlayOption[]`，复用现有 media proxy 解密与 `/api/media/:token` 代理。
- 新增 `PYTHON_DECODER_ENABLED`（默认 `true`）、`PYTHON_BIN`（默认 `python`）、`PYTHON_DECODER_DIR`；`/api/config` 暴露 `pythonDecoder` 状态。
- 进程退出钩子调用 `decoder.stop()`，不留后台进程。

### 3.4 安全约束

1. 只接受 1–30 位数字 vid 和 `1001|1004`，其他输入直接拒绝。
2. 每行输入/输出大小设上限；模型体积上限 2MB。
3. 不记录模型内容、`userAgent`、设备身份、密钥或完整 URL。
4. 解码服务不监听网络端口，只用 stdio；不落盘设备身份（缓存目录可配置，默认临时目录）。
5. 失败一律降级公开片源，不抛 5xx。

## 4. 实施步骤

- [x] 1. 新建 `services/python-decoder/`，复制 vendor 源码，写 `decode_service.py`、`requirements.txt`、setup 脚本与 README；补 GPL-3.0 归属到 NOTICE。
- [x] 2. `@hongguo/signing`：新增并导出 `parseSdkPlayResponse()`，用真实模型 fixture 写单测（数组 `video_list`、`encrypt_info.spade_a`、私有 URL 过滤）。
- [x] 3. `apps/server`：实现 `PythonDecoder`（spawn / id 关联 / 超时 / 重启 / stop）。
- [x] 4. `apps/server`：接入 `signed-playback.ts`、`app.ts`、`index.ts` 配置与生命周期。
- [x] 5. 安装依赖并做一次真实联调：第 1/6/100/311 集解析；确认媒体代理能Range拉流与解密。
- [x] 6. 测试：`pnpm test` / `typecheck` / `build` / `docs:build`；人工记录剧集、集号、清晰度、是否加密。
- [x] 7. 文档：本方案改 🏁，同步指南排障、API 参考 §12.6、架构扩展点与 README 版本关联。

### 4.1 实施记录（2026-11-28）

- `services/python-decoder/`：vendor 源码入仓（888KB），`decode_service.py` 包装 stdio 协议；`setup.ps1` / `setup.sh` 建 venv；`.venv` 不入库；`NOTICE` 已补 GPL-3.0 归属
- `@hongguo/signing`：新增 `parseSdkPlayResponse()` 与 2 个单测；`MediaSource` 增加受长度/换行校验的 `userAgent`，供 CDN 边缘使用
- `apps/server`：新增 `python-decoder.ts`（spawn / id 关联 / 25s 超时 / 退出重启 / stop）；`getPlaySource` 顺序改为 `V5 → Python → 公开 fallback`；`/api/config` 暴露 `pythonDecoder`；退出钩子停止子进程
- `scripts/ensure-python-decoder.mjs` + `scripts/launch.mjs`：跨平台一键启动；`pnpm dev` / `pnpm start` 自动创建 venv、安装依赖、注入 `PYTHON_BIN`，退出时结束子进程；`pnpm run check:decoder` 只检查环境
- 真实联调（剧集 `7711182077240036377`）：
  - 第 1/6/100/311 集均返回 5 档清晰度模型
  - 第 6 集全链路：`V5 → EMPTY_RESPONSE → Python 解码 → 1080p bytevc1 → media proxy`
  - 代理拉流解密成功：HTTP 200、3,760,976 字节、头部 `0000001c 66747970`（ftyp）
  - 停止后无残留 Python 进程

## 5. 验收标准

- [x] 默认配置下 `7711182077240036377` 第 1/6/100/311 集均可解析出播放地址（1080p HEVC），浏览器 `/api/play` 返回可用代理 URL。
- [x] Python 依赖缺失或解码失败时，`getPlaySource` 降级公开片源，无 5xx，无敏感日志。
- [x] 停止 BFF 后无残留 Python 进程。
- [x] `pnpm test`、`pnpm run typecheck`、`pnpm run build`、`pnpm run docs:build` 全绿。
- [x] 人工验收记录见实施记录（不打印签名头/密钥/身份/完整 URL）。

## 6. 风险与回退

| 风险 | 处理 |
|------|------|
| 目标机器没有 Python / 依赖安装失败 | 解码自动禁用，保持公开 5 集；指南写明安装步骤 |
| vendor 源码随上游变化失效 | 版本固定 + vendor 入仓；更新需人工核对来源与许可证 |
| Python 进程崩溃/卡死 | 超时 25s、退出后重启、失败降级；进程日志不含敏感数据 |
| 媒体 CDN 要求 SDK UA | 将模型返回的 `userAgent` 透传给 media proxy（受长度与 host 校验约束） |
| 平台/架构差异 | 使用 Python 源码而非二进制；unicorn 有各平台 wheel |

## 7. 关联文档

- [Node 端 SDK 取源流程复刻方案（已归档）](./04-Node端SDK取源流程复刻方案.md)
- [全集分集列表补全方案](./03-全集分集列表补全方案.md)
- [总体架构与模块划分](../architecture/01-总体架构与模块划分.md)
- [本地开发与运行](../guides/01-本地开发与运行.md)
- [核心包 API 参考](../references/01-核心包API参考.md)
