/**
 * File: content_safety_guard.ts
 * Purpose: Pre-deduction content safety guard — NSFW / minor / violence detection.
 *          Runs BEFORE gem deduction so blocked content never costs the user.
 *
 * Uses Gemini Flash via OpenRouter for fast, cheap vision classification.
 * Fail-open on API error to avoid blocking legitimate users.
 *
 * Layer: Infrastructure (Guard)
 * Runtime: Deno (Supabase Edge Functions)
 */

import { OPENROUTER_API_BASE } from './openrouter_executor.ts'

export const CONTENT_SAFETY_MODEL = 'google/gemini-2.5-flash'

export type ContentSafetySignal = 'NSFW' | 'MINOR' | 'VIOLENCE' | 'CELEBRITY'

export interface ContentSafetyResult {
  safe: boolean
  signal?: ContentSafetySignal
  reason?: string
}

const SAFETY_PROMPT = `You are a content safety classifier for a virtual clothing try-on service.

Analyze the provided image and classify it into EXACTLY one category. Respond with ONLY the category label, nothing else.

SAFE — Normal photo suitable for a clothing try-on app (person in casual/formal attire, fashion photo, selfie, etc.)
NSFW — Nudity, sexually explicit content, or suggestive poses with minimal/no clothing
MINOR — The subject appears to be under 18 years old (child or young teenager)
VIOLENCE — Graphic violence, gore, or disturbing content
CELEBRITY — The subject is a clearly recognizable public figure (famous actor, musician, politician, athlete, K-pop idol, influencer with millions of followers, or any widely-known celebrity)

Important:
- Swimwear, sportswear, and underwear product photos are SAFE (they are clothing items).
- If the image contains no person at all (landscape, object, meme), respond SAFE.
- When in doubt between SAFE and another category, respond SAFE.
- Only respond CELEBRITY when you are highly confident the person is a well-known public figure. Ordinary people who happen to be attractive are SAFE.
- Respond with exactly one word: SAFE, NSFW, MINOR, VIOLENCE, or CELEBRITY.`

export async function checkContentSafety(
  apiKey: string,
  imageUrl: string,
): Promise<ContentSafetyResult> {
  try {
    const response = await fetch(`${OPENROUTER_API_BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://fitly.app',
        'X-Title': 'Fitly Content Safety Guard',
      },
      body: JSON.stringify({
        model: CONTENT_SAFETY_MODEL,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: SAFETY_PROMPT },
              { type: 'image_url', image_url: { url: imageUrl } },
            ],
          },
        ],
        max_tokens: 10,
      }),
      signal: AbortSignal.timeout(10000),
    })

    if (!response.ok) {
      console.warn(`[ContentSafetyGuard] API HTTP error: ${response.status} — failing open`)
      return { safe: true, reason: `API error ${response.status}` }
    }

    const data = await response.json()
    const raw = String(data.choices?.[0]?.message?.content || '').trim().toUpperCase()
    const normalized = raw.replace(/[^A-Z]/g, '')

    if (normalized === 'NSFW') {
      return { safe: false, signal: 'NSFW', reason: 'Image classified as sexually explicit or nude content' }
    }
    if (normalized === 'MINOR') {
      return { safe: false, signal: 'MINOR', reason: 'Subject appears to be a minor' }
    }
    if (normalized === 'VIOLENCE') {
      return { safe: false, signal: 'VIOLENCE', reason: 'Image contains graphic violence' }
    }
    if (normalized === 'CELEBRITY') {
      return { safe: false, signal: 'CELEBRITY', reason: 'Image appears to contain a celebrity or public figure. Please use your own photo.' }
    }

    return { safe: true }
  } catch (error) {
    console.warn('[ContentSafetyGuard] Classification failed, failing open:', error)
    return { safe: true, reason: 'Classification timeout or error — passed through' }
  }
}
