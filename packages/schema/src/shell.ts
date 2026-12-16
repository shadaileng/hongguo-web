export interface AppNavItem {
  label: string;
  to: string;
}

export const appNav: AppNavItem[] = [
  { label: '发现', to: '/' },
  { label: '搜索', to: '/search' },
  { label: '我的', to: '/library' },
  { label: '社区', to: '/community' },
  { label: '设置', to: '/settings' },
];
