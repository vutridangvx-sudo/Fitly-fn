/** File: fetch_gem_costs.js | Purpose: Lấy giá gem thực tế mà server đang tính (ai_config) để sidebar hiển thị/kiểm tra đúng | Layer: Infrastructure | Domain: Gems → [pricing] | Deps: ENVIRONMENT_CONFIG, debug_logger */

import { SUPABASE_AUTH_KEY, SUPABASE_AUTH_URL as SUPABASE_URL } from './ENVIRONMENT_CONFIG.js';
import { log } from './debug_logger.js';

const CACHE_KEY = 'fitly_gem_costs';
const CACHE_TTL_MS = 60 * 60 * 1000; // 1h

function _toPositiveInt(value) {
    const n = Number.parseInt(value, 10);
    return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Chuẩn hóa row ai_config → giá gem dùng ở client.
 * process-tryon tính: standard = cost_standard, hd = cost_hd, edit = cost_standard.
 * @param {{ cost_standard?: number, cost_hd?: number } | null} row
 * @returns {{ standard: number, hd: number, edit: number } | null}
 */
export function normalizeGemCosts(row) {
    const standard = _toPositiveInt(row?.cost_standard);
    if (!standard) return null;
    const hd = _toPositiveInt(row?.cost_hd) || standard;
    return { standard, hd, edit: standard };
}

/**
 * Handle GET_GEM_COSTS — trả giá server (cache 1h). Lỗi mạng → trả cache cũ hoặc null
 * (sidebar giữ giá mặc định; server vẫn là nơi quyết định số gem bị trừ).
 * @param {{ forceRefresh?: boolean }} [data]
 * @returns {Promise<{ success: boolean, costs: object | null, cached?: boolean }>}
 */
export async function handleGetGemCosts(data = {}) {
    const stored = (await chrome.storage.local.get(CACHE_KEY))[CACHE_KEY];
    if (!data.forceRefresh && stored?.costs && Date.now() - (stored.fetchedAt || 0) < CACHE_TTL_MS) {
        return { success: true, costs: stored.costs, cached: true };
    }

    try {
        const response = await fetch(
            `${SUPABASE_URL}/rest/v1/ai_config?id=eq.default&select=cost_standard,cost_hd`,
            { headers: { apikey: SUPABASE_AUTH_KEY, Authorization: `Bearer ${SUPABASE_AUTH_KEY}` } },
        );
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const rows = await response.json();
        const costs = normalizeGemCosts(Array.isArray(rows) ? rows[0] : null);
        if (!costs) throw new Error('ai_config has no valid costs');

        await chrome.storage.local.set({ [CACHE_KEY]: { costs, fetchedAt: Date.now() } });
        return { success: true, costs, cached: false };
    } catch (error) {
        log('[GEM_COSTS] Fetch failed, using cached/default costs:', error.message);
        return { success: !!stored?.costs, costs: stored?.costs || null, cached: true };
    }
}
