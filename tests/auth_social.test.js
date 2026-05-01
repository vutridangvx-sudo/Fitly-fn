import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockFetchProfileFromSupabase = vi.fn();
const mockUpdateCachedAuthState = vi.fn(async () => {});
const mockStartAutoSync = vi.fn();
const mockSyncFromCloud = vi.fn(async () => ({ success: true }));
const mockSetSession = vi.fn(async () => ({ error: null }));

vi.mock('../background/ENVIRONMENT_CONFIG.js', () => ({
  SUPABASE_AUTH_KEY: 'test-key',
  SUPABASE_AUTH_URL: 'https://test.supabase.co',
}));

vi.mock('../background/debug_logger.js', () => ({
  log: vi.fn(),
}));

vi.mock('../background/auth_handlers.js', () => ({
  fetchProfileFromSupabase: (...args) => mockFetchProfileFromSupabase(...args),
}));

vi.mock('../background/auth_state_manager.js', () => ({
  updateCachedAuthState: (...args) => mockUpdateCachedAuthState(...args),
}));

vi.mock('../background/cloud_sync.js', () => ({
  startAutoSync: (...args) => mockStartAutoSync(...args),
  syncFromCloud: (...args) => mockSyncFromCloud(...args),
}));

vi.mock('../extension/config.js', () => ({
  supabase: {
    auth: {
      setSession: (...args) => mockSetSession(...args),
    },
  },
}));

const { handleSocialLogin } = await import('../background/auth_social.js');

describe('handleSocialLogin', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();

    global.fetch = vi.fn(async (url) => {
      if (String(url).endsWith('/auth/v1/user')) {
        return {
          ok: true,
          json: async () => ({
            id: 'user-1',
            email: 'test@example.com',
          }),
        };
      }

      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    global.chrome = {
      ...global.chrome,
      runtime: {
        ...global.chrome?.runtime,
        id: 'test-extension-id',
        sendMessage: vi.fn(() => Promise.resolve({ success: true })),
        lastError: null,
      },
      identity: {
        getRedirectURL: vi.fn(() => 'https://test-extension-id.chromiumapp.org/'),
        launchWebAuthFlow: vi.fn((options, callback) => {
          callback('https://test-extension-id.chromiumapp.org/#access_token=token-123&refresh_token=refresh-456&expires_in=3600');
        }),
      },
      storage: {
        local: {
          set: vi.fn(async () => {}),
          remove: vi.fn(async () => {}),
        },
      },
      tabs: {
        query: vi.fn((queryInfo, callback) => callback([{ id: 1 }])),
        sendMessage: vi.fn(() => Promise.resolve()),
      },
    };

    mockFetchProfileFromSupabase.mockResolvedValue({
      profile: {
        email: 'test@example.com',
        gems_balance: 42,
      },
    });
  });

  it('syncs auth state and starts cloud sync after successful Google login', async () => {
    const resultPromise = handleSocialLogin({ provider: 'google' });
    await vi.runAllTimersAsync();
    const result = await resultPromise;

    expect(mockSetSession).toHaveBeenCalledWith({
      access_token: 'token-123',
      refresh_token: 'refresh-456',
    });
    expect(mockUpdateCachedAuthState).toHaveBeenCalled();
    expect(mockStartAutoSync).toHaveBeenCalled();
    expect(mockSyncFromCloud).toHaveBeenCalled();
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
      type: 'AUTH_STATE_CHANGED',
      authenticated: true,
    });
    expect(result).toMatchObject({
      success: true,
      authenticated: true,
      gemsBalance: 42,
    });
  });

  it('uses chrome.identity.getRedirectURL when building the OAuth redirect target', async () => {
    chrome.runtime.id = 'runtime-id-that-should-not-be-used';
    chrome.identity.getRedirectURL = vi.fn(() => 'https://redirect-id.chromiumapp.org/');

    const resultPromise = handleSocialLogin({ provider: 'google' });
    await vi.runAllTimersAsync();
    await resultPromise;

    expect(chrome.identity.launchWebAuthFlow).toHaveBeenCalledWith(
      expect.objectContaining({
        url: expect.stringContaining(
          encodeURIComponent('https://redirect-id.chromiumapp.org/'),
        ),
      }),
      expect.any(Function),
    );
  });

  it('returns actionable guidance when Supabase rejects the redirect URL', async () => {
    chrome.runtime.id = 'fitly-dev-id';
    chrome.identity.getRedirectURL = vi.fn(() => 'https://fitly-dev-id.chromiumapp.org/');
    chrome.identity.launchWebAuthFlow = vi.fn((options, callback) => {
      chrome.runtime.lastError = { message: 'Authorization page could not be loaded.' };
      callback();
    });

    const result = await handleSocialLogin({ provider: 'google' });

    expect(result).toEqual({
      success: false,
      error: 'Không thể mở trang đăng nhập Google. Hãy thêm redirect URL này vào Supabase Dashboard > Authentication > URL Configuration > Redirect URLs: https://fitly-dev-id.chromiumapp.org/. Nếu đang chạy bản unpacked, hãy cố định manifest.key để extension ID không đổi.',
    });
  });
});
