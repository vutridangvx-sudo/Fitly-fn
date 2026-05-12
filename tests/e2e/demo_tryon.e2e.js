/** File: demo_mode.e2e.js | Purpose: Kiểm tra tính năng ở chế độ Demo với tài khoản có số gem cho trước | Layer: Test/E2E | Domain: QA-Debug */
// [Domain:Test] Debug E2E: Demo Mode / Guest Mode Flow
const { test, expect, chromium } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

const EXTENSION_PATH = path.resolve(__dirname, '../..');
const TIMEOUT = 20_000;
const SCREENSHOT_DIR = path.join(__dirname, 'debug-screenshots');
if (!fs.existsSync(SCREENSHOT_DIR)) fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

let context;
let extensionId;

test.beforeAll(async () => {
  context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--no-sandbox',
    ],
  });

  // Lấy extension ID từ service workers
  await new Promise(resolve => setTimeout(resolve, 2000));
  const workers = context.serviceWorkers();
  if (workers.length > 0) {
    const workerUrl = workers[0].url();
    const match = workerUrl.match(/chrome-extension:\/\/([^\/]+)/);
    if (match) {
      extensionId = match[1];
      console.log('[Extension ID]', extensionId);
      
      // Inject Demo State vào Background Service Worker
      // Background sẽ dùng guest_gems_balance = 50 khi xử lý PROCESS_TRYON (do guest_mode = true)
      await workers[0].evaluate(async () => {
        await chrome.storage.local.set({ 
          guest_mode: true, 
          guest_gems_balance: 50
        });
      });
      console.log('[Demo Mode] Injected guest_mode=true and guest_gems_balance=50 to Background');
    }
  }
});

test.afterAll(async () => { await context.close(); });

// Hàm helper để bypass màn hình login của UI (vì UI mặc định ẩn Guest Mode)
async function bypassUILogin(page) {
  await page.addInitScript(() => {
    const originalSendMessage = chrome.runtime.sendMessage;
    chrome.runtime.sendMessage = function(message, ...args) {
      if (message && message.type === 'GET_AUTH_STATE') {
        const mockResponse = {
          success: true,
          authenticated: true,
          user: { id: "demo-user", email: "demo@fitly.me" },
          gemsBalance: 50,
          profile: { gems_balance: 50 }
        };
        if (args.length > 0 && typeof args[0] === 'function') {
          args[0](mockResponse);
          return true;
        }
        return Promise.resolve(mockResponse);
      }
      if (message && message.type === 'ENSURE_FRESH_TOKEN') {
        const mockResponse = { success: true };
        if (args.length > 0 && typeof args[0] === 'function') {
          args[0](mockResponse);
          return true;
        }
        return Promise.resolve(mockResponse);
      }
      return originalSendMessage.apply(this, [message, ...args]);
    };
  });
}

// ==========================================================================
// FEATURE 15: Demo Mode Sidebar (Fix: UI Integration)
// ==========================================================================
test.describe('[F15] Demo Mode Try-On Flow', () => {

  test('UI hiển thị Main Content (Bypass Login) và số Gem là 50', async () => {
    if (!extensionId) {
      test.skip(true, 'Không lấy được extensionId');
      return;
    }

    const page = await context.newPage();
    await bypassUILogin(page);
    const sidebarUrl = `chrome-extension://${extensionId}/sidebar/index.html`;

    await page.goto(sidebarUrl, { timeout: TIMEOUT });
    
    // Đợi UI bypass login và hiện nội dung chính
    await page.waitForSelector('#main-content:not(.hidden)', { timeout: 5000 });
    await page.waitForTimeout(1000);

    // Screenshot sidebar ở demo mode
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'demo-sidebar-main.png'), fullPage: true });

    // Kiểm tra DOM xem UI có hiển thị số dư gems = 50 không
    const gemsText = await page.locator('#gems-count').textContent();
    console.log('[Demo UI Check] Gems Count UI:', gemsText);
    expect(gemsText?.trim()).toBe('50');
  });

  test('Gửi Try On qua giao diện và bị trừ 10 Gems', async () => {
    if (!extensionId) {
      test.skip(true, 'Không lấy được extensionId');
      return;
    }

    const page = await context.newPage();
    await bypassUILogin(page);
    const sidebarUrl = `chrome-extension://${extensionId}/sidebar/index.html`;

    await page.goto(sidebarUrl, { timeout: TIMEOUT });
    await page.waitForSelector('#main-content:not(.hidden)', { timeout: 5000 });
    
    // Inject mock model & clothing vào state UI để nút Try On sáng lên (ko cần thao tác kéo thả phức tạp)
    await page.evaluate(() => {
      window.state.modelImage = "https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?w=400";
      window.state.clothingImage = "https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?w=400";
      window.state.selectedItems = [{
        id: "test-clothing-1",
        imageUrl: "https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?w=400"
      }];
      window.updateUI();
    });

    await page.waitForTimeout(500); // Đợi UI cập nhật (hiện nút Try On)
    
    // Bấm nút Try On
    await page.click('#try-on-btn');

    // Chờ quá trình process (mock thường mất 2-3s) và hiển thị kết quả
    // UI sẽ update gems về 40 khi xử lý xong
    const gemsLocator = page.locator('#gems-count');
    await expect(gemsLocator).toHaveText('40', { timeout: 15000 });
    await page.waitForTimeout(500); // Đợi UI ổn định

    // Screenshot kết quả
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'demo-tryon-result-ui.png') });

    const newGemsText = await gemsLocator.textContent();
    console.log('[Demo Try-On Response] UI Gems updated to:', newGemsText);
    expect(newGemsText?.trim()).toBe('40');
  });

  test('Từ chối Try On khi UI báo không đủ Gems', async () => {
    if (!extensionId) return;

    // Reset gems trong background về 0
    const workers = context.serviceWorkers();
    await workers[0].evaluate(async () => {
      await chrome.storage.local.set({ guest_gems_balance: 0 });
    });

    const page = await context.newPage();
    
    // Lần này mock UI login nhưng gemBalance = 0
    await page.addInitScript(() => {
      const originalSendMessage = chrome.runtime.sendMessage;
      chrome.runtime.sendMessage = function(message, ...args) {
        if (message && message.type === 'GET_AUTH_STATE') {
          return Promise.resolve({
            success: true, authenticated: true,
            user: { id: "demo-user", email: "demo@fitly.me" },
            gemsBalance: 0, profile: { gems_balance: 0 }
          });
        }
        if (message && message.type === 'ENSURE_FRESH_TOKEN') return Promise.resolve({ success: true });
        return originalSendMessage.apply(this, [message, ...args]);
      };
    });

    const sidebarUrl = `chrome-extension://${extensionId}/sidebar/index.html`;
    await page.goto(sidebarUrl, { timeout: TIMEOUT });
    await page.waitForSelector('#main-content:not(.hidden)', { timeout: 5000 });

    // Inject ảnh
    await page.evaluate(() => {
      window.state.modelImage = "https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?w=400";
      window.state.clothingImage = "https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?w=400";
      window.state.selectedItems = [{ id: "test", imageUrl: "img" }];
      window.updateUI();
    });

    await page.waitForTimeout(500);
    
    // Khi gem = 0, nút Try On sẽ bị disable và có chữ "Need more gems" hoặc tương tự
    const tryOnBtn = page.locator('#try-on-btn');
    const isDisabled = await tryOnBtn.isDisabled();
    const btnText = await tryOnBtn.textContent();
    
    console.log('[Demo Insufficient Gems Response] Button State:', { isDisabled, text: btnText });
    
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'demo-tryon-error-ui.png') });
    
    expect(isDisabled).toBe(true);
  });

});
