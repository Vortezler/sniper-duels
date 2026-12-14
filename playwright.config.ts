import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/browser',
  workers: 1,
  timeout: 180000,
  use: {
    baseURL: 'http://127.0.0.1:5179/sniper-duels/',
    viewport: { width: 1280, height: 800 },
    channel: process.env.SNIPER_BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined),
  },
  webServer: [{ command: 'npm run dev', url: 'http://127.0.0.1:5179/sniper-duels/', reuseExistingServer: true }],
});
