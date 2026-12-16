/** File: read_color_local.js | Purpose: Sample local garment thumbnails without remote requests | Layer: Data | Domain: Offline styling | Deps: imageCache, bundled WASM */
let sampler;
async function loadSampler() {
    const response = await fetch(new URL('./sample_garment_color.wasm', import.meta.url));
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
    return instance.exports;
}

export async function readLocalColor(source) {
    if (typeof source === 'string') {
        if (!/^(data:image\/(png|jpeg|webp);base64,|blob:)/i.test(source)) return null;
        source = await (await fetch(source)).blob();
    }
    if (!source || source.size > 12 * 1024 * 1024 || !/^image\/(png|jpeg|webp)$/.test(source.type)) return null;
    const bitmap = await createImageBitmap(source, { resizeWidth: 32, resizeHeight: 32, resizeQuality: 'low' });
    const context = new OffscreenCanvas(32, 32).getContext('2d', { willReadFrequently: true });
    try {
        context.drawImage(bitmap, 0, 0);
    } finally {
        bitmap.close();
    }
    const pixels = context.getImageData(0, 0, 32, 32).data;
    sampler ??= loadSampler().catch(() => null);
    const wasm = await sampler;
    let rgb = -1;
    if (wasm) {
        new Uint8Array(wasm.memory.buffer, wasm.buffer(), pixels.length).set(pixels);
        rgb = wasm.dominant();
    } else {
        // Restricted browsers can still sample the center pixel and edit manually.
        const i = (16 * 32 + 16) * 4;
        if (pixels[i + 3] >= 128) rgb = pixels[i] * 65536 + pixels[i + 1] * 256 + pixels[i + 2];
    }
    return rgb < 0 ? null : '#' + rgb.toString(16).padStart(6, '0');
}

export async function readItemColor(item) {
    const key = item.cachedKey || item.id;
    const src = item.imageUrl || item.image || '';
    if (/^(blob:|data:)/i.test(src)) return readLocalColor(src);
    if (key) return readLocalColor(await window.imageCache?.getCachedImage(key));
    return null;
}
