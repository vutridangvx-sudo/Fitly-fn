/** File: validate_message_sender.js | Purpose: Chỉ cho content script (chạy trên trang web) gửi các message an toàn; message nhạy cảm chỉ nhận từ trang của extension | Layer: Infrastructure / Security | Domain: Messaging | Deps: none (pure, nhận runtimeId từ caller) */

/**
 * Message mà content script (sender.url là trang web) được phép gửi.
 * Danh sách lấy từ toàn bộ chrome.runtime.sendMessage trong content_scripts/.
 * Thêm type mới ở content script → phải thêm vào đây, nếu không service worker sẽ từ chối.
 */
export const CONTENT_SCRIPT_MESSAGE_TYPES = Object.freeze(new Set([
    'INJECT_FASHION_SCRIPTS',
    'STORE_CONTEXT_MENU_IMAGE',
    'SAVE_POPUP_STATE',
    'GET_POPUP_STATE',
    'POPUP_OPENED',
    'POPUP_CLOSED',
    'OPEN_COMPARE_VIEW',
    'RESULT_RENAMED',
    'SAVE_RESULT_OUTFIT',
    'CONTEXT_TRYON_IMAGE',
    'CONTEXT_ADD_WARDROBE',
    'FETCH_IMAGE_FOR_CACHE',
    'IMAGE_SELECTED',
    'CAPTURE_REGION',
    'GOOGLE_SIGN_IN',
]));

/** Message đăng nhập chỉ nhận từ content script chạy trên web app chính thức. */
export const AUTH_BRIDGE_MESSAGE_TYPES = Object.freeze(new Set([
    'AUTH_SUCCESS',
    'STORE_AUTH_TOKEN',
]));

export const FITLY_WEB_ORIGIN = 'https://fitly.app';

function getOrigin(url) {
    try {
        return new URL(url).origin;
    } catch {
        return null;
    }
}

/**
 * @param {string} runtimeId - chrome.runtime.id
 * @param {chrome.runtime.MessageSender} sender
 * @returns {boolean} true nếu sender là trang của chính extension (sidebar, popup, iframe sidebar)
 */
export function isExtensionPageSender(runtimeId, sender) {
    if (!sender || sender.id !== runtimeId) return false;
    const url = typeof sender.url === 'string' ? sender.url : '';
    return url.startsWith(`chrome-extension://${runtimeId}/`);
}

/**
 * Quyết định service worker có xử lý message hay không.
 * @param {string} runtimeId
 * @param {{ type?: string }} message
 * @param {chrome.runtime.MessageSender} sender
 * @returns {{ allowed: boolean, reason?: string }}
 */
export function isMessageAllowedFromSender(runtimeId, message, sender) {
    if (!sender || sender.id !== runtimeId) {
        return { allowed: false, reason: 'foreign_extension' };
    }
    if (isExtensionPageSender(runtimeId, sender)) {
        return { allowed: true };
    }

    const type = typeof message?.type === 'string' ? message.type : '';
    if (CONTENT_SCRIPT_MESSAGE_TYPES.has(type)) {
        return { allowed: true };
    }
    if (AUTH_BRIDGE_MESSAGE_TYPES.has(type)) {
        const origin = getOrigin(sender.url || sender.origin || '');
        return origin === FITLY_WEB_ORIGIN
            ? { allowed: true }
            : { allowed: false, reason: 'auth_bridge_wrong_origin' };
    }
    return { allowed: false, reason: 'not_allowed_from_content_script' };
}
