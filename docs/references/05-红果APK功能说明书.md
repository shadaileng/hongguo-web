# 红果 APK 功能说明书（静态解析）

> **本页信息**
>
> | 项目 | 内容 |
> |------|------|
> | 文档编号 | 05 |
> | 文档版本 | v1.2.3 |
> | 文档状态 | 🚧 进行中 |
> | 最后更新 | 2026-12-05 |
> | 对应功能/内容 | 对播放链路下载的 `novelread-74732.apk` 做静态解析，记录功能域、组件面、原生库、全量 HTTP 接口、SDK 材料关联与「系列剧」接口调试结论 |
>
> **变更历史**
>
> | 日期 | 版本 | 说明 |
> |------|:----:|------|
> | 2026-12-05 | v1.2.3 | §11.1 补齐 `GET /reading/bookapi/plan/v` 的真实参数：`from=series_short_play_info`，`data` 为数组；已直调成功并接入 Web |
> | 2026-12-05 | v1.2.2 | §11.1 补充：系列季列表来自 `getCommonPlan`，`book_pack_fields` 只按 ID 补字段；直调 getPlan 在本环境返回 101116 |
> | 2026-12-05 | v1.2.1 | 补充 `series_status` 在 Web 端的徽章映射：`>1` 显示「预约」，精确枚举仍待真实预约季样本 |
> | 2026-12-04 | v1.2.0 | 新增「系列剧」tab 真实接口 `book_pack_fields/select_panel_series` 的直调确认、请求体与返回字段 |
> | 2026-12-03 | v1.1.0 | 新增从 27 个 DEX 静态提取的全量 HTTP 接口清单（1197 条，GET 643 / POST 554） |
> | 2026-12-03 | v1.0.0 | 初版：基于 craft-anything-cli 的 triage、包解析、应用图、组件与类检索结果，形成 APK 功能说明书 |
>
> **关联文档**：[SDK 材料来源与预置](../guides/03-SDK材料来源与预置.md) · [功能说明书](../guides/04-功能说明书.md) · [无头抓包定位系列剧接口方案](../plans/19-无头抓包定位系列剧接口方案.md) · [核心取数链路补全方案](../plans/07-核心取数链路补全方案.md) · [原项目移植进度跟踪](./02-原项目移植进度跟踪.md) · [总体架构与模块划分](../architecture/01-总体架构与模块划分.md) · [核心包 API 参考](./01-核心包API参考.md)

## 1. 解析对象与方法

### 1.1 解析对象

本项目播放链路中由官方 zlink 落地页动态解析并下载的 APK，落地副本为 `/tmp/novelread-74732.apk`。注意：

- `/tmp/hongguotv.apk` 是 Android TV 版，项目文档已核实其仅含 ffmpeg 相关 `.so`，不含本链路需要的 SDK 材料，**不是本文解析对象**。
- APK 的 SHA256 为 `1f593cac3bb4f81067efb023c0d72b57026214ba6991a3b2d5fe23daf26d1011`。
- 解析只读 APK 文件，未安装、未启动应用、未连接设备、未触发登录或付费流程。

### 1.2 工具与证据

使用 `craft-anything-cli v0.6.1`，Deep 模式（允许读取目标内部文件）：

- `triage`：类型识别与首轮工具建议。
- `android-package-show`：清单、签名、DEX、assets、原生库。
- `android-app-graph-build`：应用图（清单 / DEX / 原生库 / 资源 / 签名）。
- `android-components-list --reachable-only`：外部可达组件。
- `android-classes-find`：按包名 / 关键字检索类。
- `core-finding-record` + `report`：记录结论并生成证据报告。

证据工程：`/tmp/novelread-74732.cany`；报告：`/tmp/novelread-74732-report.md`。两者位于临时目录，不作为仓库交付物。

### 1.3 分析边界

本文是**静态结构分析**，不是运行时行为审计：

- 只记录「存在某类/库/权限/组件」，不推断其一定被用户触发。
- 不分析登录、付费、DRM 的绕过方式；项目本身也明确不提供这些能力。
- 大量业务类被混淆，类名只能作为功能域线索，不能当作完整调用链证明。

## 2. 基础信息

| 项目 | 结果 |
|------|------|
| 包名 | `com.phoenix.read` |
| 版本名 | `7.4.7.32` |
| versionCode | `74732` |
| 文件大小 | `160,421,499` 字节 |
| SDK 范围 | `minSdk 21`，`targetSdk 35`，`compileSdk 35` |
| DEX | 27 个，约 `362,060` 个类 |
| assets | 562 个 |
| 原生库 ABI | 仅 `arm64-v8a`，123 个 `.so` |
| 签名 | v1 / v2 / v3，签名与内容摘要密码学校验通过 |
| 启动入口 | `com.dragon.read.pages.splash.SplashActivity`（activity-alias），目标 `com.dragon.read.pages.main.MainFragmentActivity` |

> 签名校验说明的是「签名数据自洽」，不代表证书可信、未被吊销或属于特定主体；craft 报告也明确列出这一限制。

## 3. 功能域总览

| 功能域 | 静态线索 | 说明 |
|--------|----------|------|
| 小说阅读 | `com.dragon.read.pages.main`、`com.dragon.read.pages.splash`、大量 `novel` 相关类（3284 个匹配） | 主界面、启动归因、阅读页相关类群；是应用主体业务 |
| 短剧 / 视频播放 | `com.xs.fm.player.sdk.FMPlayerSDK`（13 个匹配）、`player` 相关类（3310 个匹配）、`libttffmpeg.so`、`libByteVC1_dec.so`、`libkrypton*.so` | 与本项目取源链路中的播放器 SDK 直接相关 |
| 安全与设备身份 | `com.bytedance.mobsec.metasec.ml.MS/MSB/MSC/MSConfig`、`ms.bd.c.*`（178 个匹配）、`libmetasec_ml.so` | 对应设备注册、签名/摘要与材料校验链路 |
| 动态 UI | `liblynx.so`、`liblynx_markdown.so`、`liblynx_v8_bridge.so`、`liblynxsecurity.so` | Lynx 动态化运行时，承载部分页面/卡片能力 |
| 账户与第三方接入 | `com.phoenix.read.wxapi.WXEntryActivity`、`WXPayEntryActivity`、`douyinapi.DouYinEntryActivity`、`bdopen.BdAuthorizeActivity` | 微信/抖音/百度开放平台入口；仅记录存在性 |
| 支付与订单 | `pay` 相关类（9129 个匹配）、`com.android.ttcjpaysdk.*`、`WXPayEntryActivity` | 支付 SDK 与订单能力面；不涉及绕过 |
| 下载与缓存 | `download` 相关类（4458 个匹配）、`libmmkv.so`、`libgeckox_bspatch.so` | 内容下载、KV 存储与增量更新能力面 |
| 推送与通知 | `POST_NOTIFICATIONS`、多厂商 launcher badge 权限、`receiver` 33 个 | 消息推送、角标与系统事件接收 |
| 游戏中心 | `com.dragon.read.component.biz.impl.gamecenter.GameCenterActivity`、`GameCenterSplashActivity` | 独立 taskAffinity 的游戏中心快捷入口 |
| 预热与后台 | `com.phoenix.read.prewarm.PreWarmService`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK` | 预热服务与前台播放服务 |

## 4. 组件与外部暴露面

`android-components-list --reachable-only` 统计出 117 个外部可达组件：

| 类型 | 数量 |
|------|-----:|
| activity | 29 |
| activity-alias | 2 |
| provider | 10 |
| receiver | 33 |
| service | 43 |
| 合计 | 117 |

其中 94 个无需权限即可从外部触达。清单共声明 224 项权限、1113 个组件。

代表性权限（声明层面，不代表运行时必然使用）：

- 网络与存储：`INTERNET`、`READ_EXTERNAL_STORAGE`、`WRITE_EXTERNAL_STORAGE`、`MANAGE_EXTERNAL_STORAGE`
- 媒体与设备：`CAMERA`、`RECORD_AUDIO`、`ACCESS_FINE_LOCATION`、`ACCESS_COARSE_LOCATION`
- 后台与通知：`RECEIVE_BOOT_COMPLETED`、`WAKE_LOCK`、`VIBRATE`、`POST_NOTIFICATIONS`、`FOREGROUND_SERVICE`
- 安装与悬浮窗：`REQUEST_INSTALL_PACKAGES`、`SYSTEM_ALERT_WINDOW`

这些权限与「阅读 + 短剧播放 + 下载缓存 + 推送 + 第三方登录/支付」的功能面一致。

## 5. 代码结构线索

### 5.1 应用自身入口

`com.phoenix.read` 命名空间下仅命中 7 个类，主要是 SDK 桥接入口：

- `bdopen.BdAuthorizeActivity`：百度开放平台授权。
- `douyinapi.DouYinEntryActivity`：抖音开放平台入口。
- `wxapi.WXEntryActivity` / `WXPayEntryActivity`：微信登录与支付回调。
- `prewarm.PreWarmService`：预热服务。

主体业务大量位于 `com.dragon.read.*`：

- `com.dragon.read.pages.main.*`：299 个类匹配，主界面相关。
- `com.dragon.read.pages.splash.*`：195 个类匹配，包含 `AttributionManager`。
- `com.dragon.read.component.biz.impl.gamecenter.*`：255 个类匹配。

### 5.2 播放器与 SDK

- `com.xs.fm.player.sdk.FMPlayerSDK`：13 个类匹配，位于 `classes15.dex`。
- `player` 关键字共 3310 个类匹配，分布在多份 DEX。
- `sdk` 关键字共 18,943 个类匹配，说明应用聚合了大量第三方 SDK。

### 5.3 安全 SDK

- `com.bytedance.mobsec.metasec.ml.*`：18 个类匹配，集中在 `classes24.dex`，包含 `MS`、`MSB`、`MSC`、`MSConfig`。
- `ms.bd.c.*`：178 个类匹配，集中在 `classes26.dex`，为混淆后的运行时核心。
- 这与本项目 vendored 的 `phone_account/` 协议源码和 `libmetasec_ml.so` 材料链路相对应。

## 6. 原生库能力

`arm64-v8a` 共 123 个 `.so`，按功能可归纳为：

| 类别 | 代表库 | 作用线索 |
|------|--------|----------|
| 媒体解码 | `libttffmpeg.so`、`libByteVC1_dec.so`、`libbyteVC2dec.so`、`libbdmpg123.so` | 视频/音频编解码 |
| 音频效果 | `libkrypton*.so`、`libkryptonaudioeffect.so`、`libkryptonaudioogg.so` | 播放音频链路 |
| 加密与安全 | `libEncryptor.so`、`libdragon_crypt.so`、`libgecko_encrypt.so`、`libmetasec_ml.so` | 内容/参数加密、设备安全 |
| 动态化 | `liblynx.so`、`liblynx_v8_bridge.so`、`liblynx_markdown.so`、`liblynxsecurity.so` | Lynx 页面与脚本运行时 |
| 更新与补丁 | `libgeckox_bspatch.so`、`libhdiffpatch.so` | 增量更新 |
| 存储与工具 | `libmmkv.so`、`libbdzstd.so`、`libbrotlidec.so`、`libimagepipeline.so` | KV 存储、压缩、图片加载 |
| 宿主/基础 | `libhost.so`、`libdragoncore.so`、`libarch*.so` 等 | 基础运行时与宿主能力 |

其中 `libmetasec_ml.so` 的长度与哈希见下一节。

## 7. 与本项目 SDK 材料链路的关系

### 7.1 材料哈希一致

从 APK 的标准 ZIP 条目 `lib/arm64-v8a/libmetasec_ml.so` 提取后校验：

| 项目 | 值 |
|------|-----|
| 长度 | `4,501,136` 字节 |
| SHA256 | `c6831ab265a0cb76dacfa3b7041e9ea0f706490106a74e12f39058671cc14fe3` |

该哈希与 [SDK 材料来源与预置](../guides/03-SDK材料来源与预置.md) 中锁定的值**完全一致**。也就是说，虽然本 APK 版本为 `74732`，而文档记录的历史材料集来自 `74532`，两份材料在 `libmetasec_ml.so` 上保持一致。

### 7.2 配置材料位置

`sdk-app-config.encoded` 不是 APK 中的独立条目。按项目链路设计，它是 304 字节的配置块，由 `sdk_assets_online.py` 在 `classes*.dex` 中通过已知偏移与 SHA256 滑窗定位，目标哈希为 `584a01183f1e6783326bff49d4f1319f33fcce678afb93ca0dc8b60a56b65855`。

本文未重新提取并校验该配置块；其链路说明以 [SDK 材料来源与预置](../guides/03-SDK材料来源与预置.md) 为准。

### 7.3 对 Web 项目的意义

- APK 的 `com.xs.fm.player.sdk` 与 `com.bytedance.mobsec.metasec.ml` 类群，印证了本项目 vendored 协议源码的归属：短剧播放器 + 设备安全 SDK。
- 材料哈希跨版本一致，说明当前稳定下载渠道仍可满足播放取源。
- 版本升级时仍需同时核对材料长度与哈希；只改下载地址或只看版本号是不安全的。

## 8. 安全与合规观察

- 签名 v1/v2/v3 均通过密码学校验，但 craft 不验证证书信任链、吊销状态、v3 密钥轮换 lineage 或 source stamp。
- 应用声明了登录、支付、安装、悬浮窗与精确位置等权限；本文仅记录能力面，不提供任何绕过思路。
- 本项目不使用登录、付费绕过、DRM 绕过；相关功能不纳入 Web 实现范围。
- 静态分析无法证明某个权限在运行时被实际调用，也不能替代动态抓包或用户授权审计。

## 9. 已知限制

| 限制 | 说明 |
|------|------|
| 静态分析 | 不包含运行时行为、网络请求实抓与设备侧验证 |
| 混淆 | `ms.bd.c.*` 等类无语义命名，只能按命名空间归类 |
| 版本绑定 | 结论仅对应 `com.phoenix.read 7.4.7.32 / 74732` |
| 临时产物 | 证据工程与报告在 `/tmp`，环境清理后需重新生成 |
| 材料完整校验 | 本次直接校验了 `.so`，未重新逐字节提取 DEX 内的 304 字节配置块 |

## 10. 复现命令

```bash
craft-anything-cli triage /tmp/novelread-74732.apk \
  --project /tmp/novelread-74732.cany --deep

craft-anything-cli --project /tmp/novelread-74732.cany --deep \
  android-package-show --path /tmp/novelread-74732.apk --output-format json

craft-anything-cli --project /tmp/novelread-74732.cany --deep \
  android-app-graph-build --path /tmp/novelread-74732.apk --output-format json

craft-anything-cli --project /tmp/novelread-74732.cany --deep \
  android-components-list --path /tmp/novelread-74732.apk --reachable-only --limit 120

craft-anything-cli --project /tmp/novelread-74732.cany --deep \
  android-classes-find --path /tmp/novelread-74732.apk --query 'com.xs.fm.player.sdk'

craft-anything-cli report /tmp/novelread-74732.apk \
  --project /tmp/novelread-74732.cany --deep --out /tmp/novelread-74732-report.md
```

## 11. 接口清单（静态提取）

本节列出从 27 个 `classes*.dex` 字符串表中提取到的全部 HTTP 接口声明，共 **1197** 条：`GET 643` 条、`POST 554` 条。

说明：

- 提取规则：匹配 `$GET` / `$POST` 开头的接口字符串，去掉 DEX MUTF-8 长度前缀后按「方法 + 路径」去重；已排除 SQL 字符串 `DELETE FROM` 等误报。
- `:version` 是上游注解中的版本占位符，不代表字面路径。
- 带主机名的条目（如 `api.fqnovel.com/...`、`ib.snssdk.com/...`）与以 `/` 开头的相对路径都按原样保留。
- 这是**静态声明清单**，不代表这些接口都在当前版本被实际调用，也不代表无需签名/设备身份即可访问。
- 与「选集弹窗 → 系列剧」最相关的候选接口包括：`POST /novel/player/album_detail/v1/`、`GET /api/novel/origin/album/list/v1/`、`GET /api/novel/origin/album/get_video_list/v1/`、`GET /reading/bookapi/detail/related_book/v:version/`。

### 11.1 GET（643 条）

```text
GET api.fqnovel.com/luckycat/novel/1/push_switch/get
GET api.fqnovel.com/luckycat/novel/1/task/watch_history_short_video/detail
GET api.fqnovel.com/luckycat/novel/1/widget/get_ecom_info
GET api.fqnovel.com/luckycat/novel/v1/bookmall/bubble_list
GET api.fqnovel.com/luckycat/novel/v1/bookmall/sign_in_popup
GET api.fqnovel.com/luckycat/novel/v1/feature/get_user_feature
GET api.fqnovel.com/luckycat/novel/v1/icon/avatar_info
GET api.fqnovel.com/luckycat/novel/v1/material/pendant
GET api.fqnovel.com/luckycat/novel/v1/task/alarm_clock/page
GET api.fqnovel.com/luckycat/novel/v1/task/book_ecom_page
GET api.fqnovel.com/luckycat/novel/v1/task/book_ecom_treasure/detail
GET api.fqnovel.com/luckycat/novel/v1/task/ecom_book_shopping_earn_money/detail
GET api.fqnovel.com/luckycat/novel/v1/task/read/detail
GET api.fqnovel.com/luckycat/novel/v1/task/tab_bubbles
GET api.fqnovel.com/luckycat/novel/v1/user/gold_box_page
GET /api/novel/origin/album/get_video_list/v1/
GET /api/novel/origin/album/list/v1/
GET /api/novel/origin/album/search_video_list/v1/
GET /api/novel/origin/album/search_video_list_v2/v1/
GET /api/novel/origin/text/check/v1/
GET /api/novel/origin/video/account/relation/v1/
GET /api/novel/origin/video/delete/v1/
GET /api/novel/origin/video/list/v1/
GET /api/origin/activity/novel/book_can_attend_list/v0/
GET /api/origin/activity/novel/libra_propeties/v0
GET /app/book/ai/block/get/v:version/
GET /app/book/ai/category_list/v:version/
GET /app/book/ai/chat_record_list/v0/
GET /app/book/ai/consult_first_recommend_questions/v0/
GET /app/book/ai/create/get_data/v:version/
GET /app/book/ai/create/get_default_data/v0/
GET /app/book/ai/create/get/v:version/
GET /app/book/ai/diagnose/book_list/v0/
GET /app/book/ai/diagnose/get/v:version/
GET /app/book/ai/generate_naming/v0/
GET /app/book/ai/get_beginning/v0/
GET /app/book/ai/get_consult/v0/
GET /app/book/ai/get_continuation/v0/
GET /app/book/ai/get_describe/v0/
GET /app/book/ai/get_expand/v0/
GET /app/book/ai/get_rewrite/v0/
GET /app/book/ai/inset_keyword/v0/
GET /app/book/ai/qualification/v0/
GET /app/book/ai/random_keyword/v0/
GET /app/book/ai/save_category/v:version/
GET /app/book/album/delete/v1/
GET /app/book/album/get_video_list/v1/
GET /app/book/album/list/v1/
GET /app/book/album/search_video_list/v1/
GET /app/book/album/search_video_list_v2/v1/
GET /app/book/article/v0/
GET /app/book/attend_list/v0/
GET /app/book/author_check_in_overview/v0/
GET /app/book/author_check_in/v0/
GET /app/book/banned/info/v0/
GET /app/book/book_attend_activity/v0/
GET /app/book/book_attend/v0/
GET /app/book/book_detail/v0/
GET /app/book/book_list/v0/
GET /app/book/book_list/v1/
GET /app/book/category_list/v0/
GET /app/book/chapter_adjust/book_list/v0/
GET /app/book/chapter_adjust/chapter_list/v0/
GET /app/book/chapter_list/v0/
GET /app/book/check_frequency/v0/
GET /app/book/check_in_ticket_list/v0/
GET /app/book/check_publish_count/v0/
GET /app/book/check_traffic_book/v0/
GET /app/book/check_trafficed_book/v0
GET /app/book/contract/bank_info/v0/
GET /app/book/contract/bank_name/v0/
GET /app/book/contract/contract_detail/v0/
GET /app/book/contract/contract_download/v0/
GET /app/book/contract/contract_history/v0/
GET /app/book/contract/esign_call_back/v0/
GET /app/book/correction_feedback/list/v0/
GET /app/book/draft_list/v0/
GET /app/book/edit_article/v0/
GET /app/book/edit_article/v1/
GET /app/book/get_advert_msg/v0/
GET /app/book/get_book_outline/v0/
GET /app/book/get_doc_history/v0/
GET /app/book/get_doc_snapshot/v0/
GET /app/book/get_latest_article/v0/
GET /app/book/get_poster/v0/
GET /app/book/get_speak/v0/
GET /app/book/group_category_list/v0/
GET /app/book/inset/ai_generate/v0/
GET /app/book/inset/ai_generate/v1/
GET /app/book/inset/get_ai_history/v0/
GET /app/book/label_list/v0/
GET /app/book/multiple_name/book_list/v0/
GET /app/book/multiple_name/check_name/v0/
GET /app/book/multiple_name/infos/v0/
GET /app/book/new_check_in_ticket_count/v0/
GET /app/book/pre_sign_book_list/v0/
GET /app/book/recommend_info/v0/
GET /app/book/recommend_info/v1/
GET /app/book/referral_traffic/latest/v0/
GET /app/book/referral_traffic/new_book_list/v0/
GET /app/book/reputation_name/list/v0/
GET /app/book/search_chapter/v0/
GET /app/book/short_article/apply_user_info/v0/
GET /app/book/short_article/cover_template/v0
GET /app/book/short_article/delete/v0/
GET /app/book/short_article/douyin_hot_list/v0/
GET /app/book/short_article/draft_list/v0/
GET /app/book/short_article/edit/v0/
GET /app/book/short_article/get_category_list/v0/
GET /app/book/short_article/get_category_list/v1/
GET /app/book/short_article/get_category/v0/
GET /app/book/short_article/get_cover/v0/
GET /app/book/short_article/list/v0/
GET /app/book/speak/get_vote/v:version/
GET /app/book/text/check/v1/
GET /app/book/traffic_book_list/v0/
GET /app/book/upload_article_list/v0/
GET /app/book/upload_auth/v1
GET /app/book/video/delete/v1/
GET /app/book/video/list/v1/
GET /app/book/volume_list/v0/
GET /app/home/fanqie_seed/received_list/v:version/
GET /app/home/growth_task/user_list/v:version/
GET /app/node/user/info/v:version/
GET ib.snssdk.com/luckycat/novel/v1/popup/page_guide_popup
GET ib.snssdk.com/luckycat/novel/v1/relation/big_invite_popup
GET ib.snssdk.com/luckycat/novel/v1/relation/invite_info
GET ib.snssdk.com/luckycat/novel/v1/relation/invite_limit_popup
GET ib.snssdk.com/luckycat/novel/v1/relation/invite_popup
GET ib.snssdk.com/luckycat/novel/v1/task/sign_in/detail
GET i.snssdk.com/luckycat/novel/1/desktop_widget/info
GET i.snssdk.com/luckycat/novel/v1/daoliang/report
GET i.snssdk.com/luckycat/novel/v1/feature/popup_read_timing
GET i.snssdk.com/luckycat/novel/v1/popup/book_popup
GET i.snssdk.com/luckycat/novel/v1/popup/redpack
GET i.snssdk.com/luckycat/novel/v1/relation/inviter_reward
GET i.snssdk.com/luckycat/novel/v1/task/new_user_signin/detail
GET i.snssdk.com/luckycat/novel/v1/task/scene
GET i.snssdk.com/luckycat/novel/v1/task/single
GET i.snssdk.com/luckycat/novel/v1/user/gold_box_info
GET i.snssdk.com/luckycat/novel/v1/user/page_tab
GET i.snssdk.com/luckycat/novel/v1/user/status
GET i.snssdk.com/luckycat/novel/v1/wallet/take_cash_record_info
GET i.snssdk.com/luckycat/novel/v2/task/single
GET /luckycat/novel/v1/desktop_widget/benefits
GET /luckycat/novel/v1/popup/referral_user_popup
GET /luckycat/novel/v1/popup/take_cash_low_active_popup
GET /novel/articleapi/article_statistic_detail/get/v1/
GET /novel/articleapi/fans_club/join_panel/v1/
GET /novel/articleapi/relation/get_user_action/v1/
GET /novel/reading/activity_api/get_activity_subscribe_status/v1/
GET /novel/reading/activity_api/get_annual_report/v1/
GET /novel/reading/activity_api/get_script_content_user_data/v1/
GET /novel/reading/activity_api/get_script_list/v1/
GET /novel/reading/activity_api/get_script_voice_list/v1/
GET /novel/userapi/creator/activity/v1/
GET /novel/userapi/creator/book_list/v1/
GET /novel/userapi/creator/book_statistics/v1/
GET /novel/userapi/creator/user/v1/
GET /novel/userapi/medal/get/v1/
GET /novel/userapi/user_titles/v1/
GET /reading/activity/list/v:version
GET /reading/bookapi/ai_dict/guess_your_query/v:version/
GET /reading/bookapi/audio/detail/
GET /reading/bookapi/audio_settings/load/v:version/
GET /reading/bookapi/audio/toneinfo/
GET /reading/bookapi/biz_static_config/get/v:version/
GET /reading/bookapi/book_extra/v:version/
GET /reading/bookapi/bookmall/cell/change/v:version/
GET /reading/bookapi/bookmall/homepage/v:version/
GET /reading/bookapi/bookmall/icon/v:version/
GET /reading/bookapi/bookmall/tab/v
GET /reading/bookapi/bookmall/tab/v:version/
GET /reading/bookapi/bookshelf/chase_book/v:version/
GET /reading/bookapi/bookshelf/check/v:version/
GET /reading/bookapi/bookshelf/commerce/banner/v:version/
GET /reading/bookapi/bookshelf/del/info/v:version/
GET /reading/bookapi/bookshelf/info/v:version/
GET /reading/bookapi/bookshelf/list/v:version/
GET /reading/bookapi/bookshelf/local_book/list/v:version/
GET /reading/bookapi/bookshelf/push/bookinfo/v:version/
GET /reading/bookapi/bookshelf/recommend/v:version/
GET /reading/bookapi/bookshelf/snack_bar/v:version/
GET /reading/bookapi/bookshelf/tab/v:version/
GET /reading/bookapi/bookshelf/topping/get/v:version/
GET /reading/bookapi/bookshelf/video/info/v:version/
GET /reading/bookapi/bookshelf/video/list/v:version/
GET /reading/bookapi/bookstore/cell/change/v:version/
GET /reading/bookapi/bookstore/homepage/v:version/
GET /reading/bookapi/bookstore/landpage/
GET /reading/bookapi/book_update/query/v:version/
GET /reading/bookapi/category/booklist/v:version/
GET /reading/bookapi/category_daily_ranklist/v:version/
GET /reading/bookapi/category/list/v:version/
GET /reading/bookapi/category/newbooklist/v:version/
GET /reading/bookapi/category/newlist/v:version/
GET /reading/bookapi/chase_book/list/v:version/
GET /reading/bookapi/coldstart/query_coldstart_type/v:version/
GET /reading/bookapi/comic_tab/comic_detail/v:version/
GET /reading/bookapi/commerce/tag_info/v:version/
GET /reading/bookapi/common_ab_result/v:version/
GET /reading/bookapi/cue/fetch-debug/v:version/
GET /reading/bookapi/detail/rank/v:version/
GET /reading/bookapi/detail/related_book/v:version/
GET /reading/bookapi/detail/v:version/
GET /reading/bookapi/directory/all_infos/v:version/
GET /reading/bookapi/directory/all_items/v:version/
GET /reading/bookapi/e_commerce/cart_num/v:version/
GET /reading/bookapi/e_commerce/shop_mall/v:version/
GET /reading/bookapi/excerpt/history/v:version/
GET /reading/bookapi/excerpt/list/v:version/
GET /reading/bookapi/excerpt_page/v:version/
GET /reading/bookapi/feedback/video_info/v:version/
GET /reading/bookapi/game_history/list/v:version/
GET /reading/bookapi/get_coldstart_data/v:version/
GET /reading/bookapi/good_comment/book/
GET /reading/bookapi/imc/resource/get/v:version/
GET /reading/bookapi/interactive/series/ad_strategy/v:version/
GET /reading/bookapi/interactive/series/v:version/
GET /reading/bookapi/interact_novel/conf/v:version/
GET /reading/bookapi/interact_novel/list/v:version/
GET /reading/bookapi/interact_novel/multi_info/v:version/
GET /reading/bookapi/last_page/detail/
GET /reading/bookapi/local_book/check
GET /reading/bookapi/lottery/detail/v:version/
GET /reading/bookapi/mall_benefit/v:version/
GET /reading/bookapi/msg_settings/load/v:version/
GET /reading/bookapi/multi-detail/v:version/
GET /reading/bookapi/my_tab/plan/v:version/
GET /reading/bookapi/new_category/cell/v:version/
GET /reading/bookapi/new_category/check_manual_category/v:version/
GET /reading/bookapi/new_category/front/v:version/
GET /reading/bookapi/new_category/landing/v:version/
GET /reading/bookapi/new_category/video/info/v:version/
GET /reading/bookapi/origin_activity/recommend/v:version/
GET /reading/bookapi/origin_activity/search_read_listen_checkin_book/v:version/
GET /reading/bookapi/original_fans/landpage/v:version/
GET /reading/bookapi/plan/v:version/
GET /reading/bookapi/preference_info/v:version/
GET /reading/bookapi/profit/making/strategy/v:version/
GET /reading/bookapi/ranklist/random/v:version/
GET /reading/bookapi/ranklist/sequence/v:version/
GET /reading/bookapi/read_encourage/get/v:version/
GET /reading/bookapi/reader_banner_resource/v:version/
GET /reading/bookapi/reader_settings/load/v:version/
GET /reading/bookapi/read_history/list/v:version/
GET /reading/bookapi/read_progress/list/v:version/
GET /reading/bookapi/read_progress/recent/v:version/
GET /reading/bookapi/read_progress/recommend/
GET /reading/bookapi/read_stat_detail/v:version/
GET /reading/bookapi/red_dot/get/v:version/
GET /reading/bookapi/refresh_reader_1col_strategy/v:version/
GET /reading/bookapi/research/get/v:version/
GET /reading/bookapi/resource/config/
GET /reading/bookapi/search/after_read/v:version/
GET /reading/bookapi/search/baike_landing/v:version/
GET /reading/bookapi/search/cell/change/v:version/
GET /reading/bookapi/search/cue/v:version/
GET /reading/bookapi/search/fetch-debug/v:version/
GET /reading/bookapi/search/full_content/v:version/
GET /reading/bookapi/search/hot-search/v:version/
GET /reading/bookapi/search/hot-tag/v:version/
GET /reading/bookapi/search/page/v:version/
GET /reading/bookapi/search/rank_list/v:version/
GET /reading/bookapi/search/reader_content/v:version/
GET /reading/bookapi/search/schema_landing/v:version/
GET /reading/bookapi/search/search/v:version/
GET /reading/bookapi/search/suggest/v:version/
GET /reading/bookapi/search/tab/v:version/
GET /reading/bookapi/search/topic/suggest/v:version/
GET /reading/bookapi/search/user-info/v:version/
GET /reading/bookapi/share/audio/detail/v:version/
GET /reading/bookapi/share/comic/detail/v:version/
GET /reading/bookapi/share/detail/v:version/
GET /reading/bookapi/spring_plan/
GET /reading/bookapi/sstimor/cell_info/v:version/
GET /reading/bookapi/sstimor/entry_info/v:version/
GET /reading/bookapi/sstimor/entry_type/v:version/
GET /reading/bookapi/sstimor/page/v:version/
GET /reading/bookapi/sstimor/quit/v:version/
GET /reading/bookapi/sstimor/tab/v:version/
GET /reading/bookapi/sstimor/time_info/v:version/
GET /reading/bookapi/surl/recommend/v:version/
GET /reading/bookapi/surl/v:version/
GET /reading/bookapi/ug_check_ad/v:version/
GET /reading/bookapi/union_book/detail/v:version/
GET /reading/bookapi/user/publish_vip_toast/v:version/
GET /reading/bookapi/video_tab/ab_result/v:version/
GET /reading/bookapi/video_tab/continue_watch_ab/v:version/
GET /reading/bookapi/video_tab/multi_video_detail/v:version/
GET /reading/bookapi/video_tab/multi_video_model/v:version/
GET /reading/bookapi/video_tab/video_detail/v:version/
GET /reading/bookapi/video_tab/video_model/v:version/
GET /reading/bookapi/video_tab/video_recommend_book/v:version/
GET /reading/bookapi/video/user/get/v:version/
GET /reading/bookapi/widgets/book/
GET /reading/commerceapi/ad/audio/player/v1/
GET /reading/commerceapi/ad/auth_benefit/consult/v1/
GET /reading/commerceapi/ad/book/lastpage/v1/
GET /reading/commerceapi/ad/delivery_plan/v:version/
GET /reading/commerceapi/ad/feature/v1/
GET /reading/commerceapi/ad/patch_plan/v:version/
GET /reading/commerceapi/ad/remain/landing_schema/v1/
GET /reading/commerceapi/annual_ecom_summary/v1/
GET /reading/commerceapi/book/product/detail/v1/
GET /reading/commerceapi/caijing/prize_info/v1/
GET /reading/commerceapi/commerce/anchors/v1/
GET /reading/commerceapi/commerce/gold_coin_deduction/v1/
GET /reading/commerceapi/commerce/playlet_same_product/v1/
GET /reading/commerceapi/commerce/statistics_report/v1/
GET /reading/commerceapi/commerce/statistics/v1/
GET /reading/commerceapi/coupon/list/v1/
GET /reading/commerceapi/coupon/popup/v1/
GET /reading/commerceapi/coupon/prize/v1/
GET /reading/commerceapi/coupon/urge_bar/v1/
GET /reading/commerceapi/daily_lottery/entrance/v1/
GET /reading/commerceapi/entrance/info/v1/
GET /reading/commerceapi/game_center/info/v1/
GET /reading/commerceapi/game_center/popup/info/v1/
GET /reading/commerceapi/game_center/sign_in/info/v1/
GET /reading/commerceapi/game_notice_bar/v1/
GET /reading/commerceapi/game/progress_reminder/v1/
GET /reading/commerceapi/ip_draw/pending_display_result/v1/
GET /reading/commerceapi/ip_draw/user_result_page/v1/
GET /reading/commerceapi/mall/promotion/page/v1/
GET /reading/commerceapi/mall/promotion/tab/v1/
GET /reading/commerceapi/micro_game/history/v1/
GET /reading/commerceapi/mini_program/history/v1/
GET /reading/commerceapi/mix_module/v1/
GET /reading/commerceapi/my_tab/info/v1/
GET /reading/commerceapi/notice_bar_entrance/v1/
GET /reading/commerceapi/order/status/v1/
GET /reading/commerceapi/payment_success/order_guide/v1/
GET /reading/commerceapi/playlet_same_product/cart/v1/
GET /reading/commerceapi/pop/up/v1/
GET /reading/commerceapi/product/card/v1/
GET /reading/commerceapi/reading_page_entrance/v1/
GET /reading/commerceapi/refresh/live/gold_text/v1/
GET /reading/commerceapi/report/show_click/v1/
GET /reading/commerceapi/sidebar/game_entrance/v1/
GET /reading/commerceapi/sstimor/cell/change/v1/
GET /reading/commerceapi/sstimor/tab/v1/
GET /reading/commerceapi/task/ack/v1/
GET /reading/commerceapi/task/info/v1/
GET /reading/commerceapi/union_game/awarding/v1/
GET /reading/distribution/sync/list/v1/
GET /reading/media/image/get/
GET /reading/media/image/resize/
GET /reading/media/play/strategy/
GET /reading/msgapi/getinteractivation/v:version/
GET /reading/msgapi/getmessagebydirection/v:version/
GET /reading/msgapi/getnewmsggroupcount/v:version/
GET /reading/msgapi/getnotification/v:version/
GET /reading/msgapi/get_red_dot_notify/v:version/
GET /reading/msgapi/getrelatedynamiccount/v:version/
GET /reading/msgapi/getrelatedynamic/v:version/
GET /reading/msgapi/get_ugc_message/v:version/
GET /reading/msgapi/msg_group_list/v:version/
GET /reading/msgapi/multi_tab_unread_count/v:version/
GET /reading/msgapi/notifylist/v:version/
GET /reading/playlet/shortbuy_api/get_mall_playlet_feed/v1/
GET /reading/playlet/shortbuy_api/get_mall_playlet_page/v1/
GET /reading/playlet/shortbuy_api/get_mall_playlet_tab/v1/
GET /reading/playlet/shortbuy_api/mget_tag_info/v1/
GET /reading/reader/annotation/query_dictionary/v:version/
GET /reading/reader/audio/playinfo/
GET /reading/reader/audio/timepoint/
GET /reading/reader/banner/mget/
GET /reading/reader/batch_full/v:version/
GET /reading/reader/bonus/ad_reward/v:version/
GET /reading/reader/bonus/screen_close/v:version/
GET /reading/reader/bonus/v:version/
GET /reading/reader/book/getbookadvertisement/v:version/
GET /reading/reader/book/highlight/v:version/
GET /reading/reader/book/lastpage/recommend/v:version/
GET /reading/reader/bookmark/list/
GET /reading/reader/bookmark/personal_list/
GET /reading/reader/book/recommend_comic/v:version/
GET /reading/reader/book/recommend_data_plan/v:version/
GET /reading/reader/comic/conf/v:version/
GET /reading/reader/comic/item_tail/recommend/v:version/
GET /reading/reader/comic/last_page/recommend/v:version/
GET /reading/reader/dialog/addinto_bookshelf/v:version/
GET /reading/reader/font/get/
GET /reading/reader/font/get_font_types/v:version/
GET /reading/reader/full/v:version/
GET /reading/reader/item_summary/mget/v:version/
GET /reading/reader/multi_full_image/v:version/
GET /reading/reader/newfull/v:version/
GET /reading/reader/recommend/book/
GET /reading/reader/recommend/item/
GET /reading/reader/recommend/local_reader/v:version/
GET /reading/reader/recommend/lost_item/v:version/
GET /reading/reader/related_video/v:version/
GET /reading/reader/research/check/
GET /reading/reader/short_story/reader_type/
GET /reading/reader/strategy/v:version/
GET /reading/reader/toast/get/
GET /reading/reader/transfer/
GET /reading/reader/ttsinfo/v:version/
GET /reading/reader/video/timepoint/
GET /reading/tradeapi/payment/order/detail/v1/
GET /reading/tradeapi/praise/product/info/v1/,/reading/user/praise/product/info/v1/
GET /reading/tradeapi/video/purchase/product/info/v1
GET /reading/tradeapi/vip/order_status/v1/,/reading/user/vip/order_status/v1/
GET /reading/tradeapi/vip/product/batch_preload/v1/
GET /reading/tradeapi/vip/product/info/v1/,/reading/user/vip/product/info/v1/
GET /reading/tradeapi/wallet/recharge/product/v1/,/reading/user/wallet/recharge/product/v1/
GET /reading/tradeapi/withdraw/withdraw_info/v1/,/reading/user/withdraw/withdraw_info/v1/
GET /reading/ugc/ab/config/v:version/
GET /reading/ugc/action/get/v:version/
GET /reading/ugc/action/mget/v:version/
GET /reading/ugc/activity/get_award/v:version/
GET /reading/ugc/activity/get_rank/v:version/
GET /reading/ugc/activity/tasks/v:version/
GET /reading/ugc/admin/apply_qualification/query/v:version
GET /reading/ugc/admin/get_permission/v:version/
GET /reading/ugc/admin/get_target/v:version/
GET /reading/ugc/annual_report/v:version/
GET /reading/ugc/audio/item/comment/v:version/
GET /reading/ugc/audio/item/danmaku/v:version/
GET /reading/ugc/author/update/info/v:version/
GET /reading/ugc/battery/rank/v:version/
GET /reading/ugc/battery/status/v:version/
GET /reading/ugc/book/circle/auth/v:version/
GET /reading/ugc/book/circle/comment/v:version/
GET /reading/ugc/book/circle/topic/v:version/
GET /reading/ugc/book_end/entrance/v:version/
GET /reading/ugc/booklist/get/v:version/
GET /reading/ugc/book_quote/search/v:version/
GET /reading/ugc/comic/item/comment/v:version/
GET /reading/ugc/comment/emoticon/v:version/
GET /reading/ugc/dy/access_token/v:version/
GET /reading/ugc/dy/jsb_sig/v:version/
GET /reading/ugc/dy/proxy/v:version/
GET /reading/ugc/editor_config/get/v:version/
GET /reading/ugc/editor/recommend/v:version/
GET /reading/ugc/fan_rank/list/v:version/
GET /reading/ugc/fan_rank/tab/v:version/
GET /reading/ugc/fan_rank/user/v:version/
GET /reading/ugc/feed/cell_data/v:version/
GET /reading/ugc/feed/cell_view/v:version/
GET /reading/ugc/feed/tab_style/v:version/
GET /reading/ugc/follow/get_unread_count/v:version/
GET /reading/ugc/follow/get_user_relation/v:version/
GET /reading/ugc/forum/desc/v:version/
GET /reading/ugc/forum/detail/v:version/
GET /reading/ugc/forum/square/v:version/
GET /reading/ugc/forum/top_list/v:version/
GET /reading/ugc/gold_coin/bonus_status/v:version/
GET /reading/ugc/gold_coin/task/v:version/
GET /reading/ugc/idea/comment_list/v:version/
GET /reading/ugc/idea/list/v:version/
GET /reading/ugc/im/conversation_config/get/v:version/
GET /reading/ugc/im/conversation_info/get/v:version/
GET /reading/ugc/im/conversation/join/v:version/
GET /reading/ugc/im/conversations/get/v:version/
GET /reading/ugc/im/desc/get/v:version/
GET /reading/ugc/im/robot_script/get/v:version/
GET /reading/ugc/im/user/search/v:version/
GET /reading/ugc/item/author/speak/v:version/
GET /reading/ugc/item/bullet/comment/v:version/
GET /reading/ugc/item/clock-in/info/v:version/
GET /reading/ugc/manager_comment/get_comments/v:version/
GET /reading/ugc/manager_comment/unread_count/v:version/
GET /reading/ugc/manager_comment/unread/v:version/
GET /reading/ugc/menu/detail/v:version/
GET /reading/ugc/message/book_comment_reply/v:version/
GET /reading/ugc/message/book_reply_reply/v:version/
GET /reading/ugc/message/item_reply/v:version/
GET /reading/ugc/message/post_comment_reply/v:version/
GET /reading/ugc/message/topic_detail/v:version/
GET /reading/ugc/message/topic_reply/v:version/
GET /reading/ugc/novel_comment/book_detail/v:version/
GET /reading/ugc/novel_comment/book/v:version/
GET /reading/ugc/novel_comment/item/v:version/
GET /reading/ugc/novel_comment/rank_book/v:version/
GET /reading/ugc/novel_comment/topic/v:version/
GET /reading/ugc/person/bookshelf/v:version/
GET /reading/ugc/person_comment/book/v:version/
GET /reading/ugc/person_comment/item/v:version/
GET /reading/ugc/person_comment/list/v:version/
GET /reading/ugc/person/product/v:version/
GET /reading/ugc/postdata/comment/v:version/
GET /reading/ugc/postdata/detail/v:version/
GET /reading/ugc/postdata/list/v:version/
GET /reading/ugc/postdata/message/v:version/
GET /reading/ugc/praise/get_message/v:version/
GET /reading/ugc/praise/list/v:version/
GET /reading/ugc/praise/motivate/v:version/
GET /reading/ugc/praise/rank_record/v:version/
GET /reading/ugc/praise/rank/v:version/
GET /reading/ugc/praise/status/v:version/
GET /reading/ugc/praise/user/record/v:version/
GET /reading/ugc/privacy/get/v:version/
GET /reading/ugc/produce/interaction/v:version/
GET /reading/ugc/produce/task/detail/v:version/
GET /reading/ugc/produce/task_reward_rank/v:version/
GET /reading/ugc/produce/task_reward_stat_list/v:version/
GET /reading/ugc/produce/task_reward_stat/v:version/
GET /reading/ugc/produce/task_reward/v:version/
GET /reading/ugc/produce/tasks/v:version/
GET /reading/ugc/produce/tasktab/v:version/
GET /reading/ugc/rank_book/get/v:version/
GET /reading/ugc/reply/book_detail/v:version/
GET /reading/ugc/reply/item_detail/v:version/
GET /reading/ugc/reply/topic/v:version/
GET /reading/ugc/song/get_by_collection_id/v:version/
GET /reading/ugc/song/get_collection/v:version/
GET /reading/ugc/song/search/v:version/
GET /reading/ugc/sticker/get/v:version/
GET /reading/ugc/strategy/reader/v:version/
GET /reading/ugc/tag_info/v:version/
GET /reading/ugc/tag/option/v:version/
GET /reading/ugc/template/get_mixed/v:version/
GET /reading/ugc/topic/content/v:version/
GET /reading/ugc/topic/desc/v:version/
GET /reading/ugc/topic_forum/invite_by_recommend/v:version/
GET /reading/ugc/topic/get_by_recommend/v:version/
GET /reading/ugc/topic/get_by_tag/v:version/
GET /reading/ugc/topic/get_read_history/v:version/
GET /reading/ugc/topic/get_recommend_by_tags/v:version/
GET /reading/ugc/topic/get_unread_count/v:version/
GET /reading/ugc/topic/get_unread_info/v:version/
GET /reading/ugc/topic/get_user_topic/v:version/
GET /reading/ugc/topic/hot_book/comments/v:version/
GET /reading/ugc/topic/list/v:version/
GET /reading/ugc/topic/savior_rank/v:version/
GET /reading/ugc/topic_tag/get/v:version/
GET /reading/ugc/topic_tag/search/v:version/
GET /reading/ugc/ugc_report/get_list/v:version/
GET /reading/ugc/ugc_report/get/v:version/
GET /reading/ugc/urge_update/get/v:version/
GET /reading/ugc/user/get_recommend/v:version/
GET /reading/ugc/video/token/v:version/
GET /reading/ugc/wiki/get/v:version/
GET /reading/ugc/writer_center/unread_count/v:version/
GET /reading/user/ab/data/
GET /reading/user/activate/v:version/
GET /reading/user/activity/info
GET /reading/user/ad_free/popup/v:version/
GET /reading/user/ad_free/pre_save/panel/v:version/
GET /reading/user/author_book/get/v:version/
GET /reading/user/author/get_book
GET /reading/user/author/get_verify_info
GET /reading/user/authorization/info/v:version/
GET /reading/user/authorize/get_token/v:version/
GET /reading/user/auto_reading/pre_save/panel/v:version/
GET /reading/user/basic_info/get/v:version/
GET /reading/user/battery/lotteries/detail/v:version/
GET /reading/user/bc/account/binding/info/v:version/
GET /reading/user/book/paid/record/v:version/
GET /reading/user/browsing_history/tab
GET /reading/user/celebrity/homepage/v:version/
GET /reading/user/celebrity/list/v:version/
GET /reading/user/celebrity/works/v:version/
GET /reading/user/cert/qualification/query/v:version
GET /reading/user/chargeable_book/recommend/v:version/
GET /reading/user/common/motivate_strategy/v:version/
GET /reading/user/contract/get
GET /reading/user/contract/list
GET /reading/user/contract/user/check
GET /reading/user/creator/center/detail/v:version/
GET /reading/user/creator/data/content_stat_detail/v:version/
GET /reading/user/creator/data/content_tab/v:version/
GET /reading/user/creator/data/list/v:version/
GET /reading/user/credit_granted/entry/v:version/
GET /reading/user/debug/preference/info/
GET /reading/user/decoration/list/v:version/
GET /reading/user/follow/more_users/v:version/
GET /reading/user/force_update/window_info
GET /reading/user/get_recommend_userinfo
GET /reading/user/info/v:version/
GET /reading/user/listen/detail/page/v:version/
GET /reading/user/listen/meal/page/v:version/
GET /reading/user/listen/motivate_strategy/v:version/
GET /reading/user/listen/pop_style/v:version/
GET /reading/user/listen/pre_unlock/ad_reward/v:version/
GET /reading/user/listen/pre_unlock/task_panel/v:version/
GET /reading/user/listen/pre_unlock/task/v:version/
GET /reading/user/listen/welfare_rain/detail/v:version/
GET /reading/user/night_mode/preference/info/
GET /reading/user/praise/ad_callback/v:version/
GET /reading/user/praise/flower_entry/v:version/
GET /reading/user/praise/product/info/v:version/
GET /reading/user/praise/ugc_switch_info/v:version/
GET /reading/user/preference/info/
GET /reading/user/preference_settings/get_labels/
GET /reading/user/prepare/comment/book_list/v:version/
GET /reading/user/privilege/auth_douyin/v:version/
GET /reading/user/privilege/login/popup/v:version/
GET /reading/user/profile/get/v:version/
GET /reading/user/profile/golden_line_item/info/v:version/
GET /reading/user/read_card/detail/v:version/
GET /reading/user/read_card/task_detail/v:version/
GET /reading/user/read_profile/page/v:version/
GET /reading/user/register/info/v:version/
GET /reading/user/register/multi_info/v:version/
GET /reading/user/search/v:version/
GET /reading/user/sensitive_type/v:version/
GET /reading/user/share/channel_info/v:version/
GET /reading/user/share/common_conf/v:version/
GET /reading/user/share/entrance_info/
GET /reading/user/share/info/v:version/
GET /reading/user/share/link_card_callback/v:version/
GET /reading/user/share/poster/v:version/
GET /reading/user/share/short_url/
GET /reading/user/share/token/
GET /reading/user/shop_mall/user_info/v:version/
GET /reading/user/shopping_mall/config/v:version/
GET /reading/user/sstimor_box_info/v:version/
GET /reading/user/subscribe/list/v:version/
GET /reading/user/switch/info
GET /reading/user/task/is_open/v:version/
GET /reading/user/union_vip/entrance/v:version/
GET /reading/user/urge/list/v:version/
GET /reading/user/video/paid/record/v:version/
GET /reading/user/vip/discount/show_info/v:version/
GET /reading/user/vip/entrance/info/v:version/
GET /reading/user/vip/high_value_user/ab_result/v:version/
GET /reading/user/vip/inspire/show_info/v:version/
GET /reading/user/vip/order_list/v:version/
GET /reading/user/vip/order_query/info/v:version/
GET /reading/user/vip/order_status/v:version/
GET /reading/user/vip/privilege/batch_preload/v:version/
GET /reading/user/vip/privilege/info/v:version/
GET /reading/user/vip/product/info/v:version/
GET /reading/user/vip/promotion/show_list/v:version/
GET /reading/user/vip/promotion/strategy_list/v:version/
GET /reading/user/vip/renew/info_list/v:version/
GET /reading/user/vip/task/detail/v:version/
GET /reading/user/wallet/account/info/v:version/
GET /reading/user/wallet/recharge/product/v:version/
GET /reading/user/wallet/recharge/record/v:version/
GET /reading/user/widgets/count
GET /reading/user/withdraw/withdraw_info/v:version/
GET /video/social/add_friend_page/v1/
GET /video/social/mget_contact/v1/
GET /video/works/album/search_video_list/v1/
GET /video/works/text/check/v1/
GET /video/works/user/album/list/v1/
GET /video/works/user/album_to_drama/v1/
GET /video/works/user/query/associated_user/v1/
```

### 11.2 POST（554 条）

```text
POST api.fqnovel.com/luckycat/novel/1/push_switch/set
POST api.fqnovel.com/luckycat/novel/1/report/resource
POST api.fqnovel.com/luckycat/novel/1/task/collect_task/auto_add
POST api.fqnovel.com/luckycat/novel/1/task/daily_short_video_collect/auto_add
POST api.fqnovel.com/luckycat/novel/1/task/done/daily_short_video_collect
POST api.fqnovel.com/luckycat/novel/1/task/done/mix_task_collect
POST api.fqnovel.com/luckycat/novel/v1/anchor/get
POST api.fqnovel.com/luckycat/novel/v1/consume/consumption_strategy
POST api.fqnovel.com/luckycat/novel/v1/floating_window/get
POST api.fqnovel.com/luckycat/novel/v1/flow/event_report
POST api.fqnovel.com/luckycat/novel/v1/privilege/low_active_ad_free
POST api.fqnovel.com/luckycat/novel/v1/report/ad_comment
POST api.fqnovel.com/luckycat/novel/v1/resource/end_chapter
POST api.fqnovel.com/luckycat/novel/v1/resource/resource_detail
POST api.fqnovel.com/luckycat/novel/v1/resource/resource_plan
POST api.fqnovel.com/luckycat/novel/v1/task/alarm_clock/update_time
POST api.fqnovel.com/luckycat/novel/v1/task/done/alarm_clock
POST api.fqnovel.com/luckycat/novel/v1/task/done/alarm_clock_sign_in
POST api.fqnovel.com/luckycat/novel/v1/task/done/auth_aweme_cash_reward
POST api.fqnovel.com/luckycat/novel/v1/task/done/book_ecom_browse_ip_product
POST api.fqnovel.com/luckycat/novel/v1/task/done/book_ecom_treasure
POST api.fqnovel.com/luckycat/novel/v1/task/done/browse_ip_product
POST api.fqnovel.com/luckycat/novel/v1/task/done/do_multi_reward
POST api.fqnovel.com/luckycat/novel/v1/task/done/ecom_book_shopping_earn_money
POST api.fqnovel.com/luckycat/novel/v1/task/done/excitation_ad_book_ecom_treasure
POST api.fqnovel.com/luckycat/novel/v1/task/done/excitation_ad_read_gain
POST api.fqnovel.com/luckycat/novel/v1/task/done/excitation_ad_surprise_v2
POST api.fqnovel.com/luckycat/novel/v1/task/done/listen_merge
POST api.fqnovel.com/luckycat/novel/v1/task/done/novel_aweme_video_incentive_goldcoin
POST api.fqnovel.com/luckycat/novel/v1/task/done/power_up
POST api.fqnovel.com/luckycat/novel/v1/task/done/read_merge
POST api.fqnovel.com/luckycat/novel/v1/task/done/role_redpack
POST api.fqnovel.com/luckycat/novel/v1/task/done/surprise_reward_v2
POST api.fqnovel.com/luckycat/novel/v1/task/done/transfer_task
POST api.fqnovel.com/luckycat/novel/v1/task/report/device_info
POST api.fqnovel.com/luckycat/novel/v1/task/report/double
POST api.fqnovel.com/luckycat/novel/v1/task/switch/single_book_random_award
POST api.fqnovel.com/luckycat/novel/v1/task/watch_new_video_continue/renew
POST api.fqnovel.com/luckycat/novel/v2/resource/resource_plan
POST /api/novel/origin/album/add/v1/
POST /api/novel/origin/album/add_video_order/v1/
POST /api/novel/origin/album/delete/v1/
POST /api/novel/origin/album/modify_order/v1/
POST /api/novel/origin/album/modify/v1/
POST /api/novel/origin/video/add/v1/
POST /api/novel/origin/video/modify/v1/
POST /api/novel/origin/video/sync/v1/
POST /api/origin/activity/novel/apply_attend_activity/v0/
POST /app/book/add_volume/v0/
POST /app/book/ai/block/generate/v:version/
POST /app/book/ai/create/generate/v:version/
POST /app/book/ai/create/mark_save_default_data/v0/
POST /app/book/ai/create/update/v:version/
POST /app/book/ai/diagnose/generate/v:version/
POST /app/book/ai/evaluate_generate/v0/
POST /app/book/ai/generate_beginning/v0/
POST /app/book/ai/generate_consult/v0/
POST /app/book/ai/generate_continuation/v0/
POST /app/book/ai/generate_describe/v0/
POST /app/book/ai/generate_expand/v0/
POST /app/book/ai/generate_rewrite/v0/
POST /app/book/ai/inset/super_resolution/v0/
POST /app/book/ai/pic_watermark/v0/
POST /app/book/ai/save_chat_record/v0/
POST /app/book/ai/set_agreement/v0/
POST /app/book/album/add/v1/
POST /app/book/album/modify_album_video_composition/v1/
POST /app/book/album/modify_order/v1/
POST /app/book/album/modify/v1/
POST /app/book/appeal/safe_reaudit/v0/
POST /app/book/audit/detect_input/v0/
POST /app/book/chapter_adjust/adjust/v0/
POST /app/book/chapter_adjust/apply/v0/
POST /app/book/cold_start_in_advance/submit/v0/
POST /app/book/contract/apply_ai_contract/v:version/
POST /app/book/contract/contract_apply/v0/
POST /app/book/contract/contract_modify/v0/
POST /app/book/contract/ea_apply/v0/
POST /app/book/contract/person_audit/v0/
POST /app/book/correction_feedback/add_ignore_record/v0/
POST /app/book/cover_article/v0/
POST /app/book/create/v0/
POST /app/book/creation_apply/v0/
POST /app/book/delete_article/v0/
POST /app/book/delete_speak/v0/
POST /app/book/delete/v0/
POST /app/book/delete_volume/v0/
POST /app/book/extract_text/v0/
POST /app/book/generate_template_pic/v0/
POST /app/book/get_speak_popup/v0/
POST /app/book/handle_timer_preview/v0/
POST /app/book/inset/ai_generate_simplified/v0/
POST /app/book/leave_attend/v0/
POST /app/book/modify_article_timer/v0/
POST /app/book/modify_book/v0/
POST /app/book/modify_volume/v0/
POST /app/book/multiple_name/confirm/v0/
POST /app/book/multiple_name/pause/v0/
POST /app/book/multiple_name/publish/v0/
POST /app/book/new_article/v0/
POST /app/book/operate_recommend/v0/
POST /app/book/operate_recommend/v1/
POST /app/book/pre_audit_article_feedback/v0/
POST /app/book/pre_audit_article/v0/
POST /app/book/publish_article/v0/
POST /app/book/publish_speak/v0/
POST /app/book/referral_traffic/publish/v0/
POST /app/book/reputation_name/delete/v0/
POST /app/book/reputation_name/publish/v0/
POST /app/book/save_doc_history/v0/
POST /app/book/send_highlight/v0/
POST /app/book/set_advert/v0/
POST /app/book/short_article/apply_modify/v0/
POST /app/book/short_article/apply/v0/
POST /app/book/short_article/check_pre/v0/
POST /app/book/short_article/cover/v0/
POST /app/book/short_article/new/v0/
POST /app/book/short_article/publish/v0/
POST /app/book/sign_apply/v0/
POST /app/book/speak/add_vote/v:version/
POST /app/book/speak/modify_vote/v:version/
POST /app/book/top_hide/v0/
POST /app/book/update_book_outline/v0/
POST /app/book/upload_article/v0/
POST /app/book/upload_pic/v0/
POST /app/book/upload_pic/v1/
POST /app/book/use_check_in_ticket/v0/
POST /app/book/video/add/v1/
POST /app/home/growth_task/receive_reward/v:version/
POST ib.snssdk.com/luckycat/novel/v1/task/done/post_invite_code
POST i.snssdk.com/luckycat/novel/v1/privilege/ad_free
POST i.snssdk.com/luckycat/novel/v1/task/done/low_activity_user_signin
POST i.snssdk.com/luckycat/novel/v1/task/reactivate
POST i.snssdk.com/luckycat/novel/v1/user/page_tab_notify
POST /luckycat/activity/share/info/
POST /luckycat/:app/v1/resource/pendant_plan
POST /luckycat/novel/v1/material/data
POST /luckycat/novel:/v:/invite/get_share_info
POST /luckycat/novel/v:version/task/done/book_olympics
POST /luckycat/novel/v:version/task/done/redpack
POST /novel/articleapi/article_list_statistic/get/v1/
POST /novel/articleapi/article_summary_statistic/get/v1/
POST /novel/articleapi/character/list/v1/
POST /novel/articleapi/del/v1/
POST /novel/articleapi/do_action/v1/
POST /novel/articleapi/feed/v1
POST /novel/articleapi/post/add/v1/
POST /novel/articleapi/post_data/multi_get/v1/
POST /novel/articleapi/post/update/v1/
POST /novel/articleapi/relation/mget_action_info/v1/
POST /novel/articleapi/report/v1/
POST /novel/articleapi/topic/add/v1/
POST /novel/articleapi/topic/multi_get/v1/
POST /novel/articleapi/topic_tag/mix_list/v1/
POST /novel/articleapi/topic/update/v1/
POST /novel/articleapi/video/add/v1/
POST /novel/articleapi/video/update/v1/
POST /novel/commentapi/aigc/del/v1/
POST /novel/commentapi/aigc/user_list/:group_id/v1/
POST /novel/commentapi/ai_generate/gen_setting/v1/
POST /novel/commentapi/ai_generate/v1/
POST /novel/commentapi/comment/add/v1/
POST /novel/commentapi/comment/del/v1/
POST /novel/commentapi/comment/do_action/v1/
POST /novel/commentapi/comment/list/:group_id/v1/
POST /novel/commentapi/comment/report/v1/
POST /novel/commentapi/comment/self/:target_user_id/v1/
POST /novel/commentapi/comment/update/v1/
POST /novel/commentapi/edited_aigc/upload/v1/
POST /novel/commentapi/idea/list/:item_id/v1/
POST /novel/commentapi/relation/list/:target_user_id/v1/
POST /novel/commentapi/reply/add/v1/
POST /novel/commentapi/reply/list/:comment_id/v1/
POST /novel/commentapi/task/do/v1/
POST /novel/commentapi/user_config/get/v1/
POST /novel/commentapi/user_config/set/v1/
POST /novel/commentapi/user/profile/:target_user_id/v1/
POST /novel/im/conversation/apply/v1/
POST /novel/im/conversation/dismiss/v1/
POST /novel/im/conversation/invite/v1/
POST /novel/im/conversation/member/mget/v1/
POST /novel/im/conversation/member/remove/v1/
POST /novel/im/conversation/member/search/v1/
POST /novel/im/conversation/mget/v1/
POST /novel/im/conversation/series/list/v1/
POST /novel/im/conversation/set/v1/
POST /novel/im/conversation/user/list/v1/
POST /novel/im/group/msg/list/v1/
POST /novel/im/mix/list/v1/
POST /novel/im/msg/ack/v1/
POST /novel/im/permission/get/v1/
POST /novel/player/album_detail/v1/
POST /novel/player/multi_video_detail/:dr_scene/v1/
POST /novel/player/multi_video_detail/dynamic_data/v1/
POST /novel/player/multi_video_detail/v1/
POST /novel/player/multi_video_model/:dr_scene/v1/
POST /novel/player/multi_video_model/v1/
POST /novel/player/video_detail/v1/
POST /novel/player/video_model/v1/
POST /novel/reading/activity_api/get_annual_result/v1/
POST /novel/reading/activity_api/get_multi_rank_list/v1/
POST /novel/reading/activity_api/get_rank_activity/v1/
POST /novel/reading/activity_api/get_rank_item_voting_record/v1/
POST /novel/reading/activity_api/get_ugc_follow_list/v1/
POST /novel/reading/activity_api/get_user_voting_record/v1/
POST /novel/reading/activity_api/search_rank_item/v1/
POST /novel/reading/activity_api/user_behavioral_rewards/v1/
POST /novel/reading/activity_api/voting_rank_list/v1/
POST /novel/userapi/medal/set/v1/
POST /novel/userapi/user_title/wear/v1/
POST /reading/ai_search_stream/clear_messages/v:version/
POST /reading/ai_search_stream/conversation_info/v:version/
POST /reading/ai_search_stream/delete_chat_message_range/v:version/
POST /reading/ai_search_stream/get_latest_messages/v:version/
POST /reading/ai_search_stream/load_more_messages/v:version/
POST /reading/ai_search_stream/post_chat_event/v:version/
POST /reading/ai_search_stream/update_chat_message_feedback/v:version/
POST /reading/bookapi/activate_plan/v:version/
POST /reading/bookapi/active_schema_report/v:version/
POST /reading/bookapi/activity/main_page/v:version/
POST /reading/bookapi/ai_dict/content_feedback/v:version/
POST /reading/bookapi/ancient_books_read_progress/upload/v:version/
POST /reading/bookapi/audio/batch_play/
POST /reading/bookapi/audio/playurl/
POST /reading/bookapi/audio_settings/upload/v:version/
POST /reading/bookapi/booklist/add/
POST /reading/bookapi/booklist/info/update/
POST /reading/bookapi/booklist/relation/update/
POST /reading/bookapi/bookmall/recommend_log_report/v:version/
POST /reading/bookapi/bookmall/tab/sort/v:version/
POST /reading/bookapi/bookname/v:version/
POST /reading/bookapi/bookshelf/add/v:version/
POST /reading/bookapi/bookshelf/banner/v:version/
POST /reading/bookapi/bookshelf/delete/v:version/
POST /reading/bookapi/bookshelf/local_book/update/v:version/
POST /reading/bookapi/bookshelf/panel_info/v:version/
POST /reading/bookapi/bookshelf/topping/report/v:version/
POST /reading/bookapi/bookshelf/update/v:version/
POST /reading/bookapi/bookshelf/video/update/v:version/
POST /reading/bookapi/chase_book/update/v:version/
POST /reading/bookapi/client_report/v:version/
POST /reading/bookapi/coldstart/report/v:version/
POST /reading/bookapi/detect/entity_in_image/v:version/
POST /reading/bookapi/game_history/update/v:version/
POST /reading/bookapi/guide_info/get/v:version/
POST /reading/bookapi/huawei/v1/getBoardData/
POST /reading/bookapi/interactive/series/action/v:version/
POST /reading/bookapi/interactive/series/backpack_panel/v:version/
POST /reading/bookapi/interactive/series/point/v:version/
POST /reading/bookapi/interactive/series/progress/reset/v:version/
POST /reading/bookapi/item/content/unlock/v:version/
POST /reading/bookapi/last_page/get_user_book_duration/v:version/
POST /reading/bookapi/local_book/upload
POST /reading/bookapi/msg_settings/upload/v:version/
POST /reading/bookapi/multi_video_data/get/v:version/
POST /reading/bookapi/permission/read_end/v:version/
POST /reading/bookapi/publish/uncopyrighted_book/subscribe/v:version/
POST /reading/bookapi/reader_settings/upload/v:version/
POST /reading/bookapi/read_history/update/v:version/
POST /reading/bookapi/read_progress/get/v:version/
POST /reading/bookapi/read_progress/item/sync/v:version/
POST /reading/bookapi/read_progress/read_item_list/v:version/
POST /reading/bookapi/read_progress/sync/v:version/
POST /reading/bookapi/read_progress/upload/v:version/
POST /reading/bookapi/realtime/report/v:version/
POST /reading/bookapi/search/reader_content/v:version/
POST /reading/bookapi/search/uncover_subscribe/v:version/
POST /reading/bookapi/search/vision/v:version/
POST /reading/bookapi/surl/v:version/
POST /reading/bookapi/upload/local_book/v:version/
POST /reading/bookapi/user/pay_detail/v:version/
POST /reading/bookapi/video/episode/add/v:version/
POST /reading/bookapi/video/episode/del/v:version/
POST /reading/bookapi/video/series/upsert/v:version/
POST /reading/commerceapi/ab/config/v1/
POST /reading/commerceapi/ad/auth_benefit/apply/v1/
POST /reading/commerceapi/ad/comment/v1/
POST /reading/commerceapi/ad/mix_game/v1/
POST /reading/commerceapi/ad/report/v:version/
POST /reading/commerceapi/ad/ug/v1/
POST /reading/commerceapi/apply/benefit/v1/
POST /reading/commerceapi/apply_spring_festival_coupon/v1/
POST /reading/commerceapi/caijing/apply_benefit/v1/
POST /reading/commerceapi/chapter_end/resource/v1/
POST /reading/commerceapi/commerce/game_duration_task/v1/
POST /reading/commerceapi/commerce/game_task_page/v1/
POST /reading/commerceapi/commerce/game_task_toast/v1/
POST /reading/commerceapi/commerce/report_game_duration/v1/
POST /reading/commerceapi/commerce/report_play_later/v1/
POST /reading/commerceapi/commerce/tab/v1/
POST /reading/commerceapi/heating_plan/alive/v1/
POST /reading/commerceapi/hot_rank/game/list/v1/
POST /reading/commerceapi/ip_draw/ack_pending_display/v1/
POST /reading/commerceapi/ip_draw/retry_use/v1/
POST /reading/commerceapi/mini_program/upload/v1/
POST /reading/commerceapi/product/refresh/v1/
POST /reading/commerceapi/report/impression/v1/
POST /reading/commerceapi/send/msg/v1/
POST /reading/commerceapi/token/info/v1/
POST /reading/commerceapi/user/quick_app/history/v1/
POST /reading/crypt/registerkey
POST /reading/distribution/album_pack_fields/:album_pack_channel/v1/
POST /reading/distribution/book_pack_fields/:book_pack_channel/v1/
POST /reading/distribution/book_pack_fields/v1/
POST /reading/distribution/bookshelf_folder/detail/v1/
POST /reading/distribution/bookshelf_folder/item/update/v1/
POST /reading/distribution/bookshelf_folder/list/v1/
POST /reading/distribution/bookshelf_folder/update/v1/
POST /reading/distribution/category/landpage/v1/
POST /reading/distribution/chapter_pack_fields/:chapter_pack_channel/v1/
POST /reading/distribution/content_extra_infos/:pack_channel/v1/
POST /reading/distribution/home/sidebar/v1/
POST /reading/distribution/honor/detail/v1/
POST /reading/distribution/honor/entity/detail/v1/
POST /reading/distribution/read_history_lite/v1/
POST /reading/distribution/recommend_stat/report/v1/
POST /reading/distribution/room/pack/v1/
POST /reading/distribution/series_ai/ai_content/create/v1/
POST /reading/distribution/series_ai/ai_content/delete/v1/
POST /reading/distribution/series_ai/content/list/v1/
POST /reading/distribution/series_ai/info/v1/
POST /reading/distribution/series_ai/prompt_content/generate/v1/
POST /reading/distribution/sync/status/v1/
POST /reading/distribution/sync/update/v1/
POST /reading/distribution/video_model_lite/v1/
POST /reading/distribution/video_pack_fields/:pack_channel/v1/
POST /reading/media/image/transfer/
POST /reading/media/streamtts/item/
POST /reading/media/streamtts/template/
POST /reading/media/video/info/
POST /reading/msgapi/clear_unread_messages/v:version/
POST /reading/msgapi/delmsg/v:version/
POST /reading/msgapi/get_inner_push_msg/v:version/
POST /reading/msgapi/getnewmsgcount/v:version/
POST /reading/msgapi/inner_push_msg_ack/v:version/
POST /reading/msgapi/red_dot/query/v:version/
POST /reading/msgapi/red_dot/report/v:version/
POST /reading/msgapi/syncAll/v:version/
POST /reading/playlet/shortbuy_api/batch_get_aigc_seed_entrance/v1/
POST /reading/playlet/shortbuy_api/feedback/v1/
POST /reading/playlet/shortbuy_api/get_aigc_init_data/v1/
POST /reading/playlet/shortbuy_api/get_aigc_seed_entrance/v1/
POST /reading/playlet/shortbuy_api/get_aigc_to_live_card/v1/
POST /reading/playlet/shortbuy_api/get_playlet_benefit_task/v1/
POST /reading/playlet/shortbuy_api/receive_playlet_benefit_task_rewards/v1/
POST /reading/playlet/shortbuy_api/report_impression/v1/
POST /reading/playlet/shortbuy_api/report_playlet_benefit_task_progress/v1/
POST /reading/reader/annotation/get_bookcard/v:version/
POST /reading/reader/audio/playinfo/
POST /reading/reader/book/chapter/correction/v:version/
POST /reading/reader/bookmark/add/
POST /reading/reader/bookmark/del/
POST /reading/reader/bookmark/del_book/
POST /reading/reader/bookmark/sync/
POST /reading/reader/feedback/typo/
POST /reading/reader/resource/trans_uri/v:version/
POST /reading/reader/upload/picture/
POST /reading/reader/upload/secret_picture/
POST /reading/reader/wish/v:version/
POST /reading/tradeapi/pay/cj_refund/v1/,/reading/user/pay/cj_refund/v1/
POST /reading/tradeapi/payment/component/query/v1/
POST /reading/tradeapi/praise/callback/v1/
POST /reading/tradeapi/praise/callback_v2/v1/
POST /reading/tradeapi/praise/cancel/v1/,/reading/user/praise/cancel/v1/
POST /reading/tradeapi/praise/create_order/v1/,/reading/user/praise/create_order/v1/
POST /reading/tradeapi/video/purchase/cancel_order/v1
POST /reading/tradeapi/video/purchase/create_order/v1
POST /reading/tradeapi/video/purchase/pay/callback/v1
POST /reading/tradeapi/vip/android_subscribe_pay_callback/v1/
POST /reading/tradeapi/vip/android_subscribe_pay_callback_v2/v1/
POST /reading/tradeapi/vip/callback/v1/
POST /reading/tradeapi/vip/callback_v2/v1/
POST /reading/tradeapi/vip/cancel_order/v1/,/reading/user/vip/cancel_order/v1/
POST /reading/tradeapi/vip/create_order/v1/,/reading/user/vip/create_order/v1/
POST /reading/tradeapi/vip/ios_compensation_callback/v1/,/reading/user/vip/ios_compensation_callback/v1/
POST /reading/tradeapi/vip/ios_subscribe_pay_callback/v1/,/reading/user/vip/ios_subscribe_pay_callback/v1/
POST /reading/tradeapi/vip/multi_product/info/v1/,/reading/user/vip/multi_product/info/v1/
POST /reading/tradeapi/vip/reconcile_trigger/v1/,/reading/user/vip/reconcile_trigger/v1/
POST /reading/tradeapi/vip/subscribe_callback/v1/,/reading/user/vip/subscribe_callback/v1/
POST /reading/tradeapi/vip/subscribe_callback_v2/v1/,/reading/user/vip/subscribe_callback_v2/v1/
POST /reading/tradeapi/vip/trigger_callback/v1/,/reading/user/vip/trigger_callback/v1/
POST /reading/tradeapi/wallet/purchase/callback/v1/
POST /reading/tradeapi/wallet/recharge/callback/v1/
POST /reading/tradeapi/wallet/recharge/callback_v2/v1/
POST /reading/tradeapi/wallet/recharge/create_order/v1/,/reading/user/wallet/recharge/create_order/v1/
POST /reading/tradeapi/withdraw/callback/v1/
POST /reading/tradeapi/withdraw/create_order/v1/,/reading/user/withdraw/create_order/v1/
POST /reading/ugc/ab/config/v:version/
POST /reading/ugc/action/set/v:version/
POST /reading/ugc/action/user/get/v:version/
POST /reading/ugc/activity/card/v:version/
POST /reading/ugc/activity/outshow_card/v:version/
POST /reading/ugc/activity/task_award/v:version/
POST /reading/ugc/admin/apply/v:version
POST /reading/ugc/admin/exec_permission/v:version/
POST /reading/ugc/author/topic/v:version/
POST /reading/ugc/booklist/read_history/v:version/
POST /reading/ugc/comment/emoticon/collect/v:version/
POST /reading/ugc/data/del/v:version/
POST /reading/ugc/editor/recommend/v:version/
POST /reading/ugc/feed/inside_content/v:version/
POST /reading/ugc/forum/banner/v:version/
POST /reading/ugc/forum/get_mixed/v:version/
POST /reading/ugc/forum/square_cell/v:version/
POST /reading/ugc/general/follow/v:version/
POST /reading/ugc/general/multi_follow/v:version/
POST /reading/ugc/gold_coin/receive_coin/v:version/
POST /reading/ugc/im/conversation_config/set/v:version/
POST /reading/ugc/im/conversation/destroy/v:version/
POST /reading/ugc/im/conversation_info/set/v:version/
POST /reading/ugc/im/fresh_item/v:version/
POST /reading/ugc/im/gen_info/get/v:version/
POST /reading/ugc/im/invite/candidate/v:version/
POST /reading/ugc/im/invite/send/v:version/
POST /reading/ugc/im/mixed_robot_list/get/v:version/
POST /reading/ugc/im/robot/feedback/v:version/
POST /reading/ugc/im/robot_follow_up/get/v:version/
POST /reading/ugc/im/robot_info/get/v:version/
POST /reading/ugc/im/robot_list/get/v:version/
POST /reading/ugc/im/robot/manage/v:version/
POST /reading/ugc/im/robot_mixed_data/get/v:version/
POST /reading/ugc/im/robot_setting/set/v:version/
POST /reading/ugc/im/robot_tts/get/v:version/
POST /reading/ugc/im/user_info/get/v:version/
POST /reading/ugc/im/user/remove/v:version/
POST /reading/ugc/item/clock-in/v:version/
POST /reading/ugc/item/mix_data/get/v:version/
POST /reading/ugc/multi_invite/v:version/
POST /reading/ugc/novel_comment/add/v:version/
POST /reading/ugc/novel_comment/del/v:version/
POST /reading/ugc/novel_comment/digg/v:version/
POST /reading/ugc/novel_comment/report/v:version/
POST /reading/ugc/novel_comment/update/v:version/
POST /reading/ugc/person/get_mixed/v:version/
POST /reading/ugc/person/postdata/get/v:version/
POST /reading/ugc/postdata/add/v:version/
POST /reading/ugc/postdata/del/v:version/
POST /reading/ugc/postdata/modify/v:version/
POST /reading/ugc/postdata/unblock/v:version/
POST /reading/ugc/post_event/v:version/
POST /reading/ugc/privacy/set/v:version/
POST /reading/ugc/reply/add/v:version/
POST /reading/ugc/reply/del/v:version/
POST /reading/ugc/search/v:version/
POST /reading/ugc/sticker/user_sticker/update/v:version/
POST /reading/ugc/strategy/set/v:version/
POST /reading/ugc/tag/get_mixed/v:version/
POST /reading/ugc/tag/option/v:version/
POST /reading/ugc/template/list/v:version/
POST /reading/ugc/topic/add/v:version/
POST /reading/ugc/topic/delete_read_history/v:version/
POST /reading/ugc/topic/delete/v:version/
POST /reading/ugc/topic/modify/v:version/
POST /reading/ugc/topic/read_history/v:version/
POST /reading/ugc/topic_tag/list/v:version/
POST /reading/ugc/urge_update/add/v:version/
POST /reading/ugc/user/get_book_rec_history/v:version/
POST /reading/ugc/video/upload/v:version/
POST /reading/ugc/vote/v:version/
POST /reading/ugc/wordlink/add/v:version/
POST /reading/user/ab/result/
POST /reading/user/activity/action
POST /reading/user/appeal/submit/v:version/
POST /reading/user/apply/list/v:version/
POST /reading/user/apply/member_type/v:version/
POST /reading/user/author/commit_info
POST /reading/user/authorization/info/update/v:version/
POST /reading/user/authorize/verify_token/v:version/
POST /reading/user/author/register/v:version/
POST /reading/user/ban_appeal_info/get/v:version/
POST /reading/user/battery/charge/v:version/
POST /reading/user/bc/account/binding/update/v:version/
POST /reading/user/bind/relate_work/v:version/
POST /reading/user/bind/v:version/
POST /reading/user/book/purchase/v:version/
POST /reading/user/card/ocr
POST /reading/user/cert/authorize/v:version
POST /reading/user/cert/two_element/v:version
POST /reading/user/contract/create
POST /reading/user/contract/finish
POST /reading/user/debug/preference/set/
POST /reading/user/decoration/info/update/v:version/
POST /reading/user/event/report
POST /reading/user/identity/auth
POST /reading/user/info/init
POST /reading/user/info/report/v:version/
POST /reading/user/info/sync
POST /reading/user/multi_register/brand_comic_books/v:version/
POST /reading/user/multi_register/verify/v:version/
POST /reading/user/multi_register/v:version/
POST /reading/user/multi_share_info/v:version/
POST /reading/user/night_mode/preference/set/
POST /reading/user/operation_permission/get/v:version/
POST /reading/user/pack/user_data/
POST /reading/user/praise/callback_v2/v:version/
POST /reading/user/praise/callback/v:version/
POST /reading/user/praise/cancel/v:version/
POST /reading/user/praise/create_order/v:version/
POST /reading/user/praise/ugc_switch_open/v:version/
POST /reading/user/preference/set/
POST /reading/user/preference_settings/set_profile/v:version/
POST /reading/user/privilege/active/v:version/
POST /reading/user/privilege/add/v:version/
POST /reading/user/privilege/consume/v:version/
POST /reading/user/privilege/recall/v:version/
POST /reading/user/question/answer/v:version/
POST /reading/user/read_card/purchase/v:version/
POST /reading/user/reading_day/land_page/v:version/
POST /reading/user/recommend_feature/report/v:version/
POST /reading/user/redeem_code/use/
POST /reading/user/red_packet/receive/v:version/
POST /reading/user/register/quick/v:version/
POST /reading/user/register/v:version/
POST /reading/user/remind/op/v:version/
POST /reading/user/set/userattr/v:version/
POST /reading/user/share/check_spam/v:version/
POST /reading/user/share/hot_list/v:version/
POST /reading/user/share/live_room/v:version/
POST /reading/user/share/paragraph/v:version/
POST /reading/user/sign/customer
POST /reading/user/sms/code/send
POST /reading/user/subscribe/delete/v:version/
POST /reading/user/switch/update
POST /reading/user/task/finish/v:version/
POST /reading/user/union_vip/info/v:version/
POST /reading/user/urge/delete/v:version/
POST /reading/user/vip/callback_v2/v:version/
POST /reading/user/vip/callback/v:version/
POST /reading/user/vip/cancel_order/v:version/
POST /reading/user/vip/create_order/v:version/
POST /reading/user/vip/create_union/v:version/
POST /reading/user/vip/multi_privilege/info/v:version/
POST /reading/user/vip/multi_product/info/v:version/
POST /reading/user/vip/promotion/strategy_list/v:version/
POST /reading/user/vip/reconcile_trigger/v:version/
POST /reading/user/vip/subscribe_callback/v:version/
POST /reading/user/vip/subscribe_pay_callback/v:version/
POST /reading/user/vip/task/finish/v:version/
POST /reading/user/vip/trigger_callback/v:version/
POST /reading/user/wallet/recharge/callback_v2/v:version/
POST /reading/user/wallet/recharge/callback/v:version/
POST /reading/user/wallet/recharge/create_order/v:version/
POST /reading/user/withdraw/callback/v:version/
POST /reading/user/withdraw/create_order/v:version/
POST /reading/user/worn/decoration/v:version/
POST /video/social/add_friend/red_code/scan/v1/
POST /video/social/block_user/v1/
POST /video/social/mupload_contact/v1/
POST /video/works/album/create/v1/
POST /video/works/album/delete/v1/
POST /video/works/album/detail/v1/
POST /video/works/album/modify/v1/
POST /video/works/album/video_composition/modify/v1/
POST /video/works/pippit/video/list/v1/
```

### 11.1 「系列剧」tab 真实接口（直调确认）

静态接口清单中的 `POST /reading/distribution/book_pack_fields/:book_pack_channel/v1/` 已通过匿名设备注册 + V5 签名直调确认，是选集弹窗「系列剧」tab 的数据接口。

```text
POST https://api5-normal-sinfonlineb.fqnovel.com/reading/distribution/book_pack_fields/select_panel_series/v1/
```

`api5-normal-sinfonlinea/c.fqnovel.com` 同样可用；`POST /reading/distribution/book_pack_fields/v1/` 返回 `200001 有字段不支持pack series_cover_vertical`，已排除。

请求体：

```json
{
  "book_pack_channel": "select_panel_series",
  "req_ids": [7706368101666786329, 7712425747163384857],
  "req_fields": ["episode_cnt", "series_title", "series_cover", "series_status"]
}
```

注意：`req_ids` 必须是 JSON 数字，不能是字符串；传字符串会返回 `InvalidRequest`。

成功返回：

```json
{
  "code": 0,
  "data": {
    "7706368101666786329": {
      "base_info": {
        "episode_cnt": 112,
        "series_title": "从小学三年级开始的完美人生",
        "series_cover": "https://p3-reading-sign.fqnovelpic.com/...",
        "series_status": 1
      }
    }
  }
}
```

字段说明：

| 字段 | 说明 |
|------|------|
| `episode_cnt` | 季集数，对应选集弹窗「全 N 集」 |
| `series_title` | 季标题 |
| `series_cover` | 季封面，URL 带时效签名 |
| `series_status` | `1` 已验证为已上线/可播放；Web 卡片把 `>1` 映射为「预约」徽章（工作规则，精确枚举待真实预约季样本） |
| `episode_total_cnt` | 不支持，请求会返回 `200001` |
| `show_episode_abstract_in_select_panel` | 请求可接受，样本响应未返回 |

调试脚本：`/tmp/debug-book-pack.mjs`。完整链路见 [无头抓包定位系列剧接口方案](../plans/19-无头抓包定位系列剧接口方案.md)。

**列表来源补充**：`book_pack_fields` 只补字段，不返回系列成员。系列季列表由 `PlayerPageSerialHelper` 构造 `GetPlanRequest` 经 `getCommonPlanRxJava` 取得，写入 `SaasVideoDetailModel.playerSerialVideoList`。真实接口为：

```text
GET https://api5-normal.fqnovel.com/reading/bookapi/plan/v
  ?scene=10&from=series_short_play_info&book_id=<id>&filter_ids=<id>&is_horizontal_screen=false
```

注意 Kotlin 字段 `source` 的序列化名是 **`from`**；用 `source` 会返回 `101116 SERVICE_ERROR`。响应 `data` 是数组，首元素 `cell_name="系列剧"`，`video_data[]` 含 `series_id` / `title` / `cover` / `episode_cnt` / `disable_play`。详见方案 19 §6.9。

## 12. 结论

链路下载的 `novelread-74732.apk` 是 `com.phoenix.read 7.4.7.32`，具备小说阅读、短剧播放、动态 UI、第三方登录/支付、推送与后台预热等完整移动应用能力。其安全 SDK 与播放器 SDK 类群、以及 `libmetasec_ml.so` 的精确哈希，直接印证了本项目播放取源链路所依赖的材料来源。该 APK 可作为材料来源与协议归属的静态证据，但不应被当作可复用的运行时实现，也不改变本项目「不登录、不绕付费、不绕 DRM」的边界。
