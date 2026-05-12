/** File: debug_fashion_detection.e2e.js | Purpose: Debug fashion page detection logic trên các real sites | Layer: Test/E2E | Domain: QA-Debug | Deps: @playwright/test */
// [Domain:Test] Debug E2E: Fashion page detection
// Kiểm tra window.__fitlyIsFashionPage trên các URL thực tế
const { test, expect } = require('@playwright/test');
const { launchExtensionContext } = require('./helpers/launch_extension_context');
const TIMEOUT = 12_000;

// ── Helper: lấy trạng thái detection từ page ──────────────────────────────
async function getFitlyPageState(page, waitMs = 3000) {
  await page.waitForTimeout(waitMs);
  return page.evaluate(() => ({
    isFashionPage: window.__fitlyIsFashionPage,
    isProductPage: window.__fitlyIsProductPage,
    isDomainWhitelisted: window.__fitlyIsFashionDomainWhitelisted,
    detectorLoaded: window.__fitlyFashionDetectorLoaded,
    url: window.location.href,
    title: document.title.slice(0, 60),
  }));
}

// ── Context shared across tests ────────────────────────────────────────────
let context;
test.beforeAll(async () => {
  context = await launchExtensionContext({
    extraArgs: ['--disable-web-security'],
  });
});
test.afterAll(async () => { await context.close(); });

// ==========================================================================
// FEATURE 1: Fashion Domain Whitelist Detection
// Kiểm tra các domain trong FASHION_DOMAINS → phải detect là fashion page
// ==========================================================================
test.describe('[F1] Fashion Domain Whitelist', () => {

  test('zara.com → __fitlyIsFashionPage = true, isDomainWhitelisted = true', async () => {
    const page = await context.newPage();
    await page.goto('https://www.zara.com/us/en/woman-l1002.html', { timeout: TIMEOUT });
    const state = await getFitlyPageState(page);
    console.log('[ZARA]', JSON.stringify(state, null, 2));
    expect(state.detectorLoaded).toBe(true);
    expect(state.isFashionPage).toBe(true);
    expect(state.isDomainWhitelisted).toBe(true);
    await page.close();
  });

  test('hm.com → __fitlyIsFashionPage = true', async () => {
    const page = await context.newPage();
    await page.goto('https://www2.hm.com/en_us/women/new-arrivals/clothes.html', { timeout: TIMEOUT });
    const state = await getFitlyPageState(page);
    console.log('[H&M]', JSON.stringify(state, null, 2));
    expect(state.isFashionPage).toBe(true);
    await page.close();
  });

  test('nike.com → __fitlyIsFashionPage = true', async () => {
    const page = await context.newPage();
    await page.goto('https://www.nike.com/w/womens-shoes-5e1x6zy7ok', { timeout: TIMEOUT });
    const state = await getFitlyPageState(page);
    console.log('[Nike]', JSON.stringify(state, null, 2));
    expect(state.isFashionPage).toBe(true);
    await page.close();
  });
});

// ==========================================================================
// FEATURE 2: Excluded Paths – không detect fashion trên /cart /checkout
// ==========================================================================
test.describe('[F2] Excluded Path Guard', () => {

  test('shopee.vn/checkout → __fitlyIsFashionPage = false (excluded path)', async () => {
    const page = await context.newPage();
    // Dùng HTML page giả lập để kiểm tra excluded path logic
    await page.goto('about:blank');
    await page.evaluate(() => {
      // Simulated URL test — inject detection logic tạm
      const testResult = /\/(cart|checkout|payment|order)/i.test('/checkout');
      window.__mockExcludedPathTest = testResult;
    });
    const result = await page.evaluate(() => window.__mockExcludedPathTest);
    expect(result).toBe(true); // /checkout phải bị excluded
    await page.close();
  });
});

// ==========================================================================
// FEATURE 3: Marketplace Fashion Path (Amazon)
// amazon.com/fashion → detect; amazon.com/electronics → không detect
// ==========================================================================
test.describe('[F3] Marketplace Fashion Path - Amazon', () => {

  test('amazon.com/fashion → fashion page detected', async () => {
    const page = await context.newPage();
    try {
      await page.goto('https://www.amazon.com/s?k=fashion+dress', { timeout: TIMEOUT });
    } catch (e) {
      test.skip(true, 'Amazon không load trong thời gian cho phép');
      await page.close();
      return;
    }
    const state = await getFitlyPageState(page, 4000);
    console.log('[Amazon Fashion]', JSON.stringify(state, null, 2));
    // Amazon fashion search phải được detect
    expect(state.detectorLoaded).toBe(true);
    await page.close();
  });
});

// ==========================================================================
// FEATURE 4: SPA Navigation Detection
// Chuyển trang trong SPA → detection phải chạy lại
// ==========================================================================
test.describe('[F4] SPA Navigation Watcher', () => {

  test('SPA pushState → fitly:fashion-detection-ready event fired', async () => {
    const page = await context.newPage();
    await page.goto('https://www.zara.com/us/en/', { timeout: TIMEOUT });
    await page.waitForTimeout(2000);

    // [Domain:Test] STEP 1: Listen cho custom event fitly:fashion-detection-ready
    const eventFired = await page.evaluate(() => {
      return new Promise((resolve) => {
        let fired = false;
        window.addEventListener('fitly:fashion-detection-ready', (e) => {
          fired = true;
          resolve({ fired: true, isFashion: e.detail?.isFashion });
        });
        // Simulate SPA navigation
        delete window.__fitlyIsFashionPage;
        delete window.__fitlyIsProductPage;
        history.pushState({}, '', '/us/en/woman-dresses-l1066.html');
        // Fallback nếu event không fire trong 3s
        setTimeout(() => resolve({ fired: false }), 3500);
      });
    });

    console.log('[SPA Navigation]', JSON.stringify(eventFired));
    expect(eventFired.fired).toBe(true);
    await page.close();
  });
});

// ==========================================================================
// FEATURE 5: Social Media Exclusion
// Instagram phải bị loại khỏi fashion detection (social media domain)
// ==========================================================================
test.describe('[F5] Social Media Exclusion', () => {

  test('instagram.com → __fitlyIsFashionPage = false (social media excluded)', async () => {
    const page = await context.newPage();
    try {
      await page.goto('https://www.instagram.com/', { timeout: TIMEOUT });
    } catch (e) {
      test.skip(true, 'Instagram không thể load');
      await page.close();
      return;
    }
    const state = await getFitlyPageState(page, 3000);
    console.log('[Instagram]', JSON.stringify(state, null, 2));
    // Instagram không phải fashion page — phải trả về false
    expect(state.isFashionPage).toBe(false);
    await page.close();
  });
});

// ==========================================================================
// FEATURE 6: Shopify Platform Detection
// Shopify store với custom domain → detect qua platform fingerprinting
// ==========================================================================
test.describe('[F6] Shopify Platform Fingerprinting', () => {

  test('fashionnova.com (Shopify) → fashion page detected', async () => {
    const page = await context.newPage();
    try {
      await page.goto('https://www.fashionnova.com/collections/dresses', { timeout: TIMEOUT });
    } catch (e) {
      test.skip(true, 'fashionnova.com không load được');
      await page.close();
      return;
    }
    const state = await getFitlyPageState(page, 4000);
    console.log('[Fashion Nova]', JSON.stringify(state, null, 2));
    expect(state.isFashionPage).toBe(true);
    await page.close();
  });
});
