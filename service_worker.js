/**
 * File: service_worker.js
 * Purpose: Entry point cho Chrome Extension Service Worker
 * Layer: Infrastructure
 * * Flow:
 * 1. Initialize context menus
 * 2. Setup message routing
 * 3. Handle installation events
 * 4. Setup auto-sync and proactive auth refresh
 */

import { createContextMenus, handleContextTryonImage, handleContextAddWardrobe } from './background/context_menus.js';
import { handleMessage } from './background/message_routing.js';
import { updateCachedAuthState, restoreSupabaseSession, getAuthToken } from './background/auth_state_manager.js';
import { syncFromCloud, startAutoSync, stopAutoSync } from './background/cloud_sync.js';
import { supabase } from './extension/config.js';
import { markSessionReady } from './background/session_ready_gate.js';
import { initDemoState } from './background/ENVIRONMENT_CONFIG.js';
import { cropScreenshot } from './background/crop_screenshot.js';
import { isMessageAllowedFromSender } from './background/validate_message_sender.js';

function looksLikeImageUrl(url) {
    if (!url || typeof url !== 'string') return false;
    const trimmedUrl = url.trim();
    if (!trimmedUrl) return false;
    if (trimmedUrl.startsWith('data:image/')) return true;
    if (trimmedUrl.startsWith('blob:')) return true;
    return /\.(avif|bmp|gif|heic|heif|ico|jpe?g|jfif|png|svg|webp)(?:$|[?#])/i.test(trimmedUrl);
}

async function getFreshContextMenuImage(maxAgeMs = 2000) {
    try {
        const session = await chrome.storage.session.get(['last_context_menu_image', 'last_context_menu_timestamp']);
        const imageInfo = session.last_context_menu_image;
        const ts = session.last_context_menu_timestamp;
        if (!imageInfo?.url || !ts) return null;
        if ((Date.now() - ts) >= maxAgeMs) return null;
        return imageInfo;
    } catch (error) {
        console.warn('[Fitly] Failed to read context menu image from session:', error);
        return null;
    }
}

// Khởi tạo Context Menus khi extension được cài đặt hoặc cập nhật
chrome.runtime.onInstalled.addListener((details) => {
    const manifest = chrome.runtime.getManifest();
    const currentVersion = manifest.version;

    if (details.reason === 'install') {
        console.log(`[Fitly] 🎉 Extension installed — v${currentVersion}`);
    } else if (details.reason === 'update') {
        const previousVersion = details.previousVersion;
        console.log(`[Fitly] ⬆️ Extension updated: v${previousVersion} → v${currentVersion}`);
    }

    // Lưu version hiện tại vào storage để sidebar/content scripts có thể truy cập
    chrome.storage.local.set({
        fitly_extension_version: currentVersion,
        fitly_last_update_time: new Date().toISOString(),
        fitly_update_reason: details.reason,
        fitly_previous_version: details.previousVersion || null,
    });

    createContextMenus();
});

chrome.runtime.onStartup.addListener(() => {
    createContextMenus();
});

// Lắng nghe Context Menu clicks và route đến đúng handler
// CRITICAL: sidePanel.open() PHẢI được gọi NGAY LẬP TỨC trong handler,
// TRƯỚC bất kỳ await nào. Trong MV3 với ES modules, Chrome cần load tất cả
// modules trước khi chạy code. Nếu có await trước sidePanel.open(),
// user gesture context sẽ hết hạn → sidePanel.open() bị reject.
chrome.contextMenus.onClicked.addListener((info, tab) => {
    // STEP 1: Mở sidePanel NGAY LẬP TỨC — giữ user gesture context
    // Phải gọi TRƯỚC mọi async operation (session storage, handler functions)
    if (info.menuItemId === 'fitly-try-on' || info.menuItemId === 'fitly-add-wardrobe') {
        if (tab) {
            chrome.sidePanel.open({ windowId: tab.windowId })
                .catch(() => chrome.sidePanel.open({ tabId: tab.id }).catch(() => { }));
        }
    }

    // Region Capture — inject script, không cần open sidePanel ngay
    if (info.menuItemId === 'fitly-region-capture') {
        if (tab) {
            chrome.scripting.executeScript({
                target: { tabId: tab.id },
                files: ['content_scripts/region_capture_mode.js']
            }).catch(err => {
                console.warn('[SW] Failed to inject region capture from context menu:', err.message);
            });
        }
        return; // Không cần xử lý thêm — script sẽ gửi CAPTURE_REGION khi user chọn vùng
    }

    // STEP 2: Xử lý phần còn lại — ASYNC (sidePanel đã mở ở trên)
    (async () => {
        try {
            // Lấy URL ảnh từ context phù hợp.
            // Priority 1: freshContextImage từ content script — có logic DOM thông minh
            //             để tránh logo/voucher/overlay trên trang sản phẩm (Shopee...).
            // Priority 2: srcUrl do Chrome cung cấp khi right-click trực tiếp trên <img>.
            // Priority 3: linkUrl nếu chính link đó thật sự là ảnh.
            const freshContextImage = await getFreshContextMenuImage();
            let imageUrl = freshContextImage?.url || info.srcUrl || null;
            let altText = '';
            let nearbyText = '';
            let productTitle = '';
            let productUrl = '';

            if (freshContextImage) {
                altText = freshContextImage.altText || '';
                nearbyText = freshContextImage.nearbyText || '';
                productTitle = freshContextImage.productTitle || '';
                productUrl = freshContextImage.productUrl || '';
            }

            console.log('[Fitly][DEBUG-CTX] ====== CONTEXT MENU CLICK ======');
            console.log('[Fitly][DEBUG-CTX] menuItemId:', info.menuItemId);
            console.log('[Fitly][DEBUG-CTX] srcUrl:', info.srcUrl?.substring(0, 100) || 'NULL');
            console.log('[Fitly][DEBUG-CTX] linkUrl:', info.linkUrl?.substring(0, 100) || 'NULL');
            console.log('[Fitly][DEBUG-CTX] pageUrl:', info.pageUrl?.substring(0, 80) || 'NULL');
            console.log('[Fitly][DEBUG-CTX] productUrl:', productUrl?.substring(0, 100) || 'NULL');
            console.log('[Fitly][DEBUG-CTX] mediaType:', info.mediaType || 'NULL');
            console.log('[Fitly][DEBUG-CTX] imageUrl (initial):', imageUrl?.substring(0, 100) || 'NULL');

            // Nếu vẫn không có ảnh, chỉ dùng linkUrl khi link đó thật sự là ảnh.
            // Không dùng linkUrl product page làm ảnh vì sẽ khiến sidebar nhận nhầm URL trang.
            if (!imageUrl) {
                console.log('[Fitly][DEBUG-CTX] No srcUrl/session image — checking linkUrl image fallback...');
                if (looksLikeImageUrl(info.linkUrl)) {
                    imageUrl = info.linkUrl;
                    console.log('[Fitly][DEBUG-CTX] Using linkUrl because it looks like an image');
                } else {
                    console.log('[Fitly][DEBUG-CTX] Session image missing/stale and linkUrl is not an image');
                }
            }

            if (!imageUrl) {
                console.error('[Fitly][DEBUG-CTX] ❌ FINAL: No image URL found — showing notification');
                // Hiển thị notification cho user
                chrome.notifications.create('no-image-' + Date.now(), {
                    type: 'basic',
                    iconUrl: 'icons/icon128.png',
                    title: 'Fitly',
                    message: 'Không tìm thấy ảnh. Vui lòng click chuột phải trực tiếp vào ảnh quần áo.'
                });
                return;
            }
            console.log('[Fitly][DEBUG-CTX] ✅ FINAL imageUrl:', imageUrl.substring(0, 120));

            if (info.menuItemId === 'fitly-try-on') {
                // skipOpen=true vì đã mở sidePanel ở STEP 1
                await handleContextTryonImage({
                    srcUrl: imageUrl,
                    pageUrl: info.pageUrl,
                    altText,
                    productTitle,
                    nearbyText,
                    productUrl,
                }, tab, true);
            } else if (info.menuItemId === 'fitly-add-wardrobe') {
                // skipOpen=true vì đã mở sidePanel ở STEP 1
                await handleContextAddWardrobe({
                    srcUrl: imageUrl,
                    pageUrl: info.pageUrl,
                    altText,
                    productTitle,
                    nearbyText,
                    productUrl,
                }, tab, true);
            }
        } catch (error) {
            console.error('[Fitly] Error in context menu handler:', error);
            // Hiển thị notification lỗi
            chrome.notifications.create('error-' + Date.now(), {
                type: 'basic',
                iconUrl: 'icons/icon128.png',
                title: 'Fitly - Lỗi',
                message: 'Đã xảy ra lỗi: ' + error.message
            });
        }
    })();
});


// Setup Message Routing
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    // SECURITY: content script (chạy trên trang web) chỉ được gửi các message an toàn;
    // auth/gems/xóa dữ liệu... chỉ nhận từ trang của extension (sidebar, popup).
    const senderCheck = isMessageAllowedFromSender(chrome.runtime.id, message, sender);
    if (!senderCheck.allowed) {
        console.warn('[SW] Rejected message', message?.type, 'from', sender?.url, '-', senderCheck.reason);
        sendResponse({ success: false, error: 'FORBIDDEN_SENDER' });
        return false;
    }

    // Xử lý message STORE_CONTEXT_MENU_IMAGE từ content script
    if (message.type === 'STORE_CONTEXT_MENU_IMAGE') {
        chrome.storage.session.set({
            last_context_menu_image: message.data,
            last_context_menu_timestamp: Date.now()
        }).then(() => {
            console.log('[Fitly] Stored context menu image from content script');
            sendResponse({ success: true });
        }).catch(err => {
            console.error('[Fitly] Failed to store context menu image:', err);
            sendResponse({ success: false, error: err.message });
        });
        return true; // Keep channel open for async response
    }

    // ==========================================
    // LAZY-LOAD: Inject fashion-specific scripts on demand
    // Triggered by detect_fashion_page.js when a fashion page is detected.
    // Saves ~90KB of JS parsing on non-fashion pages.
    // ==========================================
    if (message.type === 'INJECT_FASHION_SCRIPTS') {
        const tabId = sender.tab?.id;
        if (!tabId) return;

        // Guard: avoid double-injection
        if (!globalThis._fitlyInjectedTabs) globalThis._fitlyInjectedTabs = new Set();
        if (globalThis._fitlyInjectedTabs.has(tabId)) return;
        globalThis._fitlyInjectedTabs.add(tabId);

        // Cleanup tracking when tab is closed
        chrome.tabs.onRemoved.addListener(function cleanup(removedTabId) {
            if (removedTabId === tabId) {
                globalThis._fitlyInjectedTabs.delete(tabId);
                chrome.tabs.onRemoved.removeListener(cleanup);
            }
        });

        // Inject fashion scripts in dependency order
        chrome.scripting.executeScript({
            target: { tabId },
            files: [
                'content_scripts/strategies/platform_detector.js',
                'content_scripts/strategies/semantic_analyzer.js',
                'content_scripts/strategies/visual_heuristic.js',
                'content_scripts/detect_clothing_image.js',
                'content_scripts/image_detection_orchestrator.js',
                'content_scripts/extract_product_metadata.js',
                'content_scripts/inject_image_hover_button.js',
            ]
        }).catch(err => {
            console.warn('[SW] Failed to inject fashion scripts:', err.message);
            globalThis._fitlyInjectedTabs.delete(tabId);
        });
        return;
    }

    // Popup state persistence — delegate storage.session access to SW
    // to avoid "Access to storage is not allowed" in content scripts
    if (message.type === 'SAVE_POPUP_STATE') {
        chrome.storage.session.set({ fitly_active_popups: message.data })
            .then(() => sendResponse({ success: true }))
            .catch(err => sendResponse({ success: false, error: err.message }));
        return true;
    }

    if (message.type === 'GET_POPUP_STATE') {
        chrome.storage.session.get('fitly_active_popups')
            .then(result => sendResponse({ success: true, data: result.fitly_active_popups || [] }))
            .catch(err => sendResponse({ success: false, data: [], error: err.message }));
        return true;
    }

    // ==========================================
    // REGION CAPTURE — Chụp vùng ảnh từ trang web
    // ==========================================
    if (message.type === 'START_REGION_CAPTURE') {
        const tabId = sender.tab?.id;
        if (!tabId) return;

        chrome.scripting.executeScript({
            target: { tabId },
            files: ['content_scripts/region_capture_mode.js']
        }).catch(err => {
            console.warn('[SW] Failed to inject region capture script:', err.message);
        });
        return;
    }

    if (message.type === 'CAPTURE_REGION') {
        const tab = sender.tab;
        if (!tab) {
            sendResponse({ success: false, error: 'No tab context' });
            return true;
        }

        // STEP 1: Mở sidePanel NGAY LẬP TỨC — giữ user gesture context
        chrome.sidePanel.open({ windowId: tab.windowId })
            .catch(() => chrome.sidePanel.open({ tabId: tab.id }).catch(() => { }));

        // STEP 2: Capture + crop (async)
        (async () => {
            try {
                const { x, y, width, height, devicePixelRatio, pageUrl } = message.data;

                // Give the content script a moment to remove its selection overlay
                // from the compositor before we capture the visible tab.
                await new Promise(resolve => setTimeout(resolve, 75));

                // Capture visible tab as PNG data URL
                const screenshotDataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
                    format: 'png'
                });

                // Crop screenshot to selected region
                const croppedDataUrl = await cropScreenshot({
                    screenshotDataUrl,
                    x, y, width, height,
                    devicePixelRatio: devicePixelRatio || 1
                });

                // Store as pending clothing image
                await chrome.storage.session.set({
                    pending_clothing_image: croppedDataUrl,
                    pending_original_url: croppedDataUrl,
                    pending_source_url: pageUrl || ''
                });

                // Send to sidebar
                chrome.runtime.sendMessage({
                    type: 'CAPTURE_IMAGE',
                    imageUrl: croppedDataUrl,
                    originalUrl: croppedDataUrl,
                    sourceUrl: pageUrl || ''
                }).catch((err) => {
                    // FIX (MEDIUM #10): Log failure reason instead of silent swallow.
                    // Silent failure means we lose visibility if the sidebar message handler
                    // is broken or SW dies before delivery. Retries below will mitigate user impact.
                    console.warn('[SW] CAPTURE_REGION: CAPTURE_IMAGE sendMessage failed:', err?.message || err);
                });

                // Retry SHOW_PENDING_CLOTHING for sidebar init timing
                const sendPending = () => {
                    chrome.runtime.sendMessage({ type: 'SHOW_PENDING_CLOTHING' }).catch(() => { });
                };
                setTimeout(sendPending, 500);
                setTimeout(sendPending, 1500);
                setTimeout(sendPending, 3000);
                setTimeout(sendPending, 6000);

                sendResponse({ success: true });
            } catch (err) {
                console.error('[SW] Region capture failed:', err);
                sendResponse({ success: false, error: err.message });
            }
        })();
        return true; // Keep message channel open for async
    }

    // FIX: Handle hover button try-on/wardrobe DIRECTLY — bypass sessionReady gate.
    // These actions don't need auth (only open sidePanel + store pending image).
    // CRITICAL: Gọi sidePanel.open() INLINE ngay tại đây — KHÔNG delegate sang async function.
    // Lý do: Khi SW dormant, Chrome cần load tất cả ES modules trước khi chạy code.
    // Nếu chờ handleContextTryonImage() (async), user gesture context có thể hết hạn.
    // sidePanel.open() PHẢI được gọi trong cùng microtask với message handler.
    if (message.type === 'CONTEXT_TRYON_IMAGE') {
        // STEP 1: Mở sidePanel NGAY LẬP TỨC — giữ user gesture context
        const tab = sender.tab;
        if (tab) {
            chrome.sidePanel.open({ windowId: tab.windowId })
                .catch(() => chrome.sidePanel.open({ tabId: tab.id }).catch(() => { }));
        }
        // STEP 2: Xử lý phần còn lại (store pending image, send messages)
        handleContextTryonImage(message.data, tab, true /* skipOpen */)
            .then(sendResponse)
            .catch(err => sendResponse({ success: false, error: err.message }));
        return true;
    }

    if (message.type === 'CONTEXT_ADD_WARDROBE') {
        // STEP 1: Mở sidePanel NGAY LẬP TỨC
        const tab = sender.tab;
        if (tab) {
            chrome.sidePanel.open({ windowId: tab.windowId })
                .catch(() => chrome.sidePanel.open({ tabId: tab.id }).catch(() => { }));
        }
        // STEP 2: Xử lý phần còn lại
        handleContextAddWardrobe(message.data, tab, true /* skipOpen */)
            .then(sendResponse)
            .catch(err => sendResponse({ success: false, error: err.message }));
        return true;
    }

    // Không log quá nhiều để tránh rác console
    if (message.type !== 'GET_AUTH_STATE') {
        // console.log(`[SW] Received message type: ${message.type}`);
    }

    // Gọi hàm định tuyến từ message_routing.js
    handleMessage(message, sender).then(sendResponse);

    // Trả về true để Chrome biết chúng ta sẽ gửi response bất đồng bộ
    return true;
});


// ==========================================
// STARTUP LOGIC
// ==========================================

// Initial setup khi service worker khởi động
(async () => {
    // Cho phép content scripts truy cập chrome.storage.session
    // (MV3 mặc định chỉ cho service worker + extension pages)
    await chrome.storage.session.setAccessLevel({
        accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS'
    });

    // CRITICAL: Restore Supabase client session từ storage TRƯỚC khi làm bất kỳ thứ gì.
    // Chrome kill SW bất kỳ lúc nào → Supabase client mất in-memory session.
    console.log('[SW] Restoring Supabase session after SW start...');
    await restoreSupabaseSession();
    console.log('[SW] Session restore complete');

    // Cập nhật trạng thái auth cache
    await updateCachedAuthState();

    // Hydrate demoState from persisted storage (prevents mock data resurrection)
    await initDemoState();

    // Mở cổng — message handler bắt đầu xử lý
    markSessionReady();
    console.log('[SW] Session ready gate OPENED');

    // P0-2: Recover interrupted try-ons after SW restart
    try {
        const pending = await chrome.storage.session.get('fitly_pending_tryon');
        const pendingTryon = pending.fitly_pending_tryon;
        if (pendingTryon?.tryonId) {
            const ageMs = Date.now() - (pendingTryon.timestamp || 0);
            if (ageMs > 10 * 60 * 1000) {
                console.log('[SW] Stale pending try-on (>10min), cleaning up:', pendingTryon.tryonId);
                await chrome.storage.session.remove('fitly_pending_tryon');
            } else if (pendingTryon.phase === 'uploading' || pendingTryon.phase === 'calling_edge') {
                console.log(`[SW] Recovering interrupted try-on: ${pendingTryon.tryonId} (phase: ${pendingTryon.phase})`);
                const token = await getAuthToken();
                if (token) {
                    const statusResp = await chrome.runtime.sendMessage({
                        type: 'GET_TRYON_STATUS',
                        data: { tryon_id: pendingTryon.tryonId },
                    }).catch(() => null);

                    if (statusResp?.success && statusResp.status === 'completed' && statusResp.result_url) {
                        console.log('[SW] Try-on recovered from DB:', pendingTryon.tryonId);
                        await chrome.storage.session.set({
                            fitly_tryon_recovery: {
                                tryonId: pendingTryon.tryonId,
                                resultUrl: statusResp.result_url,
                                gemsRemaining: statusResp.gems_remaining,
                            },
                        });
                        chrome.runtime.sendMessage({
                            type: 'TRYON_RECOVERY',
                            data: {
                                tryonId: pendingTryon.tryonId,
                                resultUrl: statusResp.result_url,
                                gemsRemaining: statusResp.gems_remaining,
                            },
                        }).catch(() => {});
                    } else {
                        console.log('[SW] Try-on not yet completed on server, cannot recover:', pendingTryon.tryonId);
                    }
                }
                await chrome.storage.session.remove('fitly_pending_tryon');
            }
        }
    } catch (recoveryErr) {
        console.warn('[SW] Try-on recovery check failed (non-blocking):', recoveryErr.message);
    }

    // Kiểm tra xem user có session không, nếu có thì bắt đầu sync
    const token = await getAuthToken();
    if (token) {
        startAutoSync();

        // Initial sync from cloud (delay một chút để tránh block startup)
        setTimeout(async () => {
            await syncFromCloud();
        }, 2000);
    }
})();

// Lắng nghe Supabase auth state changes để bật/tắt sync
supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        if (session?.access_token) {
            startAutoSync();
            if (event === 'SIGNED_IN') {
                syncFromCloud();
            }
        }
    } else if (event === 'SIGNED_OUT') {
        stopAutoSync();
    }
});
