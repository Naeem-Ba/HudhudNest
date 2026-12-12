import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: path.resolve(__dirname, '..'), workers: 1, retries: 0, reporter: [['list']], outputDir: process.env['E2E_OUT'] ?? '/tmp/e2e/results',
  use: { baseURL: process.env['E2E_BASE_URL'] ?? 'http://localhost:4310', ignoreHTTPSErrors: true, launchOptions: { executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] } },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }]
});
