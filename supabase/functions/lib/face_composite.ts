/**
 * File: face_composite.ts
 * Purpose: Local face compositing — paste original face back onto AI result
 * Layer: Post-processing utility
 * Cost: $0 — pure CPU image manipulation, no API calls
 *
 * Strategy:
 * 1. Use face bounding box from PersonDescriber output
 * 2. Crop face region from original image
 * 3. Create feathered alpha mask for smooth blending
 * 4. Composite original face onto AI result at corresponding position
 *
 * Dependencies: Uses fetch for image download + Uint8Array manipulation
 * Note: For Deno Edge Functions, we use basic canvas-free approach
 *       with raw pixel manipulation or delegate to sharp if available.
 */

import type { FaceBBox, OcclusionInfo } from './prompt_engine/PersonDescriber.ts'

export interface FaceCompositeParams {
    /** Original person image URL (source of truth for face) */
    originalImageUrl: string
    /** AI-generated result image URL (has new clothing/hair but potentially distorted face) */
    resultImageUrl: string
    /** Face bounding box from PersonDescriber (normalized 0-1 coordinates) */
    faceBBox: FaceBBox
    /** Occlusion info to determine composite strategy */
    occlusion: OcclusionInfo
    /** Feather radius in pixels for smooth blending at edges (default: 12) */
    featherRadius?: number
    /** How much to shrink the composite region inward from bbox edges (default: 0.05 = 5%) */
    insetRatio?: number
}

export interface FaceCompositeResult {
    /** Whether compositing was performed */
    applied: boolean
    /** Composited image as base64 data URL, or null if not applied */
    compositeImageBase64: string | null
    /** Reason if not applied */
    reason?: string
}

/**
 * Determine if face compositing should be applied based on occlusion analysis.
 * Only triggers for heavy occlusion cases where AI is likely to distort the face.
 */
export function shouldApplyFaceComposite(occlusion: OcclusionInfo): boolean {
    // Only apply for heavy occlusion — this is where AI most likely distorts the face
    if (occlusion.level === 'heavy') return true

    // Medium occlusion with chin strap and low visibility — also risky
    if (occlusion.level === 'medium' && occlusion.hasChinStrap && occlusion.faceVisibilityPercent < 70) {
        return true
    }

    return false
}

/**
 * Calculate the actual pixel region to composite based on normalized bbox and image dimensions.
 * Applies inset to avoid compositing the hat/strap boundary areas.
 */
export function calculateCompositeRegion(
    faceBBox: FaceBBox,
    imageWidth: number,
    imageHeight: number,
    insetRatio: number = 0.05,
): { x: number; y: number; width: number; height: number } {
    // Convert normalized coords to pixels
    const rawX = Math.round(faceBBox.x * imageWidth)
    const rawY = Math.round(faceBBox.y * imageHeight)
    const rawW = Math.round(faceBBox.width * imageWidth)
    const rawH = Math.round(faceBBox.height * imageHeight)

    // Apply inset — shrink region slightly to avoid hat/strap edges
    const insetX = Math.round(rawW * insetRatio)
    const insetY = Math.round(rawH * insetRatio)

    return {
        x: rawX + insetX,
        y: rawY + insetY,
        width: rawW - (insetX * 2),
        height: rawH - (insetY * 2),
    }
}

/**
 * Generate a 1D Gaussian kernel for feathering.
 */
function gaussianKernel(radius: number): number[] {
    const sigma = radius / 3
    const size = radius * 2 + 1
    const kernel: number[] = new Array(size)
    let sum = 0

    for (let i = 0; i < size; i++) {
        const x = i - radius
        kernel[i] = Math.exp(-(x * x) / (2 * sigma * sigma))
        sum += kernel[i]
    }

    // Normalize
    for (let i = 0; i < size; i++) {
        kernel[i] /= sum
    }

    return kernel
}

/**
 * Create a feathered alpha mask for the composite region.
 * Returns a 2D array of alpha values (0.0 = transparent, 1.0 = opaque).
 * The center is fully opaque, edges fade to transparent over featherRadius pixels.
 */
export function createFeatheredMask(
    width: number,
    height: number,
    featherRadius: number,
): Float32Array {
    const mask = new Float32Array(width * height)

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            // Distance from each edge
            const distLeft = x
            const distRight = width - 1 - x
            const distTop = y
            const distBottom = height - 1 - y

            // Minimum distance to any edge
            const minDist = Math.min(distLeft, distRight, distTop, distBottom)

            // Alpha: 1.0 in center, fades to 0.0 at edges over featherRadius
            let alpha: number
            if (minDist >= featherRadius) {
                alpha = 1.0
            } else {
                // Smooth falloff using cosine interpolation
                alpha = 0.5 * (1 - Math.cos(Math.PI * minDist / featherRadius))
            }

            mask[y * width + x] = alpha
        }
    }

    return mask
}

/**
 * Composite face from original onto result using alpha blending.
 * Works with raw RGBA pixel buffers.
 *
 * @param originalPixels - RGBA pixel data from original image (face region)
 * @param resultPixels - RGBA pixel data from result image (face region)
 * @param mask - Feathered alpha mask
 * @param width - Region width
 * @param height - Region height
 * @returns Composited RGBA pixel data
 */
export function alphaBlendRegion(
    originalPixels: Uint8Array,
    resultPixels: Uint8Array,
    mask: Float32Array,
    width: number,
    height: number,
): Uint8Array {
    const output = new Uint8Array(width * height * 4)

    for (let i = 0; i < width * height; i++) {
        const alpha = mask[i]
        const px = i * 4

        // Blend: output = original * alpha + result * (1 - alpha)
        output[px] = Math.round(originalPixels[px] * alpha + resultPixels[px] * (1 - alpha))         // R
        output[px + 1] = Math.round(originalPixels[px + 1] * alpha + resultPixels[px + 1] * (1 - alpha)) // G
        output[px + 2] = Math.round(originalPixels[px + 2] * alpha + resultPixels[px + 2] * (1 - alpha)) // B
        output[px + 3] = 255 // A — fully opaque output
    }

    return output
}

/**
 * Fetch an image and return as ArrayBuffer.
 * Works in Deno Edge Function environment.
 */
async function fetchImageBuffer(url: string): Promise<ArrayBuffer> {
    const response = await fetch(url)
    if (!response.ok) {
        throw new Error(`Failed to fetch image: ${response.status} ${url}`)
    }
    return response.arrayBuffer()
}

/**
 * Main face composite function.
 *
 * NOTE: This is a lightweight implementation that works without heavy dependencies.
 * For production use with full PNG/JPEG decode/encode, integrate with:
 * - Deno's `imagescript` library (pure TS, no native deps)
 * - Or `sharp` via npm: specifier
 *
 * This function provides the LOGIC and ALGORITHM. The actual pixel decode/encode
 * should be wired up based on available runtime libraries.
 */
export async function compositeFaceFromOriginal(
    params: FaceCompositeParams,
): Promise<FaceCompositeResult> {
    const { faceBBox, occlusion, featherRadius = 12, insetRatio = 0.05 } = params

    // Validate inputs
    if (!faceBBox || faceBBox.width <= 0 || faceBBox.height <= 0) {
        return { applied: false, compositeImageBase64: null, reason: 'Invalid face bounding box' }
    }

    if (!shouldApplyFaceComposite(occlusion)) {
        return { applied: false, compositeImageBase64: null, reason: 'Occlusion level does not require compositing' }
    }

    try {
        // Fetch both images
        const [originalBuffer, resultBuffer] = await Promise.all([
            fetchImageBuffer(params.originalImageUrl),
            fetchImageBuffer(params.resultImageUrl),
        ])

        console.log(
            `[FaceComposite] Fetched images: original=${originalBuffer.byteLength}B, result=${resultBuffer.byteLength}B`
        )

        // NOTE: Full implementation requires image decode library.
        // In Deno Edge Functions, use one of:
        //   1. `imagescript` — pure TypeScript PNG/JPEG codec
        //   2. `npm:sharp` — native bindings (if available)
        //   3. `npm:pngjs` — pure JS PNG codec
        //
        // The algorithm is ready (calculateCompositeRegion, createFeatheredMask, alphaBlendRegion).
        // Wire up decode/encode based on runtime availability.
        //
        // Pseudo-implementation:
        // const originalImage = await decode(originalBuffer)
        // const resultImage = await decode(resultBuffer)
        // const region = calculateCompositeRegion(faceBBox, resultImage.width, resultImage.height, insetRatio)
        // const originalFace = crop(originalImage, region)
        // const resultFace = crop(resultImage, region)
        // const mask = createFeatheredMask(region.width, region.height, featherRadius)
        // const blended = alphaBlendRegion(originalFace.pixels, resultFace.pixels, mask, region.width, region.height)
        // paste(resultImage, blended, region.x, region.y)
        // return { applied: true, compositeImageBase64: encode(resultImage) }

        // For now, return metadata indicating composite SHOULD be applied
        // Integration point: when imagescript/sharp is available, uncomment above
        console.log(
            `[FaceComposite] ⚠️ Image codec not yet wired — returning composite metadata. ` +
            `Region: x=${faceBBox.x.toFixed(2)}, y=${faceBBox.y.toFixed(2)}, ` +
            `w=${faceBBox.width.toFixed(2)}, h=${faceBBox.height.toFixed(2)}, ` +
            `feather=${featherRadius}px`
        )

        return {
            applied: false,
            compositeImageBase64: null,
            reason: 'Image codec integration pending — algorithm ready, needs imagescript/sharp wiring',
        }
    } catch (error) {
        console.error('[FaceComposite] ❌ Error:', error)
        return {
            applied: false,
            compositeImageBase64: null,
            reason: `Composite error: ${error instanceof Error ? error.message : String(error)}`,
        }
    }
}
