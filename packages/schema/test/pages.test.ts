import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SchemaNode } from '../src/types.js';
import { pageSchemas } from '../src/pages.js';

function findNode(nodes: readonly SchemaNode[] | undefined, type: string): SchemaNode | null {
  for (const node of nodes ?? []) {
    if (node.type === type) return node;
    const found = findNode(node.children as readonly SchemaNode[] | undefined, type);
    if (found) return found;
  }
  return null;
}

function findButton(nodes: readonly SchemaNode[] | undefined, label: string): SchemaNode | null {
  for (const node of nodes ?? []) {
    if (node.type === 'button' && node.props?.label === label) return node;
    const found = findButton(node.children as readonly SchemaNode[] | undefined, label);
    if (found) return found;
  }
  return null;
}

function findNodeByWhen(nodes: readonly SchemaNode[] | undefined, path: string): SchemaNode | null {
  for (const node of nodes ?? []) {
    const when = node.when;
    if (when && !Array.isArray(when) && when.path === path) return node;
    const found = findNodeByWhen(node.children as readonly SchemaNode[] | undefined, path);
    if (found) return found;
  }
  return null;
}

test('detail page 返回发现 navigates home instead of using history back', () => {
  const detail = pageSchemas.find((page) => page.id === 'detail');
  assert.ok(detail, 'detail page exists');

  const button = findButton(detail.layout.children as SchemaNode[], '返回发现');
  assert.ok(button, 'button exists');
  assert.deepEqual(button.on?.click, { type: 'navigate', to: '/' });
});

test('detail page binds sequels data source to the current route series', () => {
  const detail = pageSchemas.find((page) => page.id === 'detail');
  assert.ok(detail, 'detail page exists');

  const spec = detail.data.find((item) => item.id === 'sequels');
  assert.ok(spec, 'sequels data source exists');
  assert.equal(spec.source, 'detail.sequels');
  assert.deepEqual(spec.params, { seriesId: '{$route.params.id}' });
});

test('detail page groups related videos into sequels/prequels then same series', () => {
  const detail = pageSchemas.find((page) => page.id === 'detail');
  assert.ok(detail, 'detail page exists');

  const button = findButton(detail.layout.children as SchemaNode[], '相关视频');
  assert.ok(button, '相关视频 button exists');
  assert.equal((button.on?.click as { type: string } | undefined)?.type, 'find-sequels');

  const section = (detail.layout.children as SchemaNode[]).find(
    (node) => node.type === 'section' && node.props?.title === '相关视频',
  );
  assert.ok(section, '相关视频 section exists');
  const grids = (section.children as SchemaNode[]).filter((node) => node.type === 'grid');
  assert.equal(grids.length, 2, 'two grids: related first, sameSeries second');
  assert.deepEqual(
    grids.map((grid) => ((grid.children as SchemaNode[])[0]?.repeat as { over: string }).over),
    ['$data.sequels.related', '$data.sequels.sameSeries'],
  );
});

test('detail page surfaces the episode-list fallback notice', () => {
  const detail = pageSchemas.find((page) => page.id === 'detail');
  assert.ok(detail, 'detail page exists');

  let notice: SchemaNode | null = null;
  const walk = (nodes: readonly SchemaNode[]): void => {
    for (const node of nodes) {
      if (node.type === 'text' && node.props?.text === '$data.detail.episodeListFallback') {
        notice = node;
        return;
      }
      walk((node.children ?? []) as readonly SchemaNode[]);
      if (notice) return;
    }
  };
  walk(detail.layout.children as SchemaNode[]);

  assert.ok(notice, 'fallback text node exists');
  assert.deepEqual(notice!.when, { path: 'data.detail.episodeListFallback', op: 'notEmpty' });
});

test('detail page hands its detail snapshot to the play page', () => {
  const detail = pageSchemas.find((page) => page.id === 'detail');
  assert.ok(detail, 'detail page exists');

  const resumeSource = detail.data?.find((spec) => spec.id === 'resume');
  assert.deepEqual(resumeSource, {
    id: 'resume',
    source: 'detail.resume',
    params: { seriesId: '{$route.params.id}', source: '$settings.source' },
  });

  const playButton = findButton(detail.layout.children as SchemaNode[], '$data.resume.label');
  assert.ok(playButton, 'resume-aware play button exists');
  assert.deepEqual(playButton.on?.click, {
    type: 'navigate',
    to: '/play/{$data.detail.seriesId}/{$data.resume.vid}',
    query: { from: 'detail' },
    handoff: true,
  });

  const grid = findNode(detail.layout.children as SchemaNode[], 'episode-grid');
  assert.ok(grid, 'episode-grid exists');
  const select = grid.on?.select as { handoff?: boolean } | undefined;
  assert.equal(select?.handoff, true, 'episode selection carries the hand-off');
});

test('play page keeps the hand-off when selecting another episode', () => {
  const play = pageSchemas.find((page) => page.id === 'play');
  assert.ok(play, 'play page exists');

  const grid = findNode(play.layout.children as SchemaNode[], 'episode-grid');
  assert.ok(grid, 'episode-grid exists');
  const select = grid.on?.select as { handoff?: boolean } | undefined;
  assert.equal(select?.handoff, true, 'in-page episode switch carries the hand-off');
});

test('play page plays the next episode when the player fires ended', () => {
  const play = pageSchemas.find((page) => page.id === 'play');
  assert.ok(play, 'play page exists');

  const videoPlayer = findNode(play.layout.children as SchemaNode[], 'video-player');
  assert.ok(videoPlayer, 'video-player node exists');
  assert.deepEqual(videoPlayer.on?.ended, { type: 'play-next' });
});

test('play page exposes a playback rate picker bound to settings', () => {
  const play = pageSchemas.find((page) => page.id === 'play');
  assert.ok(play, 'play page exists');

  const videoPlayer = findNode(play.layout.children as SchemaNode[], 'video-player');
  assert.ok(videoPlayer, 'video-player node exists');
  assert.equal(videoPlayer.props?.rate, '$settings.playbackRate');

  const picker = findNode(play.layout.children as SchemaNode[], 'select');
  assert.ok(picker, 'select node exists');
  assert.equal(picker.props?.label, '倍速');
  assert.equal(picker.props?.variant, 'inline');
  assert.equal(picker.class, 'shrink-0');
  assert.equal(picker.props?.value, '$settings.playbackRate');
  assert.deepEqual(picker.on?.change, {
    type: 'set',
    key: 'playbackRate',
    value: '{$event.value}',
  });

  const options = picker.props?.options as Array<{ value: string; label: string }>;
  assert.deepEqual(
    options.map((option) => option.value),
    ['0.75', '1', '1.25', '1.5', '2'],
  );
});

test('play page warns when playback continues on a stale source', () => {
  const play = pageSchemas.find((page) => page.id === 'play');
  assert.ok(play, 'play page exists');

  const badge = findNodeByWhen(play.layout.children as SchemaNode[], 'data.play.stale');
  assert.ok(badge, 'stale badge exists');
  assert.equal(badge.type, 'badge');
  assert.equal(badge.props?.tone, 'warning');
});

test('home page switches category via ?tab= query and gates each section', () => {
  const home = pageSchemas.find((page) => page.id === 'home');
  assert.ok(home, 'home page exists');

  const tabBar = findNode(home.layout.children as SchemaNode[], 'tab-bar');
  assert.ok(tabBar, 'tab-bar node exists');
  const tabs = tabBar.props?.tabs as Array<{ value: string; label: string }>;
  assert.deepEqual(
    tabs.map((item) => item.value),
    ['new', 'hot', 'real', 'comic', 'ai'],
    'tab values are new/hot/real/comic/ai',
  );
  assert.equal(tabBar.props?.active, '$route.query.tab');
  assert.deepEqual(tabBar.on?.change, {
    type: 'navigate',
    to: '/',
    query: { tab: '{$event.value}' },
  });

  // 5 个 section：近期上新 + 4 个分类，各自按 ?tab= 门控
  const sections = (home.layout.children as SchemaNode[]).filter((node) => node.type === 'section');
  assert.equal(sections.length, 5, 'home has 5 sections, one per tab');

  const notOthers = (others: string[]) =>
    others.map((op) => ({ path: 'route.query.tab', op: 'neq', value: op }));

  const newSec = sections.find((node) => node.props?.title === '近期上新');
  const hot = sections.find((node) => node.props?.title === '热播总榜');
  const real = sections.find((node) => node.props?.title === '真人短剧');
  const comic = sections.find((node) => node.props?.title === '漫剧');
  const ai = sections.find((node) => node.props?.title === 'AI 短剧');
  assert.ok(newSec && hot && real && comic && ai, '5 tab sections exist');
  // 近期上新为默认 tab：非 hot/real/comic/ai（含未设 ?tab=）
  assert.deepEqual(newSec.when, notOthers(['hot', 'real', 'comic', 'ai']));
  assert.deepEqual(hot.when, { path: 'route.query.tab', op: 'eq', value: 'hot' });
  assert.deepEqual(real.when, { path: 'route.query.tab', op: 'eq', value: 'real' });
  assert.deepEqual(comic.when, { path: 'route.query.tab', op: 'eq', value: 'comic' });
  assert.deepEqual(ai.when, { path: 'route.query.tab', op: 'eq', value: 'ai' });

  // 每个 section 对应一个数据源，且数据源门控与 section 一致
  const specs = home.data;
  assert.equal(specs.length, 5, '5 data sources, one per tab');
  const newSpec = specs.find((spec) => spec.id === 'newReleases');
  assert.equal(newSpec?.source, 'catalog.newReleases');
  assert.deepEqual(newSpec?.when, notOthers(['hot', 'real', 'comic', 'ai']));
  for (const [id, value] of [
    ['rankings', 'hot'],
    ['real', 'real'],
    ['comic', 'comic'],
    ['ai', 'ai'],
  ] as const) {
    const spec = specs.find((s) => s.id === id);
    assert.equal(spec?.source, 'catalog.list', `data source ${id}`);
    assert.deepEqual(spec?.when, { path: 'route.query.tab', op: 'eq', value });
  }

  // 每个 section 的 actions slot 里都有一个「更多」按钮，跳转到 /catalog?category=<tab value>
  for (const [title, category] of [
    ['近期上新', 'new'],
    ['热播总榜', 'hot'],
    ['真人短剧', 'real'],
    ['漫剧', 'comic'],
    ['AI 短剧', 'ai'],
  ] as const) {
    const section = sections.find((node) => node.props?.title === title);
    assert.ok(section, `section ${title} exists`);
    const actions = section.slots?.actions as SchemaNode | undefined;
    assert.ok(actions, `section ${title} has an actions slot`);
    assert.equal(actions?.type, 'button');
    assert.equal(actions?.props?.label, '更多');
    assert.deepEqual(actions?.on?.click, {
      type: 'navigate',
      to: '/catalog',
      query: { category },
    });
  }
});

test('catalog page lists a category with pagination and a 更多 entry point', () => {
  const catalog = pageSchemas.find((page) => page.id === 'catalog');
  assert.ok(catalog, 'catalog page exists');
  assert.equal(catalog.route, '/catalog');

  // 5 个数据源：4 个可分页分类（catalog.list）+ 近期上新（catalog.newReleases）
  const specs = catalog.data;
  assert.equal(specs.length, 5, '5 data sources, one per category');
  for (const [id, category, value] of [
    ['hot', 'hot-drama', 'hot'],
    ['real', 'real-drama', 'real'],
    ['comic', 'comic-drama', 'comic'],
    ['ai', 'ai-drama', 'ai'],
  ] as const) {
    const spec = specs.find((s) => s.id === id);
    assert.equal(spec?.source, 'catalog.list', `data source ${id}`);
    assert.equal(spec?.params?.category, category, `category ${id}`);
    assert.equal(spec?.params?.page, '$route.query.page', `page binding ${id}`);
    assert.deepEqual(spec?.when, { path: 'route.query.category', op: 'eq', value });
  }
  const newSpec = specs.find((s) => s.id === 'new');
  assert.equal(newSpec?.source, 'catalog.newReleases');
  assert.deepEqual(newSpec?.when, { path: 'route.query.category', op: 'eq', value: 'new' });

  // 5 个 section（4 可分页 + 近期上新），各自按 ?category= 门控
  const sections = (catalog.layout.children as SchemaNode[]).filter((node) => node.type === 'section');
  assert.equal(sections.length, 5, 'catalog has 5 sections, one per category');
  for (const [title, value] of [
    ['热播总榜', 'hot'],
    ['真人短剧', 'real'],
    ['漫剧', 'comic'],
    ['AI 短剧', 'ai'],
    ['近期上新', 'new'],
  ] as const) {
    const section = sections.find((node) => node.props?.title === title);
    assert.ok(section, `catalog section ${title} exists`);
    assert.deepEqual(section?.when, { path: 'route.query.category', op: 'eq', value });
  }

  // 4 个可分页分类各自带一个 pagination 节点
  for (const [id, value] of [
    ['hot', 'hot'],
    ['real', 'real'],
    ['comic', 'comic'],
    ['ai', 'ai'],
  ] as const) {
    const section = sections.find((node) => node.props?.title === { hot: '热播总榜', real: '真人短剧', comic: '漫剧', ai: 'AI 短剧' }[id]);
    const pagination = findNode(section?.children as SchemaNode[] | undefined, 'pagination');
    assert.ok(pagination, `section ${id} has pagination`);
    assert.equal(pagination?.props?.totalPages, `$data.${id}.totalPages`);
    assert.deepEqual(pagination?.on?.change, {
      type: 'navigate',
      to: '/catalog',
      query: { category: value, page: '{$event.page}' },
    });
  }

  // 近期上新 section 没有 pagination（数据源不支持分页）
  const newSection = sections.find((node) => node.props?.title === '近期上新');
  assert.equal(findNode(newSection?.children as SchemaNode[] | undefined, 'pagination'), null);
});

test('library page shows favorites and history as tabbed timelines', () => {
  const library = pageSchemas.find((page) => page.id === 'library');
  assert.ok(library, 'library page exists');
  assert.equal(pageSchemas.some((page) => page.id === 'history'), false, 'history page removed');

  const readSpec = library.data.find((spec) => spec.id === 'library');
  assert.ok(readSpec, 'library.read data source exists');
  assert.deepEqual(readSpec.params, { tab: '$route.query.tab' }, 'tab query drives activeTab');

  const tabBar = findNode(library.layout.children as SchemaNode[], 'tab-bar');
  assert.ok(tabBar, 'tab-bar node exists');
  const tabs = tabBar.props?.tabs as Array<{ value: string; label: string }>;
  assert.deepEqual(
    tabs.map((item) => item.value),
    ['favorites', 'history'],
  );
  assert.deepEqual(
    tabs.map((item) => item.label),
    ['收藏', '历史'],
  );
  assert.equal(tabBar.props?.active, '$data.library.activeTab');
  assert.deepEqual(tabBar.on?.change, {
    type: 'navigate',
    to: '/library',
    query: { tab: '{$event.value}' },
  });

  const sections = (library.layout.children as SchemaNode[]).filter((node) => node.type === 'section');
  assert.equal(sections.length, 2, 'no standalone updates section');
  const favorites = sections.find((node) => node.props?.title === '我的收藏');
  const history = sections.find((node) => node.props?.title === '最近观看');
  assert.ok(favorites && history, 'two timeline sections exist');
  assert.deepEqual(favorites.when, { path: 'data.library.activeTab', op: 'eq', value: 'favorites' });
  assert.deepEqual(history.when, { path: 'data.library.activeTab', op: 'eq', value: 'history' });

  const checkAction = favorites.slots?.actions as SchemaNode | undefined;
  assert.ok(checkAction, 'check-updates button lives in favorites section actions');
  assert.equal(checkAction.type, 'button');
  assert.equal(checkAction.props?.label, '检查更新');
  assert.deepEqual(checkAction.on?.click, { type: 'check-updates' });

  const updateStack = findNode(favorites.children as SchemaNode[], 'stack');
  assert.ok(updateStack, 'updates hint lives inside favorites section');
  assert.deepEqual(updateStack.when, { path: 'data.updates.hasUpdates', op: 'truthy' });
  const updateHeading = findNode(updateStack.children as SchemaNode[], 'heading');
  assert.equal(updateHeading?.props?.text, '追剧更新');
  assert.equal(updateHeading?.props?.level, 3);

  const timelines = [
    findNode(favorites.children as SchemaNode[], 'history-timeline'),
    findNode(history.children as SchemaNode[], 'history-timeline'),
  ];
  assert.deepEqual(
    timelines.map((node) => node?.props?.items),
    ['$data.library.favorites.items', '$data.library.history.items'],
  );
  const removeType = (node: SchemaNode | null): string | undefined => {
    const action = node?.on?.remove;
    return Array.isArray(action) ? action[0]?.type : action?.type;
  };
  const openTo = (node: SchemaNode | null): string | undefined => {
    const action = node?.on?.open;
    return Array.isArray(action) ? action[0]?.to : action?.to;
  };
  assert.deepEqual(timelines.map(removeType), ['remove-favorite', 'remove-history']);
  assert.deepEqual(timelines.map(openTo), ['/detail/{$event.seriesId}', '/detail/{$event.seriesId}']);
});

test('user module pages register login, TOTP and admin actions', () => {
  assert.deepEqual(pageSchemas.slice(-5).map((page) => page.id), ['login', 'register', 'account', 'admin', 'community']);

  const register = pageSchemas.find((page) => page.id === 'register');
  assert.ok(register, 'register page exists');
  const registerJson = JSON.stringify(register.layout);
  assert.ok(registerJson.includes('"type":"register"'), 'register action exists');
  assert.ok(registerJson.includes('"disabled":"$data.auth.pending"'), 'register button shows loading state');
  assert.ok(registerJson.includes('"submitOnEnter":true'), 'register fields submit on Enter');
  assert.ok(registerJson.includes('"submit":{"type":"register"}'), 'register submit action exists');

  const login = pageSchemas.find((page) => page.id === 'login');
  assert.ok(login, 'login page exists');
  const loginJson = JSON.stringify(login.layout);
  assert.ok(loginJson.includes('"type":"login"'), 'login action exists');
  assert.ok(loginJson.includes('"method":"password"'), 'password login button exists');
  assert.ok(loginJson.includes('"method":"totp"'), 'TOTP login button exists');
  assert.ok(loginJson.includes('"disabled":"$data.auth.pending"'), 'login buttons show loading state');
  assert.ok(loginJson.includes('"submitOnEnter":true'), 'login fields submit on Enter');
  assert.ok(loginJson.includes('"submit":{"type":"login","method":"password"}'), 'password login submit action exists');

  const account = pageSchemas.find((page) => page.id === 'account');
  assert.ok(account, 'account page exists');
  const accountJson = JSON.stringify(account.layout);
  assert.ok(accountJson.includes('"type":"totp-setup"'), 'TOTP setup action exists');
  assert.ok(accountJson.includes('"type":"sync-library"'), 'manual sync action exists');

  const admin = pageSchemas.find((page) => page.id === 'admin');
  assert.ok(admin, 'admin page exists');
  const adminJson = JSON.stringify(admin.layout);
  assert.ok(adminJson.includes('"type":"admin-remove"'), 'admin remove action exists');
  assert.ok(adminJson.includes('"type":"run-migrations"'), 'migration action exists');
  assert.ok(adminJson.includes('"type":"admin-delete-user"'), 'admin delete user action exists');
});

test('community page registers discovery, feed and consent actions', () => {
  const community = pageSchemas.find((page) => page.id === 'community');
  assert.ok(community, 'community page exists');
  assert.deepEqual(community.data.map((item) => item.source), ['community.instances', 'community.feed']);

  const layout = JSON.stringify(community.layout);
  assert.ok(layout.includes('"type":"data-table"'), 'community tables exist');
  assert.ok(layout.includes('$data.instances.items'), 'instance data is bound');
  assert.ok(layout.includes('$data.feed.items'), 'feed data is bound');

  const account = pageSchemas.find((page) => page.id === 'account');
  assert.ok(account, 'account page exists');
  const accountLayout = JSON.stringify(account.layout);
  assert.ok(accountLayout.includes('"type":"community-consent"'), 'consent action exists');
  assert.ok(accountLayout.includes('"type":"community-revoke"'), 'revoke action exists');

  const admin = pageSchemas.find((page) => page.id === 'admin');
  assert.ok(admin, 'admin page exists');
  assert.ok(admin.data.some((item) => item.source === 'admin.community'), 'admin community source exists');
  assert.ok(JSON.stringify(admin.layout).includes('"type":"save-community-config"'), 'config action exists');
});
