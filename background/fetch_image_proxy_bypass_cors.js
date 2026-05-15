/**
 * File: fetch_image_proxy_bypass_cors.js
 * Purpose: Tương tác với ảnh qua Proxy service_worker (chạy dưới dạng extension background) để không bị chặn bởi CORS web source.
 * Layer: Application
 * * Data Contract:
 * - Input: Dữ liệu tải ảnh { imageUrl }
 * - Output: Dữ liệu ảnh trả về base64 ({ dataUrl } hoặc throw Error)
 */

export async function handleFetchImage(data) {
    if (!data?.imageUrl) {
        return { success: false, error: 'imageUrl is required' };
    }
    const url = data.imageUrl;
    if (!url.startsWith('http')) {
        return { success: false, error: 'Only http(s) URLs supported' };
    }
    const sourceUrl = data.sourceUrl && data.sourceUrl.startsWith('http') ? data.sourceUrl : null;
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
        // Many e-commerce CDNs (Shopee, Lazada, Zara, H&M) reject requests
        // without a valid User-Agent or Sec-Fetch-* headers.
        const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

        const buildOptions = (strategy = 'basic') => {
            const headers = {
                'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
                'User-Agent': BROWSER_UA,
            };
            if (strategy === 'browser' || strategy === 'full') {
                headers['Sec-Fetch-Dest'] = 'image';
                headers['Sec-Fetch-Mode'] = 'no-cors';
                headers['Sec-Fetch-Site'] = 'cross-site';
                headers['Accept-Language'] = 'en-US,en;q=0.9,vi;q=0.8';
            }
            const opts = { headers };
            if (sourceUrl) {
                opts.referrer = sourceUrl;
                opts.referrerPolicy = 'no-referrer-when-downgrade';
            }
            if (strategy === 'full') {
                opts.credentials = 'include';
            }
            return opts;
        };

        // [Domain:FetchProxy] STEP 2 — 3-attempt retry: basic → browser headers → full with cookies
        let response = await fetch(url, buildOptions('basic'));
        console.log('[Fitly][DEBUG-FETCH-PROXY] Attempt 1 (basic) status:', response.status, response.statusText);

        if (!response.ok) {
            response = await fetch(url, buildOptions('browser'));
            console.log('[Fitly][DEBUG-FETCH-PROXY] Attempt 2 (browser headers) status:', response.status, response.statusText);
        }
        if (!response.ok && sourceUrl) {
            response = await fetch(url, buildOptions('full'));
            console.log('[Fitly][DEBUG-FETCH-PROXY] Attempt 3 (full + credentials) status:', response.status, response.statusText);
        }
        if (!response.ok) {
            console.error('[Fitly][DEBUG-FETCH-PROXY] ❌ FAILED: HTTP', response.status);
            return { success: false, error: `HTTP ${response.status}` };
        }
        const blob = await response.blob();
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
