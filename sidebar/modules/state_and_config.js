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

const GEM_COST_STANDARD = 10;
const GEM_COST_HD = 10;
const GEM_COST_EDIT = 8;
const GEM_COST_TRANSFER = 10;
const GEM_COST_ANALYZE = 1;
const MAX_SELECTED_ITEMS = 6;

const SAMPLE_WARDROBE_ITEMS = [
    {
        id: 'sample-top-1',
        imageUrl: 'https://imagedelivery.net/qN-Bf1D73hED6VwLofVz0A/top.jpg/public', // placeholder
        name: typeof t === 'function' ? t('sample_white_tshirt', {default: 'Áo Thun Trắng (Mẫu)'}) : 'Áo Thun Trắng (Mẫu)',
        category: 'top',
        isSample: true,
        sourceType: 'sample',
        saved: true
    },
    {
        id: 'sample-bottom-1',
        imageUrl: 'https://imagedelivery.net/qN-Bf1D73hED6VwLofVz0A/bottom.jpg/public', // placeholder
        name: typeof t === 'function' ? t('sample_jeans', {default: 'Quần Jeans (Mẫu)'}) : 'Quần Jeans (Mẫu)',
        category: 'bottom',
        isSample: true,
        sourceType: 'sample',
        saved: true
    },
    {
        id: 'sample-dress-1',
        imageUrl: 'https://imagedelivery.net/qN-Bf1D73hED6VwLofVz0A/dress.jpg/public', // placeholder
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
