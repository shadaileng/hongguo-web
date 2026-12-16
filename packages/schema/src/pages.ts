import type { PageSchema, SchemaNode } from './types.js';

function cardGrid(dataId: string, emptyMessage: string): SchemaNode {
  return {
    type: 'grid',
    props: { variant: 'poster' },
    children: [
      {
        type: 'drama-card',
        repeat: { over: `$data.${dataId}.items`, as: 'item' },
        props: { item: '$item' },
        on: { open: { type: 'navigate', to: '/detail/{$item.seriesId}' } },
      },
      {
        type: 'empty',
        when: { path: `data.${dataId}.items`, op: 'empty' },
        props: { message: emptyMessage },
      },
    ],
  };
}

/** 分类「更多」按钮：跳转到 /catalog?category=<tab value> 的列表页。 */
function moreButton(category: string, label = '更多'): SchemaNode {
  return {
    type: 'button',
    props: { label, variant: 'ghost' },
    on: {
      click: {
        type: 'navigate',
        to: '/catalog',
        query: { category },
      },
    },
  };
}

export const homePage: PageSchema = {
  id: 'home',
  route: '/',
  title: '发现',
  description: '热播榜单与分类推荐，按 tab 切换展示；全部由目录 schema 与数据源驱动。',
  data: [
    {
      id: 'newReleases',
      source: 'catalog.newReleases',
      params: {},
      optional: true,
      when: [
        { path: 'route.query.tab', op: 'neq', value: 'hot' },
        { path: 'route.query.tab', op: 'neq', value: 'real' },
        { path: 'route.query.tab', op: 'neq', value: 'comic' },
        { path: 'route.query.tab', op: 'neq', value: 'ai' },
      ],
    },
    {
      id: 'rankings',
      source: 'catalog.list',
      params: { source: '$settings.source', category: 'hot-drama', page: 1 },
      optional: true,
      when: { path: 'route.query.tab', op: 'eq', value: 'hot' },
    },
    {
      id: 'real',
      source: 'catalog.list',
      params: { source: '$settings.source', category: 'real-drama', page: 1 },
      optional: true,
      when: { path: 'route.query.tab', op: 'eq', value: 'real' },
    },
    {
      id: 'comic',
      source: 'catalog.list',
      params: { source: '$settings.source', category: 'comic-drama', page: 1 },
      optional: true,
      when: { path: 'route.query.tab', op: 'eq', value: 'comic' },
    },
    {
      id: 'ai',
      source: 'catalog.list',
      params: { source: '$settings.source', category: 'ai-drama', page: 1 },
      optional: true,
      when: { path: 'route.query.tab', op: 'eq', value: 'ai' },
    },
  ],
  layout: {
    type: 'page',
    children: [
      {
        type: 'hero',
        props: {
          eyebrow: '红果短剧 · 数据驱动 Web 版',
          title: '发现好剧',
          subtitle: '从官网公开页面提取目录、搜索、分集与播放地址；页面本身只是一份 JSON schema。',
        },
        children: [
          {
            type: 'search-box',
            props: { placeholder: '搜索剧名、演员或关键词', size: 'lg', suggest: true },
            on: { submit: { type: 'search' } },
          },
          {
            type: 'button',
            props: { label: '我的收藏与历史', variant: 'ghost' },
            on: { click: { type: 'navigate', to: '/library' } },
          },
          {
            type: 'button',
            props: { label: 'Schema 编辑器', variant: 'ghost' },
            on: { click: { type: 'navigate', to: '/editor' } },
          },
        ],
      },
      {
        type: 'tab-bar',
        props: {
          tabs: [
            { value: 'new', label: '近期上新' },
            { value: 'hot', label: '热播总榜' },
            { value: 'real', label: '真人短剧' },
            { value: 'comic', label: '漫剧' },
            { value: 'ai', label: 'AI 短剧' },
          ],
          active: '$route.query.tab',
        },
        on: {
          change: {
            type: 'navigate',
            to: '/',
            query: { tab: '{$event.value}' },
          },
        },
      },
      {
        type: 'section',
        props: { title: '近期上新', description: '近 7 天上线的新剧（真人 + AI），来自 App 分类接口。' },
        when: [
          { path: 'route.query.tab', op: 'neq', value: 'hot' },
          { path: 'route.query.tab', op: 'neq', value: 'real' },
          { path: 'route.query.tab', op: 'neq', value: 'comic' },
          { path: 'route.query.tab', op: 'neq', value: 'ai' },
        ],
        slots: {
          actions: moreButton('new', '更多'),
        },
        children: [cardGrid('newReleases', '暂无上新数据')],
      },
      {
        type: 'section',
        props: { title: '热播总榜', description: '来自官网热播榜单，按排名展示。' },
        when: { path: 'route.query.tab', op: 'eq', value: 'hot' },
        slots: {
          actions: moreButton('hot', '更多'),
        },
        children: [cardGrid('rankings', '榜单暂不可用')],
      },
      {
        type: 'section',
        props: { title: '真人短剧', description: '真人出演的竖屏短剧。' },
        when: { path: 'route.query.tab', op: 'eq', value: 'real' },
        slots: {
          actions: moreButton('real', '更多'),
        },
        children: [cardGrid('real', '暂无真人短剧数据')],
      },
      {
        type: 'section',
        props: { title: '漫剧', description: '漫画分镜演绎的短剧。' },
        when: { path: 'route.query.tab', op: 'eq', value: 'comic' },
        slots: {
          actions: moreButton('comic', '更多'),
        },
        children: [cardGrid('comic', '暂无漫剧数据')],
      },
      {
        type: 'section',
        props: { title: 'AI 短剧', description: 'AI 生成的短剧内容。' },
        when: { path: 'route.query.tab', op: 'eq', value: 'ai' },
        slots: {
          actions: moreButton('ai', '更多'),
        },
        children: [cardGrid('ai', '暂无 AI 短剧数据')],
      },
    ],
  },
};

export const searchPage: PageSchema = {
  id: 'search',
  route: '/search',
  title: '搜索',
  description: '搜索页由 query 参数驱动，结果、分页与空态全部来自 schema。',
  data: [
    {
      id: 'search',
      source: 'search.query',
      params: { q: '{$route.query.q}', page: '{$route.query.page}', source: '$settings.source' },
      optional: false,
    },
  ],
  layout: {
    type: 'page',
    children: [
      {
        type: 'section',
        props: { title: '搜索短剧', description: '输入剧名、演员或关键词后回车。' },
        children: [
          {
            type: 'search-box',
            props: { placeholder: '搜索剧名、演员或关键词', value: '{$route.query.q}', size: 'lg', suggest: true },
            on: { submit: { type: 'search' } },
          },
        ],
      },
      {
        type: 'section',
        when: { path: 'data.search', op: 'truthy' },
        props: { title: '搜索结果' },
        children: [
          {
            type: 'text',
            when: { path: 'data.search.items', op: 'empty' },
            props: { text: '没有找到匹配的短剧，换个关键词试试。', tone: 'muted' },
          },
          {
            type: 'grid',
            props: { variant: 'poster' },
            children: [
              {
                type: 'drama-card',
                repeat: { over: '$data.search.items', as: 'item' },
                props: { item: '$item' },
                on: { open: { type: 'navigate', to: '/detail/{$item.seriesId}' } },
              },
            ],
          },
          {
            type: 'pagination',
            when: { path: 'data.search.totalPages', op: 'gt', value: 1 },
            props: {
              page: '$data.search.page',
              totalPages: '$data.search.totalPages',
              total: '$data.search.total',
            },
            on: {
              change: {
                type: 'navigate',
                to: '/search',
                query: { q: '{$route.query.q}', page: '{$event.page}' },
              },
            },
          },
        ],
      },
      {
        type: 'empty',
        when: { path: 'data.search', op: 'falsy' },
        props: { message: '输入关键词开始搜索' },
      },
    ],
  },
};

/** 分类 tab 值 → catalog.list 的 category（4 个可分页分类共用同一套 UI）。 */
const CATALOG_LIST_TABS = ['hot', 'real', 'comic', 'ai'] as const;
const CATEGORY_TITLES: Record<string, string> = {
  new: '近期上新',
  hot: '热播总榜',
  real: '真人短剧',
  comic: '漫剧',
  ai: 'AI 短剧',
};

export const catalogPage: PageSchema = {
  id: 'catalog',
  route: '/catalog',
  title: '分类列表',
  description: '某个分类的全部短剧列表；4 个分类支持分页，近期上新展示全部新上。',
  data: [
    // 4 个可分页分类：各自门控，互斥，绑定固定 category 与 ?page=。
    {
      id: 'hot',
      source: 'catalog.list',
      params: { source: '$settings.source', category: 'hot-drama', page: '$route.query.page' },
      optional: true,
      when: { path: 'route.query.category', op: 'eq', value: 'hot' },
    },
    {
      id: 'real',
      source: 'catalog.list',
      params: { source: '$settings.source', category: 'real-drama', page: '$route.query.page' },
      optional: true,
      when: { path: 'route.query.category', op: 'eq', value: 'real' },
    },
    {
      id: 'comic',
      source: 'catalog.list',
      params: { source: '$settings.source', category: 'comic-drama', page: '$route.query.page' },
      optional: true,
      when: { path: 'route.query.category', op: 'eq', value: 'comic' },
    },
    {
      id: 'ai',
      source: 'catalog.list',
      params: { source: '$settings.source', category: 'ai-drama', page: '$route.query.page' },
      optional: true,
      when: { path: 'route.query.category', op: 'eq', value: 'ai' },
    },
    // 近期上新：catalog.newReleases 只返回 { items }，无分页。
    {
      id: 'new',
      source: 'catalog.newReleases',
      params: {},
      optional: true,
      when: { path: 'route.query.category', op: 'eq', value: 'new' },
    },
  ],
  layout: {
    type: 'page',
    children: [
      // 4 个可分页分类共用同一套「网格 + 分页」UI，按各自 ?category= 门控。
      ...CATALOG_LIST_TABS.map((tab): SchemaNode => ({
        type: 'section',
        props: {
          title: CATEGORY_TITLES[tab],
          description: '该分类的全部短剧，可按页浏览。',
        },
        when: { path: 'route.query.category', op: 'eq', value: tab },
        children: [
          {
            type: 'grid',
            props: { variant: 'poster' },
            children: [
              {
                type: 'drama-card',
                repeat: { over: `$data.${tab}.items`, as: 'item' },
                props: { item: '$item' },
                on: { open: { type: 'navigate', to: '/detail/{$item.seriesId}' } },
              },
              {
                type: 'empty',
                when: { path: `data.${tab}.items`, op: 'empty' },
                props: { message: '该分类暂无数据' },
              },
            ],
          },
          {
            type: 'pagination',
            when: { path: `data.${tab}.totalPages`, op: 'gt', value: 1 },
            props: {
              page: `$data.${tab}.page`,
              totalPages: `$data.${tab}.totalPages`,
              total: `$data.${tab}.total`,
            },
            on: {
              change: {
                type: 'navigate',
                to: '/catalog',
                query: { category: tab, page: '{$event.page}' },
              },
            },
          },
        ],
      })),
      // 近期上新：全部新上，无分页。
      {
        type: 'section',
        props: {
          title: CATEGORY_TITLES.new,
          description: '近 7 天上线的全部新剧（真人 + AI）。',
        },
        when: { path: 'route.query.category', op: 'eq', value: 'new' },
        children: [
          {
            type: 'grid',
            props: { variant: 'poster' },
            children: [
              {
                type: 'drama-card',
                repeat: { over: '$data.new.items', as: 'item' },
                props: { item: '$item' },
                on: { open: { type: 'navigate', to: '/detail/{$item.seriesId}' } },
              },
              {
                type: 'empty',
                when: { path: 'data.new.items', op: 'empty' },
                props: { message: '暂无上新数据' },
              },
            ],
          },
        ],
      },
    ],
  },
};

export const detailPage: PageSchema = {
  id: 'detail',
  route: '/detail/:id',
  title: '剧集详情',
  description: '详情页从分集数据中读取标题、简介、标签与选集列表。',
  data: [
    {
      id: 'detail',
      source: 'detail.episodes',
      params: { seriesId: '{$route.params.id}', source: '$settings.source' },
    },
    { id: 'sequels', source: 'detail.sequels', params: { seriesId: '{$route.params.id}' } },
    {
      id: 'resume',
      source: 'detail.resume',
      params: { seriesId: '{$route.params.id}', source: '$settings.source' },
    },
  ],
  layout: {
    type: 'page',
    children: [
      {
        type: 'row',
        props: { gap: 'lg', align: 'start' },
        children: [
          {
            type: 'cover',
            props: { src: '$data.detail.cover', alt: '$data.detail.title', ratio: 'poster' },
          },
          {
            type: 'stack',
            props: { gap: 'md', grow: true },
            children: [
              { type: 'heading', props: { text: '$data.detail.title', level: 1 } },
              {
                type: 'row',
                props: { gap: 'sm', wrap: true },
                children: [
                  { type: 'badge', props: { text: '$data.detail.episodeLabel', tone: 'accent' } },
                  { type: 'badge', props: { text: '共 {$data.detail.total} 集', tone: 'neutral' } },
                  {
                    type: 'badge',
                    props: { text: '免费 {$data.detail.webAccessibleEpisodes} 集', tone: 'neutral' },
                    when: { path: 'data.detail.webAccessibleEpisodes', op: 'truthy' },
                  },
                ],
              },
              {
                type: 'text',
                props: { text: '$data.detail.episodeListFallback', tone: 'muted' },
                when: { path: 'data.detail.episodeListFallback', op: 'notEmpty' },
              },
              { type: 'tag-list', props: { tags: '$data.detail.tags' } },
              {
                type: 'row',
                props: { gap: 'sm', wrap: true },
                children: [
                  {
                    type: 'button',
                    props: { label: '$data.resume.label', variant: 'primary' },
                    on: {
                      click: {
                        type: 'navigate',
                        to: '/play/{$data.detail.seriesId}/{$data.resume.vid}',
                        query: { from: 'detail' },
                        handoff: true,
                      },
                    },
                  },
                  {
                    type: 'button',
                    props: { label: '收藏', variant: 'secondary' },
                    on: {
                      click: {
                        type: 'favorite',
                        to: '{$data.detail.seriesId}',
                        query: { title: '$data.detail.title', cover: '$data.detail.cover' },
                      },
                    },
                  },
                  {
                    type: 'button',
                    props: { label: '相关视频', variant: 'secondary' },
                    on: {
                      click: {
                        type: 'find-sequels',
                        query: {
                          seriesId: '{$data.detail.seriesId}',
                          title: '{$data.detail.title}',
                        },
                      },
                    },
                  },
                  {
                    type: 'button',
                    props: { label: '返回发现', variant: 'ghost' },
                    on: { click: { type: 'navigate', to: '/' } },
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        type: 'section',
        props: { title: '选集', description: '点击任意分集进入播放页。' },
        children: [
          {
            type: 'episode-grid',
            props: { episodes: '$data.detail.episodes' },
            on: {
              select: {
                type: 'navigate',
                to: '/play/{$data.detail.seriesId}/{$event.vid}',
                query: { from: 'detail' },
                handoff: true,
              },
            },
          },
        ],
      },
      {
        type: 'section',
        props: { title: '相关视频', description: '点击「相关视频」后展示续集/前作与同系列作品。' },
        when: { path: 'data.sequels.searched', op: 'truthy' },
        children: [
          {
            type: 'text',
            props: { text: '正在查找相关视频…', tone: 'muted' },
            when: { path: 'data.sequels.loading', op: 'truthy' },
          },
          {
            type: 'text',
            props: { text: '$data.sequels.error', tone: 'muted' },
            when: { path: 'data.sequels.error', op: 'notEmpty' },
          },
          {
            type: 'text',
            props: { text: '未找到相关视频。', tone: 'muted' },
            when: [
              { path: 'data.sequels.loading', op: 'falsy' },
              { path: 'data.sequels.error', op: 'empty' },
              { path: 'data.sequels.related', op: 'empty' },
              { path: 'data.sequels.sameSeries', op: 'empty' },
            ],
          },
          {
            type: 'text',
            props: { text: '续集 / 前作：', tone: 'muted' },
            when: [
              { path: 'data.sequels.loading', op: 'falsy' },
              { path: 'data.sequels.error', op: 'empty' },
              { path: 'data.sequels.related', op: 'notEmpty' },
            ],
          },
          {
            type: 'grid',
            props: { variant: 'poster' },
            when: { path: 'data.sequels.related', op: 'notEmpty' },
            children: [
              {
                type: 'drama-card',
                repeat: { over: '$data.sequels.related', as: 'item' },
                props: { item: '$item' },
                on: { open: { type: 'navigate', to: '/detail/{$item.seriesId}' } },
              },
            ],
          },
          {
            type: 'text',
            props: { text: '同系列：', tone: 'muted' },
            when: [
              { path: 'data.sequels.loading', op: 'falsy' },
              { path: 'data.sequels.error', op: 'empty' },
              { path: 'data.sequels.sameSeries', op: 'notEmpty' },
            ],
          },
          {
            type: 'grid',
            props: { variant: 'poster' },
            when: { path: 'data.sequels.sameSeries', op: 'notEmpty' },
            children: [
              {
                type: 'drama-card',
                repeat: { over: '$data.sequels.sameSeries', as: 'item' },
                props: { item: '$item' },
                on: { open: { type: 'navigate', to: '/detail/{$item.seriesId}' } },
              },
            ],
          },
          {
            type: 'text',
            props: {
              text: '续作搜索部分未完成，已展示找到的结果。',
              tone: 'muted',
            },
            when: { path: 'data.sequels.partial', op: 'truthy' },
          },
        ],
      },
      {
        type: 'section',
        props: { title: '简介' },
        children: [
          {
            type: 'text',
            props: { text: '$data.detail.intro', tone: 'muted' },
            when: { path: 'data.detail.intro', op: 'notEmpty' },
          },
          {
            type: 'text',
            props: { text: '暂无简介', tone: 'muted' },
            when: { path: 'data.detail.intro', op: 'empty' },
          },
        ],
      },
    ],
  },
};

export const playPage: PageSchema = {
  id: 'play',
  route: '/play/:id/:vid',
  title: '播放',
  description: '播放页同时加载分集列表与片源直链；片源解析失败时展示可重试的错误。',
  data: [
    {
      id: 'detail',
      source: 'detail.episodes',
      params: { seriesId: '{$route.params.id}', source: '$settings.source' },
    },
    {
      id: 'episode',
      source: 'detail.episodeAt',
      params: { seriesId: '{$route.params.id}', vid: '{$route.params.vid}', source: '$settings.source' },
    },
    {
      id: 'next',
      source: 'detail.nextEpisode',
      params: { seriesId: '{$route.params.id}', vid: '{$route.params.vid}', source: '$settings.source' },
    },
    {
      id: 'play',
      source: 'play.source',
      params: {
        seriesId: '{$route.params.id}',
        vid: '{$route.params.vid}',
        source: '$settings.source',
        quality: '$settings.quality',
        title: '$data.detail.title',
        cover: '$data.detail.cover',
        episodeIndex: '$data.episode.index',
      },
    },
  ],
  layout: {
    type: 'page',
    children: [
      {
        type: 'stack',
        props: { gap: 'md' },
        class: 'mx-auto w-full max-w-4xl',
        children: [
          {
            type: 'video-player',
            props: {
              src: '$data.play.url',
              poster: '$data.detail.cover',
              autoplay: '$settings.autoplay',
              rate: '$settings.playbackRate',
              positionVid: '$route.params.vid',
              preloadSeriesId: '$route.params.id',
              preloadCurrentVid: '$route.params.vid',
              preloadNextVid: '$data.next.vid',
            },
            on: {
              ended: { type: 'play-next' },
            },
          },
          {
            type: 'stack',
            props: { gap: 'sm' },
            class: 'rounded-2xl border border-line bg-surface p-4 sm:p-5',
            children: [
              {
                type: 'row',
                props: { gap: 'sm', align: 'center', justify: 'between', wrap: true },
                children: [
                  {
                    type: 'heading',
                    props: { text: '$data.detail.title', level: 2 },
                    class: 'min-w-0',
                  },
                  {
                    type: 'row',
                    props: { gap: 'sm', align: 'center', wrap: true },
                    children: [
                      { type: 'badge', props: { text: '第 {$data.episode.index} 集', tone: 'neutral' } },
                      {
                        type: 'badge',
                        props: { text: '{$data.play.quality} · {$data.play.source}', tone: 'accent' },
                      },
                      {
                        type: 'badge',
                        props: { text: '片源刷新失败，继续使用当前地址', tone: 'warning' },
                        when: { path: 'data.play.stale', op: 'truthy' },
                      },
                    ],
                  },
                ],
              },
              {
                type: 'row',
                props: { gap: 'sm', align: 'center', justify: 'between', wrap: true },
                class: 'border-t border-line pt-3',
                children: [
                  {
                    type: 'row',
                    props: { gap: 'sm', align: 'center', wrap: true },
                    children: [
                      {
                        type: 'button',
                        props: { label: '返回详情', variant: 'ghost' },
                        on: { click: { type: 'navigate', to: '/detail/{$route.params.id}' } },
                      },
                      {
                        type: 'button',
                        props: { label: '刷新片源', variant: 'secondary' },
                        on: { click: { type: 'refresh' } },
                      },
                      {
                        type: 'button',
                        props: { label: '网页全屏', variant: 'secondary' },
                        on: { click: { type: 'toggle-fullscreen' } },
                      },
                    ],
                  },
                  {
                    type: 'row',
                    props: { gap: 'md', align: 'center', wrap: true },
                    children: [
                      {
                        type: 'select',
                        props: {
                          label: '倍速',
                          value: '$settings.playbackRate',
                          variant: 'inline',
                          options: [
                            { value: '0.75', label: '0.75×' },
                            { value: '1', label: '1×' },
                            { value: '1.25', label: '1.25×' },
                            { value: '1.5', label: '1.5×' },
                            { value: '2', label: '2×' },
                          ],
                        },
                        class: 'shrink-0',
                        on: { change: { type: 'set', key: 'playbackRate', value: '{$event.value}' } },
                      },
                      {
                        type: 'toggle',
                        props: {
                          label: '自动连播',
                          value: '$settings.autoplayNext',
                          hint: '当前集播完后自动进入下一集',
                          variant: 'inline',
                        },
                        on: { change: { type: 'set', key: 'autoplayNext', value: '{$event.value}' } },
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        type: 'section',
        props: { title: '选集' },
        children: [
          {
            type: 'episode-grid',
            props: {
              episodes: '$data.detail.episodes',
              activeVid: '$route.params.vid',
              paged: true,
              pageSize: 30,
            },
            on: {
              select: {
                type: 'navigate',
                to: '/play/{$data.detail.seriesId}/{$event.vid}',
                query: { from: 'detail' },
                handoff: true,
              },
            },
          },
        ],
      },
    ],
  },
};

export const settingsPage: PageSchema = {
  id: 'settings',
  route: '/settings',
  title: '设置',
  description: '设置页完全由 schema 描述，表单控件直接读写 Pinia 设置仓库。',
  data: [{ id: 'settings', source: 'settings.read' }],
  layout: {
    type: 'page',
    children: [
      {
        type: 'section',
        props: { title: '数据源', description: 'BFF 模式通过本地 Node 服务访问上游；纯前端模式由浏览器直连。' },
        children: [
          {
            type: 'select',
            props: {
              label: '线路模式',
              value: '$settings.mode',
              options: [
                { value: 'bff', label: 'BFF 服务端（推荐）' },
                { value: 'direct', label: '纯前端直连（受 CORS 限制）' },
              ],
            },
            on: { change: { type: 'set', key: 'mode', value: '{$event.value}' } },
          },
          {
            type: 'select',
            props: {
              label: '片源平台',
              value: '$settings.source',
              options: [
                { value: 'hongguo', label: '红果短剧（默认）' },
                { value: 'dramabox', label: 'DramaBox（海外）' },
                { value: 'reelshort', label: 'ReelShort（海外）' },
                { value: 'hema', label: '河马短剧' },
                { value: 'xifan', label: '西饭短剧' },
              ],
              hint: '切换后返回发现页重新加载。',
            },
            on: { change: { type: 'set', key: 'source', value: '{$event.value}' } },
          },
          {
            type: 'text-field',
            props: {
              label: 'BFF 地址',
              value: '$settings.apiBase',
              placeholder: 'http://localhost:8787',
              hint: '仅在 BFF 模式下生效。',
            },
            when: { path: 'settings.mode', op: 'eq', value: 'bff' },
            on: { commit: { type: 'set', key: 'apiBase', value: '{$event.value}' } },
          },
        ],
      },
      {
        type: 'section',
        props: { title: '播放偏好' },
        children: [
          {
            type: 'toggle',
            props: { label: '进入播放页后自动播放', value: '$settings.autoplay' },
            on: { change: { type: 'set', key: 'autoplay', value: '{$event.value}' } },
          },
          {
            type: 'select',
            props: {
              label: '默认清晰度',
              value: '$settings.quality',
              options: [
                { value: 'auto', label: '自动（最高可用）' },
                { value: '1080p', label: '1080p' },
                { value: '720p', label: '720p' },
                { value: '540p', label: '540p' },
                { value: '480p', label: '480p' },
                { value: '360p', label: '360p' },
              ],
            },
            on: { change: { type: 'set', key: 'quality', value: '{$event.value}' } },
          },
          {
            type: 'text',
            props: {
              text: '自动模式选最高可用档；手动选档只返回该档，不自动降级。SDK 解码不可用时回退官网公开 360p。',
              tone: 'muted',
            },
          },
        ],
      },
      {
        type: 'section',
        props: { title: '外观' },
        children: [
          {
            type: 'toggle',
            props: { label: '深色主题', value: '$settings.dark' },
            on: { change: { type: 'set', key: 'dark', value: '{$event.value}' } },
          },
        ],
      },
      {
        type: 'section',
        props: { title: '关于' },
        children: [
          {
            type: 'text',
            props: {
              text: '本项目仅解析官网公开可访问的页面与接口，不存储、不转发任何视频内容。代码以 GPL-3.0 发布，来源于 hongguo-drama 的 GPL-3.0 实现。',
              tone: 'muted',
            },
          },
        ],
      },
    ],
  },
};

export const libraryPage: PageSchema = {
  id: 'library',
  route: '/library',
  title: '我的',
  description: '收藏与观看历史保存在本地浏览器，以时间轴展示，不依赖上游账号。',
  data: [
    { id: 'library', source: 'library.read', params: { tab: '$route.query.tab' } },
    { id: 'updates', source: 'library.updates' },
  ],
  layout: {
    type: 'page',
    children: [
      {
        type: 'hero',
        props: {
          eyebrow: '本机记录 · 收藏最多 100 条 / 历史最多 30 条',
          title: '我的记录',
          subtitle: '用下方标签切换「收藏」与「历史」，两者都按今天 / 昨天 / 更早分组；点卡片回到详情，点 ✕ 单独移除。',
        },
      },
      {
        type: 'tab-bar',
        props: {
          tabs: [
            { value: 'favorites', label: '收藏' },
            { value: 'history', label: '历史' },
          ],
          active: '$data.library.activeTab',
        },
        on: {
          change: {
            type: 'navigate',
            to: '/library',
            query: { tab: '{$event.value}' },
          },
        },
      },
      {
        type: 'section',
        props: { title: '我的收藏', description: '在详情页点击「收藏」即可加入，按加入时间倒序。' },
        when: { path: 'data.library.activeTab', op: 'eq', value: 'favorites' },
        slots: {
          actions: {
            type: 'button',
            props: { label: '检查更新', variant: 'secondary' },
            on: { click: { type: 'check-updates' } },
          },
        },
        children: [
          {
            type: 'stack',
            props: { gap: 'sm' },
            class: 'mb-6',
            when: { path: 'data.updates.hasUpdates', op: 'truthy' },
            children: [
              {
                type: 'heading',
                props: { text: '追剧更新', level: 3 },
              },
              {
                type: 'text',
                repeat: { over: '$data.updates.items', as: 'item' },
                when: { path: 'item.newEpisodes', op: 'gt', value: 0 },
                props: { text: '{$item.title} · 新增 {$item.newEpisodes} 集', tone: 'muted' },
              },
              {
                type: 'text',
                repeat: { over: '$data.updates.items', as: 'item' },
                when: { path: 'item.sequels', op: 'notEmpty' },
                props: { text: '{$item.title} · 发现新季', tone: 'muted' },
              },
            ],
          },
          {
            type: 'history-timeline',
            props: {
              items: '$data.library.favorites.items',
              activeSeriesId: '',
              emptyMessage: '暂无收藏，可在详情页点击「收藏」加入',
              removeTitle: '移除这条收藏',
            },
            on: {
              open: { type: 'navigate', to: '/detail/{$event.seriesId}' },
              remove: { type: 'remove-favorite' },
            },
          },
        ],
      },
      {
        type: 'section',
        props: { title: '最近观看', description: '最近显示 30 条，完整记录跨端保留。' },
        when: { path: 'data.library.activeTab', op: 'eq', value: 'history' },
        children: [
          {
            type: 'history-timeline',
            props: {
              items: '$data.library.history.items',
              activeSeriesId: '',
              emptyMessage: '暂无观看历史',
              removeTitle: '移除这条历史',
            },
            on: {
              open: { type: 'navigate', to: '/detail/{$event.seriesId}' },
              remove: { type: 'remove-history' },
            },
          },
        ],
      },
      {
        type: 'text',
        props: { text: '仅在本浏览器保留，清除网站数据后收藏与历史会一并丢失。', tone: 'muted' },
      },
    ],
  },
};

export const editorPage: PageSchema = {
  id: 'editor',
  route: '/editor',
  title: 'Schema 编辑器',
  description: '查看、覆盖与校验页面 schema；本地覆盖优先于内置版本。',
  version: '1.0.0',
  data: [{ id: 'editor', source: 'editor.read', params: {} }],
  layout: {
    type: 'page',
    children: [
      {
        type: 'hero',
        props: {
          eyebrow: '数据驱动 · Schema 版本化',
          title: 'Schema 编辑器',
          subtitle: '编辑后的 schema 仅保存在本机并立即驱动页面渲染，不会执行远程脚本。',
        },
      },
      {
        type: 'section',
        props: { title: '选择页面', description: '本地覆盖优先于内置 schema。' },
        children: [
          {
            type: 'select',
            props: {
              label: '页面',
              value: '$data.editor.active.id',
              options: '$data.editor.pages.items',
            },
            on: { change: { type: 'select-schema', to: '{$event.value}' } },
          },
          {
            type: 'text',
            props: {
              text: '当前版本 {$data.editor.active.version} · 远程版本 {$data.editor.active.remoteVersion}',
              tone: 'muted',
            },
          },
          {
            type: 'text',
            props: { text: '$data.editor.active.message', tone: 'muted' },
            when: { path: 'data.editor.active.message', op: 'notEmpty' },
          },
        ],
      },
      {
        type: 'section',
        props: { title: '编辑 JSON', description: '保存前会做结构校验，危险节点类型会被拒绝。' },
        children: [
          {
            type: 'code-editor',
            props: {
              label: 'PageSchema JSON',
              value: '$data.editor.draft',
              rows: 18,
              hint: '修改后点击「保存覆盖」，页面会立即使用新 schema。',
            },
            on: { change: { type: 'draft-schema' } },
          },
          {
            type: 'row',
            props: { gap: 'sm', wrap: true },
            children: [
              {
                type: 'button',
                props: { label: '保存覆盖', variant: 'primary' },
                on: { click: { type: 'save-schema' } },
              },
              {
                type: 'button',
                props: { label: '恢复内置', variant: 'secondary' },
                on: { click: { type: 'reset-schema' } },
              },
              {
                type: 'button',
                props: { label: '打开预览', variant: 'ghost' },
                on: { click: { type: 'navigate', to: '/{$data.editor.active.id}' } },
              },
            ],
          },
        ],
      },
      {
        type: 'section',
        props: { title: '远程下发', description: '可加载同源 /api/schemas 或其他可信来源的 schema 文档。' },
        children: [
          {
            type: 'text-field',
            props: {
              label: 'Schema 文档地址',
              value: '/api/schemas',
              hint: '提交后校验版本与所有页面结构，失败不会覆盖现有配置。',
            },
            on: { commit: { type: 'load-schema-remote', to: '{$event.value}' } },
          },
        ],
      },
    ],
  },
};

export const registerPage: PageSchema = {
  id: 'register',
  route: '/register',
  title: '注册',
  description: '注册账号密码；首个注册用户自动成为管理员。',
  data: [{ id: 'auth', source: 'auth.read', params: {} }],
  layout: {
    type: 'page',
    children: [
      {
        type: 'hero',
        props: {
          eyebrow: '用户中心',
          title: '注册账号',
          subtitle: '注册后即可跨设备同步收藏与观看历史；首个注册用户自动成为管理员。',
        },
        children: [
          {
            type: 'text',
            props: { text: '$data.auth.error', tone: 'muted' },
            when: { path: 'data.auth.error', op: 'notEmpty' },
          },
          {
            type: 'text',
            props: { text: '正在注册…', tone: 'muted' },
            when: { path: 'data.auth.pending', op: 'eq', value: true },
          },
        ],
      },
      {
        type: 'section',
        props: { title: '账号信息', description: '用户名 3–32 位，密码至少 8 位。' },
        children: [
          {
            type: 'stack',
            props: { gap: 'lg' },
            class: 'max-w-2xl rounded-2xl border border-line bg-surface p-5 sm:p-6',
            children: [
              {
                type: 'text-field',
                props: { label: '用户名', value: '$data.auth.form.username', placeholder: '3–32 位字母数字', submitOnEnter: true },
                on: {
                  commit: { type: 'set-auth', key: 'username', value: '{$event.value}' },
                  submit: { type: 'register' },
                },
              },
              {
                type: 'text-field',
                props: { label: '密码', type: 'password', value: '$data.auth.form.password', placeholder: '至少 8 位', submitOnEnter: true },
                on: {
                  commit: { type: 'set-auth', key: 'password', value: '{$event.value}' },
                  submit: { type: 'register' },
                },
              },
              {
                type: 'text-field',
                props: { label: '确认密码', type: 'password', value: '$data.auth.form.confirm', placeholder: '再输入一次密码', submitOnEnter: true },
                on: {
                  commit: { type: 'set-auth', key: 'confirm', value: '{$event.value}' },
                  submit: { type: 'register' },
                },
              },
              {
                type: 'row',
                props: { gap: 'sm', wrap: true },
                children: [
                  {
                    type: 'button',
                    props: { label: '注册并登录', variant: 'primary', disabled: '$data.auth.pending' },
                    on: { click: { type: 'register' } },
                  },
                  {
                    type: 'button',
                    props: { label: '已有账号？去登录', variant: 'ghost' },
                    on: { click: { type: 'navigate', to: '/login' } },
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
};

export const loginPage: PageSchema = {
  id: 'login',
  route: '/login',
  title: '登录',
  description: '账号密码与 TOTP 动态码二选一登录；TOTP 不需要 Google 端授权。',
  data: [{ id: 'auth', source: 'auth.read', params: {} }],
  layout: {
    type: 'page',
    children: [
      {
        type: 'hero',
        props: {
          eyebrow: '用户中心',
          title: '登录',
          subtitle: '登录后可跨设备同步收藏与观看历史；未登录时仍可继续使用本地记录。',
        },
        children: [
          {
            type: 'text',
            props: { text: '$data.auth.error', tone: 'muted' },
            when: { path: 'data.auth.error', op: 'notEmpty' },
          },
          {
            type: 'text',
            props: { text: '正在登录…', tone: 'muted' },
            when: { path: 'data.auth.pending', op: 'eq', value: true },
          },
          {
            type: 'button',
            props: { label: '没有账号？去注册', variant: 'ghost' },
            on: { click: { type: 'navigate', to: '/register' } },
          },
        ],
      },
      {
        type: 'tab-bar',
        props: {
          tabs: [
            { value: 'password', label: '账号密码' },
            { value: 'totp', label: 'TOTP 动态码' },
          ],
          active: '{$route.query.mode}',
        },
        on: {
          change: { type: 'navigate', to: '/login', query: { mode: '{$event.value}' } },
        },
      },
      {
        type: 'section',
        props: { title: '账号密码登录', description: '输入用户名与密码即可登录。' },
        when: { path: 'route.query.mode', op: 'neq', value: 'totp' },
        children: [
          {
            type: 'stack',
            props: { gap: 'lg' },
            class: 'max-w-2xl rounded-2xl border border-line bg-surface p-5 sm:p-6',
            children: [
              {
                type: 'text-field',
                props: { label: '用户名', value: '$data.auth.form.username', placeholder: '3–32 位字母数字', submitOnEnter: true },
                on: {
                  commit: { type: 'set-auth', key: 'username', value: '{$event.value}' },
                  submit: { type: 'login', method: 'password' },
                },
              },
              {
                type: 'text-field',
                props: { label: '密码', type: 'password', value: '$data.auth.form.password', placeholder: '至少 8 位', submitOnEnter: true },
                on: {
                  commit: { type: 'set-auth', key: 'password', value: '{$event.value}' },
                  submit: { type: 'login', method: 'password' },
                },
              },
              {
                type: 'button',
                props: { label: '登录', variant: 'primary', disabled: '$data.auth.pending' },
                on: { click: { type: 'login', method: 'password' } },
              },
            ],
          },
        ],
      },
      {
        type: 'section',
        props: { title: 'TOTP 动态码登录', description: '输入用户名与 Google Authenticator 当前 6 位码。' },
        when: { path: 'route.query.mode', op: 'eq', value: 'totp' },
        children: [
          {
            type: 'stack',
            props: { gap: 'lg' },
            class: 'max-w-2xl rounded-2xl border border-line bg-surface p-5 sm:p-6',
            children: [
              {
                type: 'text-field',
                props: { label: '用户名', value: '$data.auth.form.username', placeholder: '3–32 位字母数字', submitOnEnter: true },
                on: {
                  commit: { type: 'set-auth', key: 'username', value: '{$event.value}' },
                  submit: { type: 'login', method: 'totp' },
                },
              },
              {
                type: 'text-field',
                props: { label: '动态码', value: '$data.auth.form.code', placeholder: '6 位数字', submitOnEnter: true },
                on: {
                  commit: { type: 'set-auth', key: 'code', value: '{$event.value}' },
                  submit: { type: 'login', method: 'totp' },
                },
              },
              {
                type: 'button',
                props: { label: '使用动态码登录', variant: 'primary', disabled: '$data.auth.pending' },
                on: { click: { type: 'login', method: 'totp' } },
              },
            ],
          },
        ],
      },
    ],
  },
};

export const accountPage: PageSchema = {
  id: 'account',
  route: '/account',
  title: '账号',
  description: '查看登录状态、绑定 TOTP 动态码登录、手动同步收藏与历史，并管理社区共享授权。',
  data: [
    { id: 'auth', source: 'auth.read', params: {} },
    { id: 'communityShare', source: 'community.shareSettings', params: {}, optional: true },
  ],
  layout: {
    type: 'page',
    children: [
      {
        type: 'empty',
        when: { path: 'data.auth.status', op: 'neq', value: 'authenticated' },
        props: { message: '尚未登录，请先登录后再管理账号。' },
      },
      {
        type: 'section',
        props: { title: '当前账号' },
        when: { path: 'data.auth.status', op: 'eq', value: 'authenticated' },
        children: [
          { type: 'heading', props: { text: '{$data.auth.user.username}', level: 2 } },
          { type: 'badge', props: { text: '{$data.auth.user.role}', tone: 'accent' } },
          {
            type: 'button',
            props: { label: '立即同步收藏与历史', variant: 'secondary', disabled: '$data.auth.pending' },
            on: { click: { type: 'sync-library' } },
          },
          {
            type: 'button',
            props: { label: '退出登录', variant: 'ghost', disabled: '$data.auth.pending' },
            on: { click: { type: 'logout' } },
          },
        ],
      },
      {
        type: 'section',
        props: { title: 'TOTP 动态码登录', description: '绑定后可使用 Google Authenticator 的 6 位码独立登录，无需密码。' },
        when: [
          { path: 'data.auth.status', op: 'eq', value: 'authenticated' },
          { path: 'data.auth.totp.available', op: 'eq', value: true },
        ],
        children: [
          {
            type: 'button',
            props: { label: '生成 TOTP 密钥', variant: 'primary', disabled: '$data.auth.pending' },
            when: { path: 'data.auth.user.totpEnabled', op: 'eq', value: false },
            on: { click: { type: 'totp-setup' } },
          },
          {
            type: 'text',
            props: { text: '密钥：{$data.auth.setup.secret}', tone: 'muted' },
            when: { path: 'data.auth.setup.secret', op: 'notEmpty' },
          },
          {
            type: 'text-field',
            props: { label: '输入 6 位动态码确认绑定', value: '$data.auth.form.code', placeholder: '6 位数字', submitOnEnter: true },
            when: { path: 'data.auth.setup.secret', op: 'notEmpty' },
            on: {
              commit: { type: 'set-auth', key: 'code', value: '{$event.value}' },
              submit: { type: 'totp-enable' },
            },
          },
          {
            type: 'button',
            props: { label: '确认启用', variant: 'primary', disabled: '$data.auth.pending' },
            when: { path: 'data.auth.setup.secret', op: 'notEmpty' },
            on: { click: { type: 'totp-enable' } },
          },
          {
            type: 'button',
            props: { label: '关闭 TOTP 登录', variant: 'danger', disabled: '$data.auth.pending' },
            when: { path: 'data.auth.user.totpEnabled', op: 'eq', value: true },
            on: { click: { type: 'totp-disable' } },
          },
        ],
      },
      {
        type: 'section',
        props: {
          title: '社区共享',
          description: '由你决定是否把收藏或观看历史发布到社区；不会公开用户名、账号 ID 或精确观看时间。',
        },
        when: [
          { path: 'data.auth.status', op: 'eq', value: 'authenticated' },
          { path: 'data.communityShare.available', op: 'eq', value: true },
        ],
        children: [
          {
            type: 'toggle',
            props: {
              label: '共享我的收藏',
              hint: '发布收藏剧列表；可随时撤销。',
              value: '$data.communityShare.favoriteEnabled',
            },
            on: {
              change: {
                type: 'community-consent',
                query: { dataset: 'library.favorite' },
                value: '{$event.value}',
              },
            },
          },
          {
            type: 'toggle',
            props: {
              label: '共享我的观看历史',
              hint: '只发布剧集与按天分桶的时间，不发布具体集数。',
              value: '$data.communityShare.historyEnabled',
            },
            on: {
              change: {
                type: 'community-consent',
                query: { dataset: 'library.history' },
                value: '{$event.value}',
              },
            },
          },
          {
            type: 'text-field',
            props: {
              label: '社区昵称',
              value: '$data.communityShare.alias',
              placeholder: '观众',
              hint: '仅用于社区展示，默认由随机短码生成。',
            },
            on: {
              commit: { type: 'community-alias', value: '{$event.value}' },
            },
          },
          {
            type: 'button',
            props: { label: '撤销收藏共享', variant: 'ghost' },
            when: { path: 'data.communityShare.favoriteEnabled', op: 'eq', value: true },
            on: {
              click: { type: 'community-revoke', query: { dataset: 'library.favorite' } },
            },
          },
          {
            type: 'button',
            props: { label: '撤销历史共享', variant: 'ghost' },
            when: { path: 'data.communityShare.historyEnabled', op: 'eq', value: true },
            on: {
              click: { type: 'community-revoke', query: { dataset: 'library.history' } },
            },
          },
        ],
      },
    ],
  },
};

export const adminPage: PageSchema = {
  id: 'admin',
  route: '/admin',
  title: '后台管理',
  description: '管理员可查看所有用户，并管理指定用户的收藏与观看历史。',
  data: [
    { id: 'users', source: 'admin.users', params: { userId: '{$route.query.userId}' } },
    { id: 'community', source: 'admin.community', params: {}, optional: true },
  ],
  layout: {
    type: 'page',
    children: [
      {
        type: 'empty',
        when: { path: 'data.users.allowed', op: 'eq', value: false },
        props: { message: '需要管理员权限才能访问后台。' },
      },
      {
        type: 'section',
        props: { title: '用户列表', description: '点击一行查看收藏与历史；可删除其他用户及其数据。' },
        when: { path: 'data.users.allowed', op: 'eq', value: true },
        children: [
          {
            type: 'data-table',
            props: {
              columns: [
                { key: 'username', label: '用户名' },
                { key: 'role', label: '角色' },
                { key: 'id', label: 'ID' },
              ],
              rows: '$data.users.items',
              emptyMessage: '暂无用户',
              removable: true,
              currentUserId: '$data.users.currentUserId',
            },
            on: {
              select: { type: 'navigate', to: '/admin', query: { userId: '{$event.id}' } },
              remove: { type: 'admin-delete-user' },
            },
          },
        ],
      },
      {
        type: 'section',
        props: { title: '数据库迁移', description: '用户库版本化迁移状态；新版本上线后如出现待执行项，可在此手动应用。' },
        when: { path: 'data.users.allowed', op: 'eq', value: true },
        children: [
          {
            type: 'text',
            props: { text: '当前版本：{$data.users.migrations.current}', tone: 'muted' },
          },
          {
            type: 'stack',
            props: { gap: 'sm' },
            children: [
              { type: 'heading', props: { text: '已应用迁移', level: 3 } },
              {
                type: 'text',
                repeat: { over: '$data.users.migrations.applied', as: 'item' },
                props: { text: '{$item}', tone: 'muted' },
              },
              { type: 'text', props: { text: '无', tone: 'muted' }, when: { path: 'data.users.migrations.applied', op: 'empty' } },
            ],
          },
          {
            type: 'stack',
            props: { gap: 'sm' },
            when: { path: 'data.users.migrations.pending', op: 'notEmpty' },
            children: [
              { type: 'heading', props: { text: '待执行迁移', level: 3 } },
              {
                type: 'text',
                repeat: { over: '$data.users.migrations.pending', as: 'item' },
                props: { text: '{$item}', tone: 'muted' },
              },
              {
                type: 'button',
                props: { label: '执行迁移', variant: 'primary' },
                on: { click: { type: 'run-migrations' } },
              },
            ],
          },
        ],
      },
      {
        type: 'section',
        props: { title: '用户收藏', description: '点 ✕ 删除该用户的单条收藏。' },
        when: [
          { path: 'data.users.allowed', op: 'eq', value: true },
          { path: 'route.query.userId', op: 'notEmpty' },
        ],
        children: [
          {
            type: 'history-timeline',
            props: {
              items: '$data.users.library.favorites',
              emptyMessage: '该用户暂无收藏',
              removeTitle: '删除这条收藏',
            },
            on: {
              remove: {
                type: 'admin-remove',
                to: '{$event.seriesId}',
                query: { userId: '{$route.query.userId}', kind: '{$event.kind}' },
              },
            },
          },
        ],
      },
      {
        type: 'section',
        props: { title: '用户历史', description: '点 ✕ 删除该用户的单条历史。' },
        when: [
          { path: 'data.users.allowed', op: 'eq', value: true },
          { path: 'route.query.userId', op: 'notEmpty' },
        ],
        children: [
          {
            type: 'history-timeline',
            props: {
              items: '$data.users.library.history',
              emptyMessage: '该用户暂无历史',
              removeTitle: '删除这条历史',
            },
            on: {
              remove: {
                type: 'admin-remove',
                to: '{$event.seriesId}',
                query: { userId: '{$route.query.userId}', kind: '{$event.kind}' },
              },
            },
          },
        ],
      },
      {
        type: 'section',
        props: {
          title: '社区配置',
          description: '实例级配置保存在 community.sqlite；环境变量仅作为首次启动默认值。',
        },
        when: [
          { path: 'data.community.allowed', op: 'eq', value: true },
          { path: 'data.community.config', op: 'truthy' },
        ],
        children: [
          {
            type: 'toggle',
            props: {
              label: '启用社区模块',
              hint: '开启后立即启动发现与发布定时任务。',
              value: '$data.community.config.enabled',
            },
            on: {
              change: { type: 'save-community-config', key: 'enabled', value: '{$event.value}' },
            },
          },
          {
            type: 'text-field',
            props: {
              label: '种子节点',
              value: '$data.community.config.seedsText',
              placeholder: 'https://a.example.com,https://b.example.com',
              hint: '逗号分隔的 HTTPS 地址；提交后自动规范化。',
            },
            on: {
              commit: { type: 'save-community-config', key: 'seeds', value: '{$event.value}' },
            },
          },
          {
            type: 'text-field',
            props: {
              label: 'Tracker 列表',
              value: '$data.community.config.trackersText',
              placeholder: 'https://tracker-a.example.com,https://tracker-b.example.com',
              hint: '逗号分隔的 HTTPS tracker 地址；每个实例都可作为 tracker。',
            },
            on: {
              commit: { type: 'save-community-config', key: 'trackers', value: '{$event.value}' },
            },
          },
          {
            type: 'text-field',
            props: {
              label: 'Trackerlist URL',
              value: '$data.community.config.trackersUrl',
              placeholder: 'https://example.com/community/trackers.json',
              hint: '动态拉取 tracker 列表；失败时使用上次缓存。',
            },
            on: {
              commit: { type: 'save-community-config', key: 'trackersUrl', value: '{$event.value}' },
            },
          },
          {
            type: 'text-field',
            props: {
              label: '对外 HTTPS 地址',
              value: '$data.community.config.publicBaseUrl',
              placeholder: 'https://your-domain.example.com',
              hint: '留空时其他实例无法主动发现本实例。',
            },
            on: {
              commit: { type: 'save-community-config', key: 'publicBaseUrl', value: '{$event.value}' },
            },
          },
          {
            type: 'text-field',
            props: {
              label: '发现间隔（毫秒）',
              value: '$data.community.config.gossipIntervalMs',
              hint: '最小 30000，最大 3600000。',
            },
            on: {
              commit: { type: 'save-community-config', key: 'gossipIntervalMs', value: '{$event.value}' },
            },
          },
          {
            type: 'text-field',
            props: {
              label: '发布间隔（毫秒）',
              value: '$data.community.config.publishIntervalMs',
              hint: '最小 30000，最大 3600000。',
            },
            on: {
              commit: { type: 'save-community-config', key: 'publishIntervalMs', value: '{$event.value}' },
            },
          },
        ],
      },
    ],
  },
};

export const communityPage: PageSchema = {
  id: 'community',
  route: '/community',
  title: '社区',
  description: '发现同项目部署，并查看用户授权发布的收藏与观看历史。',
  data: [
    { id: 'instances', source: 'community.instances', params: {}, optional: true },
    {
      id: 'feed',
      source: 'community.feed',
      params: { dataset: '{$route.query.dataset}', limit: 50 },
      optional: true,
    },
  ],
  layout: {
    type: 'page',
    children: [
      {
        type: 'section',
        props: { title: '已发现实例', description: '由多种子 HTTPS Gossip 发现的同项目部署。' },
        children: [
          {
            type: 'data-table',
            props: {
              columns: [
                { key: 'instanceId', label: '实例 ID' },
                { key: 'version', label: '版本' },
                { key: 'schemaVersion', label: 'Schema' },
                { key: 'lastSeen', label: '最近在线' },
              ],
              rows: '$data.instances.items',
              emptyMessage: '暂无已发现实例，请配置 COMMUNITY_SEEDS 后重试。',
            },
          },
        ],
      },
      {
        type: 'section',
        props: { title: '社区动态', description: '只显示其他用户主动授权发布的数据。' },
        children: [
          {
            type: 'select',
            props: {
              label: '数据集',
              value: '$route.query.dataset',
              options: [
                { value: 'library.favorite', label: '收藏' },
                { value: 'library.history', label: '观看历史' },
              ],
            },
            on: {
              change: { type: 'navigate', to: '/community', query: { dataset: '{$event.value}' } },
            },
          },
          {
            type: 'data-table',
            props: {
              columns: [
                { key: 'subjectId', label: '社区用户' },
                { key: 'instanceId', label: '来源实例' },
                { key: 'title', label: '剧集' },
                { key: 'bucketedAt', label: '日期' },
              ],
              rows: '$data.feed.items',
              emptyMessage: '暂无社区动态，或当前实例的社区模块未开启。',
            },
          },
        ],
      },
    ],
  },
};

export const pageSchemas: PageSchema[] = [
  homePage,
  catalogPage,
  searchPage,
  detailPage,
  playPage,
  libraryPage,
  editorPage,
  settingsPage,
  loginPage,
  registerPage,
  accountPage,
  adminPage,
  communityPage,
];

export function getPageSchema(id: string): PageSchema | undefined {
  return pageSchemas.find((page) => page.id === id || page.route === id);
}
