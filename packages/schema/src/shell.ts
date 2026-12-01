export interface AppNavItem {
  label: string;
  to: string;
}

export const appNav: AppNavItem[] = [
  { label: '发现', to: '/' },
  { label: '搜索', to: '/search' },
  { label: '历史', to: '/history' },
  { label: '设置', to: '/settings' },
];
