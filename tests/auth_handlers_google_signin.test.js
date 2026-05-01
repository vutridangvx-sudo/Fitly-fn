import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import path from 'path';

const mockHandleSocialLogin = vi.fn();

vi.mock('../background/auth_state_manager.js', () => ({
  updateCachedAuthState: vi.fn(async () => {}),
  refreshAuthToken: vi.fn(async () => null),
  forceRefreshToken: vi.fn(async () => null),
  getAuthToken: vi.fn(async () => null),
}));

vi.mock('../background/i18n_manager.js', () => ({
  getT: vi.fn(async () => ''),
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
  saveDemoState: vi.fn(async () => {}),
}));

vi.mock('../background/cloud_sync.js', () => ({
  startAutoSync: vi.fn(),
  stopAutoSync: vi.fn(),
  syncFromCloud: vi.fn(async () => ({ success: true })),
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

vi.mock('../extension/config.js', () => ({
  supabase: {
    auth: {
      setSession: vi.fn(async () => ({ error: null })),
      getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
      signOut: vi.fn(async () => ({ error: null })),
    },
  },
}));

const { handleGoogleSignIn } = await import('../background/auth_handlers.js');

describe('handleGoogleSignIn', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHandleSocialLogin.mockResolvedValue({ success: true, authenticated: true });
  });

  it('delegates Google OAuth to the shared social login flow', async () => {
    const result = await handleGoogleSignIn();

    expect(mockHandleSocialLogin).toHaveBeenCalledWith({ provider: 'google' });
    expect(result).toEqual({ success: true, authenticated: true });
  });

  it('does not use dynamic import in the service worker handler', () => {
    const authHandlersPath = path.join(process.cwd(), 'background/auth_handlers.js');
    const source = fs.readFileSync(
      authHandlersPath,
      'utf8',
    );

    expect(source).not.toContain("await import('./auth_social.js')");
  });
});
