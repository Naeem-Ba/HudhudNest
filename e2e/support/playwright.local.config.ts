import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: '/home/user/app/e2e', workers: 1, retries: 0, reporter: [['list']], outputDir: '/tmp/e2e/results',
  use: { baseURL: 'http://localhost:4310', ignoreHTTPSErrors: true, launchOptions: { executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] } },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }]
});
