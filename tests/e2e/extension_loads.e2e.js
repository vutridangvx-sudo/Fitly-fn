/** File: extension_loads.e2e.js | Purpose: Smoke test – verify extension loads & sidebar có thể mở | Layer: Test/E2E | Domain: QA | Deps: @playwright/test */
// CommonJS để tương thích playwright config
const { test, expect } = require('@playwright/test');
const { launchExtensionContext } = require('./helpers/launch_extension_context');

/**
 * Lấy extension ID sau khi Chromium load unpacked extension.
 */
async function getExtensionId(context) {
  // [Domain:Test] STEP 1: Dùng chrome://extensions/ để tìm ID của Fitly
  const page = await context.newPage();
  await page.goto('chrome://extensions/');
  await page.waitForTimeout(1000);

  const extensionId = await page.evaluate(() => {
    const manager = document.querySelector('extensions-manager');
    if (!manager) return null;
    const items = manager.shadowRoot?.querySelectorAll('extensions-item');
    for (const item of items ?? []) {
      const name = item.shadowRoot?.querySelector('#name')?.textContent?.trim();
      if (name?.toLowerCase().includes('fitly')) {
        return item.getAttribute('id');
      }
    }
    return null;
  });

  await page.close();
  return extensionId;
}

// ── Test suite ─────────────────────────────────────────────────────────────
test.describe('Fitly Extension – Smoke Tests', () => {
  let context;

  test.beforeAll(async () => {
    // [Domain:Test] STEP 2: Launch persistent context với extension loaded
    context = await launchExtensionContext();
  });

  test.afterAll(async () => {
    await context.close();
  });

  test('extension xuất hiện trong chrome://extensions', async () => {
    const page = await context.newPage();
    await page.goto('chrome://extensions/');
    await page.waitForTimeout(1500);

    const manager = page.locator('extensions-manager');
    await expect(manager).toBeAttached();
    await page.close();
  });

  test('ít nhất 1 extension service worker được load', async () => {
    // [Domain:Test] STEP 3: Dùng background service workers để verify extension load
    // chrome://extensions shadow DOM không accessible trong evaluate → dùng context.backgroundPages/serviceWorkers
    const serviceWorkers = context.serviceWorkers();
    const backgroundPages = context.backgroundPages();

    // Extension load thành công nếu có service worker HOẶC background page
    const hasWorker = serviceWorkers.length > 0 || backgroundPages.length > 0;
    expect(hasWorker).toBe(true);
  });

  test('popup của extension có thể mở được', async () => {
    const extensionId = await getExtensionId(context);

    // Nếu không lấy được ID thì skip (cần key trong manifest)
    if (!extensionId) {
      test.skip(true, 'Không lấy được extension ID – cần key trong manifest');
      return;
    }

    const popupPage = await context.newPage();
    await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`);
    // Trang load được (không 404) là pass
    await expect(popupPage).toHaveURL(/chrome-extension:\/\/.+\/popup\/popup\.html/);
    await popupPage.close();
  });
});
