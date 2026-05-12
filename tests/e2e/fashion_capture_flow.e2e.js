/** File: fashion_capture_flow.e2e.js | Purpose: Validate end-to-end fashion-site capture readiness for try-on | Layer: Test/E2E | Domain: QA | Deps: @playwright/test */
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const { launchExtensionContext } = require('./helpers/launch_extension_context');

const EMAIL = process.env.FITLY_TEST_EMAIL || '';
const PASSWORD = process.env.FITLY_TEST_PASSWORD || '';
const SCREENSHOT_DIR = path.join(__dirname, 'debug-screenshots');

if (!fs.existsSync(SCREENSHOT_DIR)) fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

async function getExtensionId(context) {
  await new Promise(resolve => setTimeout(resolve, 2000));
  const workers = context.serviceWorkers();
  const workerUrl = workers[0]?.url() || '';
  const match = workerUrl.match(/chrome-extension:\/\/([^/]+)/);
  return match?.[1] || null;
}

test.describe('Fitly Extension - Fashion Capture Flow', () => {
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

  test('login + capture image from Zara + sidebar receives clothing image', async () => {
    test.skip(!extensionId, 'Extension ID unavailable');

    const sidebarPage = await context.newPage();
    await sidebarPage.goto(`chrome-extension://${extensionId}/sidebar/index.html`, { timeout: 25_000 });
    await sidebarPage.waitForSelector('#login-form', { timeout: 12_000 });

    const loginResponse = await sidebarPage.evaluate(async ({ email, password }) => {
      return chrome.runtime.sendMessage({ type: 'EMAIL_LOGIN', data: { email, password } });
    }, { email: EMAIL, password: PASSWORD });
    expect(loginResponse?.success).toBe(true);

    const fashionPage = await context.newPage();
    await fashionPage.goto('https://www.zara.com/us/en/woman-dresses-l1066.html', {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    await fashionPage.waitForTimeout(5000);

    const imageUrl = await fashionPage.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('img'));
      const candidate = imgs.find((img) => {
        const src = img.currentSrc || img.src || '';
        return src.startsWith('http') && img.naturalWidth > 300 && img.naturalHeight > 300;
      });
      return candidate ? (candidate.currentSrc || candidate.src) : null;
    });
    expect(imageUrl).toBeTruthy();

    const worker = context.serviceWorkers()[0];
    await worker.evaluate(async ({ src, sourceUrl }) => {
      await chrome.storage.session.set({
        pending_clothing_image: src,
        pending_original_url: src,
        pending_source_url: sourceUrl,
      });
    }, { src: imageUrl, sourceUrl: fashionPage.url() });

    await sidebarPage.bringToFront();
    await sidebarPage.evaluate(() => chrome.runtime.sendMessage({ type: 'SHOW_PENDING_CLOTHING' }));
    await sidebarPage.waitForTimeout(3500);

    const uiState = await sidebarPage.evaluate(() => ({
      selectedCount: Array.isArray(window.state?.selectedItems) ? window.state.selectedItems.length : -1,
      hasClothingImage: !!window.state?.clothingImage,
      hasModelImage: !!window.state?.modelImage,
      gemsText: document.getElementById('gems-count')?.textContent?.trim() || '',
      tryOnDisabled: !!document.getElementById('try-on-btn')?.disabled,
    }));

    await sidebarPage.screenshot({
      path: path.join(SCREENSHOT_DIR, 'fashion-capture-sidebar.png'),
      fullPage: true,
    });

    expect(uiState.selectedCount).toBeGreaterThan(0);
    expect(uiState.hasClothingImage).toBe(true);
    expect(uiState.hasModelImage).toBe(true);
    expect(Number(uiState.gemsText)).toBeGreaterThanOrEqual(0);
  });
});
