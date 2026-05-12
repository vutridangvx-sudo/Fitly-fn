/**
 * File: collection_picker.js
 * Purpose: Modal component for picking a collection to add an item to
 * Layer: Presentation
 * Domain: Wardrobe -> Collections
 */

function injectCollectionPickerCSS() {
    if (document.getElementById('fitly-collection-picker-style')) return;

    const style = document.createElement('style');
    style.id = 'fitly-collection-picker-style';
    style.textContent = `
        /* ===== FITLY COLLECTION PICKER ===== */
        .fitly-picker-backdrop {
            position: fixed;
            inset: 0;
            z-index: 99999;
            display: flex;
            align-items: center;
            justify-content: center;
            background: rgba(0, 0, 0, 0.55);
            backdrop-filter: blur(4px);
            -webkit-backdrop-filter: blur(4px);
            animation: fitly-backdrop-in 0.2s ease-out;
        }

        .fitly-picker-backdrop.closing {
            animation: fitly-backdrop-out 0.2s ease-in forwards;
        }

        .fitly-picker-dialog {
            background: var(--color-card, #ffffff);
            border: 1px solid var(--color-border-dark, #e7e5e4);
            border-radius: 20px;
            width: 320px;
            max-width: 90vw;
            box-shadow: 0 12px 40px rgba(0,0,0,0.08);
            animation: fitly-dialog-in 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);
            position: relative;
            display: flex;
            flex-direction: column;
            max-height: 80vh;
            overflow: hidden;
            color: var(--color-foreground, #4a4a4a);
        }

        .fitly-picker-dialog.closing {
            animation: fitly-dialog-out 0.18s ease-in forwards;
        }

        .fitly-picker-header {
            padding: 20px 24px 16px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            border-bottom: 1px solid var(--color-border-light, #f5f5f5);
        }

        .fitly-picker-title {
            font-size: 16px;
            font-weight: 700;
            margin: 0;
            display: flex;
            align-items: center;
            gap: 8px;
        }

        .fitly-picker-close {
            background: transparent;
            border: none;
            color: var(--color-foreground-secondary, #8d8d8d);
            cursor: pointer;
            padding: 4px;
            display: flex;
            align-items: center;
            justify-content: center;
            border-radius: 50%;
            transition: background 0.2s;
        }

        .fitly-picker-close:hover {
            background: rgba(0,0,0,0.05);
            color: var(--color-foreground, #4a4a4a);
        }

        .fitly-picker-body {
            padding: 16px 24px 24px;
            overflow-y: auto;
            flex-grow: 1;
        }

        .fitly-picker-list {
            display: flex;
            flex-direction: column;
            gap: 12px;
        }

        .fitly-picker-item {
            display: flex;
            align-items: center;
            gap: 12px;
            padding: 12px;
            border: 1px solid var(--color-border-dark, #e7e5e4);
            border-radius: 12px;
            cursor: pointer;
            transition: all 0.2s ease;
            background: var(--color-background-secondary, #fbfbfb);
        }

        .fitly-picker-item:hover {
            border-color: var(--color-primary, #bcaaa4);
            background: var(--color-card, #ffffff);
            transform: translateY(-2px);
            box-shadow: 0 4px 12px rgba(0,0,0,0.05);
        }

        .fitly-picker-item-icon {
            font-size: 24px;
        }

        .fitly-picker-item-details {
            flex-grow: 1;
            display: flex;
            flex-direction: column;
            gap: 2px;
        }

        .fitly-picker-item-name {
            font-weight: 600;
            font-size: 14px;
        }

        .fitly-picker-item-count {
            font-size: 12px;
            color: var(--color-foreground-secondary, #8d8d8d);
        }

        .fitly-picker-create-btn {
            width: 100%;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            padding: 12px;
            margin-top: 16px;
            border: 1px dashed var(--color-primary, #bcaaa4);
            border-radius: 12px;
            background: transparent;
            color: var(--color-primary-dark, #8d6e63);
            font-weight: 600;
            font-size: 14px;
            cursor: pointer;
            transition: all 0.2s ease;
        }

        .fitly-picker-create-btn:hover {
            background: rgba(141,110,99,0.05);
            border-color: var(--color-primary-dark, #8d6e63);
        }

        .fitly-picker-empty {
            text-align: center;
            padding: 24px 0;
            color: var(--color-foreground-secondary, #8d8d8d);
            font-size: 14px;
        }
    `;
    document.head.appendChild(style);
}

/**
 * Show collection picker modal
 * @param {string} itemId 
 * @param {string} itemType 'clothing' or 'outfit'
 */
async function showCollectionPicker(itemId, itemType = 'clothing') {
    injectCollectionPickerCSS();

    return new Promise(async (resolve) => {
        const backdropEl = document.createElement('div');
        backdropEl.className = 'fitly-picker-backdrop';
        
        // Initial HTML with loading state
        backdropEl.innerHTML = `
            <div class="fitly-picker-dialog" role="dialog" aria-modal="true">
                <div class="fitly-picker-header">
                    <h3 class="fitly-picker-title">
                        <span class="material-symbols-outlined">library_add</span>
                        Thêm vào bộ sưu tập
                    </h3>
                    <button class="fitly-picker-close" id="fitly-picker-close-top">
                        <span class="material-symbols-outlined">close</span>
                    </button>
                </div>
                <div class="fitly-picker-body" id="fitly-picker-body">
                    <div style="text-align: center; padding: 20px;">
                        <span class="material-symbols-outlined" style="animation: spin 1s linear infinite; font-size: 24px; color: var(--color-primary);">progress_activity</span>
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(backdropEl);

        const dialogEl = backdropEl.querySelector('.fitly-picker-dialog');
        const closeBtn = backdropEl.querySelector('#fitly-picker-close-top');

        function closeDialog(result) {
            backdropEl.classList.add('closing');
            dialogEl?.classList.add('closing');
            setTimeout(() => {
                backdropEl.remove();
                resolve(result);
            }, 200);
        }

        closeBtn.addEventListener('click', () => closeDialog(false));
        backdropEl.addEventListener('click', (e) => {
            if (e.target === backdropEl) closeDialog(false);
        });

        // Load collections
        const res = await chrome.runtime.sendMessage({ type: 'GET_COLLECTIONS' });
        const collections = res?.collections || [];
        const bodyEl = backdropEl.querySelector('#fitly-picker-body');

        if (collections.length === 0) {
            bodyEl.innerHTML = `
                <div class="fitly-picker-empty">
                    <span class="material-symbols-outlined" style="font-size: 48px; margin-bottom: 12px; opacity: 0.5;">inbox</span>
                    <p>${typeof t === "function" ? t("no_collections", {default: "Chưa có bộ sưu tập nào."}) : "Chưa có bộ sưu tập nào."}</p>
                </div>
                <button class="fitly-picker-create-btn" id="fitly-picker-create">
                    <span class="material-symbols-outlined">add</span>
                    ${typeof t === "function" ? t("create_new_collection", {default: "Tạo bộ sưu tập mới"}) : "Tạo bộ sưu tập mới"}
                </button>
            `;
        } else {
            bodyEl.innerHTML = `
                <div class="fitly-picker-list">
                    ${collections.map(col => `
                        <div class="fitly-picker-item" data-id="${col.id}">
                            <div class="fitly-picker-item-icon">${col.emoji || '📁'}</div>
                            <div class="fitly-picker-item-details">
                                <span class="fitly-picker-item-name">${col.name}</span>
                                <span class="fitly-picker-item-count">${col.item_count || col.items?.length || 0} items</span>
                            </div>
                        </div>
                    `).join('')}
                </div>
                <button class="fitly-picker-create-btn" id="fitly-picker-create">
                    <span class="material-symbols-outlined">add</span>
                    ${typeof t === "function" ? t("create_new_collection", {default: "Tạo bộ sưu tập mới"}) : "Tạo bộ sưu tập mới"}
                </button>
            `;
        }

        // Add to collection click
        const items = bodyEl.querySelectorAll('.fitly-picker-item');
        items.forEach(item => {
            item.addEventListener('click', async () => {
                const collectionId = item.dataset.id;
                
                // Show loading on the item
                item.style.opacity = '0.7';
                item.style.pointerEvents = 'none';

                const addRes = await chrome.runtime.sendMessage({
                    type: 'ADD_TO_COLLECTION',
                    data: { collectionId, itemId, itemType }
                });

                if (addRes?.success) {
                    if (addRes.message === 'Already in collection') {
                        if (typeof showToast === 'function') showToast('Item đã có trong bộ sưu tập này', 'info');
                    } else {
                        if (typeof showToast === 'function') showToast('Đã thêm vào bộ sưu tập', 'success');
                    }
                } else {
                    if (typeof showToast === 'function') showToast(addRes?.error || 'Lỗi khi thêm vào bộ sưu tập', 'error');
                }
                
                // Refresh collection grid if it's currently open
                if (typeof renderCollectionsGrid === 'function' && 
                    !document.getElementById('wardrobe-collections-container')?.classList.contains('hidden')) {
                    renderCollectionsGrid();
                }

                closeDialog(true);
            });
        });

        // Create new collection click
        const createBtn = bodyEl.querySelector('#fitly-picker-create');
        if (createBtn) {
            createBtn.addEventListener('click', async () => {
                const name = prompt('Tên bộ sưu tập mới:');
                if (!name?.trim()) return;
                
                createBtn.innerHTML = '<span class="material-symbols-outlined" style="animation: spin 1s linear infinite;">progress_activity</span> ${typeof t === "function" ? t("creating_collection", {default: "Đang tạo..."}) : "Đang tạo..."}';
                createBtn.style.pointerEvents = 'none';

                const emojis = ['📁', '💎', '🌸', '🔥', '⭐', '🎨', '🏖️', '💼', '🎉', '👔'];
                const emoji = emojis[Math.floor(Math.random() * emojis.length)];
                
                const createRes = await chrome.runtime.sendMessage({ 
                    type: 'CREATE_COLLECTION', 
                    data: { name: name.trim(), emoji } 
                });

                if (createRes?.success) {
                    if (typeof showToast === 'function') showToast(`Đã tạo: ${emoji} ${name.trim()}`, 'success');
                    
                    // Immediately add the item to the new collection
                    await chrome.runtime.sendMessage({
                        type: 'ADD_TO_COLLECTION',
                        data: { collectionId: createRes.collection.id, itemId, itemType }
                    });
                    
                    if (typeof renderCollectionsGrid === 'function' && 
                        !document.getElementById('wardrobe-collections-container')?.classList.contains('hidden')) {
                        renderCollectionsGrid();
                    }

                    closeDialog(true);
                } else {
                    if (typeof showToast === 'function') showToast(createRes?.error || 'Không thể tạo', 'error');
                    closeDialog(false);
                }
            });
        }
    });
}

window.showCollectionPicker = showCollectionPicker;
