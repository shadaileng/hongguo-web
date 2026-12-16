# Changelog

All notable changes to this project are documented in this file. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.34.0] - 2026-12-16

### Added

- 社区模块新增签名 announce：每实例以 Ed25519 签名 `community.announce.v1`（swarm、实例 ID、对外地址、公钥、版本、能力、TTL 与 nonce），提供 `/api/community/tracker/announce` 接收与 `/api/community/tracker/peers` scrape 接口，通过校验的 announce 进入实例列表。
- 新增动态 trackerlist：`COMMUNITY_TRACKERS` / `COMMUNITY_TRACKERS_URL` 配置与管理员后台字段，gossip 阶段从 HTTPS trackerlist 拉取实例并复用上次缓存；`CommunityNetworkPort` 注入点便于隔离测试。
- 新增社区 announce 集成测试，覆盖签名校验、tracker scrape 与动态 trackerlist 扩展；server 测试 14/14 通过。

## [0.33.1] - 2026-12-16

### Fixed

- 修复魔搭创空间 Dockerfile 漏设 `COMMUNITY_DB`，导致启动时社区库路径回退到不可写的 `/app/data` 并抛 `EACCES`：社区库现在落到 `/mnt/workspace/community.sqlite`，与部署文档一致。

## [0.33.0] - 2026-12-16

### Added

- BFF 启动时不依赖 `dotenv` 加载 `.env`：从当前目录向上逐级查找至工作区根，显式环境变量始终优先，配置文件仅填充缺失键；本地 `.env` 中的 `AUTH_SECRET` 现在可直接启用 TOTP，全仓测试增至 209/209。

## [0.32.1] - 2026-12-16

### Added

- 社区配置改为「环境变量首次默认值 + `community.sqlite` 持久化 + 管理员后台热更新」模式；修改开关、种子、对外地址与定时任务间隔后立即生效，无需重启。

### Fixed

- 修复数据中心 IP 命中官网风控页导致 `/api/detail/:seriesId` 返回 502、历史进详情「获取分集失败」的问题：官网两候选均失败后改用签名 App 分集列表构造详情。
- 修复自动连播因详情刷新失败反复弹出「当前分集信息不可用」的问题：刷新失败时复用会话内已缓存的分集列表。全仓测试增至 206/206。

## [0.32.0] - 2026-12-16

### Added

- 新增与用户模块解耦的社区模块：多种子 HTTPS Gossip 实例发现、NodeInfo 风格元数据、`community.sqlite` 独立存储、Ed25519 签名记录、用户授权的收藏/历史发布、撤销与防重放。
- 新增社区页 `/community` 与账号页共享开关：用户可独立决定是否共享收藏/历史、设置社区昵称并撤销授权；`SCHEMA_VERSION` 升至 1.7.0。
- 新增服务端社区模块集成测试与社区页 Schema 测试，全仓测试增至 203/203。

## [0.31.3] - 2026-12-14

### Fixed

- 修复历史记录合并时 `addedAt` 取最小值，导致另一端的重看记录被旧副本拉回「更早」分组、看起来少一条的问题；历史现在取最近观看时间，收藏仍保留最早加入时间。
- 双端集成测试补充重看时间收敛场景，全仓测试增至 201/201。

## [0.31.2] - 2026-12-14

### Added

- 新增真正的双浏览器同步集成测试：两个独立 deviceId、独立 localStorage 与共享内存后端，交替验证新增双向传播、删除墓碑同步和 hash 游标收敛。
- 全仓测试增至 200/200。

## [0.31.1] - 2026-12-14

### Fixed

- 修复新客户端在本地云端 hash 为空时永远发送 `version=0` 且收到 `unchanged` 的问题：`version` / `since` 回退路径现在也携带 `localHash`，服务端在本地分叉时返回全量。
- `unchanged` 响应即使不更新数据，也会写回 `hash` / `serverSeq` / `version` 游标，避免下次仍走回退路径。
- 全仓测试增至 199/199。

## [0.31.0] - 2026-12-14

### Added

- 收藏/历史同步新增本地快照 hash：前端用纯 TS MD5 计算 `libraryLocalHash()`，与服务端 `librarySnapshotHash()` 对齐；`GET /api/me/library` 支持 `localHash` 参数。
- 只有云端 hash 与本地 hash 都一致时才返回 `unchanged`；任一分叉（如服务端内存库重置、某端写入未落盘、本地独有记录）都会返回全量快照并补传本地独有条目。
- 服务端 hash 排除墓碑行与 payload 写入元数据；移除 `force` 全量特判。
- 全仓测试增至 198/198（core 63 + schema 16 + signing 69 + web 41 + server 9）。

## [0.30.1] - 2026-12-14

### Fixed

- 修复启动 / 登录 / 手动同步仍走 hash 比对导致一端本地独有记录无法收敛：force 同步现在忽略 `hash` / `version` / `serverSeq`，直接拉取全量快照并补传本地独有条目。
- `unchanged` 但仍有未上传 `pendingChanges` 时，不再信任该结果，会重新拉全量。
- 全仓测试增至 195/195。

## [0.30.0] - 2026-12-14

### Added

- 收藏与历史同步升级为四层模型：`contentHash`（MD5 内容摘要）判断状态是否一致，`deviceSeq` 负责本地事件幂等，`serverSeq` 负责服务端事件顺序，`revision` 负责单条记录并发控制。
- 新增迁移 `005_library_sync_seq`；`GET /api/me/library` 支持 `hash` + `serverSeq` 参数，`POST` 返回 `deviceSeq`、`serverSeq` 与当前 hash，保留 `version` / `since` 回退。
- 前端新增 `libraryHash` 与 `lastServerSeq`，写入响应不推进状态游标，只有拉取合并后才推进。
- 全仓测试增至 194/194（core 63 + schema 16 + signing 69 + web 38 + server 8）。

## [0.29.2] - 2026-12-14

### Fixed

- 增加本地版本纪元 `hongguo.library.version-epoch`：旧实现已写入错误 `libraryVersion` 的浏览器在首次加载时重置版本为 0，强制一次全量拉取，避免修复后仍一直收到 `unchanged`。
- 全仓测试增至 188/188。

## [0.29.1] - 2026-12-14

### Fixed

- 修正全局版本号的推进语义：客户端写入响应不再推进本地 `libraryVersion`，版本只由成功拉取并合并后的快照推进。避免两个浏览器同时基于版本 0 写入后，各自把本地版本跳到服务端最新，导致后续拉取返回 `unchanged` 并永久跳过对方变更。
- 补双端同时写入的回归测试；全仓测试增至 187/187。

## [0.29.0] - 2026-12-14

### Added

- 收藏与历史同步新增用户级全局库版本号：新增迁移 `004_library_versions`、`user_library_state` 状态表和单条记录 `revision`。
- `GET /api/me/library` 支持 `version` 参数；版本一致时返回 `unchanged: true` 与空数据，客户端跳过合并、持久化和页面重载；版本不同时返回最新全量快照和新版本。
- `POST /api/me/library` 在单事务中递增全局版本并返回新版本，重复事件不递增；不带 `version` 的旧请求继续按 `since` 时间戳工作。
- 全仓测试增至 186/186（core 63 + schema 16 + signing 69 + web 34 + server 4）。

## [0.28.3] - 2026-12-14

### Fixed

- 云同步完成后发出 `hongguo:library-synced` 事件，资料库页面主动重新取数。结合实时 getter，进一步覆盖旧页面快照或 Vite HMR 状态滞留导致新增/删除记录不显示的问题。
- 补充事件通知回归测试。

## [0.28.2] - 2026-12-14

### Fixed

- 修复后台同步完成后「我的」页不自动刷新：`library.read` 原先返回静态数组快照，登录自举在页面取数之后才完成云端拉取，导致另一浏览器刷新时仍显示旧记录。现在返回实时 getter，Pinia store 更新后页面直接显示新增/删除记录，无需再次切换 tab。
- 新增数据源响应式回归测试；全仓测试增至 184/184。

## [0.28.1] - 2026-12-14

### Fixed

- 修复多端删除复活：服务端全量拉取（`since=0`）原先过滤了 `deleted_at` 墓碑，另一浏览器刷新时看不到删除，强制同步又把本地旧记录补传回云端。现在全量拉取返回墓碑，客户端可直接应用删除，不再复活已删记录。
- 补服务端与前端回归测试：全量拉取包含墓碑；收到墓碑后本地旧记录被删除且不会补传。全仓测试增至 183/183。

## [0.28.0] - 2026-12-13

### Added

- 收藏与历史同步改为多端并集：按 `kind + seriesId` 合并本地与云端条目，同条记录字段级合并（观看集数取最大、加入时间取最早、非空信息保留），不再整体覆盖本地；状态保留全集，仅展示层限制收藏 100 / 历史 30 条。
- 每端生成并持久化唯一 `deviceId` 与单调递增事件序号；`POST/GET /api/me/library` 支持带序号事件的幂等写入与增量拉取。
- 新增迁移 `003_library_events_and_versions`：`user_library_events` 记录每次写入，`library_item_versions` 保留多端版本；同一剧集短窗口内出现不同版本时，「我的」页显示「其他设备也有修改」提示。

### Changed

- 服务端写入时间改用服务端时间，不再按 100/30 物理删除旧记录；待同步队列超过 400 条只告警不再丢弃。
- 登录 / 注册 / 手动同步流程改为先推后拉、并集合并、补传本地独有条目；同步失败不再误判登出。

## [0.27.0] - 2026-12-13

### Added

- 详情页播放按钮改为续播感知：首次进入显示「播放第一集」，播放过后按观看历史的 `lastEpisodeIndex` 显示「继续播放第 N 集」并从对应集起播；新增 `detail.resume` 数据源与 `resumeEpisode()`，历史集数越界、无效或剧集列表为空时回退第一集。
- 新增 `detail-resume.test.ts` 覆盖无历史、有效历史、越界集数、无效值与空列表；schema 测试同步校验续播数据源与按钮绑定。全仓测试增至 176/176（core 63 + schema 16 + signing 69 + server 4 + web 24）。

## [0.26.1] - 2026-12-13

### Fixed

- 修复详情页封面加载完成前降级封面被推到卡片下方：图片与占位层不再各自占据一个 2:3 高度，改为占位层常驻撑起容器、图片绝对定位淡入覆盖，卡片高度全程恒定。

## [0.26.0] - 2026-12-11

### Added

- 历史记录卡片封面左上角新增「看到第 N 集」角标：播放写历史时记录当前 vid 对应的 1-based 集数，随本地存储与云端同步持久化，多端与后台历史列表均可显示。

## [0.25.4] - 2026-12-11

### Fixed

- 修复添加收藏/历史后后台不同步：服务端剧集 ID 校验放行外部源复合 ID（如 `dramabox:123`）；前端把变更先入持久化队列再上行，登录未完成或请求失败时不再静默丢弃，下次同步自动重试。
- 修复同步请求失败导致已登录用户被误判为游客；强制同步时补传本地独有条目，并在先推后拉顺序下避免已删除条目被云端复活。
- 全仓测试增至 169/169（core 63 + schema 16 + signing 69 + server 4 + web 17）。

## [0.25.3] - 2026-12-11

### Fixed

- 修复首次创建魔搭创空间后 `git push` 被 `fetch first` 拒绝：脚本改为先创建/复用创空间，再拉取远端 `master` 作为基底；新建空间后重试 `git fetch`，推送遇到非快进时自动 `fetch + rebase` 后正向重推一次（不 force push）。
- 日志补充脱敏后的 git stderr，便于定位推送/变基失败阶段。

## [0.25.2] - 2026-12-11

### Fixed

- 修复 Docker 部署下点击「相关视频」提示「联网查找未完成：响应不是合法 JSON」：官网搜索失败时降级签名 App 搜索，非 2xx HTML 响应按 HTTP 状态码分类并保留重试，官方季列表可用时不再误报错误 Toast。
- 全仓测试增至 166/166（core 63 + schema 16 + signing 69 + server 4 + web 14）。

## [0.25.1] - 2026-12-11

### Fixed

- 修复 `pnpm run docs:build` 被 gitignored 的 `docs/reference/` 参考代码副本阻断：VitePress 配置新增 `srcExclude: ['reference/**/*.md']`，只编译项目自身文档。

## [0.25.0] - 2026-12-11

### Added

- 新增 ModelScope 创空间部署产物：`modelscope/Dockerfile`（7860 端口、`/mnt/workspace` 持久化、国内源加速）、`modelscope/ms_deploy.json`、`scripts/deploy-modelscope.mjs`、`.env.modelscope.example` 与 GitHub Actions 工作流。
- `deploy-modelscope.mjs` 支持 `--dry-run` 离线自检、创空间预检/创建、Secrets API 写入、临时目录打包、基于远端 `master` 的正向 push、可选健康轮询；全程对 token、密钥与 URL 脱敏。
- 新增 `pnpm run deploy:modelscope` 命令；`docs/guides/02` 增补魔搭部署章节，24 号方案进入 🚧 进行中（代码就绪，线上验证待执行）。

## [0.24.1] - 2026-12-08

### Added

- 新增 `pnpm run check:degradation` 后端故障注入检测：内存 stub 掉 SDK / V5 / 公开三条链路，验证全挂时 stale 兜底与无缓存仍抛错，3/3 通过。
- `createSignedPlaybackBridge` 新增可选 `playOptionsFetcher` 注入点，仅供故障注入测试使用，生产默认行为不变。
- 新增 `docs/plans/23-上游全链路故障播放降级方案.md`。

### Changed

- 全仓测试增至 165/165（core 62 + schema 16 + signing 69 + server 4 + web 14）。

### Fixed

- 修复上游全链路故障导致播放中断：同 key 刷新失败时保留仍有效的旧播放源（媒体代理 token 5 分钟内有效）并标记 stale，不再整页报错或卸载播放器。
- 修复签名集数接口失败时用公开 5 集覆盖完整集数：core 保留上次完整集数快照，前端 detail store 拒绝降级覆盖，保住 `appVid` 与连播链。
- 修复自动连播在找不到当前集时误跳第 1 集（`findIndex === -1`）的问题。
- BFF 在三链路全失败时，若旧媒体 token 仍有效则返回旧播放源（stale-if-error），否则维持原有错误语义。

## [0.24.0] - 2026-12-08

### Added

- 后台用户列表新增删除按钮：管理员可删除其他用户，级联清理会话、收藏/历史、同步游标与动态码记录。
- 删除前弹出确认提示；禁止删除当前登录账号与最后一个管理员。

## [0.23.3] - 2026-12-08

### Added

- 登录与注册表单支持回车提交；TOTP 登录和绑定确认也可直接用 Enter 完成。

### Changed

- 登录/注册表单增加卡片留白与字段间距，按钮独立成行，缓解布局过紧的问题。

## [0.23.2] - 2026-12-08

### Added

- 登录与注册过程接入全局顶部加载条和页面内「正在登录…」/「正在注册…」提示，提交按钮在请求中禁用，避免重复提交。
- TOTP 绑定/解绑、登出与手动同步同样显示加载状态。

### Changed

- 全仓测试增至 156/156（web 7→8）。

## [0.23.1] - 2026-12-08

### Fixed

- 修复注册/密码登录/TOTP 登录响应缺少 `totp` 状态字段，导致前端读取 `data.totp.available` 时报 `Cannot read properties of undefined` 并弹出异常 Toast。
- 前端认证 store 对 `totp` 字段增加防御性兼容，旧版响应不会中断登录流程。

## [0.23.0] - 2026-12-08

### Added

- 新增独立注册页 `/register`：用户名、密码与确认密码，注册成功自动登录并同步云端收藏/历史；首个注册用户自动成为管理员。
- 登录页与顶栏新增注册入口；表单支持确认密码字段。

### Changed

- `SCHEMA_VERSION` 升至 `1.6.0`，内置页面由 11 份增至 12 份；新增 `register` Schema 动作。

## [0.22.1] - 2026-12-08

### Changed

- 用户库迁移调度切换为 `umzug`：`migrations.ts` 保留 `schema_migrations` 自定义存储与事务包装，迁移失败仍映射为带 `migrationId` 的 `MigrationError`。
- `createApp()` / `createUserModule()` / `createUserStore()` 改为异步初始化，服务入口与测试已同步等待。

## [0.22.0] - 2026-12-07

### Added

- 用户库新增 Schema 迁移管理：`schema_migrations` 记录版本，001/002 有序事务迁移，启动时自动执行，重复启动幂等。
- 新增 `GET /api/admin/migrations` 与 `POST /api/admin/migrations/run`；管理员后台显示当前/已应用/待执行迁移，可手动执行。
- 迁移失败时回滚单条迁移并返回带 `migrationId` 的受控错误。

### Changed

- 全仓测试增至 155/155（core 60 + schema 15 + signing 69 + server 4 + web 7）。

## [0.21.0] - 2026-12-07

### Added

- 新增用户模块：账号密码与 TOTP 动态码二选一登录（TOTP 不需要 Google 端授权，也不作为二次验证），支持注册、登出、TOTP 绑定/解绑。
- 新增服务端收藏与历史同步：登录后以服务端数据为准覆盖本地，支持墓碑删除与首次迁移；未登录仍保持原有 localStorage 行为。
- 新增管理员后台：首个注册用户自动成为管理员，可查看所有用户并管理任意用户的收藏与历史。
- 新增 `/api/auth/*`、`/api/me/library`、`/api/admin/*` 接口与 `/login`、`/account`、`/admin` 三个 Schema 页面；BFF 私有接口 `no-store` 且跳过 ETag。
- 新增 `USER_DB` / `AUTH_SECRET` / `AUTH_ENABLED` / `ALLOW_REGISTRATION` 配置，Docker 卷中持久化 `/data/user.sqlite`。

### Changed

- `SCHEMA_VERSION` 升至 `1.5.0`，内置页面由 8 份增至 11 份；更新 `AGENTS.md` 账号边界与相关文档。
- 全仓测试增至 153/153（core 60 + schema 15 + signing 69 + server 2 + web 7）。

## [0.20.3] - 2026-12-07

### Changed

- 优化「我的」页收藏 tab 布局：「检查更新」按钮收进「我的收藏」标题行右侧；「追剧更新」改为收藏区内的紧凑提示，仅在有新集或新季时出现，不再显示空白区块。

## [0.20.2] - 2026-12-07

### Changed

- 「检查更新」按钮与「追剧更新」区块移入「我的」页的收藏 tab，不再在历史 tab 显示。

## [0.20.1] - 2026-12-07

### Fixed

- 修复「我的」页点击「历史」tab 后 URL 变为 `?tab=history` 但内容仍显示收藏：`library.read` 数据源此前未接收 `tab` 参数，`activeTab` 始终回退到收藏；现已绑定 `$route.query.tab` 并补 schema 断言。

## [0.20.0] - 2026-12-07

### Added

- 「我的」页新增收藏/历史双 tab，两个 tab 均用 `HistoryTimeline` 按「今天 / 昨天 / 更早」分组；收藏与历史可分别单条移除。

### Changed

- 删除独立历史页 Schema 与路由；`/history` 重定向到 `/library?tab=history`，顶部导航「历史」改为「我的」。
- `SCHEMA_VERSION` 升至 1.4.0，内置页面 Schema 由 9 份调整为 8 份；Schema 单测增至 14，全仓 149/149。

## [0.19.2] - 2026-12-05

### Fixed

- 媒体 Host 白名单新增 `*.bdcgslb.com`：实测签名播放的 302 会跳到百度 CDN/GLSB 边缘节点，此前被 `REDIRECT_BLOCKED` 拦截。单测改用真实跳转形态覆盖该域名。

## [0.19.1] - 2026-12-05

### Fixed

- 修复媒体代理把 CDN `302` 重定向误判为 502：`redirect: 'manual'` 保留，但最多跟随 3 跳，且每一跳都重新校验 HTTPS + Host 白名单；越界重定向返回 `REDIRECT_BLOCKED`，日志只记录目标主机名。
- signing 新增 2 例重定向单测（白名单内跟随、白名单外拦截），全仓测试 146 → 148。

## [0.19.0] - 2026-12-05

### Added

- 播放页片源加载失败时弹出 Toast：`<video>` 网络/源错误（包括媒体代理 502 在浏览器侧的表现）提示「片源加载失败，请点击『刷新片源』重试」；同一片源只提示一次，避免重复打扰。

## [0.18.4] - 2026-12-05

### Fixed

- 媒体代理 502 现在会输出安全的结构化日志 `media:error status=... code=... token=<hash> ms=...`，只记录受控错误码与 token 哈希，不打印签名 URL、完整 token 或原始异常文本。
- 下载/解密异常统一映射为受控错误码（`HTTP_<status>` / `MEDIA_FETCH_FAILED` / `MEDIA_TOO_LARGE` / `INVALID_CONTENT_KEY` / `DECRYPT_FAILED` / `BLOCKED`），浏览器响应体不再泄露原始上游错误。
- signing 新增 2 例失败路径单测，全仓测试 144 → 146。

## [0.18.3] - 2026-12-05

### Changed

- 全局加载指示更明显：顶部进度条加粗并增强光晕，右下角胶囊改为高对比实心样式；后台刷新显示「正在更新…」，最少展示 700ms。
- 页面后台刷新（包括全部命中前端缓存、零网络请求的场景）现在也会点亮全局指示器，不再因为 80ms 延迟或请求过快而看不见。
- Web 新增 2 例加载计数单测，全仓测试 142 → 144。

## [0.18.2] - 2026-12-05

### Fixed

- 修复页面间跳转长期显示旧数据：移除页面级 5 分钟 TTL 门控，KeepAlive 页面每次激活都校验数据源新鲜度；目录/搜索/详情/播放 store 统一按 30 秒 TTL 复用或后台刷新，保留旧内容并显示顶部进度条。
- 手动「刷新 / 重试」现在把 `forceRefresh` 贯通到 data source → store → API `?refresh=1`，穿透前端与服务端 TTL 缓存；修正 `detail.invalidate(seriesId)` 与缓存键 `${source}:${seriesId}` 不匹配导致的失效失败。
- Web 新增 4 例缓存新鲜度单测，全仓测试 138 → 142。

## [0.18.1] - 2026-12-05

### Fixed

- 签名分集列表补全改为最多三轮设备轮换重试（业务拒绝/空响应，250ms 退避）；三轮全失败时在详情页显示「官方全集列表暂不可用」提示，公开可见集数仍可播放。

## [0.18.0] - 2026-12-05

### Added

- 详情页「相关视频」接入官方「系列剧」数据：`getPlan` 提供权威季列表，`book_pack_fields` 按 ID 补标题/封面/集数/状态；官方三季全部归入「续集 / 前作」，同系列留给同小说不同短剧，失败降级搜索候选。
- 预约季徽章：`seriesStatusBadge()` 与 `DramaCard.badge`，官方列表 `episode_cnt=0` 的季显示「预约」。
- BFF 新增 `POST /api/series/related` 与 `GET /api/series/plan/:seriesId`；core/client 新增 `fetchSeriesFields()` / `listSeriesPlan()`。

### Fixed

- 分集列表签名请求遇到业务拒绝时轮换匿名设备并重试一次，修复进程身份被拒导致所有剧回退公开 5 集。
- Web `getApi()` 包装层漏绑 `fetchSeriesFields` / `listSeriesPlan`，官方数据此前未真正到达前端。
- 同系列分组兼容省略副标题的季标题（如「减肥系男神第四季」），不再漏掉短标题续集。

## [0.17.0] - 2026-12-04

### Added

- 详情页「相关视频」按「续集 / 前作 → 同系列」两组展示：core 新增 `groupRelatedSeries()`，`detail.sequels` 输出 `related`/`sameSeries`，schema 按钮与结果区改为「相关视频」，两组可同时渲染且各最多 12 条。

## [0.16.0] - 2026-12-03

### Added

- 播放页免缓存与详情页数据接力：播放页绕开 KeepAlive，始终使用新实例；详情→播放通过单次消费的 `play-handoff` store 预填标题/封面/简介/选集，避免白屏与上次播放信息残留。
- 播放源整链失败重试：core 新增 `isRetryableError()`；BFF 在 SDK → V5 → 公开全部失败且错误可恢复时再试一轮（2 轮 / 250ms 退避 / 第二轮 8s 预算），失败不缓存、错误 kind 不变，新增 `PLAY_RETRY_ENABLED` 开关与 `play:retry` 日志。
- 播放页倍速改为原生下拉框：复用已有 `select` 节点，`SelectField` 新增 `variant: 'inline'` 让 label 与控件同行并放宽 `value` 为 `string | number`，5 档与持久化语义不变。

### Fixed

- 内联 SVG favicon，消除 `/favicon.ico` 404。

## [0.15.0] - 2026-12-02

### Added

- SDK 材料稳定自动下载：新增 `services/python-decoder/sdk_assets_online.py`，从官网 zlink 落地页动态解析当前 APK 地址，从标准 zip 条目提取 `libmetasec_ml.so` 与 `sdk-app-config.encoded`，经长度 + SHA256 校验后缓存；解决固定 APK 地址失效导致的新环境无法解码问题。实测空缓存自动下载 4.5 秒、解码返回 5 档清晰度。
- 播放链路日志增强：请求级 `rid` 关联同次播放，`play:start` / `decode-vid` / `bridge-*` / `resolved` 输出 `vid`、`decode`、耗时与来源；SDK/签名/公开 fallback 失败日志补齐上下文，Python sidecar 退出日志带数字 vid。
- Vite 监听 `0.0.0.0` 并放行 `allowedHosts`，适配 CloudStudio 等远程容器的端口扫描与代理域名。

### Fixed

- 修复 Linux/CloudStudio/Docker 上 `account-codec-integrity-failed`：TTEncrypt hash 校验前归一化 CRLF/LF，Windows 与 POSIX 检出均可通过。
- 修复 Vite 开发服务器在远程容器内只绑 localhost 导致端口无法被扫描访问的问题。

## [0.14.0] - 2026-12-02

### Added

- 播放页「网页全屏」：新增 schema 动作 `toggle-fullscreen`（沉浸式网页全屏，非浏览器 Fullscreen API）。`useUiStore` 新增 `immersive` 状态，`App.vue` 隐藏 header/footer，`main`（PageShell）去 max-width + 居中 + 内边距铺满视口，播放器 `max-h-[72vh]` 限制释放。`playPage` 信息卡加「网页全屏」按钮；视图层用 `.app-immersive` + `main:fullscreen` 铺满；击不离页签，选集/倍速/连播操作保留。

## [0.13.0] - 2026-12-02

### Added

- BFF ETag + Cache-Control：`apps/server/src/app.ts` 自实现 `etagMiddleware`（SHA-1 强 ETag），数据路由（catalog/search/detail/new-releases/suggest/series/search/series/sequels/play）挂 `Cache-Control: public, max-age=30, stale-while-revalidate=300`；客户端原生 fetch 带 `If-None-Match`，命中 304 无 body，重进页面 30s 内不再重新取数。
- 封面图占位增强：`CoverImage.vue` 加 `decoding="async"`（浏览器异步解码不阻塞主线程）+ 加载中 1.2s shimmer 扫光 + 200ms 淡入，消除首屏封面「闪一下」。
- `maybeReload` 100ms 防抖：`use-page-data.ts` watch 触发合并到 100ms 窗口，用户快速切 source/quality 或 KeepAlive 反复激活时不再产生并行 reload 请求风暴。
- 预加载 video 时长上限：`preload.ts` 加 80% duration 或 90s 轮询上限，防止 1080p HEVC 大集（20–50MB）在弱网下内存尖峰；超限后释放隐藏元素，剩余部分交给冷启动。
- 历史页时间轴虚拟化：`HistoryTimeline.vue` 每组最多渲染 30 张卡片，「更早」组超出显示「显示更多（还有 N 条）」按钮，点一下 +30；DOM 节点数封顶，重度用户（历史 100+ 条）不再布局抖动。
- `trackRequests` 平对象化：`client.ts` 显式绑定 8 个 `HongguoApi` 方法替代 Proxy + `Reflect.get`，每次调用省 2–5µs。

## [0.12.0] - 2026-12-02

### Added

- 播放页音量记忆：`settings.volume`（0..1）持久化到 localStorage，每次 `<video>` remount 时自动恢复；用户在原生控件上调整音量会回写设置。
- 播放进度记住：新增 `playback-position` store，按 `vid` 记录 `{ time, duration, savedAt }`，上限 50 条；播放中每 5s 自动保存，暂停/卸载时也保存；重新进入同一集自动 seek 到上次离开的位置；超过 90% 或 30 天以上的条目不再恢复；自然播完自动清掉该条。

## [0.11.0] - 2026-12-02

### Added

- 播放页下一集预加载：`VideoPlayer` 在当前集 `loadedmetadata` 后自动请求下一集 PlaySource，创建隐藏 `<video>` 拉取首段字节进浏览器 HTTP 缓存；以 `settings.autoplayNext` 为门控，每个 `nextVid` 只预加载一次。BFF 媒体代理支持 Range 请求，自动连播切换基本无感。
- 新增 `detail.nextEpisode` 数据源（按 `episodes` 顺序计算下一集 vid）。
- `playPage` schema 注册 `next` 数据源，`video-player` 节点把 `$data.next.vid` 作为 `preloadNextVid` 传入。

## [0.10.3] - 2026-12-02

### Fixed

- 修复 Docker 构建：`Dockerfile` PIP_MIRROR 多行 `echo` 导致解析失败；`APT_MIRROR` 源改用 `http` + `[trusted=yes]`，避免 HTTPS 证书未安装时构建卡住；清空 `debian.sources`，统一走阿里云源。
- 修复 Web 非 localhost 部署 CORS：`settings.apiBase` 默认改为空字符串（相对路径），BFF 与前端同源部署时不再跨域。

## [0.10.2] - 2026-12-02

### Added

- 日志系统增强：`createConsoleLogger(prefix, { level, timestamp })` 支持级别过滤（`debug`/`info`/`warn`/`error`）与时间戳前缀（`iso`/`local`/`none`）；新增 `parseLogLevel`、`LOG_LEVELS`、`LogLevel` 类型导出。
- BFF 新增 `LOG_LEVEL` 环境变量（默认 `info`，大小写不敏感）；`LOG_LEVEL=debug` 显示取数/播放链路细节（`detail:fetch`、`play:start`、`play:bridge-sdk/signed/fallback` 等），ISO 时间戳前缀。
- `signed-playback.ts` 新增 `debug` 回调与 `play:bridge-*` 诊断日志；`service.ts` 新增 `play:start` / `play:cache-hit` / `play:resolved` 日志点。
- 新增 `packages/core/test/logger.test.ts` 单测（6 用例），覆盖级别过滤、时间戳格式、参数透传与静默 logger。

## [0.10.1] - 2026-12-02

### Fixed

- 修复 V5 签名片源解析：`parseSignedPlayResponse` 之前只兼容 `video_list` 为对象的形态；preload 路由（`reading.snssdk.com/.../multi_video_model/preload/v1`）返回的 `video_model` 是 JSON 字符串且内层 `video_list` 为**数组**（360p–1080p 五档 + `spade_a` 加密材料），导致解析出 0 个 option、BFF 记 `EMPTY_RESPONSE`、播放只剩公开 360p fallback。现同时兼容两种形态，1080p HEVC 经签名路由恢复可用。

## [0.10.0] - 2026-12-02

### Added

- 播放页新增倍速选择：`SegmentedControl.vue`（schema `segmented`）提供 0.75× / 1× / 1.25× / 1.5× / 2×，写入 `settings.playbackRate` 并持久化到 localStorage。
- `VideoPlayer` 新增 `rate` 属性，在 `loadedmetadata` 与倍速变更时同步 `playbackRate`，切换集数后仍然生效。
- `SCHEMA_VERSION` 升 `1.3.0`（新增 `segmented` 节点，播放页结构变化）。

## [0.9.0] - 2026-12-02

### Added

- Docker 单镜像部署：多阶段 `Dockerfile`（`node:24` 构建 + Node 24/Python 3.11 运行时），BFF 同时托管前端静态资源与 `/api/*`，Python 解码 sidecar 仍走 stdio 不监听端口。
- `docker-compose.yml`：`init: true`、`restart: unless-stopped`、`/api/health` 健康检查、日志轮转与 `hongguo-data` 命名卷（`CACHE_DB` + Python 设备材料）。
- `.dockerignore` 与 `.env.example`，并新增 `docker:build` / `docker:up` / `docker:down` / `docker:logs` 脚本。

## [0.8.0] - 2026-12-02

### Added

- 全局请求加载指示：`stores/loading.ts` 统计所有经 `getApi()` 的请求，顶部 3px 进度条 + 右下角「加载中…」胶囊，80ms 防抖、最短显示 400ms。
- KeepAlive 路由缓存（按 `route.name`，LRU 8）与 `use-page-data` 5 分钟 TTL、激活感知、并发去重；播放页失活自动暂停。

### Changed

- 自动连播开关从设置页移到播放页，标题/徽标/操作/连播统一为左右布局信息卡；`ToggleField` 新增 `inline` 变体。

## [0.7.3] - 2026-12-01

### Fixed

- 首页 tab 切换不再整页闪骨架：`use-page-data` 区分首次加载与后续静默刷新，首次才整页骨架，tab/query 变化时保留旧内容并在顶部显示细进度条，消除「点 tab 像刷新页面」的体感。

## [0.7.2] - 2026-12-01

### Added

- 首页每个分类（近期上新 / 热播总榜 / 真人短剧 / 漫剧 / AI 短剧）section 各加一个「更多」按钮，跳转到 `/catalog?category=<tab value>` 的分类列表页。
- 新增 `/catalog` 路由与 `catalogPage` schema：4 个分类走 `catalog.list`（按 `?page=` 分页，网格 + 分页条），近期上新走 `catalog.newReleases`（全量、无分页），各按 `?category=` 门控。
- `SCHEMA_VERSION` 升 1.2.0（新增页面 + 节点结构变化）；schema 测试 8（页面数断言 8→9）。

## [0.7.1] - 2026-12-01

### Changed

- 首页 tab 分类新增「近期上新」为默认 tab：tab 条改为 5 个（近期上新 / 热播总榜 / 真人短剧 / 漫剧 / AI 短剧），未设 `?tab=` 或 `?tab=new` 时默认展示近期上新，其余 4 个各自精确门控。
- TabBar 视觉强化（背景容器 + 当前 tab 高亮），避免被误认为不存在。

## [0.7.0] - 2026-12-01

### Changed

- 首页改用 tab 分类切换展示（`?tab=hot|real|comic|ai`）：顶部「热播总榜 / 真人短剧 / 漫剧 / AI 短剧」横向 Tab 条，默认展示 AI 短剧，点击切换只加载当前分类数据，近期上新区块始终保留。
- 新增 `TabBar.vue` 组件（B 站风格：当前 tab 加粗 + 下划线高亮），注册为 `tab-bar` schema 类型。
- 新增首页 tab 切换回归测试（`packages/schema/test/pages.test.ts`），schema 测试升至 7 项，全仓测试 104/104。

## [0.6.1] - 2026-12-01

### Changed

- 历史页卡片与首页 / 详情页剧集卡片视觉一致（竖版 2:3 封面、标题、标签）；播放时间标签叠加在封面右下角，单条移除 X 按钮 hover 显示。

## [0.6.0] - 2026-12-01

### Added

- 新增「历史」页（`/history`）：按「今天 / 昨天 / 更早」时间轴分组展示播放历史，点击卡片跳回剧集详情，可单条移除。
- 顶栏导航新增「历史」入口；Schema 编辑器页面列表与内置页面校验同步扩展。

## [0.5.0] - 2026-12-01

### Added

- 播放页自动连播：视频结束自动切换到下一集，设置页新增「播完一集后自动播放下一集」开关。

## [0.4.1] - 2026-12-01

### Fixed

- 详情页「相关续作」按当前剧集隔离，避免切换剧集后显示上次搜索的续作结果。

## [0.4.0] - 2026-12-01

### Added

- 播放页选集改为 30 集区间 Tab（1-30 / 31-60 …）分页，当前播放集显示动态指示条。

## [0.3.0] - 2026-12-01

### Added

- 详情页/播放页选集网格在超过 5 行时折叠中间行，默认只显示首尾各 2 行，可一键展开/收起。

## [0.2.0] - 2026-12-01

### Added

- 完整的 `@hongguo/core` 取数核心：官网目录/榜单/搜索/详情/分集解析、令牌 ID 兼容、App 分集详情与搜索联想、续作查找、近期上新。
- `@hongguo/signing` Node 签名包：设备注册与轮换、V5/Argus/Ladon 签名、Gorgon/Medusa、CENC 解密与 Range 媒体代理。
- Python 解码 sidecar：官方 SDK 摘要协议，全剧集 1080p 取源，stdio JSON 行协议且不监听端口。
- Schema 驱动的 Vue 3 Web 应用与 Express BFF：选集、播放、清晰度、收藏/历史、追剧更新检查、全局 Toast、搜索联想与近期上新区块。
- 搜索与播放容错：官网搜索失败降级 App 签名搜索；SDK 优先取源 + V5 后备 + 公开 fallback；BFF 播放结果缓存。
- 跨平台一键启动/停止脚本与进程清理（`pnpm dev` / `pnpm start` / `pnpm stop`）。
- 端到端验收脚本与完整 VitePress 文档体系（方案、指南、参考、长期跟踪、交付报告）。

## [0.1.0] - 2026-11-27

### Added

- 初始项目脚手架与基础模块划分。
