# Docker 部署与 Compose 管理

> **本页信息**
>
> | 项目 | 内容 |
> |------|:------|
> | 文档编号 | 02 |
> | 文档版本 | v1.5.2 |
> | 文档状态 | 🚧 进行中 |
> | 最后更新 | 2026-12-16 |
> | 对应功能/内容 | 单镜像 Docker 部署、docker-compose 编排、环境变量、数据卷、SDK 材料预置、社区模块持久化、运维与排障、国内软件源加速、ModelScope 创空间部署 |
>
> **变更历史**
>
> | 日期 | 版本 | 说明 |
> |------|:----:|------|
> | 2026-12-16 | v1.5.2 | 新增 `COMMUNITY_TRACKERS` / `COMMUNITY_TRACKERS_URL` 与动态 trackerlist 说明（[26 号方案](../plans/26-社区发现与共享模块方案.md)） |
> | 2026-12-16 | v1.5.1 | 说明社区配置为首次默认值 + 持久化 + 管理员热更新（[26 号方案](../plans/26-社区发现与共享模块方案.md)） |
> | 2026-12-15 | v1.5.0 | 新增社区模块环境变量与 `community.sqlite` 持久化说明（[26 号方案](../plans/26-社区发现与共享模块方案.md)） |
> | 2026-12-11 | v1.4.2 | §11.5 补充首次创建空间后 `git push` 非快进拒绝的原因与自动恢复行为（[24 号方案](../plans/24-ModelScope创空间部署方案.md)） |
> | 2026-12-11 | v1.4.1 | §11.4 补充 `AUTH_SECRET` 生成命令与 Node 备用命令（[24 号方案](../plans/24-ModelScope创空间部署方案.md)） |
> | 2026-12-11 | v1.4.0 | 新增 ModelScope 创空间部署章节：7860 端口、Secrets、`/mnt/workspace`、发布脚本与离线自检（[24 号方案](../plans/24-ModelScope创空间部署方案.md)） |
> | 2026-12-02 | v1.0.0 | 初版：多阶段 Dockerfile、compose 编排、`/data` 持久化与排障 |
> | 2026-12-02 | v1.1.0 | 新增：构建时通过 `APT_MIRROR`（apt 源）和 `PIP_MIRROR`（pip 源）开关打开国内加速节点 |
> | 2026-12-07 | v1.3.1 | `/data/user.sqlite` 增加 `schema_migrations` 版本表说明，升级时勿单独删除该表（[22 号方案](../plans/22-数据库迁移管理方案.md)） |
> | 2026-12-07 | v1.3.0 | 新增用户模块环境变量（`AUTH_ENABLED` / `ALLOW_REGISTRATION` / `AUTH_SECRET`）与 `/data/user.sqlite` 持久化说明（[21 号方案](../plans/21-用户模块与多端同步方案.md)） |
> | 2026-12-02 | v1.2.1 | SDK 材料改为直接放入 `hongguo-data` 卷的 `/data/python-decoder/`，去掉 `sdk-assets/` 宿主机挂载与 entrypoint |
>
> **关联文档**：[本地开发与运行](./01-本地开发与运行.md)、[Python 解码 Sidecar 方案](../plans/05-Python解码Sidecar方案.md)、[总体架构与模块划分](../architecture/01-总体架构与模块划分.md)

## 1. 部署形态

镜像保持项目的**单进程模型**：

```text
┌────────────────────────── hongguo-web 容器 ──────────────────────────┐
│  Node BFF (:8787)                                                    │
│    ├── /api/*                Express 业务路由                         │
│    ├── /*                    apps/web/dist 静态资源（Vue 3 构建产物）  │
│    └── spawn stdio ──────►   python /opt/python-decoder/bin/python    │
│                              services/python-decoder/decode_service.py│
└──────────────────────────────────────────────────────────────────────┘
               │                                   │
        $HOST_PORT:8787                    /data（命名卷，可写）
```

- 只暴露 **8787** 一个端口；前端静态资源由 BFF 直接托管，不需要单独 Nginx。
- Python 解码 sidecar 通过 **stdio** 与 BFF 通信，**不监听端口**，容器内也没有额外的网络服务。
- 进程以非 root 运行，应用数据只写入 `/data` 卷。

## 2. 镜像构建细节

`Dockerfile` 分两个阶段：

| 阶段 | 基础镜像 | 做的事 |
|:-----|:---------|:-------|
| `builder` | `node:24-bookworm-slim` | 安装 `pnpm@12.15.0`（对齐 `packageManager`）→ `pnpm install --frozen-lockfile` → `pnpm run build`（packages → server typecheck → web vite build） |
| `runtime` | `node:24-bookworm-slim` | 安装 `python3`（bookworm 自带 3.11）、`python3-venv`，在 `/opt/python-decoder` 建 venv 装 `requirements.txt`，再复制构建产物 |

关键点：

- **为什么保留 dev 依赖**：BFF 用 `tsx` 直接跑 TypeScript（`apps/server/package.json` 的 `start` 脚本），`tsx` 属于 devDependencies，因此运行时不能 `pnpm prune --prod`。
- **为什么用 Node 24**：`packages/core/src/node-cache.ts` 使用内置 `node:sqlite`，Node 22.13+/24 已不再需要 `--experimental-sqlite` 开关。
- **为什么用 Python 3.11**：`services/python-decoder/README.md` 标注依赖在 3.11 实测通过；bookworm 的 `python3` 正好是 3.11。
- **非 root**：容器内创建 `app`（uid/gid `10001`），只对 `/data` 授权，进程以 `USER app` 运行。
- **构建上下文瘦身**：`.dockerignore` 排除 `node_modules`、`**/dist`、`**/.venv`、`__pycache__`、`docs`、测试与 `.env*`。

### 2.1 国内软件源加速（apt + pip）

构建时通过 **build arg** 控制是否在容器内换源；不传则保持 Debian 官方源不变。

| build arg | 可用值 | 说明 |
|:----------|:-------|:-----|
| `APT_MIRROR` | `1`（开启）/ 不传（关闭） | 开启后 `sources.list` 换为阿里云 debian 镜像（含 updates / backports） |
| `PIP_MIRROR` | `1`（开启）/ 不传（关闭） | 开启后 pip 全局设为清华 + 阿里 PyPI 镜像 |

用法（单独构建，不通过 compose）：

```bash
docker build --build-arg APT_MIRROR=1 --build-arg PIP_MIRROR=1 -t hongguo-web:latest .
```

打开加速后构建的大致步骤：

1. `apt-get update` 拉取阿里云 debian 镜像的包列表；
2. 通过 pip 的清华 + 阿里镜像安装 `requirements.txt` 中的包，拉利用 `--no-cache-dir` 保持镜像体积；
3. 安装成功后清理下载文件，避免 `apt-get` 列表与 pip 缓存撑大镜像。

> 💡 **注意**：如果 `apt-get update` 超时或下载个别 `deb` 包失败（网络偶尔抖动），可以重试运行一次。若因为 `pycryptodome` 等包需要编译，开启 `--no-cache-dir` 和清华源后通常 2–5 分钟能完成。

## 3. 快速开始（docker compose）

```bash
# 1) 可选：准备插值变量（仓库本身不读 .env，只有 Compose 用它做 ${VAR:-默认值} 替换）
cp .env.example .env

# 2) 构建并后台启动
docker compose up -d --build

# 3) 看状态与日志
docker compose ps
docker compose logs -f --tail=100

# 4) 打开 http://localhost:8787
```

停止与清理：

```bash
docker compose down              # 停止并删除容器/网络，保留数据卷
docker compose down -v           # 连同 hongguo-data 数据卷一起删除（缓存与设备材料丢失）
docker compose restart           # 重启，不重新构建
docker compose build --no-cache  # 依赖或基础镜像变更后的干净重建
```

## 4. 环境变量

Compose 的 `environment` 是最终生效值；`.env` 只影响其中 `${VAR:-默认值}` 的插值结果。

社区模块的 `COMMUNITY_ENABLED` / `COMMUNITY_SEEDS` / `COMMUNITY_BASE_URL` / 间隔等变量**只在首次启动时作为默认值**，之后写入 `/data/community.sqlite`，可由管理员在 `/admin` 页「社区配置」区块直接修改并立即生效，无需重建容器。`AUTH_SECRET` 仍需通过环境变量或 Secrets 提供。

| 变量 | 默认值 | 说明 |
|:-----|:-------|:-----|
| `HOST_PORT` | `8787` | 宿主机端口，映射到容器内固定 8787 |
| `IMAGE_TAG` | `latest` | `docker compose build` 产出的镜像标签 |
| `TZ` | `Asia/Shanghai` | 容器时区 |
| `ALLOWED_ORIGINS` | 空 | 允许跨域的来源，英文逗号分隔；留空表示只允许同源 |
| `SIGNED_PLAYBACK_ENABLED` | `true` | V5 签名播放路由；`false`/`0` 关闭 |
| `PYTHON_DECODER_ENABLED` | `true` | Python SDK 解码 sidecar；`false`/`0` 关闭后只走公开/V5 兜底 |
| `AUTH_ENABLED` | `true` | 用户模块总开关；`false`/`0` 关闭登录、同步与管理员接口 |
| `ALLOW_REGISTRATION` | `true` | 是否允许公开注册；首个注册用户自动成为管理员 |
| `AUTH_SECRET` | 空 | TOTP 密钥加密主密钥；留空时仅提供账号密码登录，TOTP 绑定不可用；社区共享的私钥加密也依赖它 |
| `COMMUNITY_ENABLED` | `false` | 社区模块总开关；`true`/`1` 开启实例发现与授权发布 |
| `COMMUNITY_SEEDS` | 空 | 逗号分隔 HTTPS 种子地址，例如 `https://a.ms.show,https://b.example.com` |
| `COMMUNITY_TRACKERS` | 空 | 逗号分隔 HTTPS tracker 实例地址；每个实例都可作为 tracker |
| `COMMUNITY_TRACKERS_URL` | 空 | 动态 `trackers.json` 地址；拉取失败时回退到上次缓存 |
| `COMMUNITY_BASE_URL` | 空 | 当前实例对外可访问的 HTTPS 地址；用于向其他 peer 宣告自己 |
| `COMMUNITY_INSTANCE_ID` | 空 | 可选；留空时首次启动生成并持久化 UUID |

容器内固定的变量（一般不需要改）：

| 变量 | 值 |
|:-----|:---|
| `PORT` | `8787` |
| `HOST` | `0.0.0.0` |
| `CACHE_DB` | `/data/cache.sqlite` |
| `USER_DB` | `/data/user.sqlite` |
| `COMMUNITY_DB` | `/data/community.sqlite` |
| `PYTHON_DECODER_CACHE_DIR` | `/data/python-decoder` |
| `PYTHON_BIN` | `/opt/python-decoder/bin/python` |
| `PYTHONDONTWRITEBYTECODE` | `1` |

> ⚠️ 关闭 Python 解码后，公开片源之外的集数会播放失败（自动降级为公开 fallback）。排障时先确认 `/api/config` 的 `pythonDecoder` 是否为 `true`。

## 5. 数据持久化

命名卷 `hongguo-data` 挂载到 `/data`，保存三类运行状态（不含 TOTP 主密钥）：

| 路径 | 用途 |
|:-----|:-----|
| `/data/cache.sqlite` | BFF 的 `CACHE_DB`：目录/详情/播放结果的短 TTL 缓存 |
| `/data/user.sqlite` | BFF 的 `USER_DB`：用户、会话、收藏与历史、`schema_migrations` 版本表；密码为加盐哈希，TOTP 密钥加密后落库。升级时保留该文件由 BFF 自动迁移 |
| `/data/community.sqlite` | BFF 的 `COMMUNITY_DB`：社区模块独立的 peer、授权、游标与签名记录；与用户库物理隔离，删除后社区状态需重新同步 |
| `/data/python-decoder/device.json` | 匿名设备注册结果（Python sidecar 复用，避免每次重建都重新注册） |
| `/data/python-decoder/` 其他文件 | 官方 SDK 材料缓存（`.so` / config，按 hash 校验） |

### 5.1 预置 SDK 材料（推荐）

官方 APK 下载地址（`phone_sdk_assets_v5.py` 中的 `APK` 常量）可能失效，导致新容器无法自动下载 `libmetasec_ml.so` 与 `sdk-app-config.encoded`。由于 `PYTHON_DECODER_CACHE_DIR=/data/python-decoder` 位于命名卷 `hongguo-data` 中，直接把两个材料放进卷即可，一次放置、容器重建不丢失。

操作步骤：

```bash
# 1. 确保容器已运行（卷已创建）
docker compose up -d

# 2. 把两个文件复制进卷的缓存目录（从已有缓存/合法来源获取）
docker cp libmetasec_ml.so       hongguo-web:/data/python-decoder/
docker cp sdk-app-config.encoded hongguo-web:/data/python-decoder/

# 3. 重启 BFF 让它重新初始化解码器
docker compose restart
```

材料规格：

| 文件 | 长度 | SHA256 |
|------|-----:|--------|
| `libmetasec_ml.so` | 4,501,136 | `c6831ab265a0cb76dacfa3b7041e9ea0f706490106a74e12f39058671cc14fe3` |
| `sdk-app-config.encoded` | 304 | `584a01183f1e6783326bff49d4f1319f33fcce678afb93ca0dc8b60a56b65855` |

`load_assets()` 发现缓存中两份文件长度与 hash 匹配后直接读取，不再访问失效的 APK 地址。若你想确认卷内文件：

```bash
docker exec hongguo-web ls -l /data/python-decoder/
docker compose logs | grep -E 'play:resolved|python-decoder'
```

> 材料不入 Git、不进镜像，只存放在 Docker 管理的 `hongguo-data` 卷中；`docker compose down -v` 会删除卷，需重新放入。

备份与迁移：

```bash
docker run --rm -v hongguo-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/hongguo-data.tgz -C /data .

# 恢复
docker run --rm -v hongguo-data:/data -v "$PWD":/backup alpine \
  sh -c 'tar xzf /backup/hongguo-data.tgz -C /data'
```

## 6. 不用 Compose 时

```bash
docker build -t hongguo-web:latest .
docker run -d --name hongguo-web --init \
  -p 8787:8787 \
  -v hongguo-data:/data \
  --restart unless-stopped \
  hongguo-web:latest
```

`--init` 等同于 Compose 的 `init: true`：由 tini 回收僵尸进程并转发信号，保证 `docker stop` 能触发 BFF 的优雅退出（同时停掉 Python sidecar）。

## 7. 健康检查

镜像内置 `HEALTHCHECK`，Compose 里也显式配置了一份：

```bash
node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>process.exit(r.ok?0:1))"
```

- `interval: 30s`、`timeout: 5s`、`start_period: 20s`、`retries: 3`
- `docker compose ps` 中 `STATUS` 出现 `(healthy)` 才算启动完成
- 健康检查只验证 BFF 存活；Python sidecar 字段看 `/api/config` 的 `pythonDecoder`

## 8. 排障

| 现象 | 排查方向 |
|:-----|:---------|
| `STATUS` 一直是 `(health: starting)` | `docker compose logs --tail=200`；确认 `ALLOWED_ORIGINS`/端口没有被别的进程占用 |
| 页面能打开但接口 500 | 看日志里是否有 `EMPTY_RESPONSE` / `upstream` 错误码；上游不可用时属预期降级 |
| 详情只有 5 集 | `/api/config` 的 `signedPlayback` 是否 `true`（`SIGNED_PLAYBACK_ENABLED` 被关掉了） |
| 第 6 集起播不了 | `/api/config` 的 `pythonDecoder`；日志中的 `PYTHON_DECODER_*` |
| 解码总是失败（`sdk-material-range-unavailable`） | 官方 APK 下载地址返回 404，容器无法自动下载 SDK 材料 | 用 `docker cp` 把 `libmetasec_ml.so` 与 `sdk-app-config.encoded` 放进 `hongguo-data` 卷的 `/data/python-decoder/`，再 `docker compose restart`，见 §5.1 |
| 解码总是失败（其他 `PYTHON_DECODER_*`） | 容器需要**出网**（设备注册），或 hash 校验失败 | 检查宿主机网络/代理；Linux 下 `TTEncrypt.py` 换行符校验已归一化，若仍失败用 `pnpm run check:decoder` 核对；失败会降级为公开片源 |
| 重建后设备信息与缓存丢失 | 是否用了 `docker compose down -v`，或没挂 `/data` |
| 构建卡在 `pnpm install` | 构建阶段需要访问 npm registry；国内环境可配 `registry` 镜像后再构建 |
| 构建时 apt-get 下载缓慢/超时 | 检查 `APT_MIRROR` 是否传了 `1`，以及宿主机网络/代理设置 |
| 构建时 pip 拉包缓慢/失败 | 检查 `PIP_MIRROR` 是否传了 `1`，可尝试 `--no-cache-dir` 加清华源 |
| 宿主机 8787 被占用 | 改 `.env` 的 `HOST_PORT=18787`，不要改容器内端口 |

## 9. 安全边界

- 镜像内**不写入**任何设备身份、签名头、Cookie 或完整媒体 URL 到日志；日志只记录错误码与阶段。
- 前端拿到的仍然是 `/api/media/:token` 这类不透明代理地址。
- 自建用户模块支持账号密码 / TOTP 二选一登录；不接入上游账号，不包含付费绕过或 DRM 绕过能力；只使用官方公开接口与匿名设备身份。
- `.dockerignore` 排除 `.env*`，避免本地密钥进入构建上下文与镜像层。
- 容器以非 root 运行，应用数据只写 `/data` 卷。

## 10. 验证记录

| 项目 | 结果 |
|:-----|:-----|
| `pnpm run build`（宿主机） | ✅ 通过（packages + server typecheck + web build） |
| Dockerfile / compose 语法自检 | ✅ 人工复核（多阶段、非 root、健康检查、卷与日志轮转） |
| `docker compose config` / 实际构建运行 | ⚠️ 当前开发环境未安装 Docker，未在本地实跑；首次部署时请执行 `docker compose up -d --build` 并用 `docker compose ps` 确认 `(healthy)` |
| apt/pip 国内源加速 | ⚠️ 架构与文档已完成；未实际构建测试（Docker 未安装，需首次部署时验证） |

## 11. ModelScope 创空间部署

> 代码与配置已就绪，线上首次部署与验收待执行。完整设计见 [24 号方案](../plans/24-ModelScope创空间部署方案.md)。

### 11.1 产物与入口

| 文件 | 作用 |
|------|------|
| `modelscope/Dockerfile` | 基于根目录 `Dockerfile`，固定 `PORT=7860`、数据路径 `/mnt/workspace`、默认开启 apt/pip 国内源，仍以非 root 运行 |
| `modelscope/ms_deploy.json` | Docker 创空间配置：`sdk_type=docker`、`platform/2v-cpu-16g-mem`、`port=7860` |
| `scripts/deploy-modelscope.mjs` | 预检/创建空间、设置 Secrets、临时目录打包、基于远端 `master` 正向推送、可选部署触发与健康轮询 |
| `.github/workflows/deploy-server-modelscope.yml` | GitHub `main` 分支相关路径 push 或手动触发发布 |
| `.env.modelscope.example` | 配置模板；真实 `.env.modelscope` 保持 gitignore |

### 11.2 本地发布

```bash
cp .env.modelscope.example .env.modelscope
# 填入 MODEL_SCOPE_TOKEN / MODEL_SCOPE_USERNAME / AUTH_SECRET
pnpm run deploy:modelscope -- --dry-run   # 只校验配置与文件，不调用 API、不推送
pnpm run deploy:modelscope                # 正式发布
# 需要等待构建时：WAIT_FOR_HEALTH=1 pnpm run deploy:modelscope
```

脚本配置优先级为「环境变量 > 仓库根目录 `.env.modelscope` > 默认值」。必填项为 `MODEL_SCOPE_TOKEN`、`MODEL_SCOPE_USERNAME`、`AUTH_SECRET`；创空间名默认 `hongguo-drama-web`，可见性默认公开（`MODEL_SCOPE_VISIBILITY=false`）以避免 `.ms.show` 网关拦截。

### 11.3 端口与持久化映射

| 项 | 本地 Compose | 魔搭创空间 |
|----|-------------|-----------|
| 监听端口 | `8787` | `7860`（平台固定） |
| 数据目录 | `/data`（`hongguo-data` 卷） | `/mnt/workspace`（重启持久，转移/重命名会丢） |
| 缓存库 | `/data/cache.sqlite` | `/mnt/workspace/cache.sqlite` |
| 用户库 | `/data/user.sqlite` | `/mnt/workspace/user.sqlite` |
| 社区库 | `/data/community.sqlite` | `/mnt/workspace/community.sqlite` |
| SDK 材料 | `/data/python-decoder` | `/mnt/workspace/python-decoder` |

脚本不会把 `.so` / config 材料写入创空间仓库或镜像；可设置 `HONGGUO_SDK_ASSETS_DIR` 让脚本仅做 SHA256 预检，再按 [§5.1](#51-预置-sdk-材料推荐) 的方式把材料放进持久目录。缺失时播放自动降级为公开/V5 片源。

### 11.4 Secrets 与访问

Docker 类型创空间不读取 `ms_deploy.json` 的 `environment_variables`，脚本通过 `POST /openapi/v1/studios/{owner}/{studio}/secrets` 注入：

- 必填：`AUTH_SECRET`（TOTP 密钥加密主密钥）。
- 可选覆盖：`AUTH_ENABLED`、`ALLOW_REGISTRATION`、`SIGNED_PLAYBACK_ENABLED`、`PYTHON_DECODER_ENABLED`、`PLAY_RETRY_ENABLED`、`LOG_LEVEL`、`TZ`、`ALLOWED_ORIGINS`、`COMMUNITY_ENABLED`、`COMMUNITY_SEEDS`、`COMMUNITY_TRACKERS`、`COMMUNITY_TRACKERS_URL`、`COMMUNITY_BASE_URL`、`COMMUNITY_INSTANCE_ID`。

生成 `AUTH_SECRET`（256 位随机值）：

```bash
openssl rand -hex 32
# 无 openssl 时：
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

输出只写入 `.env.modelscope` 或 GitHub Secrets，不要提交；丢失后已绑定的 TOTP 密钥无法解密。

创空间地址：`https://{owner}-{studio}.ms.show`。Web 与 BFF 同源，不需要 `ALLOWED_ORIGINS`；首次注册的管理员应及时保管密码/TOTP。发布后需实测 `Set-Cookie` 是否带 `Secure`、`x-csrf-token` 是否被网关透传。

### 11.5 发布行为与排障

- 远端以 `master` 为基底，只做正向 push，**不使用 force push**；内容无变化时跳过新提交，脚本可重复执行。
- 首次创建空间时，脚本先通过 API 创建/复用创空间，再拉远端 `master`；新建空间会重试 `fetch` 等待 Git 仓库就绪。若 `push` 返回 `fetch first` / `non-fast-forward`，脚本会自动 `fetch + rebase` 后正向重推一次。
- 含 token 的 git remote URL 与 Secrets value 不进入日志；git 错误输出会脱敏后再打印。
- 默认不在 CI 等待构建；本地 `WAIT_FOR_HEALTH=1` 时轮询 `/api/health`，最长约 7 分钟。
- 若 `/api/health` 超时，先看创空间 build/run 日志：常见原因是端口不是 7860、Secrets 未设置、免费配额耗尽或 `/mnt/workspace` 不可写。
- 若注册/登录后私有写接口返回 403，检查网关是否吞掉 `x-csrf-token`；必要时按参考项目方案加一层自有反代。
- 回滚用 revert 后重新发布，不回滚数据文件；部署失败时本地/自有服务器仍可用 `docker compose up -d --build`（8787）。
