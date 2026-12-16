/** File: generate_seedream_primary.ts | Purpose: Submit and track CheaperGen image edits | Layer: Infrastructure | Domain: Try-on | Deps: Fetch, image dimensions */
import type { OpenRouterContentPart } from './openrouter_executor.ts'
import { pickClosestAspectRatio, readImageDimensions } from './read_image_dimensions.ts'

const API = 'https://cheapergen.com/api/v1'
const EDIT = '/run/bytedance/seedream-5.0-flash/edit'

interface Generation {
  id: string
  status: string
  output?: { images?: { url?: string }[] }
  error?: { reason?: string; refunded?: boolean; retryable?: boolean }
}

// null authorizes a single OpenRouter fallback. An exception stops generation.
export async function generateSeedreamPrimary(
  key: string,
  parts: OpenRouterContentPart[],
  isActive: () => Promise<boolean>,
  originalImage = '',
): Promise<string | null> {
  const urls = parts.filter(p => p.type === 'image_url').map(p => p.image_url?.url)
  const prompt = parts.filter(p => p.type === 'text').map(p => p.text?.trim()).filter(Boolean).join('\n\n')
  if (!prompt || !urls.length || urls.length > 10 || urls.some(url => !url?.startsWith('https://'))) {
    return null
  }
  const ratio = pickClosestAspectRatio(readImageDimensions(originalImage))
  const aspect = ratio === '4:5' ? '3:4' : ratio === '5:4' ? '4:3' : ratio || '3:4'
  const headers = { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }
  if (!await isActive()) throw new Error('TRYON_INACTIVE')

  // A lost POST response does not mean the job was rejected. Never replay it.
  const submitted = await fetch(API + EDIT, {
    method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(15000),
    body: JSON.stringify({ prompt, image_urls: urls, size: '2K', aspect_ratio: aspect }),
  })
  if (!submitted.ok) {
    if ([401, 402, 404, 429, 502, 503].includes(submitted.status)) {
      console.warn('[CheaperGen] Submission rejected:', submitted.status)
      return null
    }
    throw new Error('CHEAPERGEN_SUBMISSION_FAILED')
  }
  let job: Generation = await submitted.json()
  const id = job.id
  if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('CHEAPERGEN_INVALID_ID')
  const endpoint = API + '/generations/' + id
  const deadline = Date.now() + 90000
  let failures = 0
  while (job.status === 'queued' || job.status === 'running') {
    if (Date.now() >= deadline) throw new Error('CHEAPERGEN_PENDING')
    await new Promise(resolve => setTimeout(resolve, 3000))
    if (!await isActive()) {
      if (job.status === 'queued') {
        await fetch(endpoint + '/cancel', {
          method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(4000),
        }).catch(() => undefined)
      }
      throw new Error('TRYON_INACTIVE')
    }
    const poll = await fetch(endpoint, {
      headers, redirect: 'error', signal: AbortSignal.timeout(8000),
    }).catch(() => null)
    if (!poll || !poll.ok) {
      if (++failures <= 2 && (!poll || poll.status === 429 || poll.status >= 500)) continue
      throw new Error('CHEAPERGEN_POLL_FAILED')
    }
    failures = 0
    job = await poll.json()
    if (job.id !== id) throw new Error('CHEAPERGEN_INVALID_RESPONSE')
  }
  if (job.status === 'failed' && job.error?.refunded === true &&
      job.error.reason !== 'content_blocked' &&
      (job.error.retryable === true || job.error.reason === 'input_unreachable')) return null

  const url = job.output?.images?.[0]?.url
  if (job.status !== 'succeeded' || !url || !url.startsWith('https://')) {
    throw new Error('CHEAPERGEN_NO_RESULT')
  }
  return url
}
