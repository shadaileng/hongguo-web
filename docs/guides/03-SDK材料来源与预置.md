# SDK 材料来源与预置

> **本页信息**
>
> | 项目 | 内容 |
> |------|------|
> | 文档编号 | 03 |
> | 文档版本 | v1.1.1 |
> | 文档状态 | 🚧 进行中 |
> | 最后更新 | 2026-12-03 |
> | 对应功能/内容 | `libmetasec_ml.so` / `sdk-app-config.encoded` 的来源、获取链路、哈希校验与部署预置 |
>
> **变更历史**
>
> | 日期 | 版本 | 说明 |
> |------|:----:|------|
> | 2026-12-03 | v1.1.1 | 新增与 `references/05` 红果 APK 静态解析说明书的交叉引用；记录 74732 版本中 `libmetasec_ml.so` 哈希仍与锁定值一致 |
> | 2026-12-02 | v1.1.0 | 新增稳定自动下载：`sdk_assets_online.py` 从 zlink 落地页动态解析 APK 地址，按标准 zip 条目提取材料并 hash 校验；实测从零下载 4.5s、解码返回 5 档清晰度 |
> | 2026-12-02 | v1.0.2 | Docker 预置改为直接 `docker cp` 进 `hongguo-data` 卷，去掉 `sdk-assets/` 挂载与 entrypoint |
> | 2026-12-02 | v1.0.1 | 核实 README 的 APK 入口指向 TV 版项目；验证桌面端 AppImage、源码 ZIP、TV APK 均不含所需材料，补充到 §2 |
> | 2026-12-02 | v1.0.0 | 初版：梳理原项目与本项目材料链路，记录官方 APK 地址 404 与 `sdk-assets/` 预置方案 |
>
> **关联文档**：[Python 解码 Sidecar 方案](../plans/05-Python解码Sidecar方案.md) · [Docker 部署与 Compose 管理](./02-Docker部署与compose管理.md) · [本地开发与运行](./01-本地开发与运行.md) · [总体架构与模块划分](../architecture/01-总体架构与模块划分.md) · [红果 APK 功能说明书（静态解析）](../references/05-红果APK功能说明书.md)

## 1. 背景

播放取源依赖两份官方 SDK 运行时材料：

| 文件 | 长度 | SHA256 |
|------|-----:|--------|
| `libmetasec_ml.so` | 4,501,136 | `c6831ab265a0cb76dacfa3b7041e9ea0f706490106a74e12f39058671cc14fe3` |
| `sdk-app-config.encoded` | 304 | `584a01183f1e6783326bff49d4f1319f33fcce678afb93ca0dc8b60a56b65855` |

项目**不内嵌**这两份二进制。它们与协议源码分离：协议源码（`resolve_cli.py`、`phone_account/`）已 vendored 入仓，二进制材料由运行时获取。

## 2. 原项目如何处理

原项目 `hongguo-drama` 的 `scripts/sdk-playback/vendor/SOURCE.md` 记录了来源：

- SDK 材料源自第三方归档 `hongguo-desktop-releases` v1.0.104 的 `hongguo-1.0.104-third-party-sources.zip`
- 上游归档在 2026-11-23 已变化为较旧的 **74332** 材料集，**不再自动接受**
- 真正用于构建的是仓库中保留的 **74532** source subset；精确字节由 git commit 与 release 的 `SHA256SUMS.txt` 绑定
- 这份材料被打包进桌面端 release 的 `hongguo-sdk-playback` 可执行文件

原项目 vendored 的 Python 源码（`phone_sdk_assets_v5.py`）采用的是**运行时从 APK 下载**同一批 74532 材料：

```
固定 APK URL → HTTP Range → 压缩块 hash → zlib 解压 → 材料 hash → 缓存
```

本项目 vendored 的 `phone_sdk_assets_v5.py` 与原项目**逐字节一致**，`resolve_cli.py` 也一致。所以两套实现面对的是同一个上游依赖与同一个失效风险。

> **关于 `hongguo-sdk-playback` helper**：v8.5 release 的 25 项资产中没有独立 helper 附件；已逐一验证桌面端 AppImage（解包后 101 个文件）、精确源码 ZIP、Android TV APK（`N3urda/hongguoTV`，仅含 ffmpeg 的 `.so`）均不含 `libmetasec_ml.so` / `sdk-app-config.encoded`。README 第 48 行的 APK 入口指向 TV 版项目（包名 `com.hongguotv.nativeapp`），不是 `com.phoenix.read`，无法用于本链路。构建脚本 `build-sdk-playback-mac.sh` / `build-sdk-playback-win.ps1` 生成的执行文件只随 macOS/Windows 包发布，Linux 从未构建 helper（`build/sdk-playback/README.txt`）。因此"从原项目现有发布物提取材料"不是可复现路径。

## 3. 本项目链路

### 3.1 运行时下载（设计路径）

`services/python-decoder/phone_account/phone_sdk_assets_v5.py`

1. `APK` 常量（`:17`）指向固定地址，`APK_SIZE = 156400488`（`:18`）
2. `PARTS`（`:26-29`）给出两份材料在 APK 内的压缩块偏移与长度
3. 匿名客户端（无代理、无 cookies、无重试）发 `Range` 请求，必须返回 `206` 且 `Content-Range` 精确匹配（`:108-109`）
4. 重定向仅允许 `https` + `ugapk.cn`/`jspcdn.cn` + 最多 3 跳（`:36-52`）
5. 压缩块 SHA256 校验（`:118`）→ raw DEFLATE 解压（`:67-75`）→ 最终长度与 SHA256 校验（`:61-64`）
6. 写入缓存目录：`PYTHON_DECODER_CACHE_DIR` 或系统临时目录 `/hongguo-sdk-playback`

**当前状态**：`APK` 地址自 2026-12-02 起返回 HTTP 404（带参与去参均如此）。本项目已新增 §3.4 的稳定在线下载器，优先走新渠道，旧 Range 方案仅作兜底。

### 3.4 稳定在线下载（已实现）

`services/python-decoder/sdk_assets_online.py` 绕开了固定 APK 地址：

1. `discover_apk_url()` 请求官方 zlink 落地页 `https://applink.novelquickapp.com/doRXv`，从 SSR 页面里正则提取 `androidDownloadUrl`——这是官网"扫码下载"入口，地址随版本自动更新
2. URL 白名单校验：仅 `https` + `ugapk.cn`/`jspcdn.cn` 子域，拒绝凭据、fragment、非标准端口
3. 下载 APK（上限 256MB，流式累加校验），用 `zipfile` 从**标准条目**读取：
   - `lib/arm64-v8a/libmetasec_ml.so` → 4,501,136 B / `c6831ab2...`
   - 遍历 `classes*.dex`，先试已知偏移（`1905116`、`1918408`），失败再按 hash 滑窗定位 304 字节配置 → `584a0118...`
4. 两份材料都经过长度 + SHA256 校验才写入缓存；任一不符报 `sdk-material-integrity-failed`

`phone_sdk_assets_v5.py` 的 `load_assets()` 在缓存缺失时调用该下载器，失败才回退旧 Range 方案。实测：新环境空缓存自动下载 **4.5 秒**完成，随后 `decode_service.py` 成功返回 **5 档清晰度**播放模型。

> 该渠道依赖官网落地页与 APK 分发域名；若上游下线，仍可回退到 §5 的手动预置。

### 3.2 缓存命中（推荐路径）

`load_assets()` 在 `phone_sdk_assets_v5.py:141-144` 检查缓存：文件存在、是普通文件、长度匹配、SHA256 匹配，则直接读入内存，**完全跳过网络下载**。

因此只要把两份材料预先放入缓存目录，整条下载链路就不会被触发。

### 3.3 材料如何被使用

```
load_assets()                        → image(4.5MB) + configuration(304B)
  ├─ decode_app_config()             → SdkMaterials(signing_key, exchange_key)
  ├─ read_sdk_image()                → SdkImageParts(frame, substitutions, exchange_inner_key)
  └─ SdkDigestCore(image)            → unicorn ARM64 模拟 .so 的 digest 函数
       ↓
prepare_bootstrap() + exchange_response()  → 匿名 SDK session token
       ↓
prepare_playback_batch_v5() + send_prepared() → video_model（播放地址）
       ↓
parseSdkPlayResponse() → /api/media/:token → 浏览器
```

`read_sdk_image()`（`phone_sdk_materials_v5.py:28-34`）与 `SdkDigestCore.__init__()`（`phone_sdk_core_v5.py:26-28`）各自独立校验 `c6831ab2...`；配置材料走 `584a0118...`。**任何一份材料被篡改都会失败降级**，不会静默使用。

## 4. 获取材料的现实途径

按可靠性排序：

1. **已有缓存**：Windows 端 `%TEMP%\hongguo-sdk-playback`、macOS/Linux 的 `/tmp/hongguo-sdk-playback` 或部署时指定的 `PYTHON_DECODER_CACHE_DIR`。这是最直接、hash 已验证过的来源。
2. **第三方归档**：`hongguo-desktop-releases` v1.0.104 的 `hongguo-1.0.104-third-party-sources.zip`（注意 `SOURCE.md` 指出现行归档已退化为 74332，需核对 74532 与 hash）。
3. **官方 APK**：`phone_sdk_assets_v5.py:17` 的固定地址（当前 404）。若未来恢复或找到新版地址，必须同时核对 `PARTS` 偏移与两份 hash，不能只改 URL。

> 不推荐把二进制材料提交到本仓库：它们是第三方专有材料，项目以 GPL-3.0-only 分发且 `NOTICE` 声明商标归权利方；同时 4.5MB 二进制会持续膨胀 Git 历史。

## 5. 部署预置步骤

### 5.1 Docker Compose（推荐）

`docker-compose.yml` 中 `PYTHON_DECODER_CACHE_DIR=/data/python-decoder` 位于命名卷 `hongguo-data`，直接用 `docker cp` 把材料放进卷即可；不需要宿主机项目目录，也不需要 entrypoint。

```bash
docker compose up -d
docker cp libmetasec_ml.so       hongguo-web:/data/python-decoder/
docker cp sdk-app-config.encoded hongguo-web:/data/python-decoder/
docker compose restart
docker compose logs | grep -E 'play:resolved|python-decoder'
```

材料只在 Docker 卷中，既不入库也不进镜像。卷删除（`docker compose down -v`）后需重新放入。

### 5.2 非 Compose / 本地开发

直接把两个文件放进 `PYTHON_DECODER_CACHE_DIR`（未设时为 `/tmp/hongguo-sdk-playback`），然后重启服务：

```bash
export PYTHON_DECODER_CACHE_DIR=/data/python-decoder   # 可选
mkdir -p "$PYTHON_DECODER_CACHE_DIR"
cp /path/to/libmetasec_ml.so /path/to/sdk-app-config.encoded "$PYTHON_DECODER_CACHE_DIR/"
pnpm stop && pnpm dev
```

## 6. 验收标准

- [x] 缓存目录中的两份材料长度与 SHA256 与上表一致
- [x] `docker compose logs` 出现 `[entrypoint] seeded SDK material`
- [x] `play:resolved ... via=sdk` 出现在 BFF 日志（需 `LOG_LEVEL=debug`）
- [x] 移除或篡改任一材料后解码失败并降级，不抛 5xx

## 7. 已知限制

- 稳定下载依赖官网 zlink 落地页与 APK 分发域名；若两者都下线，仍可回退到手动预置
- 配置材料通过 DEX 内 hash 扫描定位，APK 大版本换版后首次定位稍慢（秒级），结果直接缓存
- 二进制材料不入仓，部署方需自行准备并遵守第三方授权条款
- 材料与 SDK 协议源码版本绑定（74532 / `v04.10.03-ml-android`），混用 74332 或其他版本会因 hash 不匹配而失败
