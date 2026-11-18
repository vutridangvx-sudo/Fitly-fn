/**
 * File: state_and_config.js
 * Purpose: Khai báo state toàn cục, config constants, và i18n helpers
 * Layer: Domain
 *
 * Input: window.i18n (loaded từ lib/i18n.js)
 * Output: window.state, window.GEM_COST_*, helpers t(), formatPrice(), getTimeAgo(),
 *         getCategoryLabel(), getTagLabel(), $(), elements{}
 *
 * Flow:
 * 1. Destructure window.i18n refs
 * 2. Khai báo state object
 * 3. Export helper functions ra window
 */

// ==========================================
// I18N - Use window.i18n from lib/i18n.js
// ==========================================
const {
    SUPPORTED_LOCALES,
    DEFAULT_LOCALE,
    LOCALE_INFO,
    CURRENCY_CONFIG,
    TRANSLATIONS,
    LOADING_MESSAGES,
    t: i18nT,
    formatCurrency,
    formatPriceVND,
    formatTimeAgo,
    getLoadingMessage,
    saveLocalePreference,
    loadLocalePreference,
} = window.i18n || {};

// ==========================================
// GLOBAL STATE
// ==========================================
const state = {
    authenticated: false,
    user: null,
    profile: null,
    gemsBalance: 0,
    modelImage: null,
    clothingImage: null,
    selectedItems: [], // Array of { id, imageUrl, name, category }
    mixMatchMode: false, // false = single item (replace), true = multi item (up to 4)
    selectedCategory: 'top',
    clothingSourceUrl: null,
    resultImage: null,
    isProcessing: false,
    recentClothing: [],
    showRecentClothing: false,
    userModels: [],
    modelImageOffsets: {},
    defaultModelId: null,
    selectedModelId: null,
    results: [],
    savedOutfitTryOnResults: [],
    activePopups: [],
    resultWindows: {},
    nextResultId: 1,
    activeGalleryTab: 'latest',
    locale: DEFAULT_LOCALE || 'en',
    showGemsPanel: false,
    showLanguagePanel: false,
    hiddenOutfitIds: [], // IDs of outfits hidden by user (not deleted)
    showHiddenOutfits: false, // Toggle show/hide hidden outfits
    tryonProcessing: false, // Guard: suppress auth-expired handlers during active try-on
    activeTryOnRequestId: null,
    canCancelTryOn: false,
    isCancellingTryOn: false,
};

// ==========================================
// CONFIG
// ==========================================
// Web App Base URL
const WEB_APP_BASE_URL = 'https://fitly.app';

// Giá mặc định — được ghi đè bằng giá server qua refreshGemCostsFromServer().
// Server (process-tryon) luôn là nơi quyết định số gem bị trừ thật.
let GEM_COST_STANDARD = 10;
let GEM_COST_HD = 10;
let GEM_COST_EDIT = 8;
const GEM_COST_TRANSFER = 10;
const GEM_COST_ANALYZE = 1;
const MAX_SELECTED_ITEMS = 6;

const _SAMPLE_SVG_TOP = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200' fill='none'%3E%3Crect width='200' height='200' rx='12' fill='%23f0f0f0'/%3E%3Cpath d='M60 70h80v60a10 10 0 01-10 10H70a10 10 0 01-10-10V70z' fill='%23fff'/%3E%3Cpath d='M80 50c0-11 9-20 20-20s20 9 20 20v20H80V50z' fill='%23fff'/%3E%3Cpath d='M60 70l-20 15v25h20M140 70l20 15v25h-20' stroke='%23ddd' stroke-width='2' fill='%23fff'/%3E%3C/svg%3E";
const _SAMPLE_SVG_BOTTOM = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200' fill='none'%3E%3Crect width='200' height='200' rx='12' fill='%23f0f0f0'/%3E%3Cpath d='M70 50h60v10l5 90H95l-5-60-5 60H65l5-90V50z' fill='%234a6fa5'/%3E%3Crect x='70' y='50' width='60' height='12' rx='2' fill='%233d5d8a'/%3E%3C/svg%3E";
const _SAMPLE_SVG_DRESS = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200' fill='none'%3E%3Crect width='200' height='200' rx='12' fill='%23f0f0f0'/%3E%3Cpath d='M85 45c0-8 7-15 15-15s15 7 15 15v15H85V45z' fill='%23222'/%3E%3Cpath d='M80 60h40v5l15 75H65l15-75V60z' fill='%23222'/%3E%3C/svg%3E";

const SAMPLE_WARDROBE_ITEMS = [
    {
        id: 'sample-top-1',
        imageUrl: _SAMPLE_SVG_TOP,
        name: typeof t === 'function' ? t('sample_white_tshirt', {default: 'Áo Thun Trắng (Mẫu)'}) : 'Áo Thun Trắng (Mẫu)',
        category: 'top',
        isSample: true,
        sourceType: 'sample',
        saved: true
    },
    {
        id: 'sample-bottom-1',
        imageUrl: _SAMPLE_SVG_BOTTOM,
        name: typeof t === 'function' ? t('sample_jeans', {default: 'Quần Jeans (Mẫu)'}) : 'Quần Jeans (Mẫu)',
        category: 'bottom',
        isSample: true,
        sourceType: 'sample',
        saved: true
    },
    {
        id: 'sample-dress-1',
        imageUrl: _SAMPLE_SVG_DRESS,
        name: typeof t === 'function' ? t('sample_black_dress', {default: 'Váy Đen (Mẫu)'}) : 'Váy Đen (Mẫu)',
        category: 'dress',
        isSample: true,
        sourceType: 'sample',
        saved: true
    }
];

// ==========================================
// I18N HELPERS
// ==========================================
function t(key, varsOrLocale = {}, maybeVars = {}) {
    if (!i18nT) {
        console.warn('[i18n] i18n module not loaded');
        return key;
    }

    let locale = state.locale;
    let vars = varsOrLocale;

    // Backward compatibility: t(key, 'vi', { ...vars })
    if (typeof varsOrLocale === 'string') {
        locale = varsOrLocale;
        vars = maybeVars;
    }

    const safeVars = vars && typeof vars === 'object' ? vars : {};
    const translated = i18nT(key, locale, safeVars);

    // Support the existing call style: t('key', { default: 'fallback text' })
    if (translated === key && typeof safeVars.default === 'string') {
        return safeVars.default;
    }

    return translated;
}

function formatPrice(amountVND) {
    if (!formatCurrency) return amountVND + '₫';
    return formatCurrency(amountVND, state.locale);
}

function getTimeAgo(timestamp) {
    if (!formatTimeAgo) return '';
    return formatTimeAgo(timestamp, state.locale);
}

function getCategoryLabel(category) {
    if (!category) return '';
    return t(`category.${category}`) || category;
}

function getTagLabel(tag) {
    const colors = {
        latest: '#3b82f6',
        shared: '#10b981',
        draft: '#f59e0b',
        archived: '#6b7280'
    };
    const icons = {
        latest: 'schedule',
        shared: 'share',
        draft: 'edit_note',
        archived: 'archive'
    };
    return {
        label: t(`tag.${tag}`) || tag,
        icon: icons[tag] || 'label',
        color: colors[tag] || '#6b7280'
    };
}

// ==========================================
// DOM HELPERS
// ==========================================
const $ = (id) => document.getElementById(id);

const elements = {
    gemsDisplay: $('gems-display'),
    gemsCount: $('gems-count'),
    profileBtn: $('profile-btn'),
    sidebarLoadingSection: $('sidebar-loading-section'),
    authSection: $('auth-section'),
    mainContent: $('main-content'),
    resultSection: $('result-section'),
    loginGoogleBtn: $('login-google-btn'),
    modelImageContainer: $('model-image-container'),
    modelImage: $('model-image'),
    modelPlaceholder: $('model-placeholder'),
    modelUploadInput: $('model-upload-input'),
    changeModelBtn: $('change-model-btn'),
    clothingImageContainer: $('clothing-image-container'),
    clothingImage: $('clothing-image'),
    clothingPlaceholder: $('clothing-placeholder'),
    selectedItemsBubbles: $('selected-items-bubbles'),
    pasteUrlBtn: $('paste-url-btn'),
    tryOnBtn: $('try-on-btn'),
    duplicateTryOnWarning: $('duplicate-tryon-warning'),
    duplicateTryOnWarningText: $('duplicate-tryon-warning-text'),
    resultPreviewSection: $('result-preview-section'),
    resultThumbnails: $('result-thumbnails'),
    resultCount: $('result-count'),
    clearAllResults: $('clear-all-results'),
    loadingOverlay: $('loading-overlay'),
    loadingText: $('loading-text'),
    loadingProgressBar: $('loading-progress-bar'),
    loadingCancelBtn: $('loading-cancel-btn'),
    errorOverlay: $('error-overlay'),
    errorMessageText: $('error-message-text'),
    errorRetryBtn: $('error-retry-btn'),
    errorCloseBtn: $('error-close-btn'),
    successOverlay: $('success-overlay'),
    successMessageText: $('success-message-text'),
    successCloseBtn: $('success-close-btn'),
    recentClothingSection: null,
};

// Expose ra window
window.state = state;
window.GEM_COST_STANDARD = GEM_COST_STANDARD;
window.GEM_COST_HD = GEM_COST_HD;
window.GEM_COST_EDIT = GEM_COST_EDIT;
window.GEM_COST_TRANSFER = GEM_COST_TRANSFER;
window.GEM_COST_ANALYZE = GEM_COST_ANALYZE;
window.MAX_SELECTED_ITEMS = MAX_SELECTED_ITEMS;

/** Áp giá gem do server trả về (GET_GEM_COSTS) cho toàn bộ sidebar. */
function applyServerGemCosts(costs) {
    if (!costs || !(costs.standard > 0)) return false;
    GEM_COST_STANDARD = costs.standard;
    GEM_COST_HD = costs.hd > 0 ? costs.hd : costs.standard;
    GEM_COST_EDIT = costs.edit > 0 ? costs.edit : costs.standard;
    window.GEM_COST_STANDARD = GEM_COST_STANDARD;
    window.GEM_COST_HD = GEM_COST_HD;
    window.GEM_COST_EDIT = GEM_COST_EDIT;
    return true;
}

async function refreshGemCostsFromServer() {
    try {
        const response = await chrome.runtime.sendMessage({ type: 'GET_GEM_COSTS' });
        if (applyServerGemCosts(response?.costs) && typeof window.updateUI === 'function') {
            window.updateUI();
        }
    } catch (error) {
        console.warn('[Fitly] Could not load gem costs, using defaults:', error?.message);
    }
}
window.applyServerGemCosts = applyServerGemCosts;
window.refreshGemCostsFromServer = refreshGemCostsFromServer;
window.SAMPLE_WARDROBE_ITEMS = SAMPLE_WARDROBE_ITEMS;
window.t = t;
window.formatPrice = formatPrice;
window.getTimeAgo = getTimeAgo;
window.getCategoryLabel = getCategoryLabel;
window.getTagLabel = getTagLabel;
window.$ = $;
window.elements = elements;
window.i18nHelpers = {
    LOADING_MESSAGES,
    getLoadingMessage,
    saveLocalePreference,
    loadLocalePreference,
    SUPPORTED_LOCALES,
    DEFAULT_LOCALE,
    LOCALE_INFO,
    CURRENCY_CONFIG,
    formatPriceVND,
};
