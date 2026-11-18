/** File: image_model_routing.test.js | Purpose: Seedream / Gemini Flash-Lite routing, Images API request building, image dimension parsing | Layer: Testing | Domain: AI Processing → model routing | Deps: vitest, supabase/functions/lib/{model_router,call_openrouter_images_api,read_image_dimensions}.ts */

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
    DEFAULT_SEEDREAM_MODEL,
    MODEL_FLASH,
    MODEL_FLASH_LITE,
    MODEL_FLASH_PRV,
    MODEL_PRICE_USD,
    MODEL_PRO,
    capFallbacksToPrimaryPrice,
    resolveModelProfile,
    routeModel,
    selectAuxiliaryImageModel,
    selectRefinementCandidates,
} from '../supabase/functions/lib/model_router.ts';
import {
    buildImagesApiRequest,
    callOpenRouterImagesApi,
    isImagesApiModel,
} from '../supabase/functions/lib/call_openrouter_images_api.ts';
import { pickClosestAspectRatio, readImageDimensions } from '../supabase/functions/lib/read_image_dimensions.ts';
import { callOpenRouterWithRetry } from '../supabase/functions/lib/openrouter_executor.ts';

// ── Minimal image headers ────────────────────────────────────────────────────
function pngDataUrl(width, height) {
    const b = Buffer.alloc(33);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
    b.writeUInt32BE(13, 8);
    b.write('IHDR', 12, 'ascii');
    b.writeUInt32BE(width, 16);
    b.writeUInt32BE(height, 20);
    return `data:image/png;base64,${b.toString('base64')}`;
}

function jpegDataUrl(width, height) {
    const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, ...Buffer.alloc(14)]);
    const sof0 = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03]);
    return `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof0, Buffer.alloc(16)]).toString('base64')}`;
}

function webpVp8xDataUrl(width, height) {
    const b = Buffer.alloc(30);
    b.write('RIFF', 0, 'ascii');
    b.write('WEBP', 8, 'ascii');
    b.write('VP8X', 12, 'ascii');
    b.writeUIntLE(width - 1, 24, 3);
    b.writeUIntLE(height - 1, 27, 3);
    return `data:image/webp;base64,${b.toString('base64')}`;
}

describe('model_router profiles + cost guard', () => {
    const tryOn = { editMode: false, quality: 'standard', itemCount: 2, tryOnMode: 'style_items' };

    it('defaults to Seedream 5.0 Flash with NO fallback (nothing cheaper exists)', () => {
        const route = routeModel(tryOn);
        expect(DEFAULT_SEEDREAM_MODEL).toBe('bytedance-seed/seedream-5-0-flash');
        expect(route.profile).toBe('seedream');
        expect(route.candidates).toEqual([DEFAULT_SEEDREAM_MODEL]);
    });

    it('never falls back from Seedream to a pricier model, for try-on or edits', () => {
        const edits = ['color', 'general'].map(editScope =>
            routeModel({ editMode: true, editScope, quality: 'standard', itemCount: 0 }));
        for (const route of [routeModel(tryOn), ...edits]) {
            const primaryPrice = MODEL_PRICE_USD[route.preferred];
            for (const model of route.candidates) {
                expect(MODEL_PRICE_USD[model]).toBeLessThanOrEqual(primaryPrice);
            }
        }
    });

    it('allows only cheaper/equal fallbacks for a pricier Seedream override, none for unknown models', () => {
        const lite = routeModel({ ...tryOn, seedreamModel: 'bytedance-seed/seedream-5-0-lite' });
        expect(lite.candidates).toEqual(['bytedance-seed/seedream-5-0-lite']);
        const unknown = routeModel({ ...tryOn, seedreamModel: 'bytedance-seed/seedream-9' });
        expect(unknown.candidates).toEqual(['bytedance-seed/seedream-9']);
    });

    it('routes gemini_lite profile to Gemini 3.1 Flash-Lite Image only', () => {
        expect(routeModel({ ...tryOn, modelProfile: 'gemini_lite' }).candidates).toEqual([MODEL_FLASH_LITE]);
    });

    it('legacy gemini profile drops the Pro fallback but keeps cheaper Flash', () => {
        expect(routeModel({ ...tryOn, modelProfile: 'gemini' }).candidates).toEqual([MODEL_FLASH_PRV, MODEL_FLASH]);
        expect(routeModel({ editMode: true, editScope: 'color', quality: 'standard', itemCount: 0, modelProfile: 'gemini' }).candidates).toEqual([MODEL_FLASH]);
    });

    it('HD (user-paid) still uses Gemini Pro first with cheaper fallbacks only', () => {
        for (const modelProfile of ['seedream', 'gemini_lite', 'gemini']) {
            expect(routeModel({ ...tryOn, quality: 'hd', modelProfile }).candidates).toEqual([MODEL_PRO, MODEL_FLASH_PRV, MODEL_FLASH]);
        }
    });

    it('capFallbacksToPrimaryPrice filters by price', () => {
        expect(capFallbacksToPrimaryPrice([MODEL_FLASH, MODEL_FLASH_PRV, MODEL_FLASH_LITE])).toEqual([MODEL_FLASH, MODEL_FLASH_LITE]);
    });

    it('refinement never climbs to Pro, auxiliary steps use the profile\'s cheapest model', () => {
        const route = routeModel(tryOn);
        expect(selectRefinementCandidates(route, 'standard')).toEqual([DEFAULT_SEEDREAM_MODEL]);
        const hdRoute = routeModel({ ...tryOn, quality: 'hd' });
        expect(selectRefinementCandidates(hdRoute, 'hd')).toEqual([MODEL_FLASH_PRV, MODEL_FLASH]);
        expect(selectAuxiliaryImageModel('seedream')).toBe(DEFAULT_SEEDREAM_MODEL);
        expect(selectAuxiliaryImageModel('gemini_lite')).toBe(MODEL_FLASH_LITE);
        expect(selectAuxiliaryImageModel('gemini')).toBe(MODEL_FLASH);
    });

    it('resolves profile from the first valid source and ignores junk', () => {
        expect(resolveModelProfile(undefined, 'GEMINI_LITE', 'gemini')).toBe('gemini_lite');
        expect(resolveModelProfile('premium-pro', null, 'gemini')).toBe('gemini');
        expect(resolveModelProfile()).toBe('seedream');
    });
});

describe('read_image_dimensions', () => {
    it('parses PNG, JPEG and WebP headers', () => {
        expect(readImageDimensions(pngDataUrl(768, 1024))).toEqual({ width: 768, height: 1024 });
        expect(readImageDimensions(jpegDataUrl(1080, 1920))).toEqual({ width: 1080, height: 1920 });
        expect(readImageDimensions(webpVp8xDataUrl(1200, 1500))).toEqual({ width: 1200, height: 1500 });
        expect(readImageDimensions('data:image/png;base64,AAAA')).toBeNull();
    });

    it('picks the closest supported aspect ratio', () => {
        expect(pickClosestAspectRatio({ width: 768, height: 1024 })).toBe('3:4');
        expect(pickClosestAspectRatio({ width: 1080, height: 1920 })).toBe('9:16');
        expect(pickClosestAspectRatio({ width: 1000, height: 1010 })).toBe('1:1');
        expect(pickClosestAspectRatio(null)).toBeNull();
    });
});

describe('call_openrouter_images_api', () => {
    afterEach(() => vi.restoreAllMocks());

    const parts = [
        { type: 'text', text: 'Image 1 is the person.' },
        { type: 'image_url', image_url: { url: pngDataUrl(768, 1024) } },
        { type: 'text', text: 'Image 2 is the garment.' },
        { type: 'image_url', image_url: { url: 'https://cdn.example/shirt.jpg' } },
    ];

    it('only routes Seedream models to the Images API', () => {
        expect(isImagesApiModel('bytedance-seed/seedream-5-0-lite')).toBe(true);
        expect(isImagesApiModel(MODEL_FLASH_LITE)).toBe(false);
    });

    it('builds input_references in image order with the model photo aspect ratio', () => {
        const body = buildImagesApiRequest(parts, 'bytedance-seed/seedream-5-0-lite');
        expect(body.prompt).toBe('Image 1 is the person.\n\nImage 2 is the garment.');
        expect(body.input_references).toEqual([
            { type: 'image_url', image_url: { url: parts[1].image_url.url } },
            { type: 'image_url', image_url: { url: 'https://cdn.example/shirt.jpg' } },
        ]);
        expect(body.aspect_ratio).toBe('3:4');
    });

    it('returns a data URL from b64_json', async () => {
        global.fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ data: [{ b64_json: 'QUJD', media_type: 'image/jpeg' }], usage: { cost: 0.03 } }),
        });
        const url = await callOpenRouterImagesApi('sk-or-test', parts, 'bytedance-seed/seedream-5-0-lite');
        expect(url).toBe('data:image/jpeg;base64,QUJD');
        const [endpoint, init] = global.fetch.mock.calls[0];
        expect(endpoint).toBe('https://openrouter.ai/api/v1/images');
        expect(JSON.parse(init.body).model).toBe('bytedance-seed/seedream-5-0-lite');
    });

    it('throws with the HTTP status so retry/fallback logic can classify it', async () => {
        global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 404, text: async () => 'model not found' });
        await expect(callOpenRouterImagesApi('k', parts, 'bytedance-seed/x')).rejects.toThrow('error 404');
    });
});

describe('openrouter_executor with cost guard', () => {
    afterEach(() => vi.restoreAllMocks());

    const parts = () => [{ type: 'text', text: 'try on' }, { type: 'image_url', image_url: { url: pngDataUrl(600, 800) } }];

    it('does NOT call any pricier Gemini model when Seedream fails — the error surfaces (gems get refunded)', async () => {
        global.fetch = vi.fn(async () => ({ ok: false, status: 400, text: async () => 'unsupported input' }));
        const route = routeModel({ editMode: false, quality: 'standard', itemCount: 1 });

        await expect(callOpenRouterWithRetry('sk-or-test', parts(), 0, route.candidates)).rejects.toThrow('error 400');
        expect(global.fetch.mock.calls.map(([u]) => u)).toEqual(['https://openrouter.ai/api/v1/images']);
    });

    it('legacy gemini profile falls back only to the cheaper Flash stable model', async () => {
        const flashImage = 'data:image/png;base64,RkxBU0g=';
        global.fetch = vi.fn(async (_url, init) => {
            const { model } = JSON.parse(init.body);
            if (model === MODEL_FLASH_PRV) return { ok: false, status: 400, text: async () => 'bad' };
            return { ok: true, json: async () => ({ choices: [{ message: { role: 'assistant', content: null, images: [{ type: 'image_url', image_url: { url: flashImage } }] }, finish_reason: 'stop' }] }) };
        });
        const route = routeModel({ editMode: false, quality: 'standard', itemCount: 1, modelProfile: 'gemini' });

        const result = await callOpenRouterWithRetry('sk-or-test', parts(), 0, route.candidates);
        expect(result).toEqual({ imageUrl: flashImage, model: MODEL_FLASH });
        const modelsCalled = global.fetch.mock.calls.map(([, init]) => JSON.parse(init.body).model);
        expect(modelsCalled).toEqual([MODEL_FLASH_PRV, MODEL_FLASH]);
        expect(modelsCalled).not.toContain(MODEL_PRO);
    });
});
