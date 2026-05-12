/** File: login_demo_account.e2e.js | Purpose: Verify extension email login with a provided demo account | Layer: Test/E2E | Domain: QA | Deps: @playwright/test */
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const { launchExtensionContext } = require('./helpers/launch_extension_context');

const SCREENSHOT_DIR = path.join(__dirname, 'debug-screenshots');
const EMAIL = process.env.FITLY_TEST_EMAIL || '';
const PASSWORD = process.env.FITLY_TEST_PASSWORD || '';

if (!fs.existsSync(SCREENSHOT_DIR)) fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

async function getExtensionId(context) {
  await new Promise(resolve => setTimeout(resolve, 2000));
  const workers = context.serviceWorkers();
  const workerUrl = workers[0]?.url() || '';
  const match = workerUrl.match(/chrome-extension:\/\/([^/]+)/);
  return match?.[1] || null;
}

async function waitForAuthState(context, email) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const worker = context.serviceWorkers()[0];
    if (worker) {
      const authState = await worker.evaluate(async () => chrome.runtime.sendMessage({ type: 'GET_AUTH_STATE' }));
      if (authState?.authenticated && (authState?.user?.email || '').toLowerCase() === email.toLowerCase()) {
        return authState;
      }
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  return null;
}

test.describe('Fitly Extension - Demo Account Login', () => {
  let context;
  let extensionId;

  test.beforeAll(async () => {
    test.skip(!EMAIL || !PASSWORD, 'FITLY_TEST_EMAIL and FITLY_TEST_PASSWORD are required');
    context = await launchExtensionContext();
    extensionId = await getExtensionId(context);
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test('logs in via sidebar and shows gems balance', async () => {
    test.skip(!extensionId, 'Extension ID unavailable');

    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/sidebar/index.html`, { timeout: 20_000 });

    await page.waitForSelector('#login-form', { timeout: 10_000 });
    const loginResponse = await page.evaluate(async ({ email, password }) => {
      return await chrome.runtime.sendMessage({
        type: 'EMAIL_LOGIN',
        data: { email, password },
      });
    }, { email: EMAIL, password: PASSWORD });
    expect(loginResponse?.success).toBe(true);
    const authState = await waitForAuthState(context, EMAIL);
    await page.waitForTimeout(2000);

    const uiState = await page.evaluate(() => ({
      gemsText: document.getElementById('gems-count')?.textContent?.trim() || '',
      menuEmail: document.getElementById('menu-email')?.textContent?.trim() || '',
      authHidden: document.getElementById('auth-section')?.classList.contains('hidden') || false,
      mainVisible: !document.getElementById('main-content')?.classList.contains('hidden'),
    }));

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'demo-account-login.png'),
      fullPage: true,
    });

    expect(authState).not.toBeNull();
    expect(authState?.success).toBe(true);
    expect(authState?.authenticated).toBe(true);
    expect((authState?.user?.email || '').toLowerCase()).toBe(EMAIL.toLowerCase());
    expect(Number(authState?.gemsBalance ?? authState?.profile?.gems_balance ?? -1)).toBeGreaterThanOrEqual(0);
    expect(uiState.authHidden).toBe(true);
    expect(uiState.mainVisible).toBe(true);
    expect(Number(uiState.gemsText)).toBeGreaterThanOrEqual(0);

    console.log('[Demo Login UI]', JSON.stringify(uiState, null, 2));
    console.log('[Demo Login Auth State]', JSON.stringify({
      authenticated: authState?.authenticated,
      email: authState?.user?.email,
      gemsBalance: authState?.gemsBalance ?? authState?.profile?.gems_balance,
    }, null, 2));
  });
});
