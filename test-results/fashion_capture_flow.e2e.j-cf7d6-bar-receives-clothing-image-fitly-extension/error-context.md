# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: fashion_capture_flow.e2e.js >> Fitly Extension - Fashion Capture Flow >> login + capture image from Zara + sidebar receives clothing image
- Location: tests/e2e/fashion_capture_flow.e2e.js:35:3

# Error details

```
Error: expect(received).toBeGreaterThan(expected)

Expected: > 0
Received:   0
```

# Test source

```ts
  1  | /** File: fashion_capture_flow.e2e.js | Purpose: Validate end-to-end fashion-site capture readiness for try-on | Layer: Test/E2E | Domain: QA | Deps: @playwright/test */
  2  | const { test, expect } = require('@playwright/test');
  3  | const path = require('path');
  4  | const fs = require('fs');
  5  | const { launchExtensionContext } = require('./helpers/launch_extension_context');
  6  | 
  7  | const EMAIL = process.env.FITLY_TEST_EMAIL || '';
  8  | const PASSWORD = process.env.FITLY_TEST_PASSWORD || '';
  9  | const SCREENSHOT_DIR = path.join(__dirname, 'debug-screenshots');
  10 | 
  11 | if (!fs.existsSync(SCREENSHOT_DIR)) fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  12 | 
  13 | async function getExtensionId(context) {
  14 |   await new Promise(resolve => setTimeout(resolve, 2000));
  15 |   const workers = context.serviceWorkers();
  16 |   const workerUrl = workers[0]?.url() || '';
  17 |   const match = workerUrl.match(/chrome-extension:\/\/([^/]+)/);
  18 |   return match?.[1] || null;
  19 | }
  20 | 
  21 | test.describe('Fitly Extension - Fashion Capture Flow', () => {
  22 |   let context;
  23 |   let extensionId;
  24 | 
  25 |   test.beforeAll(async () => {
  26 |     test.skip(!EMAIL || !PASSWORD, 'FITLY_TEST_EMAIL and FITLY_TEST_PASSWORD are required');
  27 |     context = await launchExtensionContext();
  28 |     extensionId = await getExtensionId(context);
  29 |   });
  30 | 
  31 |   test.afterAll(async () => {
  32 |     await context?.close();
  33 |   });
  34 | 
  35 |   test('login + capture image from Zara + sidebar receives clothing image', async () => {
  36 |     test.skip(!extensionId, 'Extension ID unavailable');
  37 | 
  38 |     const sidebarPage = await context.newPage();
  39 |     await sidebarPage.goto(`chrome-extension://${extensionId}/sidebar/index.html`, { timeout: 25_000 });
  40 |     await sidebarPage.waitForSelector('#login-form', { timeout: 12_000 });
  41 | 
  42 |     const loginResponse = await sidebarPage.evaluate(async ({ email, password }) => {
  43 |       return chrome.runtime.sendMessage({ type: 'EMAIL_LOGIN', data: { email, password } });
  44 |     }, { email: EMAIL, password: PASSWORD });
  45 |     expect(loginResponse?.success).toBe(true);
  46 | 
  47 |     const fashionPage = await context.newPage();
  48 |     await fashionPage.goto('https://www.zara.com/us/en/woman-dresses-l1066.html', {
  49 |       waitUntil: 'domcontentloaded',
  50 |       timeout: 30_000,
  51 |     });
  52 |     await fashionPage.waitForTimeout(5000);
  53 | 
  54 |     const imageUrl = await fashionPage.evaluate(() => {
  55 |       const imgs = Array.from(document.querySelectorAll('img'));
  56 |       const candidate = imgs.find((img) => {
  57 |         const src = img.currentSrc || img.src || '';
  58 |         return src.startsWith('http') && img.naturalWidth > 300 && img.naturalHeight > 300;
  59 |       });
  60 |       return candidate ? (candidate.currentSrc || candidate.src) : null;
  61 |     });
  62 |     expect(imageUrl).toBeTruthy();
  63 | 
  64 |     const worker = context.serviceWorkers()[0];
  65 |     await worker.evaluate(async ({ src, sourceUrl }) => {
  66 |       await chrome.storage.session.set({
  67 |         pending_clothing_image: src,
  68 |         pending_original_url: src,
  69 |         pending_source_url: sourceUrl,
  70 |       });
  71 |     }, { src: imageUrl, sourceUrl: fashionPage.url() });
  72 | 
  73 |     await sidebarPage.bringToFront();
  74 |     await sidebarPage.evaluate(() => chrome.runtime.sendMessage({ type: 'SHOW_PENDING_CLOTHING' }));
  75 |     await sidebarPage.waitForTimeout(3500);
  76 | 
  77 |     const uiState = await sidebarPage.evaluate(() => ({
  78 |       selectedCount: Array.isArray(window.state?.selectedItems) ? window.state.selectedItems.length : -1,
  79 |       hasClothingImage: !!window.state?.clothingImage,
  80 |       hasModelImage: !!window.state?.modelImage,
  81 |       gemsText: document.getElementById('gems-count')?.textContent?.trim() || '',
  82 |       tryOnDisabled: !!document.getElementById('try-on-btn')?.disabled,
  83 |     }));
  84 | 
  85 |     await sidebarPage.screenshot({
  86 |       path: path.join(SCREENSHOT_DIR, 'fashion-capture-sidebar.png'),
  87 |       fullPage: true,
  88 |     });
  89 | 
> 90 |     expect(uiState.selectedCount).toBeGreaterThan(0);
     |                                   ^ Error: expect(received).toBeGreaterThan(expected)
  91 |     expect(uiState.hasClothingImage).toBe(true);
  92 |     expect(uiState.hasModelImage).toBe(true);
  93 |     expect(Number(uiState.gemsText)).toBeGreaterThanOrEqual(0);
  94 |   });
  95 | });
  96 | 
```