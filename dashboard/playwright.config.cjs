const path = require('node:path');
const { defineConfig, devices } = require('@playwright/test');

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3000';
const dashboardDir = __dirname;
const alanDir = path.resolve(dashboardDir, '..');
const alanWorkspace = path.join(alanDir, 'test-workspace', 'e2e-run');

module.exports = defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  expect: {
    timeout: 10_000,
  },
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
    video: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : [
      {
        command: `ALAN_WORKSPACE_ROOT=${alanWorkspace} ALAN_SERVICE_KEY=dev-local-key npm run dev`,
        cwd: alanDir,
        url: 'http://127.0.0.1:7088/api/v1/health',
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
      {
        command: 'ALAN_API_BASE_URL=http://127.0.0.1:7088 ALAN_API_SERVICE_KEY=dev-local-key npm run dev',
        cwd: dashboardDir,
        url: `${baseURL}/chat`,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
    ],
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
