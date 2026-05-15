/**
 * File: manage_user_models.js
 * Purpose: Quản lý user model photos - load, render, add, delete, set default
 * Layer: Domain
 *
 * Input: Messages từ service worker (GET_USER_MODELS, ADD_USER_MODEL, DELETE, SET_DEFAULT)
 * Output: Cập nhật state.userModels, state.modelImage, render grid UI
 *
 * Flow:
 * 1. loadUserModels → fetch từ service worker → update state
 * 2. renderUserModels → build HTML grid với thumbnail circles
 * 3. Scroll: setupInfiniteScrollForModels (pagination placeholder)
 * 4. addUserModel → gửi lên service worker → reload grid
 * 5. deleteUserModel / setDefaultModel → cập nhật state + re-render
 */

let modelImagePanResizeObserver = null;

// ============================================================================
// MODEL PHOTO CONSENT GATE — Require acknowledgment before first model upload
// ============================================================================
const _MODEL_CONSENT_KEY = 'fitly_model_photo_consent';

/**
 * Ensure user has acknowledged the model photo usage agreement.
 * Shows a one-time consent dialog on first upload. Persisted in chrome.storage.local.
 * Skipped for sources that are already user-owned (e.g. tryon_result, cloud_sync).
 *
 * @returns {Promise<boolean>} true if consent granted, false if declined
 */
async function _ensureModelPhotoConsent() {
    // Check persistent consent flag
    try {
        const store = await chrome.storage.local.get(_MODEL_CONSENT_KEY);
        if (store[_MODEL_CONSENT_KEY]) return true;
    } catch (_) { /* proceed to dialog */ }

    // Fallback: if dialog is unavailable (e.g. during tests), allow
    if (typeof window.showConfirmDialog !== 'function') return true;

    const confirmed = await window.showConfirmDialog({
        type: 'warning',
        title: t('model_consent.title') || 'Photo Usage Agreement',
        message: (t('model_consent.message')
            || 'By uploading a model photo, you confirm that:\n\n'
            + '1. This is your own photo, or you have the person\'s explicit consent.\n'
            + '2. You will not use photos of celebrities or public figures.\n'
            + '3. You understand that results are for personal use only.\n\n'
            + 'Fitly may block photos that violate this policy.'),
        icon: '📸',
        confirmText: t('model_consent.confirm') || 'I Agree',
        cancelText: t('cancel') || 'Cancel',
    });

    if (confirmed) {
        chrome.storage.local.set({ [_MODEL_CONSENT_KEY]: true }).catch(() => {});
    }

    return confirmed;
}

async function loadUserModels() {
    console.log('[ModelLoad] ▶ START loadUserModels()');
    try {
        const response = await chrome.runtime.sendMessage({ type: 'GET_USER_MODELS' });
        console.log('[ModelLoad] ◀ GET_USER_MODELS response:', {
            success: response?.success,
            modelCount: response?.models?.length,
            defaultModelId: response?.defaultModelId,
            hasThumbnails: !!response?.thumbnails && Object.keys(response.thumbnails || {}).length > 0
        });

        if (response?.success) {
            const realModels = (response.models || []).map(m => ({
                id: m.id,
                imageUrl: m.url || m.imageUrl,
                url: m.url || m.imageUrl,
                isPublic: !!m.isPublic,
                createdAt: m.createdAt || m.created_at || m.timestamp || Date.now()
            }));

            console.log('[ModelLoad] realModels mapped:', realModels.length, 'items');
            realModels.forEach((m, i) => {
                const urlPreview = (m.url || '').slice(0, 60);
                console.log(`[ModelLoad]   [${i}] id=${m.id} url=${urlPreview}...`);
            });

            if (realModels.length > 0) {
                state.userModels = realModels;
            } else {
                // API returned empty — user deleted all models, clear stale data
                state.userModels = [];
            }

            state.defaultModelId = response.defaultModelId;

            // Lưu thumbnails cho fallback offline
            if (response.thumbnails) {
                state.modelThumbnails = response.thumbnails;
            }

            console.log('[ModelLoad] state.defaultModelId =', state.defaultModelId);

            // STEP 0: Preserve user's current selection if it still exists in the model list
            // FIX: loadUserModels() was overwriting state.modelImage on every reload,
            // including after try-on success — causing next try-on to use wrong model.
            let modelSelected = false;

            if (state.selectedModelId) {
                const currentSelection = state.userModels.find(m => m.id === state.selectedModelId);
                if (currentSelection) {
                    state.modelImage = currentSelection.url;
                    modelSelected = true;
                    console.log('[ModelLoad] ✅ PRESERVED current selection:', state.selectedModelId, '→', (state.modelImage || '').slice(0, 60) + '...');
                } else {
                    console.warn('[ModelLoad] ⚠️ selectedModelId', state.selectedModelId, 'no longer exists in list — will re-select');
                    state.selectedModelId = null;
                }
            }

            // STEP 1: Try to find and set the default model (only if no current selection)
            if (!modelSelected && state.defaultModelId) {
                const defaultModel = state.userModels.find(m => m.id === state.defaultModelId);
                console.log('[ModelLoad] defaultModel found?', !!defaultModel, defaultModel?.id);
                if (defaultModel) {
                    state.modelImage = defaultModel.url;
                    state.selectedModelId = defaultModel.id;
                    modelSelected = true;
                    console.log('[ModelLoad] ✅ state.modelImage SET from default =', (state.modelImage || '').slice(0, 60) + '...');
                } else {
                    console.warn('[ModelLoad] ⚠️ defaultModelId is set but model NOT FOUND — will fallback');
                }
            }

            // STEP 2: Fallback — pick first model if no default was resolved
            if (!modelSelected && state.userModels.length > 0) {
                const fallbackModel = state.userModels[0];
                state.modelImage = fallbackModel.url;
                state.selectedModelId = fallbackModel.id;
                state.defaultModelId = fallbackModel.id;
                modelSelected = true;
                console.log('[ModelLoad] ✅ Fallback to first model:', fallbackModel.id);
            }

            // STEP 3: Always call updateUI when models exist
            if (modelSelected) {
                updateUI();
                console.log('[ModelLoad] ✅ updateUI() called after model selection');
            } else {
                console.log('[ModelLoad] No models available → showing placeholder');
            }

            renderUserModels();
            console.log('[ModelLoad] ✅ renderUserModels() done');
        } else {
            console.error('[ModelLoad] ❌ GET_USER_MODELS failed:', response);
        }
    } catch (error) {
        console.error('[ModelLoad] ❌ Exception in loadUserModels:', error);
    }
    console.log('[ModelLoad] ▶ END loadUserModels(). Final state.modelImage =', state.modelImage ? 'IS SET' : 'null');
}


function renderUserModels() {
    const grid = document.getElementById('user-models-grid');
    if (!grid) return;

    let displayModels = state.userModels || [];
    const isEmpty = displayModels.length === 0;

    const hidePublic = !!state.hidePublicModels;

    // CRITICAL: Deduplicate by imageUrl trước khi render
    const seenUrls = new Set();
    let finalModels = displayModels.filter(m => {
        if (hidePublic && m.isPublic) return false;
        const url = m.imageUrl || m.url;
        if (!url || seenUrls.has(url)) return false;
        seenUrls.add(url);
        return true;
    });

    if (finalModels.length > 0) {
        finalModels.sort((a, b) => {
            const aIsActive = state.selectedModelId === a.id || state.modelImage === a.imageUrl;
            const bIsActive = state.selectedModelId === b.id || state.modelImage === b.imageUrl;
            if (aIsActive && !bIsActive) return -1;
            if (!aIsActive && bIsActive) return 1;
            const aTime = a.createdAt ? new Date(a.createdAt).getTime() : (parseInt(a.id) || 0);
            const bTime = b.createdAt ? new Date(b.createdAt).getTime() : (parseInt(b.id) || 0);
            return bTime - aTime;
        });
    }

    // If the current selection is a public model and the toggle hides it,
    // switch to the first visible uploaded model so the checkbox has an obvious effect.
    const selectedModel = displayModels.find(m => m.id === state.selectedModelId);
    if (hidePublic && selectedModel?.isPublic) {
        const replacementModel = finalModels[0] || null;
        if (replacementModel) {
            const nextUrl = replacementModel.imageUrl || replacementModel.url;
            state.modelImage = nextUrl;
            state.selectedModelId = replacementModel.id;
            chrome.storage.local.set({ model_image: nextUrl }).catch(console.error);
        } else {
            state.modelImage = null;
            state.selectedModelId = null;
            chrome.storage.local.remove('model_image').catch(console.error);
        }
        updateUI();
    }

    let html = '';

    if (isEmpty) {
        html += ``;
    } else {
        html += `
            <button class="add-model-card" id="add-model-btn-card" title="${t('user_model.add_new_title')}">
                <span class="material-symbols-outlined">add</span>
            </button>
        `;
        const thumbnails = state.modelThumbnails || {};
        html += finalModels.map((item, index) => {
            const isActive = state.selectedModelId === item.id || state.modelImage === item.imageUrl;
            const isDefault = state.defaultModelId === item.id;
            const isPinned = isDefault;
            // Fallback thumbnail cho trường hợp cloud URL load fail
            const thumbSrc = thumbnails[item.id] || '';

            const displayImageUrl = resolveModelDisplayUrl(item.imageUrl || item.url);

            return `
                <div class="user-model-item ${isActive ? 'active' : ''} ${isPinned ? 'pinned' : ''}"
                     data-id="${item.id}"
                     data-url="${item.imageUrl}"
                     data-thumb="${thumbSrc}"
                     data-public="${!!item.isPublic}"
                     title="${t('user_model.model_image_title').replace('{index}', index + 1)}${isPinned ? ' (' + t('user_model.pinned_badge') + ')' : ''}">
                    <img src="${displayImageUrl}" alt="Model ${index + 1}">                    <div class="item-index">${index + 1}</div>
                    ${isPinned ? '<div class="pin-badge" title="' + t('user_model.pinned_badge') + '"><span class="material-symbols-outlined">push_pin</span></div>' : ''}
                    ${isActive ? '<div class="model-label">' + t('user_model.model_label') + '</div>' : ''}
                </div>
            `;
        }).join('');
    }

    grid.innerHTML = html;

    // Add error handlers for model images (CSP-compliant)
    grid.querySelectorAll('.user-model-item img').forEach(img => {
        img.addEventListener('error', function () {
            if (this.dataset.errorHandled) return;
            this.dataset.errorHandled = 'true';

            // Try fallback thumbnail
            const thumb = this.closest('.user-model-item')?.dataset.thumb;
            if (thumb && this.src !== thumb) {
                this.src = thumb;
                this.closest('.user-model-item')?.classList.add('using-local');
            } else {
                this.style.opacity = '0.3';
            }
        }, { once: true });
    });

    grid.querySelectorAll('.user-model-item').forEach(item => {
        item.addEventListener('click', () => {
            const id = item.dataset.id;
            const url = item.dataset.url;
            state.modelImage = url;
            state.selectedModelId = id;
            chrome.storage.local.set({ model_image: url }).catch(console.error);
            updateUI();
            renderUserModels();
        });
    });

    const addBtn = document.getElementById('add-model-btn-card');
    if (addBtn) {
        addBtn.addEventListener('click', () => {
            document.getElementById('model-upload-input').click();
        });
    }

    setupInfiniteScrollForModels(grid);
}

/**
 * Purpose: Compress & resize ảnh trước khi lưu vào Chrome storage
 * Input: dataUrl (base64), maxSize (px)
 * Output: Promise<string> - compressed base64 JPEG
 */
function resizeImageForStorage(dataUrl, maxSize = 768) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            let { width, height } = img;

            if (width <= maxSize && height <= maxSize) {
                if (dataUrl.startsWith('data:image/jpeg') && dataUrl.length < 400000) {
                    resolve(dataUrl);
                    return;
                }
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                canvas.getContext('2d').drawImage(img, 0, 0, width, height);
                resolve(canvas.toDataURL('image/jpeg', 0.60));
                return;
            }

            if (width > height) {
                height = Math.round(height * maxSize / width);
                width = maxSize;
            } else {
                width = Math.round(width * maxSize / height);
                height = maxSize;
            }

            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            canvas.getContext('2d').drawImage(img, 0, 0, width, height);
            resolve(canvas.toDataURL('image/jpeg', 0.60));
        };
        img.onerror = () => reject(new Error('Failed to load image for resize'));
        img.src = dataUrl;
    });
}

function setupInfiniteScrollForModels(grid) {
    if (!grid || grid._scrollObserverSet) return;
    grid._scrollObserverSet = true;

    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                loadMoreModels();
            }
        });
    }, { threshold: 0.5 });

    const sentinel = grid.querySelector('.scroll-sentinel');
    if (sentinel) observer.observe(sentinel);
}

async function loadMoreModels() {
    console.log('[Infinite Scroll] Reached end of list');
    // TODO: Implement pagination when backend supports it
}

async function addUserModel(imageUrl, source = 'upload', originalHash = null) {
    // CONSENT GATE — require acknowledgment for user-uploaded photos.
    // Skip for sources that are already user-owned or system-managed.
    const skipConsentSources = ['tryon_result', 'cloud_sync', 'demo', 'public'];
    if (!skipConsentSources.includes(source)) {
        const consentOk = await _ensureModelPhotoConsent();
        if (!consentOk) {
            showToast(t('model_consent.declined') || 'Please accept the photo usage agreement to upload.', 'warning');
            return false;
        }
    }

    try {
        const response = await chrome.runtime.sendMessage({
            type: 'ADD_USER_MODEL',
            data: { imageUrl, source, originalHash }
        });
        if (response?.success) {
            await loadUserModels();
            if (response.model) {
                state.modelImage = response.model.url;
                state.selectedModelId = response.model.id;
                chrome.storage.local.set({ model_image: response.model.url }).catch(console.error);
                updateUI();
            }
            return true;
        }
        return false;
    } catch (error) {
        console.error('Failed to add user model:', error);
        return false;
    }
}

async function deleteUserModel(modelId) {
    if (!modelId || modelId.startsWith('mock')) {
        showToast(t('user_model.delete_demo_warning'), 'warning');
        return;
    }
    const confirmed = await showConfirmDialog({
        type: 'delete',
        icon: '🗑️',
        title: t('delete_confirm') || 'Xóa ảnh này?',
        message: t('delete_model_message') || 'Ảnh mẫu này sẽ bị xóa vĩnh viễn.',
        confirmText: t('delete') || 'Xóa',
        cancelText: t('close') || 'Hủy',
    });
    if (!confirmed) return;

    // Tìm URL của model đang xoá để clear luôn thẻ active
    const deletedModel = state.userModels.find(m => m.id === modelId);
    const deletedUrl = deletedModel ? deletedModel.url : null;
    const deletedIsPublic = !!deletedModel?.isPublic;

    try {
        const response = await chrome.runtime.sendMessage({
            type: 'DELETE_USER_MODEL',
            data: { modelId, modelUrl: deletedUrl, isPublic: deletedIsPublic }
        });
        if (response?.success) {
            // Xoá logic
            if (state.selectedModelId === modelId || state.modelImage === deletedUrl || state.userModels.length <= 1) {
                state.selectedModelId = null;
                state.modelImage = null;
                chrome.storage.local.remove('model_image');
            }
            // Loại trực tiếp khỏi mảng trong memory trước khi load lại db, ép render mượt
            state.userModels = state.userModels.filter(m => m.id !== modelId);

            await loadUserModels(); // Load lại state từ DB — also renders internally
            updateUI();
            removeMainImageActions(); // Remove 2 nút Pin/Xóa trên hình đã bị xóa
            showToast(t('photo_deleted'), 'success');
        } else {
            showToast(response?.error || t('photo_delete_error'), 'error');
        }
    } catch (error) {
        console.error('Failed to delete user model:', error);
        showToast(t('photo_delete_error'), 'error');
    }
}

async function setDefaultModel(modelId) {
    try {
        const response = await chrome.runtime.sendMessage({
            type: 'SET_DEFAULT_MODEL',
            data: { modelId }
        });
        if (response?.success) {
            state.defaultModelId = modelId;
            if (modelId) {
                const model = state.userModels.find(m => m.id === modelId);
                if (model) {
                    state.modelImage = model.url;
                    state.selectedModelId = modelId;
                    chrome.storage.local.set({ model_image: model.url }).catch(console.error);
                }
                showToast(t('default_set'), 'success');
            } else {
                showToast(t('user_model.unpinned_info'), 'info');
            }
            renderUserModels();
            updateUI();
        }
    } catch (error) {
        console.error('Failed to set default model:', error);
        showToast(t('error_short'), 'error');
    }
}

function getActiveModelPanKey() {
    return state.selectedModelId || state.modelImage || null;
}

function getStoredModelImageOffset() {
    const key = getActiveModelPanKey();
    if (!key) return 0;
    return Number(state.modelImageOffsets?.[key]) || 0;
}

function setStoredModelImageOffset(offsetY) {
    const key = getActiveModelPanKey();
    if (!key) return 0;
    if (!state.modelImageOffsets) state.modelImageOffsets = {};
    state.modelImageOffsets[key] = offsetY;
    return offsetY;
}

function getModelImagePanBounds() {
    const modelImageContainer = elements.modelImageContainer;
    const modelImage = elements.modelImage;

    if (!modelImageContainer || !modelImage || !state.modelImage) {
        return { maxOffset: 0, overflow: 0, renderedHeight: 0 };
    }

    const containerRect = modelImageContainer.getBoundingClientRect();
    const naturalWidth = Number(modelImage.naturalWidth) || 0;
    const naturalHeight = Number(modelImage.naturalHeight) || 0;

    if (!containerRect.width || !containerRect.height || !naturalWidth || !naturalHeight) {
        return { maxOffset: 0, overflow: 0, renderedHeight: 0 };
    }

    const renderedHeight = containerRect.width * (naturalHeight / naturalWidth);
    const overflow = Math.max(0, renderedHeight - containerRect.height);

    return {
        maxOffset: overflow / 2,
        overflow,
        renderedHeight,
    };
}

function clampModelImageOffset(offsetY) {
    const safeOffset = Number.isFinite(offsetY) ? offsetY : 0;
    const { maxOffset } = getModelImagePanBounds();

    if (!maxOffset) return 0;

    return Math.max(-maxOffset, Math.min(maxOffset, safeOffset));
}

function clearModelImagePanState() {
    const modelImageContainer = elements.modelImageContainer;
    if (!modelImageContainer) return;

    modelImageContainer.style.setProperty('--model-image-offset-y', '0px');
    modelImageContainer.classList.remove('model-pan-enabled', 'model-pan-dragging');
    modelImageContainer.removeAttribute('data-pan-hint');
    delete modelImageContainer.dataset.dragSuppressClick;
}

function syncModelImagePanState() {
    const modelImageContainer = elements.modelImageContainer;
    const modelImage = elements.modelImage;

    if (!modelImageContainer || !modelImage || !state.modelImage || modelImage.classList.contains('hidden')) {
        clearModelImagePanState();
        return;
    }

    const clampedOffset = clampModelImageOffset(getStoredModelImageOffset());
    setStoredModelImageOffset(clampedOffset);
    modelImageContainer.style.setProperty('--model-image-offset-y', `${clampedOffset}px`);

    const { maxOffset } = getModelImagePanBounds();
    const canPan = maxOffset > 8;
    modelImageContainer.classList.toggle('model-pan-enabled', canPan);
    modelImageContainer.classList.remove('model-pan-dragging');

    if (canPan) {
        modelImageContainer.dataset.panHint = t('user_model.drag_preview_hint', {
            default: typeof t === 'function' ? t('scroll_to_view_photos', {default: 'Kéo lên/xuống để xem ảnh'}) : 'Kéo lên/xuống để xem ảnh'
        });
    } else {
        modelImageContainer.removeAttribute('data-pan-hint');
    }
}

function setupModelImagePanHandlers() {
    const modelImageContainer = document.getElementById('model-image-container');
    const modelImage = document.getElementById('model-image');

    if (!modelImageContainer || !modelImage) return;
    if (modelImageContainer.dataset.panInitialized === 'true') return;
    modelImageContainer.dataset.panInitialized = 'true';
    modelImage.draggable = false;

    let activePointerId = null;
    let dragStartY = 0;
    let dragStartOffset = 0;
    let didDrag = false;

    modelImageContainer.addEventListener('dragstart', (event) => event.preventDefault());

    modelImageContainer.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        if (!state.modelImage || !modelImageContainer.classList.contains('model-pan-enabled')) return;
        if (event.target.closest('.main-image-actions')) return;

        activePointerId = event.pointerId;
        dragStartY = event.clientY;
        dragStartOffset = getStoredModelImageOffset();
        didDrag = false;

        modelImageContainer.classList.add('model-pan-dragging');
        modelImageContainer.setPointerCapture?.(event.pointerId);
    });

    modelImageContainer.addEventListener('pointermove', (event) => {
        if (activePointerId === null || event.pointerId !== activePointerId) return;

        const deltaY = event.clientY - dragStartY;
        if (!didDrag && Math.abs(deltaY) < 4) return;

        didDrag = true;
        const nextOffset = clampModelImageOffset(dragStartOffset + deltaY);
        setStoredModelImageOffset(nextOffset);
        modelImageContainer.style.setProperty('--model-image-offset-y', `${nextOffset}px`);

        if (event.cancelable) event.preventDefault();
    });

    const stopDragging = (event) => {
        if (activePointerId === null || event.pointerId !== activePointerId) return;

        if (didDrag) {
            modelImageContainer.dataset.dragSuppressClick = 'true';
        }

        modelImageContainer.classList.remove('model-pan-dragging');
        modelImageContainer.releasePointerCapture?.(event.pointerId);
        activePointerId = null;
    };

    modelImageContainer.addEventListener('pointerup', stopDragging);
    modelImageContainer.addEventListener('pointercancel', stopDragging);

    modelImage.addEventListener('load', () => {
        const runOnFrame = window.requestAnimationFrame || ((callback) => setTimeout(callback, 0));
        runOnFrame(() => {
            syncModelImagePanState();
        });
    });

    if (typeof ResizeObserver === 'function') {
        modelImagePanResizeObserver?.disconnect();
        modelImagePanResizeObserver = new ResizeObserver(() => syncModelImagePanState());
        modelImagePanResizeObserver.observe(modelImageContainer);
    }

    window.addEventListener('resize', syncModelImagePanState);
    syncModelImagePanState();
}

function renderMainImageActions() {
    removeMainImageActions();
    if (!state.selectedModelId || state.selectedModelId.startsWith('mock')) return;

    const imageWrapper = elements.modelImage?.parentElement;
    if (!imageWrapper) return;

    const isPinned = state.defaultModelId === state.selectedModelId;
    const actionsHTML = `
        <div class="main-image-actions" id="main-image-actions">
            <button class="main-action-btn pin-btn" id="main-pin-btn" title="${isPinned ? t('user_model.unpin_tooltip') : t('user_model.pin_tooltip')}">
                <span class="material-symbols-outlined">${isPinned ? 'keep_off' : 'push_pin'}</span>
                <span class="btn-label">${isPinned ? t('user_model.unpin_action') : t('user_model.pin_action')}</span>
            </button>
            <button class="main-action-btn delete-btn" id="main-delete-btn" title="${t('delete')}">
                <span class="material-symbols-outlined">delete</span>
                <span class="btn-label">${t('delete')}</span>
            </button>
        </div>
    `;
    imageWrapper.insertAdjacentHTML('beforeend', actionsHTML);

    document.getElementById('main-pin-btn')?.addEventListener('click', async (e) => {
        e.stopPropagation();
        await (isPinned ? setDefaultModel(null) : setDefaultModel(state.selectedModelId));
    });

    document.getElementById('main-delete-btn')?.addEventListener('click', async (e) => {
        e.stopPropagation();
        await deleteUserModel(state.selectedModelId);
    });
}

function removeMainImageActions() {
    document.getElementById('main-image-actions')?.remove();
}

function setupMainImageClickHandler() {
    const modelImageContainer = document.getElementById('model-image-container');
    const modelImage = document.getElementById('model-image');
    const modelUploadInput = document.getElementById('model-upload-input');

    if (modelImageContainer && modelImage && modelUploadInput) {
        setupModelImagePanHandlers();
        modelImageContainer.addEventListener('click', (e) => {
            if (modelImageContainer.dataset.dragSuppressClick === 'true') {
                delete modelImageContainer.dataset.dragSuppressClick;
                return;
            }
            if (e.target.closest('.main-image-actions')) return;
            if (state.modelImage && !state.selectedModelId?.startsWith('mock')) {
                openImagePopup(state.modelImage);
            } else {
                modelUploadInput.click();
            }
        });
    }
}

function openImagePopup(imageUrl) {
    const overlay = document.createElement('div');
    overlay.style.cssText = `
        position: fixed; inset: 0; background: rgba(0,0,0,0.9);
        z-index: 10000; display: flex; align-items: center;
        justify-content: center; cursor: zoom-out; animation: fadeIn 0.2s ease-out;
    `;

    const img = document.createElement('img');
    img.src = resolveModelDisplayUrl(imageUrl);
    img.style.cssText = `
        max-width: 90%; max-height: 90%; object-fit: contain;
        border-radius: 12px; box-shadow: 0 8px 32px rgba(0,0,0,0.5);
    `;
    img.onerror = () => {
        img.style.display = 'none';
        const errMsg = document.createElement('p');
        errMsg.textContent = typeof t === 'function' ? t('cannot_load_image_expired', {default: 'Không thể tải ảnh — URL có thể đã hết hạn'}) : 'Không thể tải ảnh — URL có thể đã hết hạn';
        errMsg.style.cssText = 'color: rgba(255,255,255,0.7); font-size: 14px; text-align: center;';
        overlay.appendChild(errMsg);
    };

    const closeBtn = document.createElement('button');
    closeBtn.innerHTML = '<span class="material-symbols-outlined">close</span>';
    closeBtn.style.cssText = `
        position: absolute; top: 20px; right: 20px; width: 48px; height: 48px;
        border-radius: 50%; background: rgba(255,255,255,0.9); border: none;
        cursor: pointer; display: flex; align-items: center;
        justify-content: center; font-size: 24px; transition: transform 0.2s;
    `;
    closeBtn.addEventListener('mouseenter', () => closeBtn.style.transform = 'scale(1.1)');
    closeBtn.addEventListener('mouseleave', () => closeBtn.style.transform = 'scale(1)');

    const closePopup = () => {
        overlay.style.animation = 'fadeOut 0.2s ease-out';
        setTimeout(() => overlay.remove(), 200);
    };

    closeBtn.addEventListener('click', closePopup);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closePopup(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePopup(); }, { once: true });

    overlay.appendChild(img);
    overlay.appendChild(closeBtn);
    document.body.appendChild(overlay);
}

// Expose ra window
window.generateImageHash = function (str) {
    if (!str) return null;
    let hash = 0;
    for (let i = 0, len = str.length; i < len; i++) {
        let chr = str.charCodeAt(i);
        hash = ((hash << 5) - hash) + chr;
        hash |= 0;
    }
    return hash.toString(36);
};

window.loadUserModels = loadUserModels;
window.renderUserModels = renderUserModels;
window.resizeImageForStorage = resizeImageForStorage;
window.addUserModel = addUserModel;
window.deleteUserModel = deleteUserModel;
window.setDefaultModel = setDefaultModel;
window.renderMainImageActions = renderMainImageActions;
window.removeMainImageActions = removeMainImageActions;
window.getModelImagePanBounds = getModelImagePanBounds;
window.syncModelImagePanState = syncModelImagePanState;
window.setupModelImagePanHandlers = setupModelImagePanHandlers;
window.setupMainImageClickHandler = setupMainImageClickHandler;
window.openImagePopup = openImagePopup;
window.setupInfiniteScrollForModels = setupInfiniteScrollForModels;
window.loadMoreModels = loadMoreModels;
window.resolveModelDisplayUrl = resolveModelDisplayUrl;

function resolveModelDisplayUrl(url) {
    if (typeof url === 'string' && url.startsWith('/assets/')) {
        return chrome.runtime.getURL(url.slice(1));
    }
    return url;
}

// --- Toggle Hide Public Models ---
async function initHidePublicModelsToggle() {
    const toggle = document.getElementById('hide-public-models-toggle');
    if (!toggle) return;
    if (toggle.dataset.initialized === 'true') return;
    toggle.dataset.initialized = 'true';

    // Load initial state
    try {
        const data = await chrome.storage.local.get(['hide_all_public_models']);
        state.hidePublicModels = !!data.hide_all_public_models;
        toggle.checked = state.hidePublicModels;
        if (state.userModels.length > 0) {
            renderUserModels();
        }
    } catch (err) {
        console.error('Failed to load hide_all_public_models state', err);
    }

    // Listen for changes
    toggle.addEventListener('change', async (e) => {
        state.hidePublicModels = e.target.checked;
        try {
            await chrome.storage.local.set({ hide_all_public_models: state.hidePublicModels });
            renderUserModels();
        } catch (err) {
            console.error('Failed to save hide_all_public_models state', err);
        }
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHidePublicModelsToggle);
} else {
    initHidePublicModelsToggle();
}
