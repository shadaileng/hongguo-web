import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    // CloudStudio / remote containers scan ports bound to all interfaces.
    host: '0.0.0.0',
    port: 5173,
    strictPort: false,
    // CloudStudio replaces the Host header with its own proxy domain.
    allowedHosts: true,
    proxy: {
      '/api': {
        target: process.env.BFF_URL ?? 'http://localhost:8787',
        changeOrigin: true,
      },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    rollupOptions: {
      output: {
        // Split vendor + shared chunks so the initial page load only pays for
        // the routes the user actually visits. Vue / Pinia are hoisted into a
        // single shared chunk that all route chunks reference.
        manualChunks: {
          'vue-vendor': ['vue', 'vue-router', 'pinia'],
        },
      },
    },
  },
});
