---
layout: home

hero:
  name: 红果短剧 Web
  text: 数据驱动的 Vue 3 重构
  tagline: 从 Electron 桌面端的 src/native 提取核心能力，重写为 Vue 3 + Pinia + Tailwind 的可独立运行的 Web 应用
  actions:
    - theme: brand
      text: 阅读重构方案
      link: /plans/01-红果短剧Web重构方案
    - theme: alt
      text: 本地运行
      link: /guides/01-本地开发与运行

features:
  - title: Schema 驱动页面
    details: 发现、搜索、详情、播放、设置全部由 JSON/TS 页面 schema 描述，SchemaRenderer 统一渲染，新增页面主要改配置。
  - title: 核心模块解耦
    details: "@hongguo/core 只依赖 HttpClient / Cache / Clock / Logger / Crypto 端口，Node BFF 与浏览器直连复用同一套解析逻辑。"
  - title: 双模式运行
    details: BFF 模式在服务端完成签名、缓存与 SSRF 防护；纯前端模式由浏览器直连，受上游 CORS 限制时可随时切换。
  - title: GPL-3.0 归属
    details: 解析逻辑派生自 hongguo-drama 的 GPL-3.0 源码，保留许可证与 NOTICE 归属，不存储、不转发视频内容。
---
