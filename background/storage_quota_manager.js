/**
 * File: storage_quota_manager.js
 * Purpose: Manage chrome.storage.local quota to prevent exhaustion crashes.
 * Layer: Infrastructure
 *
 * FIX (HIGH #7):
 * chrome.storage.local has a ~10MB total limit. Heavy wardrobe users (200+ saved items
 * with cached base64 images at 1–5MB each) will hit quota during write operations,
 * causing silent failures or data corruption. No eviction policy existed.
 *
 * Strategy:
 * 1. Check available quota BEFORE every large write via getBytesInUse()
 * 2. LRU eviction: keep newest N items with full base64, replace older base64 with
 *    their original_image_url/source_url so they still display but use <1KB each
 * 3. Quota safety margin: keep 1MB buffer to avoid edge-of-quota writes
 * 4. All wardrobe writes go through quotaAwareWardrobeWrite() to enforce the policy
 *
 * Data Contract:
 * - Exports: checkQuotaAndEvict, quotaAwareWardrobeWrite, getStorageStats
 */

const QUOTA_SAFETY_MARGIN_BYTES = 1 * 1024 * 1024; // Keep 1MB free
const QUOTA_WARNING_THRESHOLD_BYTES = 8 * 1024 * 1024; // Warn at 80%
const MAX_CACHED_BASE64_ITEMS = 50; // Max wardrobe items allowed to keep full base64

/**
 * Get current storage usage stats.
 * @returns {Promise<{usedBytes: number, availableBytes: number, percentUsed: number}>}
 */
export async function getStorageStats() {
    try {
        const bytesInUse = await chrome.storage.local.getBytesInUse();
        // chrome.storage.local has a 10MB (10,485,760 byte) quota
        const TOTAL_QUOTA = 10 * 1024 * 1024;
        return {
            usedBytes: bytesInUse,
            availableBytes: Math.max(0, TOTAL_QUOTA - bytesInUse),
            percentUsed: Math.round((bytesInUse / TOTAL_QUOTA) * 100),
            totalQuota: TOTAL_QUOTA,
        };
    } catch (err) {
        console.warn('[StorageQuota] getBytesInUse failed:', err?.message);
        return { usedBytes: 0, availableBytes: 0, percentUsed: 0, totalQuota: 0 };
    }
}

/**
 * Check if a write of estimatedSizeBytes will exceed the quota safety margin.
 * If so, evict LRU base64-cached wardrobe items until there's enough room.
 *
 * @param {number} estimatedSizeBytes - Estimated size of the incoming write
 * @returns {Promise<{allowed: boolean, evictedCount: number, reason: string}>}
 */
export async function checkQuotaAndEvict(estimatedSizeBytes) {
    const stats = await getStorageStats();
    const safeLimit = stats.totalQuota - QUOTA_SAFETY_MARGIN_BYTES;

    // Normalize estimate — base64 strings are already included in estimatedSizeBytes
    const effectiveSize = estimatedSizeBytes || 0;
    const projectedTotal = stats.usedBytes + effectiveSize;

    if (projectedTotal <= safeLimit) {
        return { allowed: true, evictedCount: 0, reason: 'quota_ok' };
    }

    console.warn(
        `[StorageQuota] Quota warning: using ${stats.percentUsed}% (~${_formatBytes(stats.usedBytes)}/` +
        `${_formatBytes(stats.totalQuota)}). Projected write: ${_formatBytes(effectiveSize)}. Starting eviction...`
    );

    // Evict LRU base64-cached items until projectedTotal <= safeLimit
    let evictedCount = 0;
    let evictedBytes = 0;

    const storage = await chrome.storage.local.get('demo_wardrobe');
    let wardrobe = storage.demo_wardrobe || [];

    // Sort by created_at descending (newest first) — we evict oldest first
    const sorted = [...wardrobe].sort((a, b) => {
        const aTime = a.created_at ? new Date(a.created_at).getTime() : 0;
        const bTime = b.created_at ? new Date(b.created_at).getTime() : 0;
        return aTime - bTime; // oldest first
    });

    for (const item of sorted) {
        if (evictedBytes >= effectiveSize + QUOTA_SAFETY_MARGIN_BYTES) break;
        if (evictedCount >= MAX_CACHED_BASE64_ITEMS) break;

        // Only evict items that have a recoverable fallback URL
        const hasRecoverableUrl = item.original_image_url?.startsWith('http')
            || item.source_url?.startsWith('http');

        if (!hasRecoverableUrl) continue;

        // Estimate size of base64 data URL
        const base64Size = item.image_url?.length || 0;
        if (base64Size < 10_000) continue; // Not base64 or too small — skip

        // Replace full base64 with the fallback URL
        item.image_url = item.original_image_url || item.source_url;
        item._base64_evicted = true; // Flag so we know it was demoted

        evictedBytes += base64Size - (item.image_url?.length || 0);
        evictedCount++;
    }

    if (evictedCount > 0) {
        try {
            await chrome.storage.local.set({ demo_wardrobe: wardrobe });
            const newStats = await getStorageStats();
            console.warn(
                `[StorageQuota] Evicted ${evictedCount} base64 items (freed ~${_formatBytes(evictedBytes)}). ` +
                `New usage: ${newStats.percentUsed}% (${_formatBytes(newStats.usedBytes)}/${_formatBytes(newStats.totalQuota)})`
            );
        } catch (evictErr) {
            console.error('[StorageQuota] Eviction write failed:', evictErr?.message);
        }
    }

    // Re-check: is there still enough room?
    const finalStats = await getStorageStats();
    if (finalStats.usedBytes + effectiveSize > finalStats.totalQuota - QUOTA_SAFETY_MARGIN_BYTES) {
        console.error('[StorageQuota] CRITICAL: Quota still exceeded after eviction. Write will likely fail.');
        return {
            allowed: false,
            evictedCount,
            reason: 'quota_exceeded_after_eviction',
        };
    }

    return {
        allowed: true,
        evictedCount,
        reason: evictedCount > 0 ? 'evicted' : 'no_base64_to_evict',
    };
}

/**
 * Wrapper for wardrobe writes that enforces quota safety.
 * Use this instead of direct chrome.storage.local.set for wardrobe operations.
 *
 * @param {object} wardrobe - The wardrobe array to write
 * @param {object} [options]
 * @param {boolean} [options.skipQuotaCheck] - Skip eviction (for small updates like is_favorite toggle)
 * @returns {Promise<{success: boolean, evictedCount: number, error?: string}>}
 */
export async function quotaAwareWardrobeWrite(wardrobe, options = {}) {
    const { skipQuotaCheck = false } = options;

    // Estimate the size of the incoming wardrobe array as a JSON string
    // plus a buffer for other keys that will be written simultaneously
    const estimatedWardrobeBytes = new Blob([JSON.stringify(wardrobe)]).size;
    const totalWriteEstimate = estimatedWardrobeBytes + 50_000; // 50KB buffer for other keys

    if (!skipQuotaCheck) {
        const quotaResult = await checkQuotaAndEvict(totalWriteEstimate);

        if (!quotaResult.allowed) {
            console.error('[StorageQuota] Cannot write wardrobe — quota exceeded after eviction');
            return {
                success: false,
                evictedCount: quotaResult.evictedCount,
                error: 'Không đủ bộ nhớ lưu trữ. Vui lòng xóa một số item cũ.',
            };
        }
    }

    try {
        await chrome.storage.local.set({ demo_wardrobe: wardrobe });
        return { success: true, evictedCount: 0 };
    } catch (writeErr) {
        const msg = writeErr?.message || '';
        if (msg.includes('QuotaBytes') || msg.includes('QUOTA_BYTES')) {
            console.error('[StorageQuota] Write failed due to quota exceeded:', msg);
            return {
                success: false,
                evictedCount: 0,
                error: 'Không đủ bộ nhớ lưu trữ. Vui lòng xóa một số item cũ.',
            };
        }
        throw writeErr; // Re-throw non-quota errors
    }
}

/**
 * Estimate the byte size of a wardrobe item for quota planning.
 * Used to estimate large base64 images when they haven't been stringified yet.
 *
 * @param {object} item - A wardrobe item object
 * @returns {number} Estimated byte size
 */
export function estimateItemBytes(item) {
    if (!item) return 0;
    try {
        return new Blob([JSON.stringify(item)]).size;
    } catch {
        return 0;
    }
}

function _formatBytes(bytes) {
    if (bytes < 1024) return `${bytes}B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`;
    return `${Math.round(bytes / (1024 * 1024))}MB`;
}