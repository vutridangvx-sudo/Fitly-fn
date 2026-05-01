/**
 * File: popup.js
 * Purpose: Popup logic - show auth state, quick actions, and profile dropdown menu
 * 
 * Input: Auth state from service worker
 * Output: Rendered popup UI with dropdown menu khi click avatar
 * 
 * Flow:
 * 1. Check auth state via service worker
 * 2. Show auth section (login) hoặc main section (logged in)
 * 3. Toggle dropdown menu khi click vào user-info
 * 4. Handle menu item actions (sidebar, wardrobe, web app, gems, logout)
 */

// Web App Base URL
const WEB_APP_BASE_URL = 'https://fitly.app';

// State
let state = {
    authenticated: false,
    user: null,
    profile: null,
};

// DOM Elements
const $ = (id) => document.getElementById(id);

const elements = {
    header: document.querySelector('.header'),
    loadingSection: $('loading-section'),
    authSection: $('auth-section'),
    mainSection: $('main-section'),
    loginBtn: $('login-btn'),
    gemsBadge: $('gems-badge'),
    gemsCount: $('gems-count'),
    userName: $('user-name'),
    userEmail: $('user-email'),
    openSidebar: $('open-sidebar'),
    selectImage: $('select-image'),
    regionCapture: $('region-capture'),
    viewWardrobe: $('view-wardrobe'),
    openWeb: $('open-web'),
    // Dropdown menu elements
    userInfo: $('user-info'),
    profileMenu: $('profile-menu'),
    menuAvatar: $('menu-avatar'),
    menuUsername: $('menu-username'),
    menuEmail: $('menu-email'),
    menuOpenSidebar: $('menu-open-sidebar'),
    menuWardrobe: $('menu-wardrobe'),
    menuWebapp: $('menu-webapp'),
    menuCredits: $('menu-credits'),
    menuLogout: $('menu-logout'),
};

// ==========================================
// INIT
// ==========================================

async function init() {
    // Show loading initially (it's visible in HTML by default, but let's be explicit)
    showLoading();

    // Display extension version in footer
    displayVersion();

    // Race condition: Auth check vs Timeout
    // If auth check takes too long (> 5s), we fallback to auth section
    const authCheckPromise = checkAuthState();
    const timeoutPromise = new Promise(resolve => setTimeout(() => resolve('TIMEOUT'), 5000));

    const result = await Promise.race([authCheckPromise, timeoutPromise]);

    if (result === 'TIMEOUT') {
        console.warn('Auth check timed out, falling back to login screen');
        state.authenticated = false;
        showAuthSection();
    }

    setupEventListeners();
}

/**
 * Display extension version from manifest.json in popup footer
 */
function displayVersion() {
    const manifest = chrome.runtime.getManifest();
    const versionEl = document.getElementById('app-version');
    if (versionEl && manifest.version) {
        versionEl.textContent = `v${manifest.version}`;
    }
}

async function checkAuthState() {
    try {
        const response = await chrome.runtime.sendMessage({ type: 'GET_AUTH_STATE' });

        if (response && response.authenticated) {
            state.authenticated = true;
            state.user = response.user;
            state.profile = response.profile;
            showMainSection();
        } else {
            state.authenticated = false;
            showAuthSection();
        }
    } catch (error) {
        console.error('Auth check failed:', error);
        showAuthSection();
    }
}

// ==========================================
// UI STATE
// ==========================================

function showLoading() {
    elements.loadingSection?.classList.remove('hidden');
    elements.authSection?.classList.add('hidden');
    elements.mainSection?.classList.add('hidden');
    elements.header?.classList.add('hidden');
}

function showAuthSection() {
    elements.loadingSection?.classList.add('hidden');
    elements.header?.classList.remove('hidden');
    elements.authSection?.classList.remove('hidden');
    elements.mainSection?.classList.add('hidden');
    elements.gemsBadge?.classList.add('hidden');
}

function showMainSection() {
    elements.loadingSection?.classList.add('hidden');
    elements.header?.classList.remove('hidden');
    elements.authSection?.classList.add('hidden');
    elements.mainSection?.classList.remove('hidden');
    elements.gemsBadge?.classList.remove('hidden');

    // Update user info in header bar
    const displayName = state.profile?.full_name || state.profile?.display_name || 'User';
    if (elements.userName) {
        elements.userName.textContent = displayName;
    }
    if (elements.userEmail && state.user) {
        const email = state.user.email || '';
        elements.userEmail.textContent = email;
    }
    if (elements.gemsCount && state.profile) {
        elements.gemsCount.textContent = state.profile.gems_balance || 0;
    }

    // Update avatar with fallback logic
    const avatarEl = document.querySelector('.user-avatar');
    const meta = state.user?.user_metadata || {};
    const identity = state.user?.identities?.[0]?.identity_data || {};
    const avatarUrl = state.profile?.avatar_url
        || meta.avatar_url || meta.picture || meta.avatar
        || identity.avatar_url || identity.picture;
    const initial = displayName.charAt(0).toUpperCase();

    if (avatarEl) {
        avatarEl.textContent = '';
        if (avatarUrl) {
            const img = document.createElement('img');
            img.src = avatarUrl;
            img.alt = 'Avatar';
            img.className = 'avatar-img';
            img.addEventListener('error', () => { img.style.display = 'none'; }, { once: true });
            avatarEl.appendChild(img);
        } else {
            const div = document.createElement('div');
            div.className = 'avatar-initial';
            div.textContent = initial;
            avatarEl.appendChild(div);
        }
    }

    // Update dropdown menu header info
    if (elements.menuUsername) {
        elements.menuUsername.textContent = displayName;
    }
    if (elements.menuEmail) {
        elements.menuEmail.textContent = state.user?.email || '';
    }
    if (elements.menuAvatar) {
        elements.menuAvatar.textContent = '';
        if (avatarUrl) {
            const menuImg = document.createElement('img');
            menuImg.src = avatarUrl;
            menuImg.alt = 'Avatar';
            menuImg.addEventListener('error', () => { menuImg.style.display = 'none'; }, { once: true });
            elements.menuAvatar.appendChild(menuImg);
        } else {
            const menuDiv = document.createElement('div');
            menuDiv.className = 'avatar-initial';
            menuDiv.textContent = initial;
            elements.menuAvatar.appendChild(menuDiv);
        }
    }
}

// ==========================================
// DROPDOWN MENU TOGGLE
// ==========================================

function toggleProfileMenu() {
    const menu = elements.profileMenu;
    const wrapper = document.querySelector('.profile-wrapper');
    if (!menu || !wrapper) return;

    const isHidden = menu.classList.contains('hidden');
    if (isHidden) {
        menu.classList.remove('hidden');
        wrapper.classList.add('menu-open');
    } else {
        menu.classList.add('hidden');
        wrapper.classList.remove('menu-open');
    }
}

function closeProfileMenu() {
    elements.profileMenu?.classList.add('hidden');
    document.querySelector('.profile-wrapper')?.classList.remove('menu-open');
}

// ==========================================
// EVENT LISTENERS
// ==========================================

function setupEventListeners() {
    // Login button → mở sidebar, sidebar sẽ hiện form đăng nhập/đăng ký
    elements.loginBtn?.addEventListener('click', async () => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab) {
            await chrome.sidePanel.open({ tabId: tab.id });
            // Đợi sidebar render xong rồi mới gửi message
            setTimeout(() => {
                chrome.runtime.sendMessage({ type: 'SHOW_AUTH_SECTION' }).catch(() => {});
            }, 400);
        }
        window.close();
    });

    // ==========================================
    // DROPDOWN MENU - Toggle & Close
    // ==========================================

    // Click user-info to toggle dropdown
    elements.userInfo?.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleProfileMenu();
    });

    // Close dropdown when clicking outside
    document.addEventListener('click', (e) => {
        const menu = elements.profileMenu;
        const userInfo = elements.userInfo;
        if (menu && !menu.classList.contains('hidden') && !menu.contains(e.target) && !userInfo?.contains(e.target)) {
            closeProfileMenu();
        }
    });

    // ==========================================
    // DROPDOWN MENU ITEM ACTIONS
    // ==========================================

    // Menu: Open Sidebar
    elements.menuOpenSidebar?.addEventListener('click', async () => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab) {
            await chrome.sidePanel.open({ tabId: tab.id });
        }
        window.close();
    });

    // Menu: Wardrobe
    elements.menuWardrobe?.addEventListener('click', () => {
        chrome.tabs.create({ url: `${WEB_APP_BASE_URL}/wardrobe` });
        window.close();
    });

    // Menu: Web App
    elements.menuWebapp?.addEventListener('click', () => {
        chrome.tabs.create({ url: WEB_APP_BASE_URL });
        window.close();
    });

    // Menu: Buy Gems
    elements.menuCredits?.addEventListener('click', () => {
        chrome.tabs.create({ url: `${WEB_APP_BASE_URL}/profile` });
        window.close();
    });

    // Menu: Logout (dropdown menu)
    elements.menuLogout?.addEventListener('click', async () => {
        await chrome.runtime.sendMessage({ type: 'LOGOUT' });
        closeProfileMenu();
        showAuthSection();
    });

    // Standalone Logout Button (always visible in main section)
    const popupLogoutBtn = document.getElementById('popup-logout-btn');
    popupLogoutBtn?.addEventListener('click', async () => {
        popupLogoutBtn.disabled = true;
        popupLogoutBtn.textContent = 'Đang đăng xuất...';
        try {
            await chrome.runtime.sendMessage({ type: 'LOGOUT' });
            showAuthSection();
        } catch (err) {
            console.error('Logout failed:', err);
            popupLogoutBtn.disabled = false;
            popupLogoutBtn.innerHTML = '<span class="material-icons-round">logout</span> Đăng xuất';
        }
    });

    // ==========================================
    // QUICK ACTION BUTTONS
    // ==========================================

    // Open sidebar
    elements.openSidebar?.addEventListener('click', async () => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab) {
            await chrome.sidePanel.open({ tabId: tab.id });
        }
        window.close();
    });

    // Select image from page — inject Image Picker Mode
    elements.selectImage?.addEventListener('click', async () => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab) {
            // Inject picker script into the active tab (works on ANY page)
            try {
                await chrome.scripting.executeScript({
                    target: { tabId: tab.id },
                    files: ['content_scripts/image_picker_mode.js']
                });
            } catch (error) {
                console.warn('Failed to inject image picker:', error.message);
            }
        }
        window.close();
    });

    // Region capture — inject Region Capture Mode (chụp vùng ảnh)
    elements.regionCapture?.addEventListener('click', async () => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab) {
            try {
                await chrome.scripting.executeScript({
                    target: { tabId: tab.id },
                    files: ['content_scripts/region_capture_mode.js']
                });
            } catch (error) {
                console.warn('Failed to inject region capture:', error.message);
            }
        }
        window.close();
    });

    // View wardrobe
    elements.viewWardrobe?.addEventListener('click', () => {
        chrome.tabs.create({ url: `${WEB_APP_BASE_URL}/wardrobe` });
        window.close();
    });

    // Open web app (footer link)
    elements.openWeb?.addEventListener('click', (e) => {
        e.preventDefault();
        chrome.tabs.create({ url: WEB_APP_BASE_URL });
        window.close();
    });

    // Gems badge click - go to profile to buy gems
    elements.gemsBadge?.addEventListener('click', () => {
        chrome.tabs.create({ url: `${WEB_APP_BASE_URL}/profile` });
        window.close();
    });

}

// ==========================================
// MESSAGE LISTENER
// ==========================================

// Listen for auth state changes (e.g., after popup login)
chrome.runtime.onMessage.addListener((message) => {
    if (message.type === 'AUTH_STATE_CHANGED') {
        checkAuthState();
    }
});

// ==========================================
// START
// ==========================================

init();
