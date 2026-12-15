import { defineConfig } from 'vitepress';

export default defineConfig({
  lang: 'zh-CN',
  title: '红果短剧 Web',
  description: 'Vue 3 + Pinia + Tailwind 的数据驱动红果短剧 Web 客户端文档',
  cleanUrls: true,
  // docs/reference/ 是 gitignored 的参考代码副本，不是文档站内容。
  srcExclude: ['reference/**/*.md'],
  themeConfig: {
    nav: [
      { text: '首页', link: '/' },
      { text: '方案', link: '/plans/01-红果短剧Web重构方案' },
      { text: '架构', link: '/architecture/01-总体架构与模块划分' },
      { text: '指南', link: '/guides/01-本地开发与运行' },
      { text: '参考', link: '/references/01-核心包API参考' },
    ],
    sidebar: {
      '/plans/': [
        {
          text: '方案',
          items: [
            { text: '01：红果短剧 Web 重构方案', link: '/plans/01-红果短剧Web重构方案' },
            { text: '02：搜索容错与上游故障兜底', link: '/plans/02-搜索容错与上游故障兜底' },
            { text: '03：全集分集列表补全方案', link: '/plans/03-全集分集列表补全方案' },
            { text: '04：Node端SDK取源流程复刻方案', link: '/plans/04-Node端SDK取源流程复刻方案' },
            { text: '05：Python解码Sidecar方案', link: '/plans/05-Python解码Sidecar方案' },
            { text: '06：前几集SDK取源统一方案', link: '/plans/06-前几集SDK取源统一方案' },
            { text: '07：核心取数链路补全方案', link: '/plans/07-核心取数链路补全方案' },
            { text: '08：全局Toast提示方案', link: '/plans/08-全局Toast提示方案' },
            { text: '09：App签名搜索方案', link: '/plans/09-App签名搜索方案' },
            { text: '10：播放取源顺序优化方案', link: '/plans/10-播放取源顺序优化方案' },
            { text: '11：端到端验收脚本方案', link: '/plans/11-端到端验收脚本方案' },
            { text: '12：BFF播放结果缓存方案', link: '/plans/12-BFF播放结果缓存方案' },
            { text: '13：追剧更新检查方案', link: '/plans/13-追剧更新检查方案' },
            { text: '14：搜索联想方案', link: '/plans/14-搜索联想方案' },
            { text: '15：近期上新方案', link: '/plans/15-近期上新方案' },
            { text: '16：项目收尾与最终验收方案', link: '/plans/16-项目收尾与最终验收方案' },
            { text: '17：全局加载与路由缓存方案', link: '/plans/17-全局加载与路由缓存方案' },
            { text: '18：播放页体验增强方案（预加载 / 音量 / 进度）', link: '/plans/18-播放页体验增强方案' },
            { text: '19：无头抓包定位系列剧接口方案', link: '/plans/19-无头抓包定位系列剧接口方案' },
            { text: '20：历史与收藏统一时间轴方案', link: '/plans/20-历史与收藏统一时间轴方案' },
            { text: '21：用户模块与多端同步方案', link: '/plans/21-用户模块与多端同步方案' },
            { text: '22：数据库迁移管理方案', link: '/plans/22-数据库迁移管理方案' },
            { text: '23：上游全链路故障播放降级方案', link: '/plans/23-上游全链路故障播放降级方案' },
            { text: '24：ModelScope 创空间部署方案', link: '/plans/24-ModelScope创空间部署方案' },
            { text: '25：收藏历史同步不丢失方案', link: '/plans/25-收藏历史同步不丢失方案' },
            { text: '26：社区发现与共享模块方案', link: '/plans/26-社区发现与共享模块方案' },
          ],
        },
      ],
      '/architecture/': [
        {
          text: '架构',
          items: [
            { text: '01：总体架构与模块划分', link: '/architecture/01-总体架构与模块划分' },
            { text: '02：完整搭建实施指南', link: '/architecture/02-完整搭建实施指南' },
          ],
        },
      ],
      '/guides/': [
        {
          text: '指南',
          items: [
            { text: '01：本地开发与运行', link: '/guides/01-本地开发与运行' },
            { text: '02：Docker 部署与 Compose 管理', link: '/guides/02-Docker部署与compose管理' },
            { text: '03：SDK 材料来源与预置', link: '/guides/03-SDK材料来源与预置' },
            { text: '04：功能说明书', link: '/guides/04-功能说明书' },
          ],
        },
      ],
      '/references/': [
        {
          text: '参考',
          items: [
            { text: '01：核心包 API 参考', link: '/references/01-核心包API参考' },
            { text: '02：原项目移植进度跟踪', link: '/references/02-原项目移植进度跟踪' },
            { text: '03：浏览器播放验收清单', link: '/references/03-浏览器播放验收清单' },
            { text: '04：项目交付状态报告', link: '/references/04-项目交付状态报告' },
            { text: '05：红果 APK 功能说明书（静态解析）', link: '/references/05-红果APK功能说明书' },
          ],
        },
      ],
    },
    outline: { level: [2, 3], label: '本页目录' },
    docFooter: { prev: '上一篇', next: '下一篇' },
    darkModeSwitchLabel: '主题',
    sidebarMenuLabel: '目录',
    returnToTopLabel: '回到顶部',
    socialLinks: [{ icon: 'github', link: 'https://github.com/jackotom/hongguo-drama' }],
    footer: {
      message: '仅用于个人学习研究 · 内容版权归原权利方所有',
      copyright: '代码以 GPL-3.0 发布',
    },
  },
});
