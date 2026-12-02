# AGENTS.md — 红果短剧 Web 项目协作约定

本文件供 AI Agent 和开发者阅读。操作前先读这里，尤其是「硬性规则」。

## 1. 项目定位

- 这是 `jackotom/hongguo-drama`（GPL-3.0-only）的 **Web 形态重新实现**，不是 Electron 桌面端的 1:1 移植。
- 目标：用 Schema 驱动的 Vue 3 Web 应用 + Node BFF，复刻「搜索 → 详情 → 选集 → 播放」主链路。
- 不移植 Electron/桌面端周边（下载、FFmpeg、弹幕、账号、自动更新、安装包）。
- 不使用任何登录、付费绕过或 DRM 绕过能力；只访问官方公开接口与匿名设备身份。

## 2. 技术栈与目录

```text
packages/core       @hongguo/core        框架无关的解析核心（端口 + providers）
packages/schema     @hongguo/schema       页面 Schema、动作、组件注册表
packages/signing    @hongguo/signing      Node-only 设备注册、V5 签名、解密与媒体代理
packages/client     @hongguo/client       浏览器直连 BFF 客户端
apps/server         @hongguo/server       Express BFF（/api/*）
apps/web            @hongguo/web          Vue 3 + Vite 前端
services/python-decoder                  Python SDK 解码 sidecar（stdio JSON 行，不监听端口）
scripts                                  启动/停止/检查脚本
docs                                      VitePress 文档（docs-manage 规范管理）
Dockerfile / docker-compose.yml          单镜像部署与 compose 编排（见 docs/guides/02）
```

Node ≥ 22.5，pnpm ≥ 11，TypeScript strict + ESM + NodeNext，测试用 `node:test` + `tsx`。

## 3. 常用命令

```bash
pnpm dev              # 一键开发：自动准备 Python 环境 + BFF + Web
pnpm start            # 一键生产 BFF
pnpm stop             # 停止本项目所有服务（BFF/Vite/tsx/Python sidecar）
pnpm run stop:dry     # 只列出将被停止的进程
pnpm run check:port   # 静态核对原项目移植进度（不启动服务）
pnpm run check:decoder# 仅检查/准备 Python 解码环境

pnpm test             # 全部单测
pnpm run typecheck    # 类型检查
pnpm run build        # 包 + server + web 构建
pnpm run docs:build   # VitePress 文档构建

pnpm run docker:up    # docker compose up -d --build（宿主机需装 Docker）
pnpm run docker:down  # 停止并删除容器，保留 hongguo-data 卷
```

端口：BFF `8787`，Web `5173`。Python sidecar 不监听端口。

## 4. 硬性规则（必须遵守）

### 4.1 服务与进程

1. **Agent 不得自动启动常驻服务**（dev server、BFF、Vite、Python sidecar 等）。只有用户明确要求时才启动。
2. 测试过程中如果必须启动进程，**测试结束后必须清理**：用 `pnpm stop` 或 `pnpm run stop:dry` 确认无残留。
3. 启动前若端口被占，先让用户确认或执行 `pnpm stop`，不要直接杀无关进程。
4. `pnpm stop` 只清理本项目路径/端口/包名匹配的进程，不要扩大匹配范围误杀其他项目。

### 4.2 文档（docs-manage）

1. 创建/更新 `docs/` 下任何 Markdown 前，**先加载 `docs-manage` skill**。
2. 方案类文档放 `docs/plans/`，持续维护文档放 `docs/architecture|guides|references/`。
3. 文档必须包含「本页信息 / 变更历史 / 关联文档」；每次更新追加变更历史并提升版本号。
4. 新增文档必须同步 `docs/README.md`（目录树 + 一览 + 执行进度）和 `docs/.vitepress/config.mts`；VitePress 配置后缀是 **`.mts`**，不是 `.ts`。
5. 方案生命周期：📋 待执行 → 🚧 进行中 → 🏁 已完成（或 ⏳ 已归档）。
6. 长期跟踪文档：`docs/references/02-原项目移植进度跟踪.md`；校验命令 `pnpm run check:port`。

### 4.3 安全与边界

- 设备身份、签名头、密钥、Cookie、完整媒体 URL **不得写入日志或下发前端**。日志只记错误码/阶段。
- 所有外部请求走 Host 白名单、`redirect: 'manual'`、响应体积上限；SSRF 防护不可关闭。
- 前端只能拿到 `/api/media/:token` 这类不透明代理地址。
- Python sidecar 只用 stdio，不开网络监听；设备材料按 hash 校验，失败一律降级公开片源。
- 不引入 Electron 依赖；不把 Node-only 代码打进 web 包。

## 5. 关键实现事实

- 官网公开页 `vid_list` 已改为令牌 ID（`v1_*`）且客人态只给前 5 集；`episode_cnt` 只是总集数标注，解析为 `announcedTotal`。
- `series_id` / `vid` 是 19 位数字，JSON 解析前必须用 `preserveLargeIntegers()` 转字符串，否则丢精度。
- 全集列表来自签名 App `POST /novel/player/video_detail/v1/`；`mergeEpisodeList()` 按 `vid_index` 对齐。
- `locked` 只取自上游 `disable_play`，**不因为「不在公开前 5 集」就锁住**。
- 公开令牌集带 `appVid`（同集 App 数字 vid），`findAppVid()` 做映射，使前 5 集也走 SDK 解码。
- BFF 播放取源顺序：**Python SDK 解码 → V5 签名路由 → 公开 fallback**（SDK 关闭时退回 V5 优先）。成功结果缓存 45 秒，任一失败自动降级，不抛 5xx。
- SDK 材料（`.so` / config）来自官方 APK，hash 固定；cache 在系统临时目录，可用 `PYTHON_DECODER_CACHE_DIR` 覆盖。
- `SIGNED_PLAYBACK_ENABLED`、`PYTHON_DECODER_ENABLED` 默认 true；显式设 `false`/`0` 才关闭。仓库**不读取 `.env`**，只改 `.env` 文件无效。

## 6. 代码约定

- 新 provider 放 `packages/core/src/providers/`，仅在 service 中按 source 分派；外部源保持动态导入。
- core 只依赖端口（`ports.ts`），不依赖 Node/浏览器 API；Node 适配器在 `node.ts`，浏览器在 `browser.ts`。
- `@hongguo/core` 主入口保持窄导出，避免把 core 全量带入 web bundle。
- 新增端口/适配器要同时更新 `index.ts` 导出与 `types.ts`。
- 测试文件命名 `*.test.ts`，放对应包的 `test/`，用 `node:assert/strict` + `node:test`。
- 不写「只证明夹具自己正确」的测试；上游响应形状变化时必须用实抓原文做夹具。

## 7. 排障入口

| 现象 | 先看 |
|---|---|
| 详情只有 5 集 | `/api/config` 的 `signedPlayback` 是否为 true；`detail:episode-list-merged` 日志 |
| 第 6 集起播不了 | `/api/config` 的 `pythonDecoder`；日志中的 `PYTHON_DECODER_*` / `EMPTY_RESPONSE` |
| Python 环境异常 | `pnpm run check:decoder`；`services/python-decoder/.venv` |
| 服务残留 | `pnpm run stop:dry` → `pnpm stop` |
| Docker 部署异常 | `docker compose logs -f`；`docs/guides/02-Docker部署与compose管理.md` |
| 文档构建失败 | `docs/.vitepress/config.mts` 链接与文件是否一致 |
| 移植进度问题 | `pnpm run check:port` + 长期跟踪文档 |

更多排障见 `docs/guides/01-本地开发与运行.md`。

## 8. 当前状态快照（2026-12-02）

- 测试：**113/113**（core 49 + schema 9 + signing 55）
- 文档版本关联：v1.42.0（日志级别过滤 + 时间戳 + `LOG_LEVEL` 环境变量 + `play:bridge-*` 诊断）
- 核心取数链路 ~96%，播放签名/容错/清晰度 ~90%，原项目整体功能面 ~30–40%
- 真实剧集 `7711182077240036377` 第 1/6/100/311 集均可解析 1080p HEVC 并经媒体代理解密播放
- 播放页完整 UI 交互：选集折叠（详情页）/30 集区间分页（播放页）、自动连播、倍速选择、播放器放大、历史页时间轴、首页 5 tab 分类（近期上新默认）+ 每分类「更多」跳 /catalog 列表页
- 全局请求加载指示（顶部进度条 + 右下角胶囊）与 KeepAlive 路由缓存（5 分钟 TTL、激活感知）

修改功能后，记得同步更新 `docs/references/02-原项目移植进度跟踪.md` 与相关方案文档。
