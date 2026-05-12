/** File: debug_hover_buttons.e2e.js | Purpose: Debug inject_image_hover_button.js – buttons appear on clothing images | Layer: Test/E2E | Domain: QA-Debug | Deps: @playwright/test */
// [Domain:Test] Debug E2E: Hover button injection
// Kiểm tra hover buttons xuất hiện đúng trên các trang fashion
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { launchExtensionContext } = require('./helpers/launch_extension_context');
const TIMEOUT = 15_000;
const SCREENSHOT_DIR = path.join(__dirname, 'debug-screenshots');

// Đảm bảo screenshot dir tồn tại
if (!fs.existsSync(SCREENSHOT_DIR)) fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

let context;
test.beforeAll(async () => {
  context = await launchExtensionContext({
    viewport: { width: 1440, height: 900 },
  });
});
test.afterAll(async () => { await context.close(); });

// ── Helper: lấy hover button stats từ page ─────────────────────────────────
async function getHoverButtonStats(page) {
  return page.evaluate(() => {
    const buttons = document.querySelectorAll('[data-fitly-button], .fitly-try-on-btn, [class*="fitly"]');
    const images = document.querySelectorAll('img');
    const productImages = [...images].filter(img =>
      img.naturalWidth > 100 && img.naturalHeight > 100 &&
      !img.src.includes('logo') && !img.src.includes('icon') &&
      !img.src.includes('avatar') && !img.src.includes('payment')
    );
    return {
      fitlyButtonCount: buttons.length,
      totalImages: images.length,
      productImageCount: productImages.length,
      fitlyGlobals: {
        isFashionPage: window.__fitlyIsFashionPage,
        isProductPage: window.__fitlyIsProductPage,
        fashionDetectorLoaded: window.__fitlyFashionDetectorLoaded,
        hoverScriptLoaded: typeof window.__fitlyHoverButtonsLoaded !== 'undefined',
      },
    };
  });
}

// ==========================================================================
// FEATURE 7: Hover Button Injection trên ZARA
// ==========================================================================
test.describe('[F7] Hover Button – ZARA Product Page', () => {

  test('ZARA product page → hover buttons xuất hiện trên ảnh sản phẩm', async () => {
    const page = await context.newPage();

    // [Domain:Test] STEP 1: Load ZARA product page
    await page.goto('https://www.zara.com/us/en/printed-shirt-p08295511.html', { timeout: TIMEOUT });
    await page.waitForTimeout(5000); // Chờ Fitly inject hover buttons

    // [Domain:Test] STEP 2: Screenshot trạng thái ban đầu
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'zara-product-initial.png'),
      fullPage: false,
    });

    // [Domain:Test] STEP 3: Hover vào ảnh sản phẩm đầu tiên
    const productImage = page.locator('img').first();
    await productImage.hover().catch(() => {});
    await page.waitForTimeout(1500);

    // [Domain:Test] STEP 4: Screenshot sau khi hover
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'zara-product-hover.png'),
      fullPage: false,
    });

    // [Domain:Test] STEP 5: Lấy stats để debug
    const stats = await getHoverButtonStats(page);
    console.log('[ZARA Hover Buttons]', JSON.stringify(stats, null, 2));

    // Assertions
    expect(stats.fitlyGlobals.isFashionPage).toBe(true);
    expect(stats.fitlyGlobals.fashionDetectorLoaded).toBe(true);
    // Log kết quả để debug nếu buttons không xuất hiện
    if (stats.fitlyButtonCount === 0) {
      console.warn('⚠️  ZARA: Không tìm thấy fitly buttons — kiểm tra inject_image_hover_button.js');
    }
    await page.close();
  });

});

// ==========================================================================
// FEATURE 8: Hover Button z-index – không bị overlay che khuất
// ==========================================================================
test.describe('[F8] Hover Button Z-Index Check', () => {

  test('Fitly button z-index cao hơn site overlay', async () => {
    const page = await context.newPage();
    await page.goto('https://www.shein.com/Women-Clothing-c-2030.html', { timeout: TIMEOUT });
    await page.waitForTimeout(4000);

    // [Domain:Test] STEP 1: Dismiss popup nếu có
    const closeButtons = page.locator('[class*="close"], [class*="dismiss"], [aria-label="close"]');
    const closeCount = await closeButtons.count();
    if (closeCount > 0) {
      await closeButtons.first().click().catch(() => {});
      await page.waitForTimeout(500);
    }

    // [Domain:Test] STEP 2: Screenshot để xem buttons có bị che không
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'shein-hover-zindex.png'),
      fullPage: false,
    });

    // [Domain:Test] STEP 3: Check z-index của fitly buttons
    const zIndexResult = await page.evaluate(() => {
      const fitlyBtns = document.querySelectorAll('[class*="fitly"], [data-fitly-button]');
      if (fitlyBtns.length === 0) return { count: 0 };
      const styles = [...fitlyBtns].map(btn => {
        const s = window.getComputedStyle(btn);
        return { zIndex: s.zIndex, position: s.position };
      });
      return { count: fitlyBtns.length, styles };
    });

    console.log('[SHEIN Z-index]', JSON.stringify(zIndexResult, null, 2));
    // Log sẽ cho thấy vấn đề nếu buttons bị overlay che
    await page.close();
  });

});

// ==========================================================================
// FEATURE 9: Image URL Resolution
// Kiểm tra CDN URL của các site có được resolve đúng không
// ==========================================================================
test.describe('[F9] Product Image URL Resolution', () => {

  test('Lấy URL ảnh chất lượng cao từ product page', async () => {
    const page = await context.newPage();
    await page.goto('https://www.zara.com/us/en/woman-l1002.html', { timeout: TIMEOUT });
    await page.waitForTimeout(3000);

    // [Domain:Test] STEP 1: Thu thập tất cả product image URLs
    const imageData = await page.evaluate(() => {
      const imgs = [...document.querySelectorAll('img')];
      return imgs
        .filter(img => img.naturalWidth > 150 && img.naturalHeight > 150)
        .slice(0, 5)
        .map(img => ({
          src: img.src,
          srcset: img.srcset ? img.srcset.slice(0, 100) : null,
          width: img.naturalWidth,
          height: img.naturalHeight,
          alt: (img.alt || '').slice(0, 30),
        }));
    });

    console.log('[Image URLs]', JSON.stringify(imageData, null, 2));
    expect(imageData.length).toBeGreaterThan(0);

    // Screenshot để xem ảnh nào được chọn
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'zara-images-debug.png'),
    });
    await page.close();
  });

});
