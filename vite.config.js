import { defineConfig } from 'vite';
import { securityMeta } from './scripts/security-policy.mjs';

export default defineConfig(({ command }) => ({
  base: '/sniper-duels/',
  // Rapier's compat build carries its WebAssembly inline (most of the bundle), so one chunk is large.
  build: { license: true, target: 'es2022', chunkSizeWarningLimit: 6000 },
  worker: { format: 'es' },
  server: {
    host: '127.0.0.1',
    port: 5179,
    strictPort: true,
    watch: { ignored: ['**/test-results/**', '**/docs/**'] },
  },
  preview: { host: '127.0.0.1', port: 4179, strictPort: true },
  plugins: [{
    name: 'browser-security-policy',
    transformIndexHtml: {
      order: 'post',
      handler: html => securityMeta(html, command === 'serve' ? 5179 : null),
    },
  }],
}));
