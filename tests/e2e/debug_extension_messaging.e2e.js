/** File: debug_extension_messaging.e2e.js | Purpose: Debug chrome.runtime messaging giữa content scripts và service worker | Layer: Test/E2E | Domain: QA-Debug | Deps: @playwright/test */
// [Domain:Test] Debug E2E: Extension messaging + Service Worker
// Kiểm tra message routing, service worker lifecycle, popup, sidebar
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { launchExtensionContext } = require('./helpers/launch_extension_context');

const TIMEOUT = 15_000;
const SCREENSHOT_DIR = path.join(__dirname, 'debug-screenshots');
if (!fs.existsSync(SCREENSHOT_DIR)) fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

let context;
let extensionId;

test.beforeAll(async () => {
  context = await launchExtensionContext();

  // [Domain:Test] STEP 1: Lấy extension ID từ service workers
  await new Promise(resolve => setTimeout(resolve, 2000));
  const workers = context.serviceWorkers();
  if (workers.length > 0) {
    const workerUrl = workers[0].url();
    const match = workerUrl.match(/chrome-extension:\/\/([^\/]+)/);
    if (match) {
      extensionId = match[1];
      console.log('[Extension ID]', extensionId);
    }
  }
});

test.afterAll(async () => { await context.close(); });

// ==========================================================================
// FEATURE 10: Service Worker Lifecycle
// Service worker phải sống trong suốt try-on request
// ==========================================================================
test.describe('[F10] Service Worker Lifecycle', () => {

  test('Service worker tồn tại và active', async () => {
    const workers = context.serviceWorkers();
    console.log('[Service Workers]', workers.map(w => w.url()));
    expect(workers.length).toBeGreaterThan(0);

    // Verify đây là Fitly service worker
    const fitlyWorker = workers.find(w => w.url().includes('chrome-extension://'));
    expect(fitlyWorker).toBeTruthy();
  });

  test('Service worker URL chứa service_worker.js', async () => {
    const workers = context.serviceWorkers();
    const fitlyWorker = workers.find(w => w.url().includes('service_worker'));
    console.log('[SW URL]', fitlyWorker?.url());
    expect(fitlyWorker).toBeTruthy();
  });

});

// ==========================================================================
// FEATURE 11: Popup Page Load
// Popup phải load được với extension ID
// ==========================================================================
test.describe('[F11] Popup Page', () => {

  test('Popup load thành công (không 404)', async () => {
    if (!extensionId) {
      test.skip(true, 'Không lấy được extensionId — cần key trong manifest');
      return;
    }

    const page = await context.newPage();
    const popupUrl = `chrome-extension://${extensionId}/popup/popup.html`;
    console.log('[Popup URL]', popupUrl);

    let loadError = null;
    page.on('pageerror', (err) => { loadError = err.message; });

    await page.goto(popupUrl, { timeout: TIMEOUT });
    await page.waitForTimeout(1500);

    // [Domain:Test] STEP 1: Screenshot popup
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'popup-loaded.png'),
    });

    // [Domain:Test] STEP 2: Check console errors
    const title = await page.title();
    console.log('[Popup Title]', title);
    if (loadError) console.error('[Popup Error]', loadError);

    // Page phải load được
    expect(await page.evaluate(() => document.readyState)).toBe('complete');
    await page.close();
  });

});

// ==========================================================================
// FEATURE 12: Sidebar HTML Load
// Sidebar index.html phải load và render đúng
// ==========================================================================
test.describe('[F12] Sidebar Page', () => {

  test('Sidebar HTML load thành công', async () => {
    if (!extensionId) {
      test.skip(true, 'Không lấy được extensionId — cần key trong manifest');
      return;
    }

    const page = await context.newPage();
    const sidebarUrl = `chrome-extension://${extensionId}/sidebar/index.html`;
    console.log('[Sidebar URL]', sidebarUrl);

    const consoleErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto(sidebarUrl, { timeout: TIMEOUT });
    await page.waitForTimeout(2000);

    // [Domain:Test] STEP 1: Screenshot sidebar
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'sidebar-loaded.png'),
      fullPage: true,
    });

    // [Domain:Test] STEP 2: Inspect DOM structure
    const sidebarInfo = await page.evaluate(() => ({
      readyState: document.readyState,
      bodyChildren: document.body?.children.length || 0,
      hasAuthSection: !!document.querySelector('[id*="auth"], [class*="auth"]'),
      hasWardrobeSection: !!document.querySelector('[id*="wardrobe"], [class*="wardrobe"]'),
      title: document.title,
    }));

    console.log('[Sidebar DOM]', JSON.stringify(sidebarInfo, null, 2));
    if (consoleErrors.length > 0) {
      console.error('[Sidebar Console Errors]', consoleErrors);
    }

    expect(sidebarInfo.readyState).toBe('complete');
    await page.close();
  });

});

// ==========================================================================
// FEATURE 13: Content Script Injection
// Sau khi navigate đến fashion page, content scripts phải được inject
// ==========================================================================
test.describe('[F13] Content Script Injection', () => {

  test('Fitly globals được inject vào zara.com', async () => {
    const page = await context.newPage();
    // [Domain:Test] STEP 1: Dùng domcontentloaded để không chờ tất cả assets
    await page.goto('https://www.zara.com/us/', { 
      timeout: 25_000, 
      waitUntil: 'domcontentloaded' 
    });
    await page.waitForTimeout(4000);

    // [Domain:Test] STEP 1: Kiểm tra tất cả Fitly globals
    const globals = await page.evaluate(() => ({
      fitlyFashionDetectorLoaded: typeof window.__fitlyFashionDetectorLoaded,
      fitlyIsFashionPage: typeof window.__fitlyIsFashionPage,
      fitlyDetectFashionPage: typeof window.__fitlyDetectFashionPage,
      fitlyFashionScriptsRequested: typeof window.__fitlyFashionScriptsRequested,
    }));

    console.log('[Content Script Globals]', JSON.stringify(globals, null, 2));

    expect(globals.fitlyFashionDetectorLoaded).toBe('boolean');
    expect(globals.fitlyIsFashionPage).toBe('boolean');
    expect(globals.fitlyDetectFashionPage).toBe('function');
    await page.close();
  });

  test('Console errors trong content scripts được log', async () => {
    const page = await context.newPage();
    const errors = [];
    const warnings = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
      if (msg.type() === 'warning') warnings.push(msg.text());
    });

    await page.goto('https://www.zara.com/us/en/woman-dresses-l1066.html', { 
      timeout: 25_000,
      waitUntil: 'domcontentloaded',
    });
    await page.waitForTimeout(4000);

    console.log('[Console Errors]', errors);
    console.log('[Console Warnings]', warnings);

    // Report nhưng không fail — dùng để debug
    if (errors.length > 0) {
      console.warn(`⚠️  Có ${errors.length} console errors trên ZARA`);
    }
    await page.close();
  });

});

// ==========================================================================
// FEATURE 14: Network Requests Monitoring
// Kiểm tra requests đến Supabase Edge Functions
// ==========================================================================
test.describe('[F14] Network Monitoring', () => {

  test('Không có failed requests khi load extension popup', async () => {
    if (!extensionId) {
      test.skip(true, 'Không lấy được extensionId');
      return;
    }

    const page = await context.newPage();
    const failedRequests = [];

    page.on('requestfailed', (req) => {
      // Chỉ track request, không đọc sensitive data
      failedRequests.push({
        url: req.url().replace(/token=[^&]+/, 'token=REDACTED'),
        failure: req.failure()?.errorText,
      });
    });

    try {
      await page.goto(`chrome-extension://${extensionId}/popup/popup.html`, { timeout: TIMEOUT });
      await page.waitForTimeout(2000);
    } catch (e) {
      // Nếu popup crash thì log và tiếp tục
      console.error('[Popup Load Error]', e.message);
    }

    if (failedRequests.length > 0) {
      console.error('[Failed Requests]', JSON.stringify(failedRequests, null, 2));
    } else {
      console.log('[Network] ✅ Không có failed requests');
    }

    // Kiểm tra không có failed requests quan trọng (loại trừ favicon)
    const criticalFails = failedRequests.filter(r => !r.url.includes('favicon'));
    expect(criticalFails.length).toBe(0);
    await page.close();
  });

});
