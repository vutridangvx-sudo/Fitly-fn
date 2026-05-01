/**
 * File: lib/polar.ts
 * Purpose: Shared helpers for Polar checkout and webhook handling
 * Layer: Application support
 */

export interface PolarGemPackage {
  id: string
  name: string
  gems: number
  gateway_product_id?: string | null
  gateway_price_id?: string | null
}

export interface PolarCheckoutUser {
  id: string
  email?: string | null
}

export interface PolarCheckoutOptions {
  gemPackage: PolarGemPackage
  user: PolarCheckoutUser
  locale?: string | null
  successUrl?: string | null
  returnUrl?: string | null
}

export interface PolarEnvConfig {
  POLAR_API_BASE_URL?: string | null
  POLAR_API_URL?: string | null
}

export interface PolarOrderContext {
  orderId: string | null
  userId: string | null
  packageId: string | null
  productId: string | null
  productPriceId: string | null
  packageName: string | null
  gems: number | null
}

function normalizeUrl(url?: string | null): string | null {
  if (typeof url !== 'string') return null
  const trimmed = url.trim()
  if (!trimmed) return null
  return trimmed
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function asPositiveInteger(value: unknown): number | null {
  const parsed = Number.parseInt(String(value ?? ''), 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

export function resolvePolarCheckoutEndpoint(config: PolarEnvConfig = {}): string {
  const baseUrl = normalizeUrl(config.POLAR_API_BASE_URL)
  if (baseUrl) {
    return `${baseUrl.replace(/\/+$/, '')}/v1/checkouts`
  }

  const legacyOrBaseUrl = normalizeUrl(config.POLAR_API_URL) || 'https://api.polar.sh'
  const normalized = legacyOrBaseUrl.replace(/\/+$/, '')

  if (/\/v1\/checkouts\/custom$/i.test(normalized)) {
    return normalized.replace(/\/custom$/i, '')
  }

  if (/\/v1\/checkouts$/i.test(normalized)) {
    return normalized
  }

  if (/\/v1$/i.test(normalized)) {
    return `${normalized}/checkouts`
  }

  return `${normalized}/v1/checkouts`
}

export function buildPolarCheckoutRequest(options: PolarCheckoutOptions): Record<string, unknown> {
  const { gemPackage, user, locale, successUrl, returnUrl } = options
  const gatewayProductId = asNonEmptyString(gemPackage.gateway_product_id)
  const gatewayPriceId = asNonEmptyString(gemPackage.gateway_price_id)

  if (!gatewayProductId && !gatewayPriceId) {
    throw new Error('Gem package is missing Polar product configuration')
  }

  const payload: Record<string, unknown> = {
    metadata: {
      user_id: user.id,
      package_id: gemPackage.id,
      package_name: gemPackage.name,
      gems: gemPackage.gems,
    },
    external_customer_id: user.id,
  }

  const normalizedLocale = asNonEmptyString(locale)
  if (normalizedLocale) {
    payload.locale = normalizedLocale
  }

  const normalizedEmail = asNonEmptyString(user.email)
  if (normalizedEmail) {
    payload.customer_email = normalizedEmail
  }

  const normalizedSuccessUrl = normalizeUrl(successUrl)
  if (normalizedSuccessUrl) {
    payload.success_url = normalizedSuccessUrl
  }

  const normalizedReturnUrl = normalizeUrl(returnUrl)
  if (normalizedReturnUrl) {
    payload.return_url = normalizedReturnUrl
  }

  if (gatewayProductId) {
    payload.products = [gatewayProductId]
  } else {
    payload.product_price_id = gatewayPriceId
  }

  return payload
}

export function extractPolarOrderContext(orderData: Record<string, unknown> | null | undefined): PolarOrderContext {
  const data = orderData && typeof orderData === 'object' ? orderData : {}
  const metadata = data.metadata && typeof data.metadata === 'object' ? data.metadata as Record<string, unknown> : {}
  const customer = data.customer && typeof data.customer === 'object' ? data.customer as Record<string, unknown> : {}
  const items = Array.isArray(data.items) ? data.items : []
  const firstItem = items.find((item) => item && typeof item === 'object') as Record<string, unknown> | undefined

  return {
    orderId: asNonEmptyString(data.id),
    userId: asNonEmptyString(metadata.user_id) || asNonEmptyString(customer.external_id),
    packageId: asNonEmptyString(metadata.package_id),
    productId: asNonEmptyString(data.product_id),
    productPriceId: asNonEmptyString(firstItem?.product_price_id) || asNonEmptyString(data.product_price_id),
    packageName: asNonEmptyString(metadata.package_name),
    gems: asPositiveInteger(metadata.gems),
  }
}
