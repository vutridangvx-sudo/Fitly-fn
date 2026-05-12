/**
 * File: overlay_helpers.js
 * Purpose: Helper functions cho loading, error, success overlays, toast notifications.
 * Layer: Application (Sidebar UI Utilities)
 *
 * Dependencies: state, elements (global), t() (i18n), window.i18nHelpers
 *
 * Flow: Sidebar gọi showLoading/showToast/showErrorOverlay → update DOM
 */

// ==========================================
// OVERLAY HELPERS
// ==========================================

let loadingMessageInterval = null;
let loadingMessageIndex = 0;
let loadingUsesCustomText = false;
const LOADING_STAGE_ORDER = ['preparing', 'uploading', 'generating', 'finalizing'];
const LOADING_STAGE_CONTENT = {
    preparing: {
        progress: 12,
        labelKey: 'loading_stage.preparing.label',
        noteKey: 'loading_stage.preparing.note',
        labelFallback: 'Prepare',
        noteFallback: 'Preparing images and edit request.',
    },
    uploading: {
        progress: 32,
        labelKey: 'loading_stage.uploading.label',
        noteKey: 'loading_stage.uploading.note',
        labelFallback: 'Upload',
        noteFallback: 'Uploading images into the processing pipeline.',
    },
    generating: {
        progress: 58,
        labelKey: 'loading_stage.generating.label',
        noteKey: 'loading_stage.generating.note',
        labelFallback: 'Generate',
        noteFallback: 'Generating the updated outfit with AI.',
    },
    finalizing: {
        progress: 92,
        labelKey: 'loading_stage.finalizing.label',
        noteKey: 'loading_stage.finalizing.note',
        labelFallback: 'Finish',
        noteFallback: 'Checking the result and finishing the save.',
    },
};

function refreshLoadingCancelButton() {
    if (!elements.loadingCancelBtn) return;

    const shouldShow = state.isProcessing && state.canCancelTryOn;
    elements.loadingCancelBtn.classList.toggle('hidden', !shouldShow);
    elements.loadingCancelBtn.disabled = !!state.isCancellingTryOn;
    elements.loadingCancelBtn.textContent = state.isCancellingTryOn
        ? (typeof t === 'function' ? t('stopping', {default: 'Đang dừng...'}) : 'Đang dừng...')
        : (typeof t === 'function' ? t('stop_tryon', {default: 'Dừng thử đồ'}) : 'Dừng thử đồ');
}

function showLoading(show, text = null) {
    state.isProcessing = show;
    if (elements.loadingOverlay) elements.loadingOverlay.classList.toggle('hidden', !show);

    if (show) {
        updateProgress(0);
        refreshLoadingStageLabels();
        setLoadingStage('preparing');
        if (text && elements.loadingText) {
            loadingUsesCustomText = true;
            elements.loadingText.textContent = text;
            if (loadingMessageInterval) { clearInterval(loadingMessageInterval); loadingMessageInterval = null; }
        } else {
            loadingUsesCustomText = false;
            loadingMessageIndex = 0;
            updateLoadingMessage();
            loadingMessageInterval = setInterval(() => { loadingMessageIndex++; updateLoadingMessage(); }, 2500);
        }
        const tipElement = document.getElementById('loading-tip');
        if (tipElement) tipElement.textContent = '💡 ' + t('loading_tip');
    } else {
        loadingUsesCustomText = false;
        if (loadingMessageInterval) { clearInterval(loadingMessageInterval); loadingMessageInterval = null; }
        setLoadingStage('preparing', { progress: 0 });
    }
    refreshLoadingCancelButton();
    updateUI();
}

function updateLoadingMessage() {
    if (elements.loadingText) {
        const { getLoadingMessage, LOADING_MESSAGES } = window.i18nHelpers || {};
        if (getLoadingMessage) {
            elements.loadingText.textContent = getLoadingMessage(loadingMessageIndex, state.locale);
        } else {
            const fallback = [
                t('finding_style', { default: 'Finding the perfect fit... ✨' }),
                t('ai_working', { default: 'AI stylist is working magic... 🪄' }),
                t('almost_done', { default: 'Almost there, looking fabulous! 💫' })
            ];
            elements.loadingText.textContent = fallback[loadingMessageIndex % fallback.length];
        }
    }
}

function updateProgress(percent) {
    const clamped = Math.max(0, Math.min(100, percent));
    if (elements.loadingProgressBar) elements.loadingProgressBar.style.width = `${clamped}%`;
    const progressContainer = document.querySelector('.magic-progress-container');
    if (progressContainer) progressContainer.style.setProperty('--loading-progress', `${clamped}%`);
    const progressText = document.getElementById('loading-progress-text');
    if (progressText) progressText.textContent = clamped > 0 ? `${Math.round(clamped)}%` : '...';
}

function setLoadingStage(stageKey, options = {}) {
    const resolvedStage = LOADING_STAGE_ORDER.includes(stageKey) ? stageKey : 'preparing';
    const stageConfig = LOADING_STAGE_CONTENT[resolvedStage] || LOADING_STAGE_CONTENT.preparing;
    const activeIndex = LOADING_STAGE_ORDER.indexOf(resolvedStage);

    document.querySelectorAll('.loading-stage').forEach((element, index) => {
        element.classList.toggle('is-active', index === activeIndex);
        element.classList.toggle('is-complete', index < activeIndex);
    });

    const stageNote = document.getElementById('loading-stage-note');
    if (stageNote) {
        stageNote.textContent = options.note || t(stageConfig.noteKey, { default: stageConfig.noteFallback });
    }

    const nextProgress = typeof options.progress === 'number' ? options.progress : stageConfig.progress;
    if (!options.skipProgressUpdate) {
        const current = parseFloat(elements.loadingProgressBar?.style.width || '0');
        updateProgress(Math.max(current, nextProgress));
    }
}

function refreshLoadingStageLabels() {
    document.querySelectorAll('.loading-stage').forEach((element) => {
        const stageKey = element.dataset.stage;
        const stageConfig = LOADING_STAGE_CONTENT[stageKey];
        const labelElement = element.querySelector('.loading-stage-label');

        if (!stageConfig || !labelElement) return;

        labelElement.textContent = t(stageConfig.labelKey, { default: stageConfig.labelFallback });
    });
}

function refreshOverlayI18n() {
    refreshLoadingStageLabels();

    const activeStageKey = document.querySelector('.loading-stage.is-active')?.dataset.stage || 'preparing';
    const stageConfig = LOADING_STAGE_CONTENT[activeStageKey] || LOADING_STAGE_CONTENT.preparing;
    const stageNote = document.getElementById('loading-stage-note');
    const tipElement = document.getElementById('loading-tip');

    if (stageNote) {
        stageNote.textContent = t(stageConfig.noteKey, { default: stageConfig.noteFallback });
    }

    if (tipElement) {
        tipElement.textContent = '💡 ' + t('loading_tip');
    }

    if (state.isProcessing && !loadingUsesCustomText) {
        updateLoadingMessage();
    }

    refreshLoadingCancelButton();
}

function showErrorOverlay(show, message = null, options = {}) {
    if (elements.errorOverlay) {
        elements.errorOverlay.classList.toggle('hidden', !show);
        if (show && message && elements.errorMessageText) {
            elements.errorMessageText.textContent = message;
        }
        // Show diagnostic detail (collapsed) for debugging
        const detailEl = document.getElementById('error-diagnostic-detail');
        if (show && options.diagnostic && detailEl) {
            detailEl.textContent = options.diagnostic;
            detailEl.classList.remove('hidden');
        } else if (detailEl) {
            detailEl.textContent = '';
            detailEl.classList.add('hidden');
        }
    }
}

function showSuccessOverlay(show, message = null) {
    if (elements.successOverlay) {
        elements.successOverlay.classList.toggle('hidden', !show);
        if (show && message && elements.successMessageText) elements.successMessageText.textContent = message;
    }
}

function showToast(message, type = 'info') {
    const existing = document.querySelector('.toast');
    if (existing) existing.remove();
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    document.body.appendChild(toast);
    const delay = (type === 'warning' || type === 'error') ? 5000 : 3000;
    setTimeout(() => toast.remove(), delay);
}

// Expose ra window
window.showLoading = showLoading;
window.updateProgress = updateProgress;
window.showErrorOverlay = showErrorOverlay;
window.showSuccessOverlay = showSuccessOverlay;
window.showToast = showToast;
window.setLoadingStage = setLoadingStage;
window.refreshOverlayI18n = refreshOverlayI18n;
window.refreshLoadingCancelButton = refreshLoadingCancelButton;
