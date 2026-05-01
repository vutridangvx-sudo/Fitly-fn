/**
 * File: ENVIRONMENT_CONFIG.js
 * Purpose: Lưu trữ các cấu hình tĩnh, flag tính năng tự đồng bộ và dữ liệu giả (Mock) cho chế độ Demo
 * Layer: Infrastructure (Config)
 * * Data Contract:
 * - Constant outputs cho các state cơ bản và default demo
 */


// PRODUCTION: must always be false. Never set to true in committed code.
// For local testing, change temporarily and revert before commit.
export const DEMO_MODE_OVERRIDE = false;

export const FEATURES = {
    SYNC_TO_CLOUD: true,
    OFFLINE_FALLBACK: true,
    AUTO_SYNC_INTERVAL: 5 * 60 * 1000,
    USE_LOCAL_API: false,
};

// Centralized: import từ single source of truth
import { supabase } from '../extension/config.js';

export const SUPABASE_AUTH_URL = supabase.supabaseUrl;
// NOTE: Despite the name, this is the PUBLIC anon key (safe for client-side use).
// It is NOT a service_role key. Used as 'apikey' header in Supabase REST calls.
// Renaming would require updating 50+ import sites \u2014 kept for backward compatibility.
export const SUPABASE_AUTH_KEY = supabase.supabaseKey;

export const MOCK_USER = {
    id: 'mock-user-001',
    email: 'demo@fitly.app',
};

export const MOCK_PROFILE = {
    id: 'mock-user-001',
    email: 'demo@fitly.app',
    full_name: 'Demo User',
    display_name: 'Demo User',
    avatar_url: null,
    gems_balance: 50,
    model_image_url: null,
    created_at: new Date().toISOString(),
};

// Mock data removed — demo mode starts with empty arrays

// demoState starts EMPTY — populated by initDemoState() on SW startup.
// Mock data is only used as fallback for FIRST-EVER run (storage undefined).
export let demoState = {
    gemsBalance: 50,
    wardrobe: [],
    outfits: [],
    modelImage: null,
    recentClothing: [],
    userModels: [],
    defaultModelId: null,
};

/**
 * initDemoState — Load persisted demo state from chrome.storage.local.
 * Called once at service worker startup.
 *
 * Strategy:
 * - storage key exists (even if empty array) → use stored value as-is
 * - storage key undefined (first-ever run) → use MOCK_* defaults, then persist
 */
export async function initDemoState() {
    try {
        const storage = await chrome.storage.local.get(['demo_wardrobe', 'fitly_saved_outfits']);
        demoState.wardrobe = storage.demo_wardrobe || [];
        demoState.outfits = storage.fitly_saved_outfits || [];
    } catch (e) {
        console.warn('[ENVIRONMENT_CONFIG] initDemoState failed, using empty defaults:', e.message);
        demoState.wardrobe = [];
        demoState.outfits = [];
    }
}

/**
 * saveDemoState — Persist current demoState to chrome.storage.local.
 * Call after any mutation to wardrobe or outfits.
 */
export async function saveDemoState() {
    try {
        await chrome.storage.local.set({
            demo_wardrobe: demoState.wardrobe,
            fitly_saved_outfits: demoState.outfits,
        });
    } catch (e) {
        console.warn('[ENVIRONMENT_CONFIG] saveDemoState failed:', e.message);
    }
}
