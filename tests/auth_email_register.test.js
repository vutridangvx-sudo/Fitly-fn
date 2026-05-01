import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mockGetT = vi.fn(async (key, vars = {}) => vars.default || key)
const mockFetchProfileFromSupabase = vi.fn(async () => ({
  profile: {
    email: 'new@example.com',
    gems_balance: 100,
  },
}))
const mockLog = vi.fn()

vi.mock('../background/i18n_manager.js', () => ({
  getT: mockGetT,
}))

vi.mock('../background/ENVIRONMENT_CONFIG.js', () => ({
  SUPABASE_AUTH_KEY: 'test-anon-key',
  SUPABASE_AUTH_URL: 'https://fitly.supabase.co',
}))

vi.mock('../background/debug_logger.js', () => ({
  log: mockLog,
}))

vi.mock('../background/auth_handlers.js', () => ({
  fetchProfileFromSupabase: mockFetchProfileFromSupabase,
}))

function makeFetchResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: vi.fn(async () => body),
    text: vi.fn(async () => JSON.stringify(body)),
  }
}

function makeTextResponse(status, bodyText) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: vi.fn(async () => bodyText),
  }
}

describe('background/auth_email register flow', () => {
  beforeEach(() => {
    vi.resetModules()
    global.resetMockStorage?.()
    vi.clearAllMocks()
    global.fetch = vi.fn()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('creates an instant account through the edge function and logs in immediately when confirmation email is disabled', async () => {
    const nowInSeconds = Math.floor(Date.now() / 1000)
    fetch
      .mockResolvedValueOnce(makeFetchResponse(200, {
        success: true,
        user: {
          id: 'user-1',
          email: 'new@example.com',
        },
      }))
      .mockResolvedValueOnce(makeFetchResponse(200, {
        access_token: 'access-token-1',
        refresh_token: 'refresh-token-1',
        expires_at: nowInSeconds + 3600,
        user: {
          id: 'user-1',
          email: 'new@example.com',
        },
      }))

    const { handleEmailRegister } = await import('../background/auth_email.js')
    const { supabase } = await import('../extension/config.js')

    const result = await handleEmailRegister({
      email: 'new@example.com',
      password: 'abc12345',
      fullName: 'New User',
      sendConfirmationEmail: false,
    })

    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls[0][0]).toBe('https://fitly.supabase.co/functions/v1/register-email-user')
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      email: 'new@example.com',
      password: 'abc12345',
      fullName: 'New User',
    })
    expect(fetch.mock.calls[1][0]).toBe('https://fitly.supabase.co/auth/v1/token?grant_type=password')
    expect(supabase.auth.setSession).toHaveBeenCalledWith({
      access_token: 'access-token-1',
      refresh_token: 'refresh-token-1',
    })
    expect(result).toMatchObject({
      success: true,
      authenticated: true,
      needsVerification: false,
      registeredWithoutConfirmation: true,
      email: 'new@example.com',
    })
  })

  it('keeps the original signup flow when confirmation email remains enabled', async () => {
    fetch.mockResolvedValueOnce(makeFetchResponse(200, {
      user: {
        id: 'user-2',
        email: 'verify@example.com',
        email_confirmed_at: null,
        identities: [{}],
      },
    }))

    const { handleEmailRegister } = await import('../background/auth_email.js')

    const result = await handleEmailRegister({
      email: 'verify@example.com',
      password: 'abc12345',
      fullName: 'Verify User',
      sendConfirmationEmail: true,
    })

    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0][0]).toBe('https://fitly.supabase.co/auth/v1/signup')
    expect(result).toMatchObject({
      success: true,
      needsVerification: true,
      email: 'verify@example.com',
    })
  })

  it('returns a host-specific error when the configured Supabase hostname cannot be resolved', async () => {
    fetch.mockRejectedValueOnce(new TypeError('fetch failed: getaddrinfo ENOTFOUND lluidqwmyxuonvmcansp.supabase.co'))

    const { handleEmailRegister } = await import('../background/auth_email.js')

    const result = await handleEmailRegister({
      email: 'offline@example.com',
      password: 'abc12345',
      fullName: 'Offline User',
      sendConfirmationEmail: true,
    })

    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0][0]).toBe('https://fitly.supabase.co/auth/v1/signup')
    expect(mockGetT).toHaveBeenCalledWith('auth_backend_host_unreachable', {
      host: 'fitly.supabase.co',
      default: 'The configured Supabase host (fitly.supabase.co) could not be resolved. Check whether the project is active and the backend URL is correct.',
    })
    expect(result).toMatchObject({
      success: false,
      code: 'backend_host_unreachable',
      error: 'The configured Supabase host (fitly.supabase.co) could not be resolved. Check whether the project is active and the backend URL is correct.',
      technicalError: 'fetch failed: getaddrinfo ENOTFOUND lluidqwmyxuonvmcansp.supabase.co',
    })
  })

  it('keeps the generic backend error for non-DNS network failures', async () => {
    fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    const { handleEmailRegister } = await import('../background/auth_email.js')

    const result = await handleEmailRegister({
      email: 'offline@example.com',
      password: 'abc12345',
      fullName: 'Offline User',
      sendConfirmationEmail: true,
    })

    expect(mockGetT).toHaveBeenCalledWith('auth_backend_unreachable', {
      default: 'Không thể kết nối máy chủ đăng ký. Vui lòng kiểm tra cấu hình Supabase/backend rồi thử lại.',
    })
    expect(result).toMatchObject({
      success: false,
      code: 'network_error',
      error: 'Không thể kết nối máy chủ đăng ký. Vui lòng kiểm tra cấu hình Supabase/backend rồi thử lại.',
      technicalError: 'Failed to fetch',
    })
  })

  it('falls back to the confirmation-email signup flow when instant signup endpoint is unavailable', async () => {
    fetch
      .mockResolvedValueOnce(makeTextResponse(500, '<html>service unavailable</html>'))
      .mockResolvedValueOnce(makeFetchResponse(200, {
        user: {
          id: 'user-3',
          email: 'fallback@example.com',
          email_confirmed_at: null,
          identities: [{}],
        },
      }))

    const { handleEmailRegister } = await import('../background/auth_email.js')

    const result = await handleEmailRegister({
      email: 'fallback@example.com',
      password: 'abc12345',
      fullName: 'Fallback User',
      sendConfirmationEmail: false,
    })

    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls[0][0]).toBe('https://fitly.supabase.co/functions/v1/register-email-user')
    expect(fetch.mock.calls[1][0]).toBe('https://fitly.supabase.co/auth/v1/signup')
    expect(result).toMatchObject({
      success: true,
      needsVerification: true,
      email: 'fallback@example.com',
    })
  })
})
