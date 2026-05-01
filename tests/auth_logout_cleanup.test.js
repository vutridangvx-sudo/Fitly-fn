import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockUpdateCachedAuthState = vi.fn(async () => {});
const mockRefreshAuthToken = vi.fn(async () => null);
const mockForceRefreshToken = vi.fn(async () => null);
const mockGetAuthToken = vi.fn(async () => null);
const mockGetT = vi.fn(async () => '');
const mockStartAutoSync = vi.fn();
const mockStopAutoSync = vi.fn();
const mockSyncFromCloud = vi.fn(async () => ({ success: true }));
const mockSaveDemoState = vi.fn(async () => {});
const mockHandleSocialLogin = vi.fn();
const mockFetch = vi.fn(async () => ({ ok: true }));

vi.mock('../background/auth_state_manager.js', () => ({
  updateCachedAuthState: (...args) => mockUpdateCachedAuthState(...args),
  refreshAuthToken: (...args) => mockRefreshAuthToken(...args),
  forceRefreshToken: (...args) => mockForceRefreshToken(...args),
  getAuthToken: (...args) => mockGetAuthToken(...args),
}));

vi.mock('../background/i18n_manager.js', () => ({
  getT: (...args) => mockGetT(...args),
}));

vi.mock('../background/ENVIRONMENT_CONFIG.js', () => ({
  demoState: {
    gemsBalance: 0,
    wardrobe: [],
    outfits: [],
    modelImage: null,
    recentClothing: [],
    userModels: [],
    defaultModelId: null,
  },
  SUPABASE_AUTH_KEY: 'test-key',
  SUPABASE_AUTH_URL: 'https://test.supabase.co',
  saveDemoState: (...args) => mockSaveDemoState(...args),
}));

vi.mock('../background/cloud_sync.js', () => ({
  startAutoSync: (...args) => mockStartAutoSync(...args),
  stopAutoSync: (...args) => mockStopAutoSync(...args),
  syncFromCloud: (...args) => mockSyncFromCloud(...args),
}));

vi.mock('../background/debug_logger.js', () => ({
  log: vi.fn(),
}));

vi.mock('../background/auth_email.js', () => ({
  handleEmailLogin: vi.fn(),
  handleEmailRegister: vi.fn(),
}));

vi.mock('../background/auth_social.js', () => ({
  handleSocialLogin: (...args) => mockHandleSocialLogin(...args),
}));

const mockGetSession = vi.fn(async () => ({
  data: {
    session: {
      access_token: 'token-1',
      user: { id: 'user-1' },
    },
  },
  error: null,
}));
const mockSignOut = vi.fn(async () => ({ error: null }));

vi.mock('../extension/config.js', () => ({
  supabase: {
    auth: {
      setSession: vi.fn(async () => ({ error: null })),
      getSession: (...args) => mockGetSession(...args),
      signOut: (...args) => mockSignOut(...args),
    },
  },
}));

const { handleLogout } = await import('../background/auth_handlers.js');

describe('handleLogout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.resetMockStorage?.();
    global.fetch = mockFetch;
    chrome.runtime.sendMessage = vi.fn(() => Promise.resolve({ success: true }));
    chrome.tabs = {
      query: vi.fn((queryInfo, callback) => callback([])),
      sendMessage: vi.fn(),
    };
  });

  it('clears public-model hide and tombstone state so a new account can see packaged defaults', async () => {
    await chrome.storage.local.set({
      user: { id: 'user-1', email: 'old@example.com' },
      user_models: [{ id: 'user-model-1', url: 'https://img.example.com/model.jpg' }],
      default_model_id: 'user-model-1',
      model_image: 'https://img.example.com/model.jpg',
      hidden_public_models: ['local-public-ai-male'],
      hidden_public_model_urls: ['/assets/models/ai_generated/ai_male.png'],
      fitly_deleted_model_ids: ['legacy-portrait-1'],
      fitly_deleted_model_urls: ['https://cdn.example.com/legacy-portrait-1.jpg'],
      'sb-fitly-auth-token': 'persisted-session',
    });

    const result = await handleLogout();
    const storage = await chrome.storage.local.get(null);

    expect(result).toEqual({ success: true });
    expect(storage.hidden_public_models).toBeUndefined();
    expect(storage.hidden_public_model_urls).toBeUndefined();
    expect(storage.fitly_deleted_model_ids).toBeUndefined();
    expect(storage.fitly_deleted_model_urls).toBeUndefined();
    expect(storage.user_models).toBeUndefined();
    expect(storage.default_model_id).toBeUndefined();
    expect(storage.model_image).toBeUndefined();
    expect(mockStopAutoSync).toHaveBeenCalled();
    expect(mockSaveDemoState).toHaveBeenCalled();
  });
});
