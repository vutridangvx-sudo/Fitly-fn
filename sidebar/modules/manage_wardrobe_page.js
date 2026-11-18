/**
 * File: manage_wardrobe_page.js
 * Purpose: Logic cho trang Wardrobe thống nhất — Quần áo + Outfits + Yêu thích + Thùng rác
 * Layer: Presentation
 *
 * Input: state.recentClothing, wardrobeState (category, search, sort, activeTab)
 * Output: DOM wardrobe-section hiển thị grid quần áo hoặc outfits
 *
 * Flow:
 * 1. initWardrobe → setup event listeners (open/close/search/category/sort/tabs)
 * 2. openWardrobe(tab?) → hide mainContent, show wardrobeSection, switch to tab
 * 3. switchWardrobeTab → toggle clothing grid vs outfits grid
 * 4. renderWardrobeGrid → filter + sort state.recentClothing → render clothing HTML
 * 5. setupWardrobeGridDelegation → event delegation cho action buttons
 */

let wardrobeState = {
    category: 'all',
    search: '',
    sort: 'newest',
    activeTab: 'clothing', // clothing | outfits | collections
    ownership: 'all', // all | owned | not_owned
};

let currentWardrobeContext = null;
let isWardrobeHeaderCollapsed = false;
const QUICK_CAROUSEL_BATCH_SIZE = 20;
const QUICK_CAROUSEL_LOAD_MORE_THRESHOLD_PX = 96;
const QUICK_CAROUSEL_DRAG_THRESHOLD_PX = 4;

// [Domain:UI] Patterns indicating an image is NOT clothing (icon, favicon, SVG, placeholder, etc.)
// Used to filter junk items from the quick wardrobe carousel.
const NON_CLOTHING_URL_PATTERNS = [
    /\/favicon/i,
    /\/icon[s]?[\-\/_]/i,
    /\.svg(\?|$)/i,
    /\/sprite[s]?[\-\/_\.]/i,
    /\/logo[s]?[\-\/_\.]/i,
    /\/badge[s]?[\-\/_\.]/i,
    /\/emoji[s]?[\-\/_\.]/i,
    /\/pixel[\-\/_\.]/i,
    /\/spacer[\-\/_\.]/i,
    /\/blank[\-\/_\.]/i,
    /\/placeholder[\-\/_\.]/i,
    /\/loading[\-\/_\.]/i,
    /\/spinner[\-\/_\.]/i,
    /\/1x1[\-\/_\.]/i,
    /\/tracking[\-\/_\.]/i,
];

/**
 * Detect images that are clearly not clothing items.
 * Filters out icons, favicons, SVGs, data URIs that are too short, etc.
 * @param {object} item - Wardrobe item with imageUrl
 * @returns {boolean} true if the image is likely NOT a clothing item
 */
function _isLikelyNonClothingImage(item) {
    const url = item?.imageUrl || '';
    if (!url) return true;

    // Data URLs shorter than ~500 chars are almost certainly tiny icons/placeholders
    if (url.startsWith('data:') && url.length < 500) return true;

    // SVG data URIs are icons, not clothing photos
    if (url.startsWith('data:image/svg')) return true;

    // Check URL path against known non-clothing patterns
    if (url.startsWith('http')) {
        for (const pattern of NON_CLOTHING_URL_PATTERNS) {
            if (pattern.test(url)) return true;
        }
    }

    return false;
}

// Track visibility state before opening wardrobe
let wasInlineResultVisible_w = false;
let wasCreatedOutfitsVisible_w = false;

function getWardrobeOwnershipLabel(ownership) {
    const labels = {
        all: t('wardrobe_ownership.all') || 'Tất cả',
        owned: t('wardrobe_ownership.owned') || 'Đã có',
        not_owned: t('wardrobe_ownership.not_owned') || 'Muốn mua',
        tried: t('wardrobe_ownership.tried') || '✅ Đã thử',
        not_tried: t('wardrobe_ownership.not_tried') || '🆕 Chưa thử',
    };

    return labels[ownership] || labels.all;
}

function setWardrobeHeaderCollapsed(collapsed) {
    const wardrobeSection = document.getElementById('wardrobe-section');
    if (!wardrobeSection || isWardrobeHeaderCollapsed === collapsed) return;

    isWardrobeHeaderCollapsed = collapsed;
    wardrobeSection.classList.toggle('is-scrolling-down', collapsed);
}

function setWardrobeOwnershipMenuOpen(isOpen) {
    const control = document.getElementById('wardrobe-ownership-control');
    const menu = document.getElementById('wardrobe-ownership-menu');
    const button = document.getElementById('wardrobe-ownership-filter-btn');
    if (!control || !menu || !button) return;

    control.classList.toggle('is-open', isOpen);
    menu.classList.toggle('hidden', !isOpen);
    button.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
}

function syncWardrobeOwnershipFilterUi() {
    const label = document.getElementById('wardrobe-ownership-filter-label');
    const button = document.getElementById('wardrobe-ownership-filter-btn');
    const pills = document.querySelectorAll('#wardrobe-ownership-menu .ownership-pill');
    const selectedOwnership = wardrobeState.ownership || 'all';
    const selectedLabel = getWardrobeOwnershipLabel(selectedOwnership);

    if (label) {
        label.textContent = selectedLabel;
    }

    if (button) {
        button.classList.toggle('is-active', selectedOwnership !== 'all');
        button.setAttribute('aria-label', selectedLabel);
    }

    pills.forEach((pill) => {
        const isActive = pill.dataset.ownership === selectedOwnership;
        pill.classList.toggle('active', isActive);
        pill.setAttribute('aria-checked', isActive ? 'true' : 'false');
    });
}

function setupWardrobeOwnershipFilterControl() {
    const control = document.getElementById('wardrobe-ownership-control');
    const toggleBtn = document.getElementById('wardrobe-ownership-filter-btn');
    const menu = document.getElementById('wardrobe-ownership-menu');
    if (!control || !toggleBtn || !menu) return;

    syncWardrobeOwnershipFilterUi();

    if (control.dataset.bound === 'true') return;
    control.dataset.bound = 'true';

    toggleBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        const shouldOpen = menu.classList.contains('hidden');
        setWardrobeOwnershipMenuOpen(shouldOpen);
    });

    const ownershipPills = menu.querySelectorAll('.ownership-pill');
    ownershipPills.forEach((pill) => {
        pill.addEventListener('click', () => {
            wardrobeState.ownership = pill.dataset.ownership || 'all';
            syncWardrobeOwnershipFilterUi();
            setWardrobeOwnershipMenuOpen(false);
            requestAnimationFrame(() => renderWardrobeGrid());
        });
    });

    if (!document.documentElement.dataset.wardrobeOwnershipDismissBound) {
        document.documentElement.dataset.wardrobeOwnershipDismissBound = 'true';

        document.addEventListener('click', (event) => {
            const currentControl = document.getElementById('wardrobe-ownership-control');
            if (!currentControl || currentControl.contains(event.target)) return;
            setWardrobeOwnershipMenuOpen(false);
        });

        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                setWardrobeOwnershipMenuOpen(false);
            }
        });
    }
}



function refreshWardrobePageI18n() {
    document.querySelectorAll('.wardrobe-cat-tab').forEach((tab) => {
        const category = tab.dataset.category;
        if (!category) return;

        tab.title = t(`wardrobe_tabs.${category}`, { default: category });
    });

    const toggleHiddenBtn = document.getElementById('toggle-hidden-outfits-btn');
    if (toggleHiddenBtn) {
        toggleHiddenBtn.textContent = t('show_hidden_outfits', { default: 'Show hidden' });
    }

    syncWardrobeOwnershipFilterUi();
}

function hasWardrobeItemBeenTried(item) {
    if (typeof window.hasItemBeenTried !== 'function') return false;

    // Wardrobe badges/filters represent whether an item has ever been tried,
    // not only whether it matches the currently selected model.
    return window.hasItemBeenTried(item, { modelImage: null });
}

function getQuickCarouselRenderLimit(carouselContainer, totalItems) {
    const storedLimit = Number(carouselContainer?.dataset?.renderLimit || 0);
    if (!Number.isFinite(storedLimit) || storedLimit < QUICK_CAROUSEL_BATCH_SIZE) {
        return Math.min(QUICK_CAROUSEL_BATCH_SIZE, totalItems);
    }

    return Math.min(Math.max(storedLimit, QUICK_CAROUSEL_BATCH_SIZE), totalItems);
}

function buildQuickCarouselSelectionItem(item) {
    return {
        id: item.id || `item-${Date.now()}`,
        imageUrl: item.imageUrl,
        originalUrl: item.originalUrl || item.original_image_url || item.imageUrl,
        _originalUrl: item.originalUrl || item.original_image_url || item.imageUrl,
        name: item.name,
        category: item.category || 'top',
        sourceUrl: item.sourceUrl,
        subCategory: item.subCategory || item.sub_category || undefined,
        sub_category: item.subCategory || item.sub_category || undefined,
    };
}

function fallbackSelectQuickCarouselItem(item) {
    const selectionItem = buildQuickCarouselSelectionItem(item);
    state.clothingImage = selectionItem.imageUrl;
    state.clothingSourceUrl = selectionItem.sourceUrl || null;
    state.selectedItems = [selectionItem];
    updateUI();
}

function bindQuickCarouselHorizontalDrag(carouselContainer) {
    if (!carouselContainer || carouselContainer.dataset.dragBound === 'true') return;

    carouselContainer.dataset.dragBound = 'true';
    let isDragging = false;
    let startX = 0;
    let startScrollLeft = 0;

    carouselContainer.addEventListener('mousedown', (event) => {
        if (event.button !== 0) return;
        if (event.target?.closest?.('button, a, input, textarea, select')) return;

        isDragging = true;
        startX = event.clientX;
        startScrollLeft = carouselContainer.scrollLeft;
        carouselContainer.dataset.quickDragMoved = 'false';
        carouselContainer.classList.add('is-dragging');
    });

    carouselContainer.addEventListener('mousemove', (event) => {
        if (!isDragging) return;

        const deltaX = event.clientX - startX;
        if (Math.abs(deltaX) >= QUICK_CAROUSEL_DRAG_THRESHOLD_PX) {
            carouselContainer.dataset.quickDragMoved = 'true';
            event.preventDefault();
        }

        carouselContainer.scrollLeft = startScrollLeft - deltaX;
    });

    const stopDragging = () => {
        isDragging = false;
        carouselContainer.classList.remove('is-dragging');
    };

    document.addEventListener('mouseup', stopDragging);
    carouselContainer.addEventListener('mouseleave', stopDragging);
}

function initWardrobe() {
    const openBtn = document.getElementById('open-wardrobe-btn');
    const openQuickBtn = document.getElementById('quick-wardrobe-open-btn');
    const closeBtn = document.getElementById('close-wardrobe-btn');

    if (openBtn) openBtn.addEventListener('click', () => openWardrobe());
    if (openQuickBtn) openQuickBtn.addEventListener('click', () => openWardrobe());
    if (closeBtn) closeBtn.addEventListener('click', closeWardrobe);

    const searchToggleBtn = document.getElementById('wardrobe-search-toggle-btn');
    const wardrobeTools = document.getElementById('wardrobe-tools');
    if (searchToggleBtn && wardrobeTools) {
        searchToggleBtn.addEventListener('click', () => {
            wardrobeTools.classList.toggle('hidden');
            if (!wardrobeTools.classList.contains('hidden')) {
                document.getElementById('wardrobe-search')?.focus();
            }
        });
    }

    const searchInput = document.getElementById('wardrobe-search');
    const clearSearchBtn = document.getElementById('wardrobe-search-clear');

    if (searchInput) {
        let searchTimeout;
        searchInput.addEventListener('input', (e) => {
            wardrobeState.search = e.target.value.toLowerCase().trim();
            clearSearchBtn?.classList.toggle('hidden', !wardrobeState.search);
            
            if (searchTimeout) clearTimeout(searchTimeout);
            searchTimeout = setTimeout(() => {
                // Global search: re-render active tab content
                if (wardrobeState.activeTab === 'clothing') {
                    renderWardrobeGrid();
                }
                // TODO: Add outfits/collections filtering when their renderers support search
            }, 300);
        });
    }

    if (clearSearchBtn) {
        clearSearchBtn.addEventListener('click', () => {
            if (searchInput) {
                searchInput.value = '';
                wardrobeState.search = '';
                clearSearchBtn.classList.add('hidden');
                // Global clear: re-render active tab content
                if (wardrobeState.activeTab === 'clothing') {
                    renderWardrobeGrid();
                }
            }
        });
    }

    const categoryTabs = document.querySelectorAll('.wardrobe-cat-tab');
    categoryTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            categoryTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            wardrobeState.category = tab.dataset.category;
            requestAnimationFrame(() => renderWardrobeGrid());
        });
    });

    setupWardrobeOwnershipFilterControl();

    const sortBtn = document.getElementById('wardrobe-sort-btn');
    if (sortBtn) {
        sortBtn.addEventListener('click', () => {
            wardrobeState.sort = wardrobeState.sort === 'newest' ? 'oldest' : 'newest';
            const icon = sortBtn.querySelector('.material-symbols-outlined');
            if (icon) {
                icon.style.transform = wardrobeState.sort === 'oldest' ? 'rotate(180deg)' : 'rotate(0deg)';
                icon.style.transition = 'transform 0.3s ease';
            }
            if (wardrobeState.activeTab === 'clothing') {
                requestAnimationFrame(() => renderWardrobeGrid());
            }
        });
    }

    // Setup top-level tab switching
    initWardrobeTabs();

    setupWardrobeGridDelegation();

    // Init collections events (Phase 2)
    initCollectionsEvents();

    // Setup Smart Header hide on scroll down
    setupWardrobeSmartHeader();
}

/**
 * Smart Header: Hide top header rows when scrolling down
 */
function setupWardrobeSmartHeader() {
    const scrollContainers = [
        document.getElementById('wardrobe-grid'),
        document.querySelector('.ao-grid-scroll'),
        document.getElementById('collections-grid')
    ];
    const lastScrollMap = new WeakMap();
    const collapseThreshold = 88;
    const expandThreshold = 24;
    
    scrollContainers.forEach(container => {
        if (!container) return;

        if (container.dataset.smartHeaderBound === 'true') return;
        container.dataset.smartHeaderBound = 'true';
        lastScrollMap.set(container, container.scrollTop || 0);
        
        container.addEventListener('scroll', () => {
            const currentScrollY = container.scrollTop || 0;
            const lastScrollY = lastScrollMap.get(container) || 0;
            const delta = currentScrollY - lastScrollY;

            if (!isWardrobeHeaderCollapsed) {
                if (currentScrollY > collapseThreshold && delta > 6) {
                    setWardrobeHeaderCollapsed(true);
                }
            } else if (currentScrollY <= expandThreshold || delta < -10) {
                setWardrobeHeaderCollapsed(false);
            }

            lastScrollMap.set(container, currentScrollY);
        }, { passive: true });
    });
}

/**
 * Initialize top-level wardrobe tabs: Quần áo / Outfits / Yêu thích / Thùng rác
 */
function initWardrobeTabs() {
    const tabs = document.querySelectorAll('.wardrobe-seg-btn');
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            const tabName = tab.dataset.wtab;
            switchWardrobeTab(tabName);
        });
    });

    // Setup outfit sub-filter pills
    initOutfitSubFilters();
}

/**
 * Initialize outfit sub-filter pills (Tất cả / Yêu thích / Thùng rác)
 */
function initOutfitSubFilters() {
    const pills = document.querySelectorAll('.ao-stat-item');
    pills.forEach(pill => {
        pill.addEventListener('click', async () => {
            pills.forEach(p => p.classList.remove('active'));
            pill.classList.add('active');
            const filter = pill.dataset.ofilter;
            // Map to all-outfits tab name
            const outfitTab = filter === 'all' ? 'all' : filter;
            if (window.switchAllOutfitsTab) {
                await switchAllOutfitsTab(outfitTab);
            }
        });
    });
}

/**
 * Switch between wardrobe tabs
 * @param {'clothing'|'outfits'|'favorites'|'deleted'} tab
 */
async function switchWardrobeTab(tab) {
    wardrobeState.activeTab = tab;
    setWardrobeOwnershipMenuOpen(false);

    // Update segmented control UI
    const tabs = document.querySelectorAll('.wardrobe-seg-btn');
    tabs.forEach(t => {
        t.classList.toggle('active', t.dataset.wtab === tab);
    });

    const wardrobeGrid = document.getElementById('wardrobe-grid');
    const outfitsContainer = document.getElementById('wardrobe-outfits-container');
    const collectionsContainer = document.getElementById('wardrobe-collections-container');
    const emptyState = document.getElementById('wardrobe-empty');
    const uploadBtn = document.getElementById('wardrobe-upload-btn');
    const clothingFilters = document.getElementById('wardrobe-clothing-filters');

    // Search, filter, and sort are ALWAYS visible (global controls)

    if (tab === 'clothing') {
        // Show clothing grid
        wardrobeGrid?.classList.remove('hidden');
        clothingFilters?.classList.remove('hidden');
        outfitsContainer?.classList.add('hidden');
        emptyState?.classList.add('hidden');
        if (uploadBtn) uploadBtn.style.display = '';
        collectionsContainer?.classList.add('hidden');

        await loadRecentClothing();
        syncWardrobeOwnershipFilterUi();
        const countEl = document.getElementById('wardrobe-total-count');
        if (countEl) countEl.textContent = t('wardrobe_item_count', { count: state.recentClothing.length });
        renderWardrobeGrid();
    } else if (tab === 'collections') {
        // Show collections, hide others
        wardrobeGrid?.classList.add('hidden');
        clothingFilters?.classList.add('hidden');
        outfitsContainer?.classList.add('hidden');
        emptyState?.classList.add('hidden');
        if (uploadBtn) uploadBtn.style.display = 'none';
        collectionsContainer?.classList.remove('hidden');

        await renderCollectionsGrid();
    } else {
        // Show outfits grid
        wardrobeGrid?.classList.add('hidden');
        clothingFilters?.classList.add('hidden');
        outfitsContainer?.classList.remove('hidden');
        emptyState?.classList.add('hidden');
        if (uploadBtn) uploadBtn.style.display = 'none';
        collectionsContainer?.classList.add('hidden');

        // Reset sub-filter pills to "Tất cả"
        const pills = document.querySelectorAll('.ao-stat-item');
        pills.forEach(p => p.classList.toggle('active', p.dataset.ofilter === 'all'));

        // Load and render outfits
        if (window.initOutfitsView) {
            await initOutfitsView();
        } else if (window.loadAllOutfitsData && window.renderAllOutfitsGrid) {
            await loadAllOutfitsData();
            renderAllOutfitsGrid();
        }
    }
}

async function openWardrobe(tab) {
    const mainContent = document.getElementById('main-content');
    const wardrobeSection = document.getElementById('wardrobe-section');
    setWardrobeHeaderCollapsed(false);
    setWardrobeOwnershipMenuOpen(false);

    // Save visibility state before hiding
    const inlineResultEl = document.getElementById('inline-result-section');
    const createdOutfitsEl = document.getElementById('created-outfits-list-section');
    wasInlineResultVisible_w = inlineResultEl ? !inlineResultEl.classList.contains('hidden') : false;
    wasCreatedOutfitsVisible_w = createdOutfitsEl ? !createdOutfitsEl.classList.contains('hidden') : false;

    if (mainContent) mainContent.classList.add('hidden');
    if (inlineResultEl) inlineResultEl.classList.add('hidden');
    if (createdOutfitsEl) createdOutfitsEl.classList.add('hidden');

    if (wardrobeSection) {
        wardrobeSection.classList.remove('hidden');

        // Switch to requested tab (or default 'clothing')
        const targetTab = tab || 'clothing';
        await switchWardrobeTab(targetTab);

        if (targetTab === 'clothing') {
            renderQuickWardrobeCarousel();
        }
    }
}

function closeWardrobe() {
    const mainContent = document.getElementById('main-content');
    const wardrobeSection = document.getElementById('wardrobe-section');
    hideWardrobeContextMenu();
    setWardrobeHeaderCollapsed(false);
    setWardrobeOwnershipMenuOpen(false);
    if (wardrobeSection) wardrobeSection.classList.add('hidden');
    if (mainContent) mainContent.classList.remove('hidden');

    // Restore previously visible sections
    if (wasInlineResultVisible_w) {
        document.getElementById('inline-result-section')?.classList.remove('hidden');
    }
    if (wasCreatedOutfitsVisible_w) {
        document.getElementById('created-outfits-list-section')?.classList.remove('hidden');
    }
}

/**
 * Render Quick Wardrobe Carousel below the inline result
 * Hiển thị TẤT CẢ items từ state.recentClothing (cả wardrobe DB lẫn local)
 */
function renderQuickWardrobeCarousel(options = {}) {
    const carouselContainer = document.getElementById('quick-wardrobe-carousel');
    if (!carouselContainer) return;

    // [Domain:UI] STEP 1: Only show items that have been tried, are not hidden,
    // and are actual clothing images (not icons/favicons/placeholders)
    const visibleItems = state.recentClothing.filter(item => {
        const itemKey = item.id || item.imageUrl;
        const isHidden = typeof hiddenClothingIds !== 'undefined'
            ? hiddenClothingIds.has(itemKey)
            : false;
        if (isHidden) return false;
        // FIX: Filter out non-clothing images (icons, SVGs, tiny placeholders)
        // that were accidentally captured and falsely marked as "tried"
        if (_isLikelyNonClothingImage(item)) return false;
        return hasWardrobeItemBeenTried(item);
    });

    // STEP 2: Render the first batch, then load more as the user scrolls horizontally.

    // Resolve parent — prefer the new standalone section id, fallback to closest()
    const standaloneSection = document.getElementById('quick-wardrobe-section');
    const parentContainer = standaloneSection || carouselContainer.closest('.quick-wardrobe-carousel-container');

    if (visibleItems.length === 0) {
        // Hide the section entirely when empty — no empty-state noise
        if (parentContainer) parentContainer.classList.add('hidden');
        delete carouselContainer.dataset.renderLimit;
        carouselContainer.innerHTML = '';
        return;
    }

    // Unhide section when there are items to show
    if (parentContainer) parentContainer.classList.remove('hidden');

    const renderLimit = getQuickCarouselRenderLimit(carouselContainer, visibleItems.length);
    carouselContainer.dataset.renderLimit = String(renderLimit);
    const renderedItems = visibleItems.slice(0, renderLimit);
    bindQuickCarouselHorizontalDrag(carouselContainer);

    // STEP 3: Render each item with delete button + optional save button
    carouselContainer.innerHTML = renderedItems.map(item => {
        const isSelected = state.selectedItems.some(i => i.imageUrl === item.imageUrl);
        const itemKey = item.id || item.imageUrl;
        const isSaved = item.saved === true;
        const cacheKey = item.cachedKey || item.id || '';
        const wasTried = hasWardrobeItemBeenTried(item);
        return `
            <div class="quick-carousel-item ${isSelected ? 'selected' : ''} ${wasTried ? 'was-tried' : ''}" data-item-key="${itemKey}" data-item-id="${item.id || ''}" data-url="${item.imageUrl}" data-source-url="${item.sourceUrl || ''}" data-saved="${isSaved}" style="flex: 0 0 60px; height: 80px; border-radius: 8px; overflow: hidden; position: relative; cursor: pointer; border: 2px solid ${isSelected ? 'var(--color-primary)' : 'transparent'};">
                <img src="${(item.imageUrl && item.imageUrl.startsWith('data:image/') && item.imageUrl.endsWith('...')) ? '' : item.imageUrl}" alt="${item.name || 'Item'}" style="width: 100%; height: 100%; object-fit: cover;" loading="lazy" data-item-id="${item.id || ''}" data-cache-key="${cacheKey}" referrerpolicy="no-referrer" data-original-url="${item.originalUrl || ''}" data-source-url="${item.sourceUrl || ''}">
                ${wasTried ? `<button type="button" class="quick-carousel-history-btn" data-action="history-detail" title="${t('clothing_history.view_try_history', { default: 'Xem chi tiết lịch sử thử' })}"><span class="material-symbols-outlined" style="font-size:12px;">history</span></button>` : ''}
                ${!isSaved ? `<button class="quick-carousel-save-btn" data-url="${item.imageUrl}" title="${t('clothing_history.save_to_collection', { default: 'Lưu vào tủ đồ' })}" style="position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 50%; background: rgba(0,0,0,0.55); border: none; color: #ff6b6b; font-size: 11px; line-height: 1; cursor: pointer; display: flex; align-items: center; justify-content: center; padding: 0; z-index: 2; opacity: 0; transition: opacity 0.15s ease;">♥</button>` : ''}
                <button class="quick-carousel-delete-btn" data-item-key="${itemKey}" data-url="${item.imageUrl}" title="${t('delete', { default: 'Xoá' })}" style="position: absolute; top: 2px; right: 2px; width: 18px; height: 18px; border-radius: 50%; background: rgba(0,0,0,0.55); border: none; color: white; font-size: 11px; line-height: 1; cursor: pointer; display: flex; align-items: center; justify-content: center; padding: 0; z-index: 2; opacity: 0; transition: opacity 0.15s ease;">
                    <span class="material-symbols-outlined" style="font-size: 13px;">close</span>
                </button>
            </div>
        `;
    }).join('');

    if (Number.isFinite(options.preserveScrollLeft)) {
        carouselContainer.scrollLeft = options.preserveScrollLeft;
    }

    carouselContainer.onscroll = () => {
        const remainingScroll = carouselContainer.scrollWidth - carouselContainer.clientWidth - carouselContainer.scrollLeft;
        if (remainingScroll > QUICK_CAROUSEL_LOAD_MORE_THRESHOLD_PX) return;

        const currentLimit = Number(carouselContainer.dataset.renderLimit || QUICK_CAROUSEL_BATCH_SIZE);
        if (currentLimit >= visibleItems.length) return;

        carouselContainer.dataset.renderLimit = String(Math.min(visibleItems.length, currentLimit + QUICK_CAROUSEL_BATCH_SIZE));
        renderQuickWardrobeCarousel({ preserveScrollLeft: carouselContainer.scrollLeft });
    };

    // STEP 3.5: Attach image error handlers — fall back to cached image or hide broken items
    carouselContainer.querySelectorAll('.quick-carousel-item img').forEach(img => {
        img.addEventListener('error', async function () {
            const parent = this.closest('.quick-carousel-item');
            const clothingId = this.dataset.itemId || parent?.dataset?.itemId || '';

            if (clothingId && !this.dataset.thumbnailTried) {
                this.dataset.thumbnailTried = 'true';
                try {
                    const thumbStore = await chrome.storage.local.get('clothing_thumbnails');
                    const thumb = thumbStore.clothing_thumbnails?.[clothingId];
                    if (thumb && this.src !== thumb) {
                        this.style.display = '';
                        this.style.opacity = '1';
                        this.src = thumb;
                        return;
                    }
                } catch (_thumbErr) {
                    // best-effort
                }
            }

            const cacheKey = this.dataset.cacheKey;
            if (cacheKey && typeof loadCachedFallback === 'function' && !this.dataset.idbTried) {
                this.dataset.idbTried = 'true';
                await loadCachedFallback(this, cacheKey);

                if (this.src && this.style.display !== 'none') {
                    return;
                }
            }

            const sourceUrl = this.dataset.sourceUrl || parent?.dataset?.sourceUrl || null;
            const fallbackUrl = this.dataset.originalUrl || parent?.dataset?.url || this.src || '';
            if (fallbackUrl && fallbackUrl.startsWith('http') && !this.dataset.retried && typeof fetchImageViaBackground === 'function') {
                this.dataset.retried = 'true';
                try {
                    const dataUrl = await fetchImageViaBackground(fallbackUrl, sourceUrl);
                    if (dataUrl) {
                        this.style.display = '';
                        this.style.opacity = '1';
                        this.src = dataUrl;
                        return;
                    }
                } catch (_backgroundErr) {
                    // best-effort
                }
            }

            if (parent) {
                parent.title = t('image_unavailable', { default: 'Ảnh tạm thời không tải được' });
                parent.style.opacity = '0.5';
            }
        }, { once: false });
    });

    // STEP 4: Attach click listeners — select, delete, or save
    carouselContainer.querySelectorAll('.quick-carousel-item').forEach((itemEl, idx) => {
        const deleteBtn = itemEl.querySelector('.quick-carousel-delete-btn');
        const saveBtn = itemEl.querySelector('.quick-carousel-save-btn');
        const historyBtn = itemEl.querySelector('.quick-carousel-history-btn');

        // Show/hide action buttons on hover
        itemEl.addEventListener('mouseenter', () => {
            if (deleteBtn) deleteBtn.style.opacity = '1';
            if (saveBtn) saveBtn.style.opacity = '1';
        });
        itemEl.addEventListener('mouseleave', () => {
            if (deleteBtn) deleteBtn.style.opacity = '0';
            if (saveBtn) saveBtn.style.opacity = '0';
        });

        // Delete button — permanently remove item
        if (deleteBtn) {
            deleteBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const key = deleteBtn.dataset.itemKey;
                const url = deleteBtn.dataset.url;
                if (window.deleteClothingFromHistory) {
                    await deleteClothingFromHistory(key, url);
                }
                renderQuickWardrobeCarousel();
            });
        }

        // Save button — add item to wardrobe
        if (saveBtn) {
            saveBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const url = saveBtn.dataset.url;
                if (window.saveClothingToWardrobe) {
                    await saveClothingToWardrobe(url);
                }
                renderQuickWardrobeCarousel();
            });
        }

        if (historyBtn) {
            historyBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                if (typeof window.openClothingItemHistoryDetail === 'function') {
                    await window.openClothingItemHistoryDetail(renderedItems[idx]);
                }
            });
        }

        // Click item — select for try-on
        itemEl.addEventListener('click', () => {
            if (carouselContainer.dataset.quickDragMoved === 'true') {
                carouselContainer.dataset.quickDragMoved = 'false';
                return;
            }

            const item = renderedItems[idx];
            const selectionItem = buildQuickCarouselSelectionItem(item);
            if (typeof window.toggleClothingSelection === 'function') {
                window.toggleClothingSelection(selectionItem);
            } else {
                fallbackSelectQuickCarouselItem(item);
            }

            // Highlight selected
            carouselContainer.querySelectorAll('.quick-carousel-item').forEach(el => {
                el.style.border = '2px solid transparent';
                el.classList.remove('selected');
            });
            itemEl.style.border = '2px solid var(--color-primary)';
            itemEl.classList.add('selected');
            
            // XÓA ẢNH RESULT VÀ CUỘN LÊN TOP ĐỂ USER THẤY QUẦN ÁO ĐÃ CHỌN
            if (typeof clearInlineResult === 'function') clearInlineResult();
            window.scrollTo({ top: 0, behavior: 'smooth' });

            if (state.modelImage && state.gemsBalance >= (window.GEM_COST_STANDARD || 5)) {
                showToast(t('press_t_to_try') || 'Nhấn T hoặc nút Thử đồ để xem kết quả', 'info');
            }
        });
    });
}

function renderWardrobeGrid() {
    const grid = document.getElementById('wardrobe-grid');
    const emptyState = document.getElementById('wardrobe-empty');
    if (!grid) return;
    refreshWardrobePageI18n();
    syncWardrobeOwnershipFilterUi();
    hideWardrobeContextMenu();

    let filteredItems = state.recentClothing.filter(item => {
        // FIX: Filter out non-clothing images (icons, SVGs, tiny placeholders)
        if (_isLikelyNonClothingImage(item)) return false;
        if (wardrobeState.search) {
            const name = (item.name || '').toLowerCase();
            const source = (item.sourceUrl || '').toLowerCase();
            if (!name.includes(wardrobeState.search) && !source.includes(wardrobeState.search)) return false;
        }
        if (wardrobeState.category !== 'all') {
            // Items without category should be excluded from specific category filters
            if (!item.category || item.category !== wardrobeState.category) return false;
        }
        // Ownership filter
        if (wardrobeState.ownership === 'owned') {
            if (!item.is_owned) return false;
        } else if (wardrobeState.ownership === 'not_owned') {
            if (item.is_owned) return false;
        } else if (wardrobeState.ownership === 'tried') {
            if (!hasWardrobeItemBeenTried(item)) return false;
        } else if (wardrobeState.ownership === 'not_tried') {
            if (hasWardrobeItemBeenTried(item)) return false;
        }
        return true;
    });

    filteredItems.sort((a, b) => {
        // Favorites always on top
        if (a.is_favorite && !b.is_favorite) return -1;
        if (!a.is_favorite && b.is_favorite) return 1;

        const timeA = a.createdAt ? new Date(a.createdAt).getTime() : (parseInt(a.id) || 0);
        const timeB = b.createdAt ? new Date(b.createdAt).getTime() : (parseInt(b.id) || 0);
        return wardrobeState.sort === 'newest' ? timeB - timeA : timeA - timeB;
    });

    // SAFETY NET: Final dedup before rendering — catch any duplicates from merge layers
    {
        const seenIds = new Set();
        const seenUrls = new Set();
        filteredItems = filteredItems.filter(item => {
            const itemId = item.id || '';
            const itemUrl = item.imageUrl || '';
            const origUrl = item.originalUrl || '';
            const srcUrl = item.sourceUrl || '';
            // Dedup by ID (strongest signal — same DB record)
            if (itemId && seenIds.has(itemId)) return false;
            // Dedup by imageUrl (same visual content)
            if (itemUrl && seenUrls.has(itemUrl)) return false;
            // Dedup by originalUrl (same source image, different storage URL)
            if (origUrl && origUrl.startsWith('http') && seenUrls.has(origUrl)) return false;
            // Dedup by sourceUrl (same product page = same item)
            if (srcUrl && srcUrl.startsWith('http') && seenUrls.has(srcUrl)) return false;
            if (itemId) seenIds.add(itemId);
            if (itemUrl) seenUrls.add(itemUrl);
            if (origUrl) seenUrls.add(origUrl);
            if (srcUrl && srcUrl.startsWith('http')) seenUrls.add(srcUrl);
            return true;
        });
    }

    const countEl = document.getElementById('wardrobe-total-count');
    if (countEl) countEl.textContent = t('wardrobe_item_count', { count: filteredItems.length });

    if (filteredItems.length === 0) {
        grid.innerHTML = '';
        if (emptyState) emptyState.classList.remove('hidden');
        return;
    }

    if (emptyState) emptyState.classList.add('hidden');

    grid.innerHTML = filteredItems.map(item => {
        const isSelected = state.selectedItems.some(i => i.imageUrl === item.imageUrl);
        const hasSourceUrl = item.sourceUrl && item.sourceUrl.startsWith('http');
        let poseLabel = item.name || t('clothing');
        if (item.category) poseLabel += ` • ${getCategoryLabel(item.category)}`;
        // Check hidden state using shared hiddenClothingIds (via window)
        const itemKey = item.id || item.imageUrl;
        const isHidden = typeof hiddenClothingIds !== 'undefined'
            ? hiddenClothingIds.has(itemKey)
            : false;

        // Bỏ render hoàn toàn nếu item đã bị ẩn (do xoá mẫu)
        if (isHidden) return '';

        const isSample = item.isSample;
        const favoriteTitle = item.is_favorite
            ? t('wardrobe_page.favorite_remove', { default: t('unfavorite', { default: 'Remove favorite' }) })
            : t('wardrobe_page.favorite_add', { default: t('favorite', { default: 'Favorite' }) });
        const renameHint = t('wardrobe_page.rename_hint', { default: 'Click to rename' });
        const addToCollectionTitle = t('add_to_collection', { default: 'Add to collection' });
        const sampleBadgeText = t('sample_badge', { default: 'Sample' });
        const triedBadgeText = t('tried_badge', { default: 'Tried' });
        const wasTried = hasWardrobeItemBeenTried(item);

        return `
            <div class="clothing-history-item ${isSelected ? 'selected' : ''} ${wasTried ? 'was-tried' : ''}" title="${isSelected ? t('currently_selected') : t('clothing_history.select_tooltip')}" data-item-id="${item.id || ''}">
                <img src="${(item.imageUrl && item.imageUrl.startsWith('data:image/') && item.imageUrl.endsWith('...')) ? '' : item.imageUrl}" alt="${item.name || t('clothing', { default: 'Clothing' })}" loading="lazy" referrerpolicy="no-referrer" data-cache-key="${item.cachedKey || item.id || ''}" data-source-url="${item.sourceUrl || ''}" data-original-url="${item.originalUrl || ''}">
                
                <button class="clothing-fav-btn ${item.is_favorite ? 'favorited' : ''}" data-action="toggle-fav" data-item-id="${item.id || ''}" title="${favoriteTitle}">
                    <span class="material-symbols-outlined">${item.is_favorite ? 'favorite' : 'favorite_border'}</span>
                </button>

                <div class="clothing-item-header">
                    ${item.category ? `<span class="category-pill">${getCategoryLabel(item.category)}</span>` : ''}
                    ${isSample ? `<span class="sample-pill">${sampleBadgeText}</span>` : ''}
                    ${wasTried ? `<span class="tried-pill"><span class="material-symbols-outlined" style="font-size:11px;vertical-align:middle;margin-right:1px;">check_circle</span>${triedBadgeText}</span>` : ''}
                </div>

                <button class="clothing-ownership-toggle ${item.is_owned ? 'is-owned' : 'is-wishlist'}" data-action="toggle-ownership" data-item-id="${item.id || ''}" title="${item.is_owned ? t('wardrobe_ownership.owned') : t('wardrobe_ownership.not_owned')}">
                    <span class="material-symbols-outlined">${item.is_owned ? 'check_circle' : 'shopping_bag'}</span>
                </button>

                <div class="clothing-item-center-action">
                    ${(() => {
                        const wasTried = hasWardrobeItemBeenTried(item);
                        const tryIcon = wasTried ? 'replay' : 'auto_fix_high';
                        const tryLabel = wasTried
                            ? t('try_on_button.try_again', { default: 'Try Again' })
                            : t('try_on_button.try_now', { default: 'Try On Now' });
                        return `<button class="clothing-try-btn ${wasTried ? 'was-tried' : ''}" data-action="quick-try" data-url="${item.imageUrl}" data-source-url="${item.sourceUrl || ''}" data-item-id="${item.id || ''}">
                            <span class="material-symbols-outlined">${tryIcon}</span> ${tryLabel}
                        </button>`;
                    })()}
                </div>

                <div class="thumbnail-overlay">
                    <span class="thumbnail-label" data-action="edit-name" data-item-id="${item.id || ''}" title="${renameHint}">${item.name || t('clothing')}</span>
                </div>

                <div class="clothing-item-actions">
                    <button class="clothing-action-btn" data-action="add-to-collection" data-item-id="${item.id}" title="${addToCollectionTitle}">
                        <span class="material-symbols-outlined">library_add</span>
                    </button>
                    <button class="clothing-action-btn" data-action="search-similar" data-item-id="${item.id || ''}" data-url="${item.imageUrl}" title="${t('smart_search.find_similar_tooltip') || 'Find similar on Google Shopping'}">
                        <span class="material-symbols-outlined">search</span>
                    </button>
                    ${wasTried ? `
                    <button class="clothing-action-btn" data-action="history-detail" data-item-id="${item.id || ''}" title="${t('clothing_history.view_try_history', { default: 'Xem chi tiết lịch sử thử' })}">
                        <span class="material-symbols-outlined">history</span>
                    </button>` : ''}
                    ${hasSourceUrl ? `
                    <button class="clothing-action-btn" data-action="visit" data-source-url="${item.sourceUrl}" title="${t('open_product')}">
                        <span class="material-symbols-outlined">open_in_new</span>
                    </button>` : ''}
                    <button class="clothing-action-btn delete-btn" data-action="delete" data-item-id="${item.id || ''}" data-url="${item.imageUrl}" title="${t('delete') || 'Xóa'}">
                        <span class="material-symbols-outlined">delete</span>
                    </button>
                </div>
            </div>
        `;
    }).join('');

    grid.querySelectorAll('img[data-cache-key]').forEach(img => {
        img.addEventListener('error', async function () {
            const clothingId = this.closest('.clothing-history-item')?.dataset?.itemId;

            // Retry 1: Thử load thumbnail từ chrome.storage
            if (clothingId && !this.dataset.thumbnailTried) {
                this.dataset.thumbnailTried = 'true';
                try {
                    const thumbStore = await chrome.storage.local.get('clothing_thumbnails');
                    const thumb = thumbStore.clothing_thumbnails?.[clothingId];
                    if (thumb && this.src !== thumb) {
                        this.src = thumb;
                        return;
                    }
                } catch (_thumbErr) { /* best-effort */ }
            }

            const cacheKey = this.dataset.cacheKey;
            // Retry 2: thử load qua cache IndexedDB
            if (cacheKey && typeof loadCachedFallback === 'function' && !this.dataset.idbTried) {
                this.dataset.idbTried = 'true';
                loadCachedFallback(this, cacheKey);
            }
            // Retry 3: thử fetch qua background service worker (bypass CORS)
            else if (!this.dataset.retried && this.src && this.src.startsWith('http')) {
                this.dataset.retried = 'true';
                if (typeof fetchImageViaBackground === 'function') {
                    fetchImageViaBackground(this.src, this.dataset.sourceUrl || null).then(dataUrl => {
                        if (dataUrl) {
                            this.src = dataUrl;
                            this.style.opacity = '1';
                        }
                    }).catch(() => { });
                }
            }
            // Retry 3b: src is empty/broken → try originalUrl or sourceUrl via background
            else if (!this.dataset.originalTried) {
                this.dataset.originalTried = 'true';
                const origUrl = this.dataset.originalUrl || this.dataset.sourceUrl || '';
                if (origUrl && origUrl.startsWith('http') && typeof fetchImageViaBackground === 'function') {
                    fetchImageViaBackground(origUrl, this.dataset.sourceUrl || null).then(dataUrl => {
                        if (dataUrl) {
                            this.src = dataUrl;
                            this.style.opacity = '1';
                        }
                    }).catch(() => { });
                }
            }
        }, { once: false });
    });
}

function setupWardrobeGridDelegation() {
    const grid = document.getElementById('wardrobe-grid');
    if (!grid) return;

    grid.addEventListener('click', async (e) => {
        const actionBtn = e.target.closest('.clothing-action-btn[data-action], .clothing-try-btn[data-action], .clothing-fav-btn[data-action], .clothing-ownership-toggle[data-action]');
        if (actionBtn) {
            e.stopPropagation();
            const action = actionBtn.dataset.action;
            const url = actionBtn.dataset.url;
            const sourceUrl = actionBtn.dataset.sourceUrl;
            const itemId = actionBtn.dataset.itemId;

            if (action === 'quick-try') {
                // Look up item to pass correct category (not state.selectedCategory default)
                const wardrobeItem = itemId ? state.recentClothing.find(i => i.id === itemId) : null;
                closeWardrobe();
                await quickTryClothing(url, sourceUrl, {
                    category: wardrobeItem?.category || undefined,
                    itemId: wardrobeItem?.id || itemId || undefined,
                    name: wardrobeItem?.name || undefined,
                    originalUrl: wardrobeItem?.originalUrl || wardrobeItem?.original_image_url || url,
                    subCategory: wardrobeItem?.subCategory || wardrobeItem?.sub_category || undefined,
                });

            } else if (action === 'toggle-fav') {
                const itemId = actionBtn.dataset.itemId;
                if (itemId && itemId !== 'undefined') {
                    const res = await chrome.runtime.sendMessage({ type: 'TOGGLE_WARDROBE_FAVORITE', data: { itemId } });
                    if (res?.success) {
                        // Update local state
                        const localItem = state.recentClothing.find(i => i.id === itemId);
                        if (localItem) localItem.is_favorite = res.is_favorite;
                        renderWardrobeGrid();
                    }
                }
            } else if (action === 'edit-name') {
                const itemId = actionBtn.dataset.itemId;
                const card = actionBtn.closest('.clothing-history-item');
                if (itemId && itemId !== 'undefined' && card) {
                    _startInlineEdit(card, itemId, actionBtn.textContent.trim());
                }
            } else if (action === 'search-similar') {
                const itemToSearch = state.recentClothing.find(i => i.id === itemId || i.imageUrl === url);
                searchSimilarOnGoogle(itemToSearch || { imageUrl: url });
            } else if (action === 'history-detail') {
                const itemToInspect = state.recentClothing.find(i => i.id === itemId || i.imageUrl === url);
                if (itemToInspect && typeof window.openClothingItemHistoryDetail === 'function') {
                    await window.openClothingItemHistoryDetail(itemToInspect);
                }
            } else if (action === 'visit' && sourceUrl) {
                openProductPage(sourceUrl);
            } else if (action === 'add-to-collection') {
                if (typeof showCollectionPicker === 'function') {
                    showCollectionPicker(itemId, 'clothing');
                }
            } else if (action === 'delete') {
                await deleteClothingFromWardrobe(itemId, actionBtn.dataset.url || url);
            } else if (action === 'toggle-ownership') {
                await toggleWardrobeOwnership(itemId);
            }
            return;
        }

        const card = e.target.closest('.clothing-history-item');
        if (!card) return;
        
        // STEP 1: Find item by data-item-id (reliable — not affected by CORS proxy or cache fallback)
        const cardItemId = card.dataset.itemId;
        let item = null;
        if (cardItemId) {
            item = state.recentClothing.find(i => i.id === cardItemId);
        }
        // STEP 2: Fallback — find by img src (may fail if src was changed by CORS proxy)
        if (!item) {
            const img = card.querySelector('img');
            if (img) {
                const imgSrc = img.getAttribute('src');
                item = state.recentClothing.find(i => i.imageUrl === imgSrc);
            }
        }
        if (item) {
            toggleClothingSelection({
                id: item.id || `item-${Date.now()}`,
                imageUrl: item.imageUrl,
                originalUrl: item.originalUrl || item.original_image_url || item.imageUrl,
                _originalUrl: item.originalUrl || item.original_image_url || item.imageUrl,
                name: item.name,
                category: item.category || 'top',
                sourceUrl: item.sourceUrl,
                subCategory: item.subCategory || item.sub_category || undefined,
                sub_category: item.subCategory || item.sub_category || undefined,
            });
            renderWardrobeGrid();
        }
    });
}

async function quickTryClothingFromWardrobe(url, source, id) {
    const wardrobeItem = id ? state.recentClothing.find(i => i.id === id) : null;
    closeWardrobe();
    await quickTryClothing(url, source, {
        category: wardrobeItem?.category || undefined,
        itemId: wardrobeItem?.id || id || undefined,
        name: wardrobeItem?.name || undefined,
        originalUrl: wardrobeItem?.originalUrl || wardrobeItem?.original_image_url || url,
        subCategory: wardrobeItem?.subCategory || wardrobeItem?.sub_category || undefined,
    });
}

/**
 * Smart Search: Find similar products using Google Lens (image-based) or Google Shopping (text fallback).
 * Primary: Google Lens — uses the product image for visual search (most accurate).
 * Fallback: Google Shopping text search — only when no usable HTTP image URL is available.
 * Zero API cost — leverages Google's own search infrastructure.
 *
 * @param {Object} item - Wardrobe item with imageUrl, originalUrl, category, name, subCategory, etc.
 */
function searchSimilarOnGoogle(item) {
    if (!item) return;

    // STEP 1: Resolve the best public image URL for Google Lens
    // Priority: originalUrl (full-res from CDN) → imageUrl (only if public HTTP)
    // Skips: sourceUrl (product page), Supabase Storage URLs (private), data:/blob: URIs
    const imageUrl = _resolveSearchableImageUrl(item);

    // STEP 2: If we have a usable HTTP image URL → use Google Lens (visual search)
    if (imageUrl) {
        const lensUrl = `https://lens.google.com/uploadbyurl?url=${encodeURIComponent(imageUrl)}`;

        if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
            chrome.tabs.create({ url: lensUrl });
        } else {
            window.open(lensUrl, '_blank', 'noopener,noreferrer');
        }

        showToast(t('smart_search.visual_search') || '🔍 Visual Search via Google Lens', 'info');
        return;
    }

    // STEP 3: Fallback — text-based Google Shopping search (for local uploads without HTTP URL)
    const query = _buildTextSearchQuery(item);
    const googleShoppingUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}&tbm=shop`;

    if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
        chrome.tabs.create({ url: googleShoppingUrl });
    } else {
        window.open(googleShoppingUrl, '_blank', 'noopener,noreferrer');
    }

    showToast(t('smart_search.find_similar') || 'Find Similar', 'info');
}

/**
 * Resolve the best HTTP image URL for Google Lens search.
 * Filters out data: URIs, blob: URIs, Supabase private storage URLs,
 * and product page URLs — only returns publicly accessible direct image URLs.
 *
 * @param {Object} item - Wardrobe item
 * @returns {string|null} - Usable HTTP(S) image URL, or null
 */
function _resolveSearchableImageUrl(item) {
    // Priority order: original source image → stored image
    // NOTE: sourceUrl is a PRODUCT PAGE URL (e.g. shopee.vn/product/...), NOT an image URL.
    //       Google Lens needs a direct image URL, so we skip sourceUrl entirely.
    const candidates = [
        item.originalUrl,
        item.original_image_url,
        item.imageUrl,
    ];

    for (const url of candidates) {
        if (!url || typeof url !== 'string' || !url.startsWith('http')) continue;

        // Skip Supabase Storage URLs — these are private/auth-gated and
        // Google Lens cannot access them (causes "No image at this URL" error)
        if (url.includes('.supabase.co/storage/')) continue;

        // Skip obvious product page URLs (not direct image links)
        // Image URLs typically end with image extensions or contain image path segments
        if (_isLikelyProductPageUrl(url)) continue;

        return url;
    }

    return null;
}

/**
 * Heuristic check: is this URL likely a product/web page rather than a direct image?
 * Returns true for URLs that look like product pages (e.g. shopee, tiki, lazada).
 * Returns false for URLs that look like direct image files.
 *
 * @param {string} url
 * @returns {boolean}
 */
function _isLikelyProductPageUrl(url) {
    try {
        const u = new URL(url);
        const path = u.pathname.toLowerCase();

        // Known image hosting / CDN patterns — always treat as image
        const IMAGE_HOSTS = [
            'images.unsplash.com', 'i.imgur.com', 'pbs.twimg.com',
            'cdn.shopify.com', 'lp2.hm.com', 'image.uniqlo.com',
            'down-vn.img.susercontent.com', 'cf.shopee.vn',
            'salt.tikicdn.com', 'lzd-img-global.slatic.net',
            // FIX #4: ASOS CDN — needed for Google Lens visual search on ASOS products
            'lsn.cloud',
            // BUG #7: ZARA CDN — static.zara.net serves product images; missing it causes
            // wardrobe page to treat ZARA CDN URLs as external links instead of saved images.
            // background/context_menus.js already maps 'static.zara.net' → 'zara.com'.
            'static.zara.net',
        ];
        if (IMAGE_HOSTS.some(host => u.hostname.includes(host) || u.hostname === host)) {
            return false;
        }

        // Direct image extension
        if (/\.(jpe?g|png|webp|gif|bmp|svg|avif)(\?.*)?$/i.test(path)) {
            return false;
        }

        // Common e-commerce product page patterns
        const PRODUCT_PAGE_PATTERNS = [
            /shopee\.\w+\//i, /tiki\.vn\//i, /lazada\.\w+\//i,
            /amazon\.\w+\//i, /zara\.com\//i, /\/product\//i,
            /\/san-pham\//i, /\/p\//i,
        ];
        if (PRODUCT_PAGE_PATTERNS.some(p => p.test(url))) {
            // But allow if the URL path ends with an image extension (CDN on same domain)
            if (/\.(jpe?g|png|webp|gif)(\?.*)?$/i.test(path)) return false;
            return true;
        }

        return false;
    } catch {
        return false;
    }
}

/**
 * Build a meaningful text search query from item metadata.
 * Filters out generic/default names that add noise (e.g., "Uploaded Item", category labels).
 *
 * @param {Object} item - Wardrobe item
 * @returns {string} - Search query string
 */
function _buildTextSearchQuery(item) {
    const terms = [];

    // Generic names to exclude — these add zero search value
    const GENERIC_NAMES = new Set([
        'clothing', 'uploaded item', 'captured item', 'item',
        // Vietnamese equivalents
        'quần áo', 'áo', 'quần', 'giày', 'váy', 'phụ kiện',
        // Category labels (getCategoryLabel outputs)
        t('clothing')?.toLowerCase(),
        t('captured_item')?.toLowerCase(),
    ].filter(Boolean).map(s => s.toLowerCase()));

    // Sub-category is most specific — use it if available
    const subCat = item.subCategory || item.sub_category;
    if (subCat) {
        terms.push(subCat.replace(/_/g, ' '));
    }

    // Item name — only if it's a real product name (not a generic label)
    const name = (item.name || '').trim();
    if (name && !GENERIC_NAMES.has(name.toLowerCase())) {
        // Also skip if name is just a category label translation
        const categoryLabels = ['top', 'bottom', 'dress', 'outerwear', 'shoes', 'accessories']
            .map(c => getCategoryLabel(c)?.toLowerCase()).filter(Boolean);
        if (!categoryLabels.includes(name.toLowerCase())) {
            terms.push(name);
        }
    }

    // Category as last resort context (only if no better terms exist)
    if (terms.length === 0 && item.category) {
        const categorySearchTerms = {
            top: 'shirt blouse top',
            bottom: 'pants trousers',
            dress: 'dress',
            outerwear: 'jacket coat',
            shoes: 'shoes sneakers',
            accessories: 'fashion accessories',
        };
        terms.push(categorySearchTerms[item.category] || item.category);
    }

    // Ultimate fallback
    if (terms.length === 0) {
        terms.push('fashion clothing');
    }

    return terms.join(' ');
}

function getWardrobeItemByContext(itemId, url) {
    if (itemId && itemId !== 'undefined') {
        const byId = state.recentClothing.find(item => item.id === itemId);
        if (byId) return byId;
    }
    if (url) {
        return state.recentClothing.find(item => item.imageUrl === url);
    }
    return null;
}

function ensureWardrobeContextMenu() {
    let menu = document.getElementById('wardrobe-context-menu');
    if (menu) return menu;

    menu = document.createElement('div');
    menu.id = 'wardrobe-context-menu';
    menu.className = 'wardrobe-ctx-menu hidden';
    menu.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const item = ev.target.closest('.wardrobe-ctx-item');
        if (!item || item.classList.contains('disabled')) return;

        const action = item.dataset.action;
        const context = currentWardrobeContext;
        hideWardrobeContextMenu();

        if (action === 'toggle-ownership') {
            await toggleWardrobeOwnership(context?.itemId);
        } else if (action === 'delete') {
            await deleteClothingFromWardrobe(context?.itemId, context?.url);
        }
    });

    document.body.appendChild(menu);
    return menu;
}

function showWardrobeContextMenu(event, itemId, url) {
    const item = getWardrobeItemByContext(itemId, url);
    if (!item) return;

    const resolvedItemId = item.id || itemId || '';
    const ownershipDisabled = !resolvedItemId || resolvedItemId === 'undefined';
    currentWardrobeContext = {
        itemId: resolvedItemId,
        url: item.imageUrl || url || '',
    };

    const menu = ensureWardrobeContextMenu();
    menu.innerHTML = `
        <button class="wardrobe-ctx-item ${ownershipDisabled ? 'disabled' : ''}" data-action="toggle-ownership" type="button">
            <span class="material-symbols-outlined">${item.is_owned ? 'inventory_2' : 'bookmark_add'}</span>
            <span>${item.is_owned ? t('wardrobe_ownership.mark_not_owned') : t('wardrobe_ownership.mark_owned')}</span>
        </button>
        <button class="wardrobe-ctx-item danger" data-action="delete" type="button">
            <span class="material-symbols-outlined">delete</span>
            <span>${t('wardrobe_ownership.remove_from_wardrobe') || 'Xóa khỏi tủ đồ'}</span>
        </button>
    `;

    menu.classList.remove('hidden');
    menu.style.left = `${event.clientX}px`;
    menu.style.top = `${event.clientY}px`;

    const rect = menu.getBoundingClientRect();
    if (event.clientX + rect.width > window.innerWidth) {
        menu.style.left = `${window.innerWidth - rect.width - 10}px`;
    }
    if (event.clientY + rect.height > window.innerHeight) {
        menu.style.top = `${window.innerHeight - rect.height - 10}px`;
    }
}

function hideWardrobeContextMenu() {
    const menu = document.getElementById('wardrobe-context-menu');
    if (menu) menu.classList.add('hidden');
    currentWardrobeContext = null;
}

async function toggleWardrobeOwnership(itemId) {
    if (!itemId || itemId === 'undefined') return;

    const localItem = state.recentClothing.find(item => item.id === itemId);
    const newOwned = localItem ? !localItem.is_owned : true;
    const res = await chrome.runtime.sendMessage({
        type: 'UPDATE_WARDROBE_ITEM',
        data: { itemId, is_owned: newOwned }
    });

    if (res?.success) {
        if (localItem) localItem.is_owned = newOwned;
        renderWardrobeGrid();
        showToast(newOwned ? t('wardrobe_ownership.toggled_owned') : t('wardrobe_ownership.toggled_not_owned'), 'success');
    }
}

async function deleteClothingFromWardrobe(id, url) {
    const confirmed = await showConfirmDialog({
        type: 'delete',
        icon: '🗑️',
        title: t('delete_confirm') || 'Xóa khỏi tủ đồ?',
        message: t('delete_clothing_message') || 'Món đồ này sẽ bị xóa khỏi tủ đồ của bạn.',
        confirmText: t('delete') || 'Xóa',
        cancelText: t('close') || 'Hủy',
    });
    if (!confirmed) return;

    // Capture originalUrl for comprehensive tombstoning
    const localItem = state.recentClothing.find(i => i.imageUrl === url || i.id === id);
    const originalUrl = localItem?.originalUrl || localItem?.original_image_url || null;

    // STEP 1: Xoá từ Supabase DB nếu item có UUID id (không phải local-only)
    // Guard: id phải tồn tại, không rỗng, không phải "undefined" (string), và không phải local prefix
    if (id && id !== 'undefined' && !id.startsWith('clothing-') && !id.startsWith('wardrobe-') && !id.startsWith('sample-')) {
        try {
            const delRes = await chrome.runtime.sendMessage({
                type: 'DELETE_WARDROBE_ITEM',
                data: { itemId: id }
            });
            if (!delRes?.success) {
                // Warn nhưng KHÔNG return — vẫn tiếp tục xoá local để item biến mất khỏi UI
                console.warn('[Fitly] DB delete failed for wardrobe item:', id, delRes?.error);
            }
        } catch (dbErr) {
            console.warn('[Fitly] DB delete exception:', dbErr.message);
        }
    }

    if (id && id.startsWith('sample-')) {
        if (typeof toggleHideClothingItem === 'function') {
            await toggleHideClothingItem(id, url);
        }
    }

    // STEP 2: Xoá từ local storage (recent_clothing + demo_wardrobe)
    // Pass originalUrl for comprehensive tombstoning + DB fallback delete by URL
    await chrome.runtime.sendMessage({
        type: 'DELETE_RECENT_CLOTHING',
        data: { clothingId: id, imageUrl: url, originalUrl }
    });

    // STEP 3: Bỏ chọn nếu item đang được selected
    const selectedIdx = state.selectedItems.findIndex(i => i.imageUrl === url);
    if (selectedIdx > -1) {
        state.selectedItems.splice(selectedIdx, 1);
        saveSelectedItems();
    }
    if (state.clothingImage === url) {
        // Chuyển sang item khác hoặc clear
        if (state.selectedItems.length > 0) {
            state.clothingImage = state.selectedItems[0].imageUrl;
            state.clothingSourceUrl = state.selectedItems[0].sourceUrl;
        } else {
            state.clothingImage = null;
            state.clothingSourceUrl = null;
        }
    }

    // STEP 4: Reload & re-render
    await loadRecentClothing();
    updateUI();
    showToast(t('result_deleted') || 'Đã xoá', 'success');
    renderWardrobeGrid();
    renderQuickWardrobeCarousel();
    const countEl = document.getElementById('wardrobe-total-count');
    if (countEl) countEl.textContent = t('wardrobe_item_count', { count: state.recentClothing.length });
}

// Expose ra window
window.initWardrobe = initWardrobe;
window.openWardrobe = openWardrobe;
window.closeWardrobe = closeWardrobe;
window.renderWardrobeGrid = renderWardrobeGrid;
window.refreshWardrobePageI18n = refreshWardrobePageI18n;
window.setupWardrobeGridDelegation = setupWardrobeGridDelegation;
window.quickTryClothingFromWardrobe = quickTryClothingFromWardrobe;
window.deleteClothingFromWardrobe = deleteClothingFromWardrobe;
window.showWardrobeContextMenu = showWardrobeContextMenu;
window.hideWardrobeContextMenu = hideWardrobeContextMenu;
window.renderQuickWardrobeCarousel = renderQuickWardrobeCarousel;
window.switchWardrobeTab = switchWardrobeTab;
window._isLikelyNonClothingImage = _isLikelyNonClothingImage;

document.addEventListener('click', hideWardrobeContextMenu);
document.addEventListener('scroll', hideWardrobeContextMenu, true);

// ==========================================
// INLINE EDIT HELPER
// ==========================================

function _startInlineEdit(card, itemId, currentName) {
    // Prevent double edit
    if (card.querySelector('.clothing-edit-inline')) return;

    const editWrap = document.createElement('div');
    editWrap.className = 'clothing-edit-inline';
    const input = document.createElement('input');
    input.className = 'clothing-edit-input';
    input.type = 'text';
    input.value = currentName;
    input.maxLength = 60;
    editWrap.appendChild(input);
    card.appendChild(editWrap);
    input.focus();
    input.select();

    const save = async () => {
        const newName = input.value.trim();
        editWrap.remove();
        if (newName && newName !== currentName) {
            await chrome.runtime.sendMessage({
                type: 'UPDATE_WARDROBE_ITEM',
                data: { itemId, name: newName }
            });
            const localItem = state.recentClothing.find(i => i.id === itemId);
            if (localItem) localItem.name = newName;
            renderWardrobeGrid();
        }
    };

    input.addEventListener('blur', save, { once: true });
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
        if (e.key === 'Escape') { editWrap.remove(); }
    });
}

// ==========================================
// COLLECTIONS RENDERING (Phase 2)
// ==========================================

async function renderCollectionsGrid() {
    const grid = document.getElementById('collections-grid');
    const countEl = document.getElementById('collections-count');
    const detailView = document.getElementById('collection-detail-view');
    if (!grid) return;

    // Hide detail view when showing grid
    if (detailView) detailView.classList.add('hidden');
    grid.classList.remove('hidden');

    const res = await chrome.runtime.sendMessage({ type: 'GET_COLLECTIONS' });
    const collections = res?.collections || [];

    if (countEl) countEl.textContent = typeof t === 'function' ? t('collections_count_var', {default: `${collections.length} bộ sưu tập`}).replace('{count}', collections.length) : `${collections.length} bộ sưu tập`;

    if (collections.length === 0) {
        grid.innerHTML = `
            <div class="collections-empty" style="grid-column: span 2;">
                <span class="material-symbols-outlined">dashboard</span>
                <span class="collections-empty-text">${typeof t === "function" ? t("no_collections", {default: "Chưa có bộ sưu tập nào"}) : "Chưa có bộ sưu tập nào"}</span>
                <span class="collections-empty-text" style="font-size:11px;">${typeof t === "function" ? t("create_collection_hint", {default: "Tạo bộ sưu tập để nhóm đồ theo ý muốn"}) : "Tạo bộ sưu tập để nhóm đồ theo ý muốn"}</span>
            </div>
        `;
        return;
    }

    grid.innerHTML = collections.map(col => `
        <div class="collection-card" data-collection-id="${col.id}">
            <button class="collection-card-delete" data-action="delete-collection" data-collection-id="${col.id}" title="${typeof t === 'function' ? t('delete', {default: 'Xóa'}) : 'Xóa'}">
                <span class="material-symbols-outlined">close</span>
            </button>
            <div>
                <div class="collection-card-emoji">${col.emoji || '📁'}</div>
                <div class="collection-card-name">${col.name}</div>
            </div>
            <div class="collection-card-count">${col.item_count || col.items?.length || 0} items</div>
        </div>
    `).join('');

    // Event delegation for collection cards
    grid.onclick = async (e) => {
        const deleteBtn = e.target.closest('[data-action="delete-collection"]');
        if (deleteBtn) {
            e.stopPropagation();
            const id = deleteBtn.dataset.collectionId;
            const confirmed = await showConfirmDialog({
                type: 'delete', icon: '🗑️',
                title: typeof t === 'function' ? t('delete_collection_title', {default: 'Xóa bộ sưu tập?'}) : 'Xóa bộ sưu tập?',
                message: typeof t === 'function' ? t('delete_collection_msg', {default: 'Bộ sưu tập sẽ bị xóa vĩnh viễn. Các item bên trong không bị ảnh hưởng.'}) : 'Bộ sưu tập sẽ bị xóa vĩnh viễn. Các item bên trong không bị ảnh hưởng.',
                confirmText: typeof t === 'function' ? t('delete', {default: 'Xóa'}) : 'Xóa', cancelText: typeof t === 'function' ? t('cancel', {default: 'Hủy'}) : 'Hủy',
            });
            if (confirmed) {
                await chrome.runtime.sendMessage({ type: 'DELETE_COLLECTION', data: { id } });
                showToast(t('collection_deleted', window.state?.locale), 'success');
                await renderCollectionsGrid();
            }
            return;
        }

        const card = e.target.closest('.collection-card');
        if (card) {
            const colId = card.dataset.collectionId;
            await openCollectionDetail(colId, collections.find(c => c.id === colId));
        }
    };
}

async function openCollectionDetail(collectionId, colMeta) {
    const grid = document.getElementById('collections-grid');
    const detailView = document.getElementById('collection-detail-view');
    const title = document.getElementById('collection-detail-title');
    const itemsGrid = document.getElementById('collection-items-grid');
    if (!detailView || !itemsGrid) return;

    grid?.classList.add('hidden');
    detailView.classList.remove('hidden');
    if (title) title.textContent = `${colMeta?.emoji || '📁'} ${colMeta?.name || 'Collection'}`;

    const res = await chrome.runtime.sendMessage({ type: 'GET_COLLECTION_ITEMS', data: { collectionId } });
    const items = res?.items || [];

    if (items.length === 0) {
        itemsGrid.innerHTML = `
            <div class="collections-empty" style="grid-column: span 2;">
                <span class="material-symbols-outlined">inbox</span>
                <span class="collections-empty-text">${typeof t === "function" ? t("no_items_in_collection", {default: "Chưa có item nào trong bộ sưu tập này"}) : "Chưa có item nào trong bộ sưu tập này"}</span>
            </div>
        `;
        return;
    }

    itemsGrid.innerHTML = items.map(ci => {
        const item = ci.wardrobe_items || ci;
        const imgUrl = item.image_url || item.imageUrl || '';
        return `
            <div class="clothing-history-item" data-item-id="${ci.item_id || item.id}">
                <img src="${imgUrl}" alt="${item.name || 'Item'}" loading="lazy">
                <div class="thumbnail-overlay">
                    <span class="thumbnail-label">${item.name || 'Item'}</span>
                </div>
                <div class="clothing-item-actions">
                    <button class="clothing-action-btn delete-btn" data-action="remove-from-collection" data-item-id="${ci.item_id || item.id}" data-collection-id="${collectionId}" title="${typeof t === 'function' ? t('remove_from_collection', {default: 'Bỏ khỏi bộ sưu tập'}) : 'Bỏ khỏi bộ sưu tập'}">
                        <span class="material-symbols-outlined">remove_circle_outline</span>
                    </button>
                </div>
            </div>
        `;
    }).join('');

    // Remove from collection delegation
    itemsGrid.onclick = async (e) => {
        const removeBtn = e.target.closest('[data-action="remove-from-collection"]');
        if (removeBtn) {
            e.stopPropagation();
            await chrome.runtime.sendMessage({
                type: 'REMOVE_FROM_COLLECTION',
                data: { collectionId: removeBtn.dataset.collectionId, itemId: removeBtn.dataset.itemId }
            });
            showToast(t('removed_from_collection', window.state?.locale), 'success');
            await openCollectionDetail(collectionId, colMeta);
        }
    };
}

function initCollectionsEvents() {
    // Create collection button
    const createBtn = document.getElementById('create-collection-btn');
    if (createBtn) {
        createBtn.addEventListener('click', async () => {
            const name = prompt('Tên bộ sưu tập:');
            if (!name?.trim()) return;
            const emojis = ['📁', '💎', '🌸', '🔥', '⭐', '🎨', '🏖️', '💼', '🎉', '👔'];
            const emoji = emojis[Math.floor(Math.random() * emojis.length)];
            const res = await chrome.runtime.sendMessage({ type: 'CREATE_COLLECTION', data: { name: name.trim(), emoji } });
            if (res?.success) {
                showToast((t('collection_created', window.state?.locale) || 'Đã tạo: {name}').replace('{name}', `${emoji} ${name.trim()}`), 'success');
                await renderCollectionsGrid();
            } else {
                showToast(res?.error || t('collection_create_error', window.state?.locale), 'error');
            }
        });
    }

    // Back button in detail view
    const backBtn = document.getElementById('collection-back-btn');
    if (backBtn) {
        backBtn.addEventListener('click', () => {
            renderCollectionsGrid();
        });
    }
}
