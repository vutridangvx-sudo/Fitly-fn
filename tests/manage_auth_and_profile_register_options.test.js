/**
 * File: manage_auth_and_profile_register_options.test.js
 * Purpose: Verify register form sends the email-confirmation preference.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const moduleCode = readFileSync(
  join(__dirname, '..', 'sidebar', 'modules', 'manage_auth_and_profile.js'),
  'utf-8'
)

function loadModule() {
  const moduleFunction = new Function(moduleCode)
  moduleFunction()
}

describe('auth/profile register confirmation options', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <input id="register-name" value="New User">
      <input id="register-email" value="new@example.com">
      <input id="register-password" value="abc12345">
      <input id="register-confirm-password" value="abc12345">
      <input id="register-send-confirmation-email" type="checkbox" checked>
      <button id="register-submit-btn">Đăng ký ngay</button>
      <div id="register-status-label" class="hidden"></div>
    `

    window.elements = {}
    global.elements = window.elements
    window.state = {
      authenticated: false,
      selectedItems: [],
      recentClothing: [],
      results: [],
      userModels: [],
      gemsBalance: 0,
      modelImage: null,
      clothingImage: null,
    }
    global.state = window.state

    window.t = vi.fn((key, vars = {}) => vars.default || key)
    global.t = window.t
    window.showToast = vi.fn()
    global.showToast = window.showToast

    chrome.runtime.sendMessage.mockReset()
    chrome.runtime.sendMessage.mockResolvedValue({
      success: false,
      error: 'instant_signup_disabled',
    })

    loadModule()
  })

  afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('passes sendConfirmationEmail=false when the user opts out of confirmation email', async () => {
    const checkbox = document.getElementById('register-send-confirmation-email')
    checkbox.checked = false

    await window.handleEmailRegisterSubmit()

    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
      type: 'EMAIL_REGISTER',
      data: {
        email: 'new@example.com',
        password: 'abc12345',
        fullName: 'New User',
        sendConfirmationEmail: false,
      },
    })
  })

  it('renders register failures in the inline status label instead of a toast', async () => {
    await window.handleEmailRegisterSubmit()

    const statusLabel = document.getElementById('register-status-label')
    expect(window.showToast).not.toHaveBeenCalled()
    expect(statusLabel?.textContent).toBe('instant_signup_disabled')
    expect(statusLabel?.classList.contains('is-error')).toBe(true)
    expect(statusLabel?.classList.contains('hidden')).toBe(false)
  })

  it('restores confirmation-email checkbox to checked when auth section is shown', () => {
    const checkbox = document.getElementById('register-send-confirmation-email')
    checkbox.checked = false

    window.showAuthSection()

    expect(checkbox.checked).toBe(true)
  })
})
