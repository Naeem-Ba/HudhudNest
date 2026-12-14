import { defineConfig, devices } from '@playwright/test';

/**
 * Protection tests for the home page and the shell around it (sticky header, search on the first screen, one
 * promotion per goal, no overflow, logo ratio, languages, visual baselines, basic quality).
 *
 *   npm run build:prod                 # the tests serve dist/HudhudNest/browser
 *   npm run test:home                  # runs everything in e2e/home
 *   npm run test:home:update           # ONLY by a person, after reviewing the diff: rewrites the visual baselines
 *
 * The API is stubbed in the browser (e2e/home/support/stub.ts): no backend, no network, no production data.
 * Visual baselines are never rewritten by a normal run (updateSnapshots: 'none').
 * Set PW_CHROMIUM=/path/to/chromium (and PW_NO_SANDBOX=1 where the sandbox is unavailable) to use a browser that is
 * already installed; otherwise Playwright's own Chromium (`npx playwright install chromium`) is used.
 */
const port = Number(process.env['E2E_HOME_PORT'] ?? 4311);

export default defineConfig({
  testDir: './e2e/home',
  testMatch: /.*\.spec\.ts/,
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFileName}/{arg}-{projectName}{ext}',
  fullyParallel: true,
  workers: process.env['CI'] ? 2 : 4,
  forbidOnly: !!process.env['CI'],
  retries: 0, // a protection test that needs a retry is hiding a flaky page.
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]] : [['list']],
  outputDir: process.env['E2E_OUT'] ?? 'test-results/home',
  updateSnapshots: 'none',
  expect: {
    toHaveScreenshot: { maxDiffPixelRatio: 0.02, animations: 'disabled', caret: 'hide' }
  },
  use: {
    baseURL: process.env['E2E_BASE_URL'] ?? `http://localhost:${port}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      executablePath: process.env['PW_CHROMIUM'] || undefined,
      args: process.env['PW_NO_SANDBOX'] ? ['--no-sandbox'] : []
    }
  },
  webServer: process.env['E2E_BASE_URL']
    ? undefined
    : {
        command: 'node e2e/home/support/serve-dist.mjs',
        url: `http://localhost:${port}/index.html`,
        reuseExistingServer: !process.env['CI'],
        timeout: 30_000
      },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }]
});
