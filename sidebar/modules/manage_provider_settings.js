/**
 * File: manage_provider_settings.js
 * Purpose: Quản lý UI + logic cho AI Provider Settings panel
 * Layer: Application (UI)
 * Domain: Settings → [provider selection, Replicate API key management]
 *
 * Storage keys:
 *   fitly_provider_preference  — 'auto' | 'openrouter' | 'replicate'
 *   fitly_replicate_key        — plaintext key, stored locally only
 *
 * Security:
 *   - Replicate key KHÔNG bao giờ gửi lên server Fitly
 *   - Key chỉ được gửi kèm request PROCESS_TRYON tới Supabase Edge Function
 *     thông qua service worker, để backend dùng trực tiếp với Replicate API
 */

// ─── Constants ──────────────────────────────────────────────────────────────

const STORAGE_KEY_PROVIDER = 'fitly_provider_preference';
const STORAGE_KEY_REPLICATE = 'fitly_replicate_key';
const DEFAULT_PROVIDER = 'openrouter'; // openrouter with fallback = auto in UX, but default is openrouter

// Provider labels for badge display
const PROVIDER_LABELS = {
    auto: 'Auto',
    openrouter: 'OpenRouter',
    replicate: 'Replicate',
};

// ─── Init ────────────────────────────────────────────────────────────────────

async function initProviderSettings() {
    // [Domain:Settings] STEP 1 — Attach event listeners
    const menuBtn = document.getElementById('menu-provider-settings');
    const panel = document.getElementById('provider-settings-panel');
    const closeBtn = document.getElementById('close-provider-panel');
    const providerOpts = document.querySelectorAll('.provider-option');
    const replicateKeyInput = document.getElementById('replicate-api-key-input');
    const saveKeyBtn = document.getElementById('save-replicate-key-btn');

    if (!menuBtn || !panel || !closeBtn) return;

    // [Domain:Settings] STEP 2 — Load saved state and reflect in UI
    await _refreshProviderUI();

    // [Domain:Settings] STEP 3 — Wire menu button
    menuBtn.addEventListener('click', () => {
        _closeAllPanels();
        panel.classList.remove('hidden');
        _refreshProviderUI(); // always re-read storage when opening
    });

    closeBtn.addEventListener('click', () => {
        panel.classList.add('hidden');
    });

    // [Domain:Settings] STEP 4 — Provider selection buttons
    providerOpts.forEach((btn) => {
        btn.addEventListener('click', async () => {
            const provider = btn.dataset.provider;
            if (!provider) return;
            await chrome.storage.local.set({ [STORAGE_KEY_PROVIDER]: provider });
            _updateProviderButtons(provider);
            _updateProviderBadge(provider);
            _updateReplicateKeySection(provider);
        });
    });

    // [Domain:Settings] STEP 5 — Save Replicate API key
    if (saveKeyBtn && replicateKeyInput) {
        saveKeyBtn.addEventListener('click', async () => {
            const key = replicateKeyInput.value.trim();
            const statusEl = document.getElementById('replicate-key-status');

            if (!key) {
                // Clear key
                await chrome.storage.local.remove(STORAGE_KEY_REPLICATE);
                _setKeyStatus(statusEl, '🗑️ Đã xóa key', 'var(--text-secondary)');
                replicateKeyInput.value = '';
                return;
            }

            // Basic validation — Replicate keys start with "r8_"
            if (!key.startsWith('r8_') || key.length < 20) {
                _setKeyStatus(statusEl, '❌ Key không hợp lệ (phải bắt đầu bằng r8_)', '#e53935');
                return;
            }

            await chrome.storage.local.set({ [STORAGE_KEY_REPLICATE]: key });
            _setKeyStatus(statusEl, '✅ Đã lưu key thành công', '#43a047');

            // Mask the input after saving
            setTimeout(() => {
                replicateKeyInput.value = key.substring(0, 6) + '•'.repeat(Math.max(0, key.length - 10)) + key.slice(-4);
            }, 800);
        });
    }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function _refreshProviderUI() {
    try {
        const data = await chrome.storage.local.get([STORAGE_KEY_PROVIDER, STORAGE_KEY_REPLICATE]);
        const provider = data[STORAGE_KEY_PROVIDER] || DEFAULT_PROVIDER;
        const savedKey = data[STORAGE_KEY_REPLICATE] || '';

        _updateProviderButtons(provider);
        _updateProviderBadge(provider);
        _updateReplicateKeySection(provider);

        // Show masked key if one is saved
        const replicateKeyInput = document.getElementById('replicate-api-key-input');
        if (replicateKeyInput && savedKey) {
            replicateKeyInput.value = savedKey.substring(0, 6) + '•'.repeat(Math.max(0, savedKey.length - 10)) + savedKey.slice(-4);
            replicateKeyInput.dataset.hasSavedKey = 'true';
        }
    } catch (err) {
        console.warn('[provider-settings] Failed to load saved state:', err);
    }
}

function _updateProviderButtons(activeProvider) {
    document.querySelectorAll('.provider-option').forEach((btn) => {
        const isActive = btn.dataset.provider === activeProvider;
        btn.classList.toggle('active', isActive);
    });
}

function _updateProviderBadge(provider) {
    const badge = document.getElementById('menu-provider-badge');
    if (badge) {
        badge.textContent = PROVIDER_LABELS[provider] || provider;
    }
}

function _updateReplicateKeySection(provider) {
    const section = document.getElementById('replicate-key-section');
    if (!section) return;
    // Show key input when Replicate or Auto is selected (both may need the key)
    const shouldShow = provider === 'replicate' || provider === 'auto';
    section.classList.toggle('hidden', !shouldShow);
}

function _setKeyStatus(el, message, color) {
    if (!el) return;
    el.textContent = message;
    el.style.color = color;
    setTimeout(() => {
        if (el.textContent === message) el.textContent = '';
    }, 4000);
}

function _closeAllPanels() {
    // Close profile menu if open
    const profileMenu = document.getElementById('profile-menu');
    if (profileMenu) profileMenu.classList.add('hidden');
    // Close language panel if open
    const langPanel = document.getElementById('language-panel');
    if (langPanel) langPanel.classList.add('hidden');
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Returns the current provider preference from chrome.storage.
 * Called by handle_tryon_processing.js to determine which provider to use.
 * Returns: { provider: string, replicateKey: string | null }
 */
async function getProviderPreference() {
    try {
        const data = await chrome.storage.local.get([STORAGE_KEY_PROVIDER, STORAGE_KEY_REPLICATE]);
        return {
            provider: data[STORAGE_KEY_PROVIDER] || DEFAULT_PROVIDER,
            replicateKey: data[STORAGE_KEY_REPLICATE] || null,
        };
    } catch (_) {
        return { provider: DEFAULT_PROVIDER, replicateKey: null };
    }
}

// Expose to window for cross-module access
window.initProviderSettings = initProviderSettings;
window.getProviderPreference = getProviderPreference;
