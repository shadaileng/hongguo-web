import type { Config } from 'tailwindcss';

export default {
  // Schema packages may carry layout classes (`class` on a node), so they must
  // be scanned too — otherwise schema-driven styles silently disappear.
  content: [
    './index.html',
    './src/**/*.{vue,ts}',
    '../../packages/schema/src/**/*.ts',
  ],
  theme: {
    extend: {
      colors: {
        app: 'var(--color-bg)',
        surface: 'var(--color-surface)',
        'surface-2': 'var(--color-surface-2)',
        line: 'var(--color-border)',
        ink: 'var(--color-fg)',
        muted: 'var(--color-muted)',
        accent: {
          DEFAULT: '#f43f5e',
          soft: 'rgba(244, 63, 94, 0.16)',
          strong: '#fb7185',
        },
      },
      boxShadow: {
        glow: '0 24px 60px -24px rgba(244, 63, 94, 0.45)',
        card: '0 18px 40px -24px rgba(2, 6, 23, 0.85)',
      },
      fontFamily: {
        sans: [
          'Inter',
          '"PingFang SC"',
          '"Microsoft YaHei"',
          'system-ui',
          '-apple-system',
          'sans-serif',
        ],
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(10px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
      },
      animation: {
        'fade-up': 'fade-up 0.45s ease both',
        shimmer: 'shimmer 1.6s linear infinite',
      },
    },
  },
  plugins: [],
} satisfies Config;
