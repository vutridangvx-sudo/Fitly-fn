/**
 * File: crypto_vault.ts
 * Purpose: AES-256-GCM encryption/decryption for API keys stored in DB
 * Layer: Infrastructure (Security)
 * Domain: Security → [all edge functions needing 3rd-party API keys]
 *
 * Data Contract:
 * - Encrypt Input:  plaintext string (API key)
 * - Encrypt Output: { ciphertext: base64, iv: base64, tag: base64 }
 * - Decrypt Input:  { ciphertext: base64, iv: base64, tag: base64 }
 * - Decrypt Output: plaintext string
 *
 * Flow:
 * 1. Master key loaded from env: ENCRYPTION_MASTER_KEY (64-char hex = 32 bytes)
 * 2. Encrypt: generate random 12-byte IV → AES-256-GCM encrypt → return base64 parts
 * 3. Decrypt: decode base64 parts → AES-256-GCM decrypt → return plaintext
 *
 * Security:
 * - Master key MUST be in Supabase Secrets (env var), NEVER in code or DB
 * - IV is random per encryption, NEVER reused
 * - GCM auth tag ensures tamper detection
 * - Uses Web Crypto API (native Deno, zero dependencies)
 *
 * Edge Cases:
 * - Missing master key → clear error message
 * - Tampered ciphertext → GCM verification fails → throw
 * - Invalid base64 → throw with context
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// ─── Types ───────────────────────────────────────────────────────────

export interface EncryptedPayload {
    ciphertext: string  // Base64-encoded encrypted data
    iv: string          // Base64-encoded 12-byte initialization vector
    tag: string         // Base64-encoded 16-byte authentication tag
}

// ─── Constants ───────────────────────────────────────────────────────

const ALGORITHM = 'AES-GCM'
const KEY_LENGTH = 256         // bits
const IV_LENGTH = 12           // bytes — GCM standard
const TAG_LENGTH = 128         // bits — GCM auth tag

// ─── Master Key Management ──────────────────────────────────────────

/**
 * Load master encryption key from environment.
 * Key must be 64-char hex string (32 bytes when decoded).
 *
 * @throws Error if ENCRYPTION_MASTER_KEY is missing or invalid length
 */
async function getMasterKey(): Promise<CryptoKey> {
    const hexKey = Deno.env.get('ENCRYPTION_MASTER_KEY')

    if (!hexKey) {
        throw new Error(
            '[CryptoVault] ENCRYPTION_MASTER_KEY not configured in Supabase Secrets. ' +
            'Generate with: openssl rand -hex 32'
        )
    }

    if (hexKey.length !== 64) {
        throw new Error(
            `[CryptoVault] ENCRYPTION_MASTER_KEY must be 64 hex chars (32 bytes). Got ${hexKey.length} chars.`
        )
    }

    // STEP 1: Convert hex string → Uint8Array (32 bytes)
    const keyBytes = hexToBytes(hexKey)

    // STEP 2: Import as CryptoKey for AES-GCM
    return crypto.subtle.importKey(
        'raw',
        keyBytes as BufferSource,
        { name: ALGORITHM, length: KEY_LENGTH },
        false,         // not extractable
        ['encrypt', 'decrypt']
    )
}

// ─── Encrypt / Decrypt ──────────────────────────────────────────────

/**
 * Encrypt a plaintext API key with AES-256-GCM.
 *
 * Each call generates a unique random IV, so encrypting the same
 * plaintext twice will produce different ciphertexts. This is correct
 * behavior — IV reuse with GCM is catastrophic.
 *
 * @param plaintext - The API key to encrypt
 * @returns EncryptedPayload with base64-encoded ciphertext, iv, tag
 */
export async function encrypt(plaintext: string): Promise<EncryptedPayload> {
    // STEP 1: Get master key
    const key = await getMasterKey()

    // STEP 2: Generate random IV (12 bytes, NEVER reuse with same key)
    const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH))

    // STEP 3: Encode plaintext to bytes
    const encoder = new TextEncoder()
    const data = encoder.encode(plaintext)

    // STEP 4: AES-256-GCM encrypt
    // Web Crypto appends the auth tag to the ciphertext
    const encrypted = await crypto.subtle.encrypt(
        { name: ALGORITHM, iv, tagLength: TAG_LENGTH },
        key,
        data
    )

    // STEP 5: Split ciphertext and auth tag
    // GCM appends 16-byte (128-bit) tag at the end
    const encryptedArray = new Uint8Array(encrypted)
    const tagLengthBytes = TAG_LENGTH / 8
    const ciphertextBytes = encryptedArray.slice(0, encryptedArray.length - tagLengthBytes)
    const tagBytes = encryptedArray.slice(encryptedArray.length - tagLengthBytes)

    // STEP 6: Return as base64
    return {
        ciphertext: bytesToBase64(ciphertextBytes),
        iv: bytesToBase64(iv),
        tag: bytesToBase64(tagBytes),
    }
}

/**
 * Decrypt an AES-256-GCM encrypted API key.
 *
 * @param ciphertextB64 - Base64-encoded ciphertext
 * @param ivB64 - Base64-encoded initialization vector
 * @param tagB64 - Base64-encoded authentication tag
 * @returns Decrypted plaintext string
 * @throws Error if tampered, wrong key, or invalid input
 */
export async function decrypt(
    ciphertextB64: string,
    ivB64: string,
    tagB64: string
): Promise<string> {
    // STEP 1: Get master key
    const key = await getMasterKey()

    // STEP 2: Decode base64 inputs
    const ciphertextBytes = base64ToBytes(ciphertextB64)
    const iv = base64ToBytes(ivB64)
    const tagBytes = base64ToBytes(tagB64)

    // STEP 3: Recombine ciphertext + tag (Web Crypto expects them concatenated)
    const combined = new Uint8Array(ciphertextBytes.length + tagBytes.length)
    combined.set(ciphertextBytes, 0)
    combined.set(tagBytes, ciphertextBytes.length)

    // STEP 4: AES-256-GCM decrypt (tag verification happens automatically)
    try {
        const decrypted = await crypto.subtle.decrypt(
            { name: ALGORITHM, iv: iv as BufferSource, tagLength: TAG_LENGTH },
            key,
            combined
        )

        // STEP 5: Decode bytes back to string
        const decoder = new TextDecoder()
        return decoder.decode(decrypted)
    } catch (_error) {
        throw new Error(
            '[CryptoVault] Decryption failed — GCM authentication tag mismatch. ' +
            'Possible causes: tampered ciphertext, wrong master key, or corrupted data.'
        )
    }
}

// ─── DB Helper ──────────────────────────────────────────────────────

/**
 * Read encrypted key from provider_config DB and decrypt it.
 * Uses service_role client to bypass RLS.
 *
 * @param providerId - e.g. 'replicate', 'polar', 'gemini'
 * @returns Decrypted API key string, or null if not found
 */
export async function getDecryptedKey(providerId: string): Promise<string | null> {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

    if (!supabaseUrl || !serviceRoleKey) {
        console.warn('[CryptoVault] Missing SUPABASE_URL or SERVICE_ROLE_KEY, cannot read encrypted keys from DB')
        return null
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey)

    const { data, error } = await supabase
        .from('provider_config')
        .select('encrypted_api_key, key_iv, key_tag')
        .eq('provider_id', providerId)
        .single()

    if (error || !data?.encrypted_api_key) {
        return null
    }

    return decrypt(data.encrypted_api_key, data.key_iv, data.key_tag)
}

/**
 * Encrypt an API key and store it in provider_config DB.
 * Uses service_role client to bypass RLS.
 *
 * @param providerId - e.g. 'replicate', 'polar'
 * @param apiKey - Plaintext API key to encrypt and store
 * @param updatedBy - UUID of admin user performing the update (optional)
 */
export async function storeEncryptedKey(
    providerId: string,
    apiKey: string,
    updatedBy?: string
): Promise<void> {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    const supabase = createClient(supabaseUrl, serviceRoleKey)

    // STEP 1: Encrypt the API key
    const { ciphertext, iv, tag } = await encrypt(apiKey)

    // STEP 2: Get current version for increment
    const { data: current } = await supabase
        .from('provider_config')
        .select('key_version')
        .eq('provider_id', providerId)
        .single()

    const nextVersion = (current?.key_version ?? 0) + 1

    // STEP 3: Update DB
    const updateData: Record<string, unknown> = {
        encrypted_api_key: ciphertext,
        key_iv: iv,
        key_tag: tag,
        key_version: nextVersion,
        key_updated_at: new Date().toISOString(),
    }

    if (updatedBy) {
        updateData.updated_by = updatedBy
    }

    const { error } = await supabase
        .from('provider_config')
        .update(updateData)
        .eq('provider_id', providerId)

    if (error) {
        throw new Error(`[CryptoVault] Failed to store encrypted key for ${providerId}: ${error.message}`)
    }
}

// ─── Utility Functions ──────────────────────────────────────────────

function hexToBytes(hex: string): Uint8Array {
    const bytes = new Uint8Array(hex.length / 2)
    for (let i = 0; i < hex.length; i += 2) {
        bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16)
    }
    return bytes
}

function bytesToBase64(bytes: Uint8Array): string {
    let binary = ''
    for (const byte of bytes) {
        binary += String.fromCharCode(byte)
    }
    return btoa(binary)
}

function base64ToBytes(base64: string): Uint8Array {
    const binary = atob(base64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i)
    }
    return bytes
}
