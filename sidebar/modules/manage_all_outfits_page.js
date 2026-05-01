/**
 * File: manage_all_outfits_page.js
 * Purpose: Quản lý màn hình "All Outfits" (Select Looks) — grid 2 cột, filter, select, compare, lookbook
 * Layer: Presentation
 *
 * Input: state.results (local try-on), GET_OUTFITS (saved outfits), GET_DELETED_OUTFITS (trash)
 * Output: DOM updates cho all-outfits-section
 *
 * Flow:
 * 1. openAllOutfits() → show section, load + merge data, render grid
 * 2. filterAllOutfits(tab) → All / Favorites / Deleted
 * 3. toggleOutfitSelect(id) → select/deselect outfit, update bottom bar
 * 4. Compare / Lookbook integration
 * 5. Search outfits by name
 */

// ==========================================
// STATE
// ==========================================
let allOutfitsData = []; // Merged list of all outfits
let allOutfitsDeletedData = []; // Outfits in trash bin
let allOutfitsActiveTab = 'all';
let allOutfitsSelectedIds = [];
let allOutfitsFavoriteIds = [];
let allOutfitsSearchQuery = '';
let allOutfitsSearchVisible = false;
let isMultiSelectMode = false;

function isReferenceOnlyOutfitRecord(outfit) {
    if (!outfit) return false;
    if (outfit.isReferenceOnly === true) return true;
    return String(outfit.source || outfit.sourceType || outfit.source_type || '').toLowerCase() === 'external';
}

/**
 * Normalize image URL for dedup: strip query params (signed tokens).
 * "https://storage.com/img.jpg?token=abc" → "https://storage.com/img.jpg"
 */
function normalizeImageUrl(url) {
    if (!url) return '';
    try {
        const parsed = new URL(url);
        return parsed.origin + parsed.pathname;
    } catch {
        return url;
    }
}

// Track visibility state before opening All Outfits
let wasInlineResultVisible = false;
let wasCreatedOutfitsVisible = false;

// ==========================================
// PERSISTENCE — Favorites
// ==========================================

function loadFavoriteOutfitIds() {
    try {
        const raw = localStorage.getItem('fitly_favorite_outfit_ids');
        allOutfitsFavoriteIds = raw ? JSON.parse(raw) : [];
    } catch (_e) {
        allOutfitsFavoriteIds = [];
    }
}

function saveFavoriteOutfitIds() {
    try {
        localStorage.setItem('fitly_favorite_outfit_ids', JSON.stringify(allOutfitsFavoriteIds));
    } catch (_e) { /* storage full */ }
}

function toggleFavorite(id) {
    const strId = String(id);
    const idx = allOutfitsFavoriteIds.indexOf(strId);
    if (idx === -1) {
        allOutfitsFavoriteIds.push(strId);
    } else {
        allOutfitsFavoriteIds.splice(idx, 1);
    }
    saveFavoriteOutfitIds();
    renderAllOutfitsGrid();
}

// ==========================================
// OPEN / CLOSE — now delegated to unified wardrobe section
// ==========================================

async function openAllOutfits() {
    // Redirect to unified wardrobe with outfits tab
    if (window.openWardrobe) {
        await openWardrobe('outfits');
        return;
    }
}

function closeAllOutfits() {
    // Redirect to unified wardrobe close
    if (window.closeWardrobe) {
        closeWardrobe();
        return;
    }
}

/**
 * Initialize outfits data and render (called by wardrobe tab switch)
 */
async function initOutfitsView() {
    loadFavoriteOutfitIds();
    allOutfitsSelectedIds = [];
    allOutfitsSearchQuery = '';
    allOutfitsSearchVisible = false;
    await loadAllOutfitsData();
    renderAllOutfitsGrid();
    updateAllOutfitsBottomBar();
}

// ==========================================
// DATA LOADING
// ==========================================

async function loadAllOutfitsData() {
    allOutfitsData = [];

    // STEP 1: Load saved outfits from background (cloud source of truth)
    let cloudDeletedImageUrls = new Set();
    try {
        const response = await chrome.runtime.sendMessage({ type: 'GET_OUTFITS', data: { limit: 100 } });
        if (response?.success && response.outfits?.length > 0) {
            response.outfits.forEach(outfit => {
                allOutfitsData.push({
                    id: String(outfit.id),
                    name: outfit.name || 'Outfit',
                    imageUrl: outfit.result_image_url,
                    clothingUrl: outfit.clothing_image_url,
                    modelUrl: outfit.model_image_url,
                    sourceUrl: outfit.source_url || null,
                    timestamp: outfit.created_at ? new Date(outfit.created_at).getTime() : Date.now(),

                    tags: outfit.tags || [],
                    source: outfit.source_type || 'ai',
                    isReferenceOnly: (outfit.source_type || 'ai') === 'external',
                    isHidden: false,
                });
            });
        }
    } catch (err) {
        console.warn('[AllOutfits] Failed to load saved outfits:', err);
    }

    // STEP 1.5: Load deleted outfits to build exclusion set
    // This prevents deleted outfits from "resurrecting" via state.results merge
    try {
        const delResponse = await chrome.runtime.sendMessage({ type: 'GET_DELETED_OUTFITS', data: { limit: 100 } });
        if (delResponse?.success && delResponse.outfits?.length > 0) {
            delResponse.outfits.forEach(o => {
                if (o.result_image_url) cloudDeletedImageUrls.add(normalizeImageUrl(o.result_image_url));
            });
        }
    } catch (_err) {
        // Non-critical: if we can't load deleted list, merge proceeds normally
    }

    // STEP 1.6: Also load local URL tombstones (for tryon_history items deleted locally)
    try {
        const store = await chrome.storage.local.get(['fitly_deleted_outfit_urls']);
        if (store.fitly_deleted_outfit_urls?.length > 0) {
            store.fitly_deleted_outfit_urls.forEach(url => cloudDeletedImageUrls.add(url));
        }
    } catch (_) { /* ignore */ }

    // STEP 2: Merge local try-on results if not already in saved
    // Dedup by id, imageUrl, AND normalized URL (strip query params for signed tokens)
    // Also exclude results whose image matches a deleted outfit
    if (state.results && state.results.length > 0) {
        const existingIds = new Set(allOutfitsData.map(o => o.id));
        const existingImageUrls = new Set(allOutfitsData.map(o => o.imageUrl).filter(Boolean));
        const existingNormalizedUrls = new Set(
            allOutfitsData.map(o => normalizeImageUrl(o.imageUrl)).filter(u => u !== '')
        );
        state.results.forEach(result => {
            const rid = String(result.id);
            const isDuplicateById = existingIds.has(rid);
            const normalizedResultUrl = normalizeImageUrl(result.imageUrl);
            const isDuplicateByImage = result.imageUrl && (
                existingImageUrls.has(result.imageUrl) ||
                existingNormalizedUrls.has(normalizedResultUrl)
            );
            // Skip if this result's image was soft-deleted on cloud
            const isDeleted = normalizedResultUrl && cloudDeletedImageUrls.has(normalizedResultUrl);
            if (!isDuplicateById && !isDuplicateByImage && !isDeleted) {
                allOutfitsData.push({
                    id: rid,
                    name: result.name || t('gallery.outfit_name', { id: result.id }) || `Outfit #${result.id}`,
                    imageUrl: result.imageUrl,
                    clothingUrl: result.clothingUrl,
                    modelUrl: result.modelUrl,
                    sourceUrl: result.sourceUrl || null,
                    timestamp: result.timestamp || Date.now(),

                    tags: result.tag ? [result.tag] : [],
                    source: 'local',
                    isReferenceOnly: false,
                    isHidden: false,
                });
            }
        });
    }

    // STEP 3: Sort by timestamp desc
    allOutfitsData.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    // STEP 4: Load trash bin data if on deleted tab
    if (allOutfitsActiveTab === 'deleted') {
        await loadDeletedOutfitsData();
    }
}

async function loadDeletedOutfitsData() {
    try {
        const response = await chrome.runtime.sendMessage({ type: 'GET_DELETED_OUTFITS', data: { limit: 50 } });
        if (response?.success && response.outfits?.length > 0) {
            allOutfitsDeletedData = response.outfits.map(outfit => ({
                id: String(outfit.id),
                name: outfit.name || 'Outfit',
                imageUrl: outfit.result_image_url,
                clothingUrl: outfit.clothing_image_url,
                modelUrl: outfit.model_image_url,
                deletedAt: outfit.deleted_at,
                daysRemaining: outfit.daysRemaining ?? 30,
                timestamp: outfit.created_at ? new Date(outfit.created_at).getTime() : Date.now(),
            }));
        } else {
            allOutfitsDeletedData = [];
        }
    } catch (err) {
        console.warn('[AllOutfits] Failed to load deleted outfits:', err);
        allOutfitsDeletedData = [];
    }
}

// ==========================================
// FILTERING
// ==========================================

function getFilteredOutfits() {
    // STEP 1: Tab filter
    if (allOutfitsActiveTab === 'deleted') {
        // Trash tab uses separate data source
        let filtered = [...allOutfitsDeletedData];
        if (allOutfitsSearchQuery.trim()) {
            const q = allOutfitsSearchQuery.toLowerCase().trim();
            filtered = filtered.filter(o => (o.name || '').toLowerCase().includes(q));
        }
        return filtered;
    }

    let filtered = [...allOutfitsData];

    if (allOutfitsActiveTab === 'favorites') {
        filtered = filtered.filter(o => allOutfitsFavoriteIds.includes(o.id));
    } else if (allOutfitsActiveTab === 'shared') {
        filtered = filtered.filter(o => o.isShared);
    } else if (allOutfitsActiveTab === 'week') {
        const oneWeekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
        filtered = filtered.filter(o => o.timestamp >= oneWeekAgo);
    } else if (allOutfitsActiveTab === 'external') {
        filtered = filtered.filter(o => o.source === 'external');
    }

    // STEP 2: Search filter
    if (allOutfitsSearchQuery.trim()) {
        const q = allOutfitsSearchQuery.toLowerCase().trim();
        filtered = filtered.filter(o =>
            (o.name || '').toLowerCase().includes(q) ||
            (o.tags || []).some(tag => tag.toLowerCase().includes(q))
        );
    }

    // STEP 3: Sort by favorites then newest
    filtered.sort((a, b) => {
        const isFavA = allOutfitsFavoriteIds.includes(String(a.id));
        const isFavB = allOutfitsFavoriteIds.includes(String(b.id));
        if (isFavA && !isFavB) return -1;
        if (!isFavA && isFavB) return 1;
        return (b.timestamp || 0) - (a.timestamp || 0);
    });

    return filtered;
}

async function switchAllOutfitsTab(tab) {
    allOutfitsActiveTab = tab;
    allOutfitsSelectedIds = [];
    updateAllOutfitsTabs();

    // Load trash data when switching to deleted tab
    if (tab === 'deleted') {
        await loadDeletedOutfitsData();
    }

    renderAllOutfitsGrid();
    updateAllOutfitsBottomBar();
}

function updateAllOutfitsTabs() {
    // No-op: tabs are now managed by wardrobe top-level tabs
}

// ==========================================
// RENDER GRID
// ==========================================

function renderAllOutfitsGrid() {
    const grid = document.getElementById('all-outfits-grid');
    if (!grid) return;

    updateAoStatsBar();

    const filtered = getFilteredOutfits();

    if (filtered.length === 0) {
        const emptyMsg = allOutfitsActiveTab === 'favorites'
            ? (t('all_outfits.empty_favorites') || 'Chưa có outfit yêu thích')
            : allOutfitsActiveTab === 'deleted'
                ? (t('all_outfits.empty_trash') || 'Thùng rác trống')
                : allOutfitsActiveTab === 'external'
                    ? (t('all_outfits.empty_external') || 'Chưa có outfit từ web')
                    : (t('all_outfits.empty') || 'Chưa có outfit nào');
        const emptyIcon = allOutfitsActiveTab === 'deleted' ? 'delete'
            : allOutfitsActiveTab === 'external' ? 'language'
                : 'checkroom';

        grid.innerHTML = `
            <div class="ao-empty-state">
                <span class="material-symbols-outlined">${emptyIcon}</span>
                <p>${emptyMsg}</p>
            </div>
        `;
        return;
    }

    grid.innerHTML = filtered.map(outfit =>
        allOutfitsActiveTab === 'deleted' ? renderTrashCard(outfit) : renderAllOutfitCard(outfit)
    ).join('');

    // STEP 2: Attach event listeners
    grid.querySelectorAll('.ao-card').forEach(card => {
        const id = card.dataset.id;

        // Standalone favorite button on image
        const favBtn = card.querySelector('.ao-fav-btn');
        if (favBtn) {
            favBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                toggleFavorite(id);
            });
        }

        // Quick hover actions (includes both .ao-qa-btn and .ao-qa-btn-main)
        card.querySelectorAll('.ao-qa-btn, .ao-qa-btn-main').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const action = btn.dataset.action;
                const outfit = allOutfitsData.find(o => o.id === id);
                if (!outfit) return;

                if (action === 'share') {
                    if (window.handleResultShare) handleResultShare(outfit.imageUrl, outfit.name);
                } else if (action === 'download') {
                    if (window.handleResultDownload) handleResultDownload(outfit.imageUrl, outfit.name);
                } else if (action === 'continue-styling') {
                    if (window.continueStylingFromOutfit) await window.continueStylingFromOutfit(outfit);
                } else if (action === 'add-to-collection') {
                    if (typeof showCollectionPicker === 'function') {
                        showCollectionPicker(id, 'outfit');
                    }
                } else if (action === 'more') {
                    if (window.showOutfitContextMenu) showOutfitContextMenu(e, id);
                }
            });
        });

        // Click card → multi-select OR view detail
        card.addEventListener('click', () => {
            if (isMultiSelectMode) {
                toggleOutfitSelect(id);
                updateBulkBar();
                return;
            }
            const outfit = allOutfitsData.find(o => o.id === id);
            if (outfit && window.openOutfitDetail) {
                openOutfitDetail(outfit);
            }
        });

        // Click card name → inline rename
        const nameEl = card.querySelector('.ao-card-name');
        if (nameEl) {
            nameEl.addEventListener('click', (e) => {
                e.stopPropagation();
                // Enable inline editing
                nameEl.contentEditable = "true";
                nameEl.focus();
                // Select all text
                document.execCommand('selectAll', false, null);

                // Save on Enter or Blur
                const saveRename = async () => {
                    nameEl.contentEditable = "false";
                    const newName = nameEl.textContent.trim();
                    if (!newName) {
                        nameEl.textContent = allOutfitsData.find(o => o.id === id)?.name || 'Outfit';
                        return;
                    }
                    if (window.renameOutfit) {
                        await renameOutfit(id, newName);
                    }
                };
                nameEl.onblur = saveRename;
                nameEl.onkeydown = (ev) => { if ('Enter' === ev.key && !ev.shiftKey) { ev.preventDefault(); nameEl.blur(); } };
            });
        }

        // Right-click card → open context menu
        card.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            if (window.showOutfitContextMenu) showOutfitContextMenu(e, id);
        });

        // Fix broken images
        const img = card.querySelector('.ao-card-img');
        if (img) {
            img.addEventListener('error', function () {
                if (this.dataset.fixed) return;
                this.dataset.fixed = 'true';
                if (window.fixBrokenImage) fixBrokenImage(this);
            }, { once: true });
        }
    });

    // Trash card event listeners
    grid.querySelectorAll('.ao-trash-card').forEach(card => {
        const id = card.dataset.id;

        card.querySelector('.ao-restore-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            restoreOutfit(id);
        });

        card.querySelector('.ao-perm-del-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            permanentDeleteOutfit(id);
        });

        // Fix broken images
        const img = card.querySelector('.ao-card-img');
        if (img) {
            img.addEventListener('error', function () {
                if (this.dataset.fixed) return;
                this.dataset.fixed = 'true';
                if (window.fixBrokenImage) fixBrokenImage(this);
            }, { once: true });
        }
    });
}

function renderAllOutfitCard(outfit) {
    const isSelected = allOutfitsSelectedIds.includes(outfit.id);
    const isFav = allOutfitsFavoriteIds.includes(outfit.id);
    const isShared = outfit.isShared; // mocked
    const isNew = outfit.timestamp && (Date.now() - outfit.timestamp < 24 * 60 * 60 * 1000); // < 24h
    const isReferenceOnly = isReferenceOnlyOutfitRecord(outfit);
    const wasTried = isReferenceOnly && typeof window.hasItemBeenTried === 'function'
        ? window.hasItemBeenTried({
            imageUrl: outfit.imageUrl,
            originalUrl: outfit.clothingUrl || outfit.imageUrl,
            sourceUrl: outfit.sourceUrl || null,
        })
        : false;
    const continueStylingLabel = isReferenceOnly
        ? t('all_outfits.apply_reference_outfit', { default: 'Mặc outfit này' })
        : t('all_outfits.continue_styling', { default: 'Style More' });
    const favoriteTitle = isFav
        ? t('wardrobe_page.favorite_remove', { default: t('unfavorite', { default: 'Remove favorite' }) })
        : t('wardrobe_page.favorite_add', { default: t('favorite', { default: 'Favorite' }) });
    const addToCollectionTitle = t('add_to_collection', { default: 'Add to collection' });
    const askFriendsTitle = t('wardrobe_page.actions.ask_friends', { default: 'Ask friends' });
    const downloadTitle = t('download', { default: 'Download' });
    const moreTitle = t('wardrobe_page.actions.more', { default: t('more', { default: 'More' }) });
    const renameHint = t('wardrobe_page.rename_hint', { default: 'Click to rename' });
    
    // Badges HTML
    let badgesHtml = '';
    if (isNew) badgesHtml += `<span class="ao-badge ao-badge-new">${t('tag.new', { default: 'New' })}</span>`;
    if (isFav) badgesHtml += '<span class="ao-badge ao-badge-fav"><span class="material-symbols-outlined" style="font-size:12px">favorite</span></span>';
    if (isShared) badgesHtml += `<span class="ao-badge ao-badge-shared">${t('tag.shared', { default: 'Shared' })}</span>`;
    if (wasTried) badgesHtml += `<span class="ao-badge ao-badge-tried">${t('tried_badge', { default: 'Tried' })}</span>`;

    // Items Strip (Emoji)
    // currently we don't have detailed item list in DB `outfit`, so mock 👕👖 for now.
    const emojis = "👕👖";

    return `
        <div class="ao-card ${isSelected ? 'ao-card--selected' : ''}" data-id="${outfit.id}">
            <div class="ao-card-image-wrap">
                <img src="${outfit.imageUrl}" alt="${escapeHtml(outfit.name)}" class="ao-card-img" loading="lazy" referrerpolicy="no-referrer">
                
                <div class="ao-badges-container">
                    ${badgesHtml}
                </div>

                <div class="ao-item-center-action">
                    <button class="ao-qa-btn-main" title="${continueStylingLabel}" data-action="continue-styling">
                        <span class="material-symbols-outlined">${isReferenceOnly ? 'checkroom' : 'styler'}</span> ${continueStylingLabel}
                    </button>
                </div>

                <div class="ao-quick-actions">
                    <button class="ao-fav-btn ${isFav ? 'ao-fav-btn--active' : ''}" title="${favoriteTitle}" data-action="favorite">
                        <span class="material-symbols-outlined">${isFav ? 'favorite' : 'favorite_border'}</span>
                    </button>
                    <button class="ao-qa-btn" title="${addToCollectionTitle}" data-action="add-to-collection"><span class="material-symbols-outlined">library_add</span></button>
                    <button class="ao-qa-btn" title="${askFriendsTitle}" data-action="share"><span class="material-symbols-outlined">share</span></button>
                    <button class="ao-qa-btn" title="${downloadTitle}" data-action="download"><span class="material-symbols-outlined">download</span></button>
                    <button class="ao-qa-btn" title="${moreTitle}" data-action="more"><span class="material-symbols-outlined">more_vert</span></button>
                </div>
            </div>
            <div class="ao-card-info">
                <div class="ao-card-header" style="display:flex; justify-content:space-between; align-items:center;">
                    <h4 class="ao-card-name" title="${renameHint}" style="cursor:text">${escapeHtml(outfit.name)}</h4>
                    <div class="ao-item-strip" style="font-size:14px">${emojis}</div>
                </div>
            </div>
        </div>
    `;
}

function renderTrashCard(outfit) {
    const daysText = outfit.daysRemaining !== undefined
        ? `${outfit.daysRemaining} ${t('days_remaining') || 'ngày'}`
        : '';

    return `
        <div class="ao-trash-card" data-id="${outfit.id}">
            <div class="ao-card-image-wrap ao-trash-overlay">
                <img src="${outfit.imageUrl}" alt="${escapeHtml(outfit.name)}" class="ao-card-img" loading="lazy"
                     referrerpolicy="no-referrer">
                ${daysText ? `<div class="ao-trash-days-badge"><span class="material-symbols-outlined" style="font-size:12px">schedule</span> ${daysText}</div>` : ''}
            </div>
            <div class="ao-card-info">
                <h4 class="ao-card-name">${escapeHtml(outfit.name)}</h4>
                <div class="ao-trash-actions">
                    <button class="ao-restore-btn" title="${t('restore') || 'Khôi phục'}">
                        <span class="material-symbols-outlined">restore</span>
                        <span>${t('restore') || 'Khôi phục'}</span>
                    </button>
                    <button class="ao-perm-del-btn" title="${t('delete_forever') || 'Xoá hẳn'}">
                        <span class="material-symbols-outlined">delete_forever</span>
                    </button>
                </div>
            </div>
        </div>
    `;
}
function generateStyleTags(outfit) {
    // Generate descriptive style tags based on outfit data
    const tags = [];
    if (outfit.tags && outfit.tags.length > 0) {
        return outfit.tags.slice(0, 3);
    }
    // Fallback: generate from name
    const name = (outfit.name || '').toLowerCase();
    if (name.includes('casual') || name.includes('everyday')) tags.push('Casual');
    if (name.includes('office') || name.includes('work')) tags.push('Professional');
    if (name.includes('gala') || name.includes('evening') || name.includes('formal')) tags.push('Formal');
    if (name.includes('street') || name.includes('city')) tags.push('Street');
    if (name.includes('chic')) tags.push('Minimalist');
    if (name.includes('boho')) tags.push('Boho');

    if (tags.length === 0) {
        // Generate from source
        if (outfit.source === 'ai') tags.push('AI Generated');
        if (outfit.source === 'external') tags.push('Web Import');
    }

    return tags.slice(0, 3);
}

// ==========================================
// SELECTION
// ==========================================

function toggleOutfitSelect(id) {
    const idx = allOutfitsSelectedIds.indexOf(id);
    if (idx === -1) {
        if (allOutfitsSelectedIds.length >= 4) {
            allOutfitsSelectedIds.shift();
        }
        allOutfitsSelectedIds.push(id);
    } else {
        allOutfitsSelectedIds.splice(idx, 1);
    }
    renderAllOutfitsGrid();
    updateAllOutfitsBottomBar();
}

// ==========================================
// BOTTOM BAR
// ==========================================

function updateAllOutfitsBottomBar() {
    const compareBtn = document.getElementById('ao-compare-btn');
    const lookbookBtn = document.getElementById('ao-lookbook-btn');
    const count = allOutfitsSelectedIds.length;

    if (compareBtn) {
        compareBtn.disabled = count < 2;
        compareBtn.innerHTML = `<span class="material-symbols-outlined">compare</span> ${t('all_outfits.compare') || 'Compare'}`;
    }
    if (lookbookBtn) {
        lookbookBtn.innerHTML = `<span class="material-symbols-outlined">auto_stories</span> ${t('all_outfits.lookbook') || 'Lookbook'}`;
    }
}

// ==========================================
// SEARCH
// ==========================================

function toggleAllOutfitsSearch() {
    allOutfitsSearchVisible = !allOutfitsSearchVisible;
    const searchWrap = document.getElementById('ao-search-wrap');
    const searchInput = document.getElementById('ao-search-input');

    if (searchWrap) {
        searchWrap.classList.toggle('hidden', !allOutfitsSearchVisible);
    }
    if (allOutfitsSearchVisible && searchInput) {
        searchInput.focus();
    } else {
        allOutfitsSearchQuery = '';
        if (searchInput) searchInput.value = '';
        renderAllOutfitsGrid();
    }
}

// ==========================================
// ACTIONS — Compare / Lookbook
// ==========================================

function handleAllOutfitsCompare() {
    if (allOutfitsSelectedIds.length < 2) {
        showToast(t('all_outfits.select_two') || 'Chọn ít nhất 2 outfit để so sánh', 'warning');
        return;
    }

    // Map selected IDs to state.results format for compare view
    const selectedOutfits = allOutfitsSelectedIds
        .map(id => allOutfitsData.find(o => o.id === id))
        .filter(Boolean);

    // Ensure results exist in state.results for compare view to access
    selectedOutfits.forEach(outfit => {
        const existsInResults = state.results.find(r => String(r.id) === outfit.id);
        if (!existsInResults) {
            state.results.push({
                id: parseInt(outfit.id) || outfit.id,
                name: outfit.name,
                imageUrl: outfit.imageUrl,
                timestamp: outfit.timestamp,
            });
        }
    });

    // Set current result for compare start
    state.currentResultId = parseInt(selectedOutfits[0].id) || selectedOutfits[0].id;

    closeAllOutfits();
    if (window.openCompareView) openCompareView();
}

function handleAllOutfitsLookbook() {
    const selectedOutfits = allOutfitsSelectedIds
        .map(id => allOutfitsData.find(o => o.id === id))
        .filter(Boolean);

    if (selectedOutfits.length === 0) {
        // Use first visible outfit
        const filtered = getFilteredOutfits();
        if (filtered.length > 0) selectedOutfits.push(filtered[0]);
    }

    if (selectedOutfits.length === 0) {
        showToast(t('all_outfits.no_outfit_for_lookbook') || 'Không có outfit nào để tạo Lookbook', 'warning');
        return;
    }

    // Ensure results exist in state.results for lookbook
    selectedOutfits.forEach(outfit => {
        const existsInResults = state.results.find(r => String(r.id) === outfit.id);
        if (!existsInResults) {
            state.results.push({
                id: parseInt(outfit.id) || outfit.id,
                name: outfit.name,
                imageUrl: outfit.imageUrl,
                timestamp: outfit.timestamp,
            });
        }
    });

    state.selectedResultIds = selectedOutfits.map(o => parseInt(o.id) || o.id);

    closeAllOutfits();
    if (window.openShareLookbook) openShareLookbook();
}

// ==========================================
// DELETE OUTFIT
// ==========================================

async function deleteOutfit(id) {
    // Soft-delete — chuyển vào thùng rác
    try {
        // Find the outfit BEFORE sending delete — need imageUrl for tombstone
        const deletedOutfit = allOutfitsData.find(o => o.id === id);
        const deletedImageUrl = deletedOutfit?.imageUrl;
        const deletedNormalized = deletedImageUrl ? normalizeImageUrl(deletedImageUrl) : null;

        // Pass imageUrl to background so it can ALWAYS persist URL tombstone
        // (even when the item doesn't exist in background's local cache, e.g. tryon_history items)
        const response = await chrome.runtime.sendMessage({
            type: 'DELETE_OUTFIT',
            data: { id, imageUrl: deletedImageUrl }
        });

        if (response?.success) {
            allOutfitsData = allOutfitsData.filter(o => o.id !== id);
            allOutfitsSelectedIds = allOutfitsSelectedIds.filter(sid => sid !== id);

            // Remove from state.results by both id AND imageUrl
            // to prevent "resurrection" from tryon_history merge
            if (state.results) {
                state.results = state.results.filter(r => {
                    if (String(r.id) === id) return false;
                    if (deletedNormalized && r.imageUrl && normalizeImageUrl(r.imageUrl) === deletedNormalized) return false;
                    return true;
                });
                // Persist cleaned state.results to local storage
                if (window.saveResults) saveResults();
            }

            // ALWAYS persist tombstones (outside state.results check)
            // This prevents resurrection from tryon_history on reload
            try {
                const store = await chrome.storage.local.get([
                    'fitly_deleted_outfit_ids',
                    'fitly_deleted_outfit_urls'
                ]);
                // ID tombstone
                const ids = new Set(store.fitly_deleted_outfit_ids || []);
                ids.add(String(id));
                const idArr = [...ids].slice(-200);

                // URL tombstone
                const urls = new Set(store.fitly_deleted_outfit_urls || []);
                if (deletedNormalized) urls.add(deletedNormalized);
                const urlArr = [...urls].slice(-200);

                await chrome.storage.local.set({
                    'fitly_deleted_outfit_ids': idArr,
                    'fitly_deleted_outfit_urls': urlArr
                });
            } catch (_) { /* ignore storage error */ }


            renderAllOutfitsGrid();
            updateAllOutfitsBottomBar();

            // Sync other UI components: outfit history list + gallery thumbnails
            if (window.renderCreatedOutfitsList) renderCreatedOutfitsList();
            if (window.renderResultThumbnails) renderResultThumbnails();

            // Hide inline result if currently viewing the deleted outfit
            if (state.currentResultId && String(state.currentResultId) === id) {
                const inlineSection = document.getElementById('inline-result-section');
                if (inlineSection && !inlineSection.classList.contains('hidden')) {
                    inlineSection.classList.add('hidden');
                }
            }

            showToast(t('all_outfits.moved_to_trash', window.state?.locale), 'success');
        } else {
            throw new Error(response?.error || 'Unknown error');
        }
    } catch (err) {
        console.error('[AllOutfits] Soft-delete failed:', err);
        showToast(t('all_outfits.delete_error', window.state?.locale), 'error');
    }
}

async function restoreOutfit(id) {
    try {
        const response = await chrome.runtime.sendMessage({
            type: 'RESTORE_OUTFIT',
            data: { id }
        });

        if (response?.success) {
            // Capture outfit data BEFORE filtering it out (for tombstone cleanup)
            const restoredOutfit = allOutfitsDeletedData.find(o => o.id === id);
            allOutfitsDeletedData = allOutfitsDeletedData.filter(o => o.id !== id);

            // Remove URL tombstone so restored outfit re-appears in merge
            try {
                const restoredUrl = restoredOutfit?.imageUrl ? normalizeImageUrl(restoredOutfit.imageUrl) : null;
                if (restoredUrl) {
                    const store = await chrome.storage.local.get(['fitly_deleted_outfit_urls', 'fitly_deleted_outfit_ids']);
                    const urls = (store.fitly_deleted_outfit_urls || []).filter(u => u !== restoredUrl);
                    const ids = (store.fitly_deleted_outfit_ids || []).filter(i => i !== id);
                    await chrome.storage.local.set({ fitly_deleted_outfit_urls: urls, fitly_deleted_outfit_ids: ids });
                }
            } catch (_) { /* ignore */ }

            renderAllOutfitsGrid();

            // Sync outfit history list — restored outfit should appear again
            if (window.renderCreatedOutfitsList) renderCreatedOutfitsList();

            showToast(t('all_outfits.restored', window.state?.locale), 'success');
        } else {
            throw new Error(response?.error || 'Unknown error');
        }
    } catch (err) {
        console.error('[AllOutfits] Restore failed:', err);
        showToast(t('all_outfits.restore_error', window.state?.locale), 'error');
    }
}

async function permanentDeleteOutfit(id) {
    const confirmMsg = t('all_outfits.permanent_delete_confirm') || 'Xoá vĩnh viễn outfit này?';
    const confirmDetail = t('all_outfits.permanent_delete_msg') || 'Hành động này không thể hoàn tác.';
    // Use custom confirm dialog instead of native window.confirm
    const confirmed = await showConfirmDialog({
        type: 'delete',
        title: confirmMsg,
        message: confirmDetail,
        confirmText: 'Xóa vĩnh viễn',
        cancelText: 'Hủy',
    });
    if (!confirmed) return;

    try {
        const response = await chrome.runtime.sendMessage({
            type: 'PERMANENT_DELETE_OUTFIT',
            data: { id }
        });

        if (response?.success) {
            allOutfitsDeletedData = allOutfitsDeletedData.filter(o => o.id !== id);
            renderAllOutfitsGrid();

            // Sync gallery thumbnails in case item was still referenced
            if (window.renderResultThumbnails) renderResultThumbnails();

            showToast(t('all_outfits.permanently_deleted', window.state?.locale), 'success');
        } else {
            throw new Error(response?.error || 'Unknown error');
        }
    } catch (err) {
        console.error('[AllOutfits] Permanent delete failed:', err);
        showToast(t('all_outfits.delete_error', window.state?.locale), 'error');
    }
}

// ==========================================
// EVENT SETUP
// ==========================================

function setupAllOutfitsEvents() {
    // Compare button
    document.getElementById('ao-compare-btn')?.addEventListener('click', handleAllOutfitsCompare);

    // Lookbook button
    document.getElementById('ao-lookbook-btn')?.addEventListener('click', handleAllOutfitsLookbook);
}

// ==========================================
// INIT
// ==========================================
setupAllOutfitsEvents();

// ==========================================
// EXPOSE
// ==========================================
window.openAllOutfits = openAllOutfits;
window.closeAllOutfits = closeAllOutfits;
window.initOutfitsView = initOutfitsView;
window.toggleOutfitSelect = toggleOutfitSelect;
window.switchAllOutfitsTab = switchAllOutfitsTab;
window.toggleAllOutfitsSearch = toggleAllOutfitsSearch;
window.handleAllOutfitsCompare = handleAllOutfitsCompare;
window.handleAllOutfitsLookbook = handleAllOutfitsLookbook;
window.deleteOutfit = deleteOutfit;
window.restoreOutfit = restoreOutfit;
window.permanentDeleteOutfit = permanentDeleteOutfit;
window.loadAllOutfitsData = loadAllOutfitsData;
function updateAoStatsBar() {
    const elAll = document.getElementById('stat-all-count');
    const elFav = document.getElementById('stat-fav-count');
    const elShared = document.getElementById('stat-shared-count');
    const elWeek = document.getElementById('stat-week-count');
    
    if (elAll) elAll.textContent = allOutfitsData.length;
    if (elFav) elFav.textContent = allOutfitsData.filter(o => allOutfitsFavoriteIds.includes(o.id)).length;
    if (elShared) elShared.textContent = allOutfitsData.filter(o => o.isShared).length;
    
    const oneWeekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    if (elWeek) elWeek.textContent = allOutfitsData.filter(o => o.timestamp >= oneWeekAgo).length;
}

// ==========================================
// CONTEXT MENU LOGIC
// ==========================================

let currentCtxOutfitId = null;

function showOutfitContextMenu(e, id) {
    currentCtxOutfitId = id;
    let menu = document.getElementById('ao-context-menu');
    
    if (!menu) {
        menu = document.createElement('div');
        menu.id = 'ao-context-menu';
        menu.className = 'ao-ctx-menu hidden';
        menu.innerHTML = `
            <div class="ao-ctx-item" data-action="edit"><span class="material-symbols-outlined">edit</span> Chỉnh sửa</div>
            <div class="ao-ctx-item danger" data-action="delete"><span class="material-symbols-outlined">delete</span> Chuyển vào thùng rác</div>
        `;
        document.body.appendChild(menu);

        menu.addEventListener('click', (ev) => {
            const item = ev.target.closest('.ao-ctx-item');
            if (!item || !currentCtxOutfitId) return;
            const action = item.dataset.action;
            handleCtxMenuAction(action, currentCtxOutfitId);
            hideContextMenu();
        });
    }

    // Menu simplified — no dynamic state needed

    menu.classList.remove('hidden');
    const x = e.clientX;
    const y = e.clientY;
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;

    const rect = menu.getBoundingClientRect();
    if (x + rect.width > window.innerWidth) menu.style.left = `${window.innerWidth - rect.width - 10}px`;
    if (y + rect.height > window.innerHeight) menu.style.top = `${window.innerHeight - rect.height - 10}px`;
}

function hideContextMenu() {
    const menu = document.getElementById('ao-context-menu');
    if (menu) menu.classList.add('hidden');
    currentCtxOutfitId = null;
}

document.addEventListener('click', hideContextMenu);
document.addEventListener('scroll', hideContextMenu, true);

function handleCtxMenuAction(action, id) {
    const outfit = allOutfitsData.find(o => o.id === id);
    if (!outfit) return;

    switch (action) {
        case 'edit':
            if (window.openOutfitDetail) openOutfitDetail(outfit);
            break;
        case 'delete':
            deleteOutfit(id);
            break;
    }
}

window.showOutfitContextMenu = showOutfitContextMenu;
window.renderAllOutfitsGrid = renderAllOutfitsGrid;
window.patchAllOutfitRecord = function patchAllOutfitRecord(id, patch = {}) {
    const target = allOutfitsData.find(outfit => outfit.id === String(id));
    if (!target) return;
    Object.assign(target, patch);
    renderAllOutfitsGrid();
};

// ==========================================
// MULTI-SELECT MODE
// ==========================================

function toggleMultiSelectMode() {
    isMultiSelectMode = !isMultiSelectMode;
    allOutfitsSelectedIds = [];
    
    const btn = document.getElementById('ao-multiselect-btn');
    const bulkBar = document.getElementById('ao-bulk-bar');
    
    if (btn) btn.classList.toggle('active', isMultiSelectMode);
    if (bulkBar) {
        if (isMultiSelectMode) bulkBar.classList.remove('hidden');
        else bulkBar.classList.add('hidden');
    }
    
    renderAllOutfitsGrid();
    updateBulkBar();
}

function updateBulkBar() {
    const countEl = document.getElementById('ao-bulk-count');
    if (countEl) countEl.textContent = `${allOutfitsSelectedIds.length} đã chọn`;
}

// Init multi-select button
document.addEventListener('DOMContentLoaded', () => {
    const toggleBtn = document.getElementById('ao-multiselect-btn');
    if (toggleBtn) {
        toggleBtn.addEventListener('click', toggleMultiSelectMode);
    }

    // Bulk action buttons
    document.querySelectorAll('.ao-bulk-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const action = btn.dataset.bulk;
            if (allOutfitsSelectedIds.length === 0) return;
            
            if (action === 'compare') {
                handleAllOutfitsCompare();
            } else if (action === 'delete') {
                allOutfitsSelectedIds.forEach(id => deleteOutfit(id));
                allOutfitsSelectedIds = [];
                updateBulkBar();
            }
        });
    });
});

window.toggleMultiSelectMode = toggleMultiSelectMode;
