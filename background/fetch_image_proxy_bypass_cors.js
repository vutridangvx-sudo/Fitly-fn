/**
 * File: fetch_image_proxy_bypass_cors.js
 * Purpose: Tương tác với ảnh qua Proxy service_worker (chạy dưới dạng extension background) để không bị chặn bởi CORS web source.
 * Layer: Application
 * * Data Contract:
 * - Input: Dữ liệu tải ảnh { imageUrl }
 * - Output: Dữ liệu ảnh trả về base64 ({ dataUrl } hoặc throw Error)
 */

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_REDIRECTS = 5;

function isPrivateIpv4(hostname) {
    const parts = hostname.split('.');
    if (parts.length !== 4 || parts.some(part => !/^\d+$/.test(part))) return false;

    const octets = parts.map(Number);
    if (octets.some(value => value < 0 || value > 255)) return true;

    const [a, b] = octets;
    return a === 0
        || a === 10
        || a === 127
        || (a === 169 && b === 254)
        || (a === 172 && b >= 16 && b <= 31)
        || (a === 192 && b === 168)
        || (a === 100 && b >= 64 && b <= 127)
        || (a === 198 && (b === 18 || b === 19))
        || a >= 224;
}

function isPrivateIpv6(hostname) {
    const normalized = hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (!normalized.includes(':')) return false;

    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // fc00::/7

    const firstGroup = normalized.split(':')[0];
    const firstValue = Number.parseInt(firstGroup || '0', 16);
    if (Number.isFinite(firstValue) && firstValue >= 0xfe80 && firstValue <= 0xfebf) return true; // fe80::/10

    const mappedIpv4 = normalized.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
    return mappedIpv4 ? isPrivateIpv4(mappedIpv4) : false;
}

function validatePublicHttpUrl(value, label = 'URL') {
    if (typeof value !== 'string' || !value.trim()) {
        return { ok: false, error: `${label} is required` };
    }

    let parsed;
    try {
        parsed = new URL(value.trim());
    } catch (_) {
        return { ok: false, error: `Invalid ${label}` };
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { ok: false, error: `${label} must use http or https` };
    }
    if (parsed.username || parsed.password) {
        return { ok: false, error: `${label} must not contain credentials` };
    }

    const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (!hostname
        || hostname === 'localhost'
        || hostname.endsWith('.localhost')
        || hostname.endsWith('.local')
        || isPrivateIpv4(hostname)
        || isPrivateIpv6(hostname)) {
        return { ok: false, error: `${label} points to a private or local network` };
    }

    return { ok: true, url: parsed };
}

async function fetchWithValidatedRedirects(initialUrl, options) {
    let currentUrl = new URL(initialUrl);

    for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount++) {
        const response = await fetch(currentUrl.href, { ...options, redirect: 'manual' });

        if (![301, 302, 303, 307, 308].includes(response.status)) {
            return response;
        }

        if (redirectCount === MAX_REDIRECTS) {
            throw new Error('Too many redirects');
        }

        const location = response.headers.get('location');
        if (!location) throw new Error('Redirect response missing Location header');

        const redirectTarget = new URL(location, currentUrl);
        const redirectValidation = validatePublicHttpUrl(redirectTarget.href, 'redirect URL');
        if (!redirectValidation.ok) {
            throw new Error(redirectValidation.error);
        }
        currentUrl = redirectValidation.url;
    }

    throw new Error('Too many redirects');
}

export async function handleFetchImage(data) {
    const imageValidation = validatePublicHttpUrl(data?.imageUrl, 'imageUrl');
    if (!imageValidation.ok) {
        return { success: false, error: imageValidation.error };
    }

    const url = imageValidation.url.href;
    const sourceValidation = data?.sourceUrl
        ? validatePublicHttpUrl(data.sourceUrl, 'sourceUrl')
        : null;
    const sourceUrl = sourceValidation?.ok ? sourceValidation.url.href : null;
    const sameOriginSource = sourceValidation?.ok && sourceValidation.url.origin === imageValidation.url.origin;

    console.log('[Fitly][DEBUG-FETCH-PROXY] ====== FETCH_IMAGE ======');
    console.log('[Fitly][DEBUG-FETCH-PROXY] url:', url.substring(0, 120));
    console.log('[Fitly][DEBUG-FETCH-PROXY] sourceUrl:', sourceUrl?.substring(0, 80) || 'NULL');
    try {
        const guessMimeFromUrl = (candidateUrl) => {
            const lowerUrl = candidateUrl.toLowerCase();
            if (lowerUrl.includes('.png')) return 'image/png';
            if (lowerUrl.includes('.webp')) return 'image/webp';
            if (lowerUrl.includes('.gif')) return 'image/gif';
            if (lowerUrl.includes('.svg')) return 'image/svg+xml';
            if (lowerUrl.includes('.avif')) return 'image/avif';
            return 'image/jpeg';
        };

        // [Domain:FetchProxy] STEP 1 — Browser-like headers to avoid CDN 403 blocks.
        const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

        const buildOptions = (strategy = 'basic') => {
            const headers = {
                'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
                'User-Agent': BROWSER_UA,
            };
            if (strategy === 'browser' || strategy === 'full' || strategy === 'stealth') {
                headers['Sec-Fetch-Dest'] = 'image';
                headers['Sec-Fetch-Mode'] = 'no-cors';
                headers['Sec-Fetch-Site'] = 'cross-site';
                headers['Accept-Language'] = 'en-US,en;q=0.9,vi;q=0.8';
            }
            if (strategy === 'stealth') {
                headers['Sec-Fetch-Site'] = 'same-origin';
                headers['Cache-Control'] = 'no-cache';
                headers['Pragma'] = 'no-cache';
            }

            const opts = { headers, credentials: 'omit' };
            if (strategy === 'no-referrer') {
                opts.referrer = '';
                opts.referrerPolicy = 'no-referrer';
            } else if (sourceUrl) {
                opts.referrer = sourceUrl;
                opts.referrerPolicy = 'no-referrer-when-downgrade';
            }

            // Never attach cookies to an arbitrary cross-origin URL. Only the exact
            // source origin may use credentials for sites that protect same-origin images.
            if (strategy === 'full' && sameOriginSource) {
                opts.credentials = 'include';
            }
            return opts;
        };

        const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

        // [Domain:FetchProxy] STEP 2 — retry with escalating strategies.
        const strategies = [
            { name: 'basic', key: 'basic' },
            { name: 'browser headers', key: 'browser' },
            ...(sameOriginSource ? [{ name: 'same-origin credentials', key: 'full' }] : []),
            { name: 'no-referrer', key: 'no-referrer' },
            { name: 'stealth (same-origin)', key: 'stealth' },
        ];

        let response;
        for (let i = 0; i < strategies.length; i++) {
            const { name, key } = strategies[i];
            if (i > 0) await delay(200);
            response = await fetchWithValidatedRedirects(url, buildOptions(key));
            console.log(`[Fitly][DEBUG-FETCH-PROXY] Attempt ${i + 1} (${name}) status:`, response.status, response.statusText);
            if (response.ok) break;
        }

        if (!response?.ok) {
            const truncatedUrl = url.length > 100 ? url.substring(0, 100) + '…' : url;
            console.error(`[Fitly][DEBUG-FETCH-PROXY] ❌ FAILED: HTTP ${response?.status || 'unknown'} after ${strategies.length} attempts | URL: ${truncatedUrl}`);
            return { success: false, error: `HTTP ${response?.status || 'unknown'}` };
        }

        const contentLength = Number(response.headers.get('content-length') || 0);
        if (contentLength > MAX_IMAGE_BYTES) {
            return { success: false, error: 'Image too large (max 10MB)' };
        }

        const blob = await response.blob();
        if (blob.size > MAX_IMAGE_BYTES) {
            return { success: false, error: 'Image too large (max 10MB)' };
        }

        const responseContentType = (response.headers.get('content-type') || '').toLowerCase();
        const blobContentType = (blob.type || '').toLowerCase();
        const imageMime = responseContentType.startsWith('image/')
            ? responseContentType.split(';')[0]
            : (blobContentType.startsWith('image/') ? blobContentType : '');
        const likelyBinaryImage = !imageMime
            && /\.(avif|bmp|gif|heic|heif|ico|jpe?g|jfif|png|svg|webp)(?:$|[?#])/i.test(url)
            && (!responseContentType || responseContentType.includes('octet-stream'));

        console.log('[Fitly][DEBUG-FETCH-PROXY] Blob type:', blob.type, '| size:', blob.size, 'bytes');
        console.log('[Fitly][DEBUG-FETCH-PROXY] Content-Type:', responseContentType || 'UNKNOWN');

        if (!imageMime && !likelyBinaryImage) {
            console.error('[Fitly][DEBUG-FETCH-PROXY] ❌ FAILED: Response is not an image');
            return { success: false, error: `Response is not an image (${responseContentType || blobContentType || 'unknown'})` };
        }

        const arrayBuffer = await blob.arrayBuffer();
        const uint8Array = new Uint8Array(arrayBuffer);
        let binary = '';
        for (let i = 0; i < uint8Array.length; i++) {
            binary += String.fromCharCode(uint8Array[i]);
        }
        const base64 = btoa(binary);
        const mimeType = imageMime || guessMimeFromUrl(url);
        const dataUrl = `data:${mimeType};base64,${base64}`;
        console.log('[Fitly][DEBUG-FETCH-PROXY] ✅ SUCCESS: dataUrl length:', dataUrl.length);
        return { success: true, dataUrl };
    } catch (error) {
        console.error('[Fitly][DEBUG-FETCH-PROXY] ❌ EXCEPTION:', error.message);
        return { success: false, error: error.message };
    }
}