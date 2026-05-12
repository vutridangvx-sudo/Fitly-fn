/** File: playwright.config.js | Purpose: Playwright E2E config for Chrome extension | Layer: Test | Domain: QA | Deps: @playwright/test */
// CommonJS format để tương thích với package.json không có "type":"module"
const { defineConfig, devices } = require('@playwright/test');
const path = require('path');

const EXTENSION_PATH = path.resolve(__dirname);

module.exports = defineConfig({
  // [Domain:Test] STEP 1: Chỉ quét tests/e2e để không conflict với vitest
  testDir: './tests/e2e',
  testMatch: '**/*.e2e.js',

  // [Domain:Test] STEP 2: Timeout & retry
  timeout: 30_000,
  retries: 0,
  workers: 1, // Extension tests phải chạy tuần tự

  reporter: [
    ['list'],
    ['html', { outputFolder: 'tests/e2e/reports', open: 'never' }],
  ],

  use: {
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    trace: 'on-first-retry',
  },

  projects: [
    {
      name: 'fitly-extension',
      use: {
        // [Domain:Test] STEP 3: Dùng chromium bundled, không phải Chrome hệ thống
        ...devices['Desktop Chrome'],
        channel: undefined,
        launchOptions: {
          args: [
            `--disable-extensions-except=${EXTENSION_PATH}`,
            `--load-extension=${EXTENSION_PATH}`,
            '--no-sandbox',
            '--disable-setuid-sandbox',
          ],
          headless: false,
        },
      },
    },
  ],
});
