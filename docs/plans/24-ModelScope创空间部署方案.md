# ModelScope 创空间部署方案

> **本页信息**
>
> | 项目 | 内容 |
> |------|------|
> | 文档编号 | 24 |
> | 文档版本 | v1.1.4 |
> | 文档状态 | 🚧 进行中 |
> | 最后更新 | 2026-12-16 |
> | 对应功能/内容 | 参考 TennisDiary，把本项目单镜像 Web+BFF 部署到魔搭 Docker 创空间（7860 / Secrets / `/mnt/workspace`） |
>
> **变更历史**
>
> | 日期 | 版本 | 说明 |
> |------|:----:|------|
> | 2026-12-16 | v1.1.4 | 记录 `Shadaileng/hongguo-web` 线上排障：官网风控页导致 `/api/detail` 502 与连播打断，签名列表兜底 + stale 缓存复用已落地（[23 号方案](./23-上游全链路故障播放降级方案.md) 3.7） |
> | 2026-12-11 | v1.1.3 | §3.5 调整首次发布顺序：先创建/复用创空间再拉远端 `master`；补充 fetch 重试与 push 非快进后的 rebase 重推 |
> | 2026-12-11 | v1.1.2 | §3.4 补充 `AUTH_SECRET` 生成命令与 Node 备用命令 |
> | 2026-12-11 | v1.1.1 | 回填文档站构建验收：VitePress 排除 gitignored 的 `docs/reference/` 参考代码副本，`pnpm run docs:build` 通过 |
> | 2026-12-11 | v1.1.0 | 实施交付物已落地：专用 Dockerfile / `ms_deploy.json` / 部署脚本 / CI / 配置模板；离线自检通过，线上部署与验收待执行 |
> | 2026-12-11 | v1.0.0 | 初版：梳理参考项目做法、端口与持久化映射、Secrets/CI 流程、网关与 SDK 材料风险 |
>
> **关联文档**：[Docker 部署与 Compose 管理](../guides/02-Docker部署与compose管理.md) · [用户模块与多端同步方案](./21-用户模块与多端同步方案.md) · [Python 解码 Sidecar 方案](./05-Python解码Sidecar方案.md) · [原项目移植进度跟踪](../references/02-原项目移植进度跟踪.md)

## 1. 背景

当前部署形态是单镜像：Node BFF 同时托管 `apps/web/dist` 与 `/api/*`，容器内再用 stdio 启动 Python 解码 sidecar；本地 Docker Compose 暴露 8787，状态落在 `hongguo-data:/data`（[guides/02](../guides/02-Docker部署与compose管理.md)）。需要一个免运维的云端入口，用于演示与低流量访问，同时不破坏本地 8787 的既有行为。

参考项目位于本机 `docs/reference/TennisDiary/`（该目录按项目约定被 `.gitignore` 排除，不纳入本仓库版本管理）。它的 Server 已迁移到魔搭创空间（ModelScope Studio），采用「Git 仓库 + 平台自动构建 Docker 镜像」的方式，适合直接借鉴。

### 1.1 参考项目做法

| 环节 | TennisDiary 的做法 | 来源 |
|------|-------------------|------|
| 空间配置 | `sdk_type: docker`、`resource_configuration: platform/2v-cpu-16g-mem`、**端口固定 7860** | `docs/reference/TennisDiary/server/modelscope/ms_deploy.json` |
| 专属镜像 | `modelscope/Dockerfile` 将 apt/uv 源指向阿里云，`DATA_DIR=/mnt/workspace`，`EXPOSE 7860`，健康检查 `/health` | `docs/reference/TennisDiary/server/modelscope/Dockerfile` |
| 发布流程 | 临时目录打包 `ms_deploy.json` + Dockerfile + 核心代码 → API 创建/复用创空间 → API 设置 Secrets → `git push origin master` → 可选触发 `/deploy` 与轮询 `/health` | `docs/reference/TennisDiary/server/scripts/deploy-modelscope.sh` |
| 配置注入 | Docker 类型下 `ms_deploy.json` 的 `environment_variables` **不生效**，敏感值必须走 `POST /openapi/v1/studios/{owner}/{studio}/secrets` | `docs/reference/TennisDiary/server/modelscope/README.md` |
| 访问与可见性 | `https://{owner}-{studio}.ms.show`；私有空间可能被网关拦截返回 `10011402001`，因此默认公开 | `docs/reference/TennisDiary/server/scripts/deploy-modelscope.sh` |
| 持久化与约束 | `/mnt/workspace` 重启持久、转移/重命名会丢；禁止 force push；免费 CPU 有时长配额 | `docs/reference/TennisDiary/docs/plans/65-Server部署方案-ModelScope-创空间.md` |
| 网关兼容 | `.ms.show` 网关可能占用/改写 `Authorization` 与自定义头，必要时用 Cloudflare Worker / Nginx 反代 | `docs/reference/TennisDiary/docs/plans/66-...`、`67-Cloudflare-Workers-代理-ModelScope-方案.md` |

### 1.2 与参考项目的差异

- 参考项目只部署 FastAPI Server，小程序/Admin 在别处；本项目是**全栈单镜像**，Web 静态资源与 BFF 同源，反而避开了跨域预检，但仍要验证网关对 `x-csrf-token` 的透传。
- 参考项目用 PostgreSQL；本项目状态是 SQLite 文件（缓存、用户库、SDK 材料缓存），必须改指向 `/mnt/workspace`，不能依赖容器可写层。
- 本项目多一条 Python SDK 解码链路，依赖出网与官方材料；魔搭环境无法下载时需预置材料或自动降级为公开片源。
- 本项目 GitHub 主分支是 `main`，而魔搭创空间 Git 默认分支是 `master`；发布脚本需在临时目录建 `master` 基底，不要 force push。

## 2. 目标与范围

- **目标**
  1. 一个魔搭 Docker 创空间同时提供 Web 页面与 `/api/*`，浏览器只访问 `https://{owner}-{studio}.ms.show`。
  2. 保留本地 Docker Compose 的 8787 部署方式；魔搭侧使用独立 Dockerfile 与 `ms_deploy.json`。
  3. 敏感配置通过魔搭 Secrets API 注入，代码与创空间仓库不出现密钥。
  4. 提供本地命令与 GitHub Actions 两种发布入口，可重复执行、可回滚。
  5. 验证用户模块、播放链路与状态持久化在魔搭环境可用，并明确降级边界。
- **不包含**
  - Electron/桌面端能力、付费绕过或 DRM 绕过。
  - 自有域名备案、Cloudflare Worker / Nginx 反代的正式落地（仅作为网关异常时的后备方案记录）。
  - 把 SQLite 改造成 PostgreSQL：当前仅做文件持久化，单实例低并发使用。
  - 多实例高可用、自动扩缩容与用户数据跨区迁移。

## 3. 方案设计

### 3.1 总体链路

```text
GitHub Actions (main) / 本地 pnpm deploy:modelscope
        │  环境变量 + Secrets（不落盘到创空间仓库）
        ▼
scripts/deploy-modelscope.mjs
        ├─ 预检/创建创空间（OpenAPI）
        ├─ 设置 Secrets（AUTH_SECRET 等）
        ├─ 临时目录打包：Dockerfile + ms_deploy.json + 源码/锁文件
        ├─ fetch 远端 master 作为基底 → commit → push master
        └─ 可选：POST /deploy + 轮询 /api/health
        ▼
ModelScope Studio（Docker sdk，2 vCPU / 16 G）
        ├─ 构建镜像，监听 0.0.0.0:7860
        ├─ BFF 托管 Web + /api/*，stdio 启动 Python decoder
        └─ /mnt/workspace：cache.sqlite / user.sqlite / python-decoder
        ▼
浏览器访问 https://{owner}-{studio}.ms.show
```

### 3.2 端口与镜像

- 新增 `modelscope/Dockerfile`，以根目录 `Dockerfile` 为基础，但固定以下差异：

  | 项 | 本地镜像 | 魔搭镜像 |
  |----|---------|---------|
  | `PORT` | `8787` | `7860` |
  | `EXPOSE` | `8787` | `7860` |
  | `CACHE_DB` | `/data/cache.sqlite` | `/mnt/workspace/cache.sqlite` |
  | `USER_DB` | `/data/user.sqlite` | `/mnt/workspace/user.sqlite` |
  | `PYTHON_DECODER_CACHE_DIR` | `/data/python-decoder` | `/mnt/workspace/python-decoder` |
  | 软件源 | 由 build arg 控制 | 默认开启 `APT_MIRROR=1` / `PIP_MIRROR=1` |
  | 健康检查 | `127.0.0.1:$PORT/api/health` | 同左，默认 `7860` |

- `ms_deploy.json` 按参考项目固化：

  ```json
  {
    "$schema": "https://modelscope.cn/api/v1/studios/deploy_schema.json",
    "sdk_type": "docker",
    "resource_configuration": "platform/2v-cpu-16g-mem",
    "port": 7860
  }
  ```

- 保留多阶段构建、非 root 用户（`uid/gid 10001`）与 `tsx` 启动命令。魔搭卷挂载后若 `/mnt/workspace` 属主不是 `10001`，需在启动前验证可写；不要直接改为 root 运行，必要时用启动包装脚本仅修正该目录权限。
- 根目录 `Dockerfile` 与 `docker-compose.yml` **不改**，本地仍是 8787。

### 3.3 数据与持久化

| 路径 | 内容 | 说明 |
|------|------|------|
| `/mnt/workspace/cache.sqlite` | BFF 短 TTL 缓存 | 可删除重建 |
| `/mnt/workspace/user.sqlite` | 用户、会话、收藏/历史、`schema_migrations` | 必须备份；升级时让 Umzug 迁移自动执行 |
| `/mnt/workspace/python-decoder/device.json` | 匿名设备身份 | 复用，避免每次重建重新注册 |
| `/mnt/workspace/python-decoder/` 其他文件 | `.so` / config 材料 | 按 hash 校验，失败自动降级公开片源 |

参考项目确认 `/mnt/workspace` 在重启后保留，但创空间**转移或重命名会丢数据**。上线后需定期导出备份，并在迁移前先验证备份可恢复。SQLite 单文件锁只适合单实例低并发，故本方案不设多副本。

### 3.4 配置与 Secrets

- 必填 Secrets：`AUTH_SECRET`（TOTP 密钥加密主密钥）。发布控制项 `MODEL_SCOPE_TOKEN`、`MODEL_SCOPE_USERNAME`、`MODEL_SCOPE_STUDIO_NAME` 只在 CI/local 使用，不写入创空间。
- Dockerfile `ENV` 固化非敏感默认值：`HOST=0.0.0.0`、`TZ=Asia/Shanghai`、`LOG_LEVEL=info`、`SIGNED_PLAYBACK_ENABLED=true`、`PYTHON_DECODER_ENABLED=true`、`PLAY_RETRY_ENABLED=true`、`AUTH_ENABLED=true`、`ALLOW_REGISTRATION=true`。
- `ALLOWED_ORIGINS` 留空：Web 与 API 同源，不需要跨域白名单。
- 需要临时调整开关时，也可以用同一个 `/secrets` API 写入同名 key；脚本只打印 key 名，不打印 value。
- `AUTH_SECRET` 未配置时 TOTP 绑定不可用，但账号密码登录仍可用；生产环境必须设置强随机值。

生成命令：

```bash
openssl rand -hex 32
# 无 openssl 时：
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

输出只写入 `.env.modelscope` 或 GitHub Secrets，不提交；丢失后已绑定的 TOTP 密钥无法解密。

### 3.5 发布脚本与 CI

参考 `deploy-modelscope.sh` 的流程，按本项目现有 `.mjs` 脚本风格实现 `scripts/deploy-modelscope.mjs`：

1. 配置优先级：环境变量 > 仓库根目录 `.env.modelscope` > 默认值；模板 `.env.modelscope.example` 需加入 `.gitignore` 例外，真实文件保持忽略。
2. 校验必填项与占位符，拒绝 `modelscope_xxx` 一类未修改的值。
3. 先调用 `GET /openapi/v1/studios/{owner}/{studio}` 预检；不存在则 `POST /openapi/v1/studios` 创建（`sdk_type: docker`，可见性默认公开），并记住「本次新建」标记。
4. 再创建临时目录，`git init` → `fetch origin master` → 以 `FETCH_HEAD` 建 `master` 基底 → 复制部署文件 → 提交 → `push origin master`。新建空间会重试 `fetch` 等待 Git 仓库就绪；若 `push` 仍返回 `fetch first` / `non-fast-forward`，自动 `fetch + rebase` 后正向重推一次。含 token 的 remote URL 不得出现在任何输出；git 错误输出需过滤 token。
5. 通过 Secrets API 写入 `AUTH_SECRET` 及可选覆盖项；仅输出 key 名。
6. 推送成功后可选 `POST /deploy`；默认不在 CI 等待构建，`WAIT_FOR_HEALTH=1` 时轮询 `https://{owner}-{studio}.ms.show/api/health`（约 7 分钟上限）。
7. 重复执行应幂等：无文件变化时视为成功跳过提交；不强推、不重写远端历史。

`.github/workflows/deploy-server-modelscope.yml`：

- 触发：GitHub `main` 分支 push 且命中 `apps/**`、`packages/**`、`services/python-decoder/**`、`modelscope/**`、`scripts/deploy-modelscope.mjs`、工作流文件；另支持 `workflow_dispatch`。
- 环境：从 GitHub Secrets 注入 `MODEL_SCOPE_TOKEN` / `MODEL_SCOPE_USERNAME` / `MODEL_SCOPE_STUDIO_NAME` / `AUTH_SECRET`。
- 执行：`node scripts/deploy-modelscope.mjs`。依赖安装与镜像构建都在魔搭侧完成，runner 不做 `pnpm install`；测试门禁可后续单独接入。

### 3.6 网关兼容与可见性

- 默认 `MODEL_SCOPE_VISIBILITY=false`（公开）以避免参考项目遇到的 `10011402001`。公开仅代表页面可访问，管理接口仍需登录；首次注册的管理员应立即关闭公开注册或妥善保管密码/TOTP。
- 会话 Cookie 依赖 `X-Forwarded-Proto: https` 才会带 `Secure`。`apps/server/src/app.ts` 已设置 `trust proxy 1`，`apps/server/src/user/session.ts` 也识别该头；部署后需实测 `Set-Cookie`。
- 魔搭网关可能拦截自定义请求头。需在真实空间验证 `x-csrf-token` 是否透传：注册/登录后调用任一私有写接口，应返回 200 而非 403。
- 若网关确认吞掉自定义头或不透传 `X-Forwarded-Proto`，先按参考项目 67 号方案用反代绕开 `.ms.show`；是否增加 `COOKIE_SECURE=true` 之类的应用开关，另起小方案评估，不在本期默认实现。

### 3.7 SDK 材料与播放链路

- 魔搭容器需要出网访问官方设备注册与 APK 下载地址；失败时现有代码会自动降级为公开片源，不会 5xx。
- 推荐上线前按 [guides/02 §5.1](../guides/02-Docker部署与compose管理.md) 预置两个 hash 固定的材料到 `/mnt/workspace/python-decoder/`：
  - `libmetasec_ml.so`，SHA256 `c6831ab265a0cb76dacfa3b7041e9ea0f706490106a74e12f39058671cc14fe3`
  - `sdk-app-config.encoded`，SHA256 `584a01183f1e6783326bff49d4f1319f33fcce678afb93ca0dc8b60a56b65855`
- 材料不入库、不写入镜像层、不进日志。脚本支持设置 `HONGGUO_SDK_ASSETS_DIR` 仅对本机材料做 SHA256 预检，不随代码推送；材料需通过创空间文件管理放入持久目录。未设置或缺失时明确提示「播放将依赖公开/V5 兜底」。
- 验收时以 `/api/config` 的 `signedPlayback` / `pythonDecoder` 与真实第 1、6 集播放结果为准，不以构建日志推断。
- **线上排障记录（2026-12-16，`Shadaileng/hongguo-web`）**：`/api/health`、`/api/config`、`/api/catalog`、`/api/series/plan` 均正常，但 `/api/detail/:seriesId` 稳定返回 502，表现为从历史进详情「获取分集失败」、自动连播反复弹「当前分集信息不可用」。原因是数据中心 IP 访问官网 `/player/:id` 与 `/detail?series_id=` 时命中 `byted_acrawler` 风控页（HTTP 200、空 body、无 `_ROUTER_DATA`），两候选均解析失败后 BFF 将 `upstream` 映射为 502。已按 [23 号方案](./23-上游全链路故障播放降级方案.md) 3.7 增加签名 App 分集列表兜底，并在前端连播刷新失败时复用会话缓存；代码需重新发布到创空间后生效。

### 3.8 回滚

- 保留每次推送的 commit；回滚时在本地 revert 后重新运行发布脚本（仍为正向 push），不 force push。
- 配置回滚只改 Secrets 对应 key 后重启创空间；数据文件不要随代码回滚删除。
- 若魔搭部署整体不可用，本地/自有服务器继续用 `docker compose up -d --build`（8787），二者不共享状态。

## 4. 产出文件

| 文件 | 变更 |
|------|------|
| `modelscope/ms_deploy.json` | 新增：`docker` / `7860` / `platform/2v-cpu-16g-mem` |
| `modelscope/Dockerfile` | 新增：基于根 Dockerfile，改端口、数据路径与国内源 |
| `scripts/deploy-modelscope.mjs` | 新增：预检/创建、Secrets、临时打包、git push、可选健康检查与脱敏日志 |
| `.env.modelscope.example` | 新增：部署参数模板；真实 `.env.modelscope` 保持忽略 |
| `.gitignore` | 为 `.env.modelscope.example` 增加例外 |
| `package.json` | 新增 `deploy:modelscope` 脚本 |
| `.github/workflows/deploy-server-modelscope.yml` | 新增：`main` 路径触发 + 手动触发 |
| `docs/guides/02-Docker部署与compose管理.md` | 实施后追加 ModelScope 章节（端口、Secrets、持久化、排障） |
| `docs/README.md` / `docs/.vitepress/config.mts` | 本方案新增时同步索引与侧边栏 |

## 5. 实施步骤

- [x] 1. 新增 `modelscope/ms_deploy.json` 与 `modelscope/Dockerfile`，完成配置自检（7860 / `/mnt/workspace` / 国内源 / 非 root）；Docker 实跑待环境具备。
- [x] 2. 新增 `scripts/deploy-modelscope.mjs`、`.env.modelscope.example` 与 `.gitignore` 例外；`--dry-run` 离线自检通过，日志无密钥/URL 泄露。
- [x] 3. 新增 GitHub Actions 工作流与 `pnpm deploy:modelscope` 命令；仓库 Secrets 名称已在 CI 中预留，实际值待配置。
- [ ] 4. 首次部署：创建公开创空间，注册首个管理员后立即收紧 `ALLOW_REGISTRATION`。
- [ ] 5. （推荐）预置 SDK 材料到 `/mnt/workspace/python-decoder/` 并通过 hash 校验；未预置时确认降级提示可接受。
- [ ] 6. 按验收标准实测健康、页面、搜索/详情/播放、登录/CSRF、持久化重启与日志脱敏。
- [x] 7. 更新 `docs/guides/02`、`docs/README.md` 与移植跟踪表；真实部署地址与免费配额观察待线上执行后记录。

## 6. 验收标准

- [x] `ms_deploy.json` 可解析，`sdk_type=docker`、`port=7860`、资源档位为 `platform/2v-cpu-16g-mem`。
- [ ] `curl https://{owner}-{studio}.ms.show/api/health` 返回 200；`/api/config` 中 `signedPlayback`、`pythonDecoder` 与预期一致。
- [ ] 浏览器打开 `.ms.show` 根路径可加载 Web，搜索 → 详情 → 选集 → 1080p 播放链路可用，媒体地址仍为 `/api/media/:token`。
- [ ] 注册/登录后 `Set-Cookie` 带 `HttpOnly; Secure; SameSite=Lax`；私有写接口携带 `x-csrf-token` 返回 200，私有接口响应为 `no-store`。
- [ ] 创建收藏后重启创空间，`user.sqlite`、`schema_migrations` 与收藏仍存在；`cache.sqlite` 未损坏。
- [x] 发布脚本 `--dry-run` 离线自检通过且不输出 `AUTH_SECRET`、Cookie、`MODEL_SCOPE_TOKEN` 或完整媒体 URL；线上重复推送不 force push 待验证。
- [x] 静态核对本地 Compose 仍为 8787，未被魔搭专用配置影响。
- [x] `pnpm run docs:build` 通过，README 与侧边栏可访问本方案。

## 7. 风险与后备

| 风险 | 表现 | 处理 |
|------|------|------|
| 端口固定 | 非 7860 端口无法被 `.ms.show` 映射 | `modelscope/Dockerfile` 与 `ms_deploy.json` 同时固定 7860；不要复用 8787 |
| Docker 类型不读 `environment_variables` | 配置写进 `ms_deploy.json` 后仍为空 | 非敏感值固化在 Dockerfile `ENV`，敏感值走 Secrets API |
| 私有空间网关拦截 | 页面返回 `10011402001` | 默认公开；确需私密时改用自有域名反代并重新验证 |
| 网关改写/吞掉自定义头 | `x-csrf-token` 校验 403，或 Cookie 无 `Secure` | 先 curl 验证；必要时按参考项目 67 号方案加反代层 |
| `/mnt/workspace` 丢失 | 转移/重命名创空间后用户数据清空 | 迁移前导出备份；上线后定期备份并做恢复演练 |
| 免费 CPU 配额与休眠 | 首次访问排队、长时间空闲后冷启动 | 仅用于演示/低流量；正式流量仍用自有服务器 Compose |
| SDK 材料下载失败 | 第 6 集起播失败，日志出现 `PYTHON_DECODER_*` | 预置 hash 材料；否则维持公开/V5 降级并明确提示 |
| 官网对数据中心 IP 返回风控页 | `/api/detail/:seriesId` 502，历史进详情失败、连播提示「当前分集信息不可用」 | 已由签名 App 分集列表兜底（[23 号方案](./23-上游全链路故障播放降级方案.md) 3.7）；部署后确认 `/api/detail` 返回 `source: 'app'` 且 `episodes` 非空 |
| 日志泄露 | git 错误或脚本输出含 token/密钥 | remote URL 与 Secrets value 全程脱敏，只输出 key 名与错误码 |
| SQLite 并发锁 | 多用户写入时偶发 `SQLITE_BUSY` | 保持单实例、低并发；高并发布局 PostgreSQL 需另立方案 |

## 8. 参考依据

- `docs/reference/TennisDiary/server/modelscope/ms_deploy.json`：Docker 创空间端口与资源档位。
- `docs/reference/TennisDiary/server/modelscope/Dockerfile`：国内源加速、`/mnt/workspace`、7860 健康检查。
- `docs/reference/TennisDiary/server/modelscope/README.md`：`.ms.show` 访问、Secrets API、可见性与持久化边界。
- `docs/reference/TennisDiary/server/scripts/deploy-modelscope.sh`：临时目录打包、API 创建/设置密钥、git 基底与可选健康轮询。
- `docs/reference/TennisDiary/docs/plans/65-Server部署方案-ModelScope-创空间.md`、`docs/reference/TennisDiary/docs/plans/67-Cloudflare-Workers-代理-ModelScope-方案.md`：选型结论与网关后备方案。
