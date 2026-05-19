# Plan: Giữ nguyên cấu trúc khuôn mặt khi thay đổi kiểu tóc/mũ

## Phân tích hiện trạng

### Hệ thống đã có

| Layer | File | Cơ chế |
|-------|------|--------|
| Prompt Engineering | `edit_request_builder.js` | Identity lock text cho hairstyle scope |
| Prompt Engine | `PromptBuilder.ts` | EYE_PRESERVATION_PROTOCOL, HEADWEAR_FACE_LOCK (priority 95-96) |
| Prompt Engine | `legacy_prompt_builder.ts` | Headwear removal guidance, hairstyle context |
| Post-gen Verify | `identity_lock_guard.ts` | Face++ / Azure Face API compare (threshold 0.68) |
| Post-gen Verify | `IdentityVerifier.ts` | Vision-based identity check + retry |
| Post-gen Refine | `IdentityRefiner.ts` | Re-generation pass nếu identity fail |
| Reference Image | `process_edit.js` | Gửi ảnh gốc làm reference cho face preservation |
| Person Describe | `PersonDescriber.ts` | Mô tả chi tiết face trước khi generate |

### Gaps / Điểm yếu phát hiện

1. **EYE_PRESERVATION_PROTOCOL chỉ kích hoạt khi `ctx.isWearingHeadwear`** — không active cho hairstyle changes trên người không đội mũ
2. **Không có pixel-level face masking** — toàn bộ ảnh được regenerate, phụ thuộc hoàn toàn vào prompt
3. **Không có face embedding conditioning** (IP-Adapter, InstantID) — chỉ dùng text prompt
4. **Không có post-processing face restoration** (GFPGAN/CodeFormer)
5. **Face API threshold 0.68 quá lenient** cho eye-specific changes
6. **Không có eye-specific metric** riêng biệt với overall face similarity
7. **Không có inpainting mask** — AI phải tự quyết định vùng nào giữ nguyên

---

## Giải pháp đề xuất

### TIER 1 — Quick Wins (trong kiến trúc hiện tại)

#### 1A. Mở rộng EYE_PRESERVATION_PROTOCOL cho hairstyle scope

**Vấn đề:** Block `EYE_PRESERVATION_PROTOCOL` và `HEADWEAR_EYE_COMPENSATION_WARNING` trong `PromptBuilder.ts` chỉ activate khi `ctx.isWearingHeadwear === true`.

**Giải pháp:** Thêm condition cho hairstyle category:

```typescript
// PromptBuilder.ts — thay đổi condition
{
    id: 'EYE_PRESERVATION_PROTOCOL',
    category: 'CORE_DIRECTIVE',
    priority: 95,
    content: `...existing content...`,
    condition: (ctx: SceneContext, cats: ClothingCategory[]) => 
        ctx.isWearingHeadwear || cats.includes('hairstyle'),
},
```

**Impact:** Cao — eye drift là lỗi phổ biến nhất khi đổi tóc
**Effort:** Rất thấp — chỉ sửa condition

---

#### 1B. Tăng face similarity threshold cho hairstyle edits

**Vấn đề:** Threshold 0.68 trong `identity_lock_guard.ts` quá thấp cho hairstyle changes (vì chỉ tóc thay đổi, face phải gần như identical).

**Giải pháp:** Dynamic threshold dựa trên edit scope:

```typescript
// identity_lock_guard.ts
function getFaceSimilarityThreshold(changeScope?: string[]): number {
    // Hairstyle-only changes: face should be nearly identical
    if (changeScope?.length === 1 && changeScope[0] === 'hairstyle') {
        return 0.82
    }
    // Hat replacement: forehead region changes, slightly more lenient
    if (changeScope?.some(s => s === 'hat' || s === 'headwear')) {
        return 0.75
    }
    // Default for clothing changes
    return 0.68
}
```

**Impact:** Trung bình — catch được nhiều identity drift hơn
**Effort:** Thấp

---

#### 1C. Eye-region specific verification

**Vấn đề:** Face API so sánh toàn bộ khuôn mặt, không phát hiện subtle eye changes.

**Giải pháp:** Thêm eye-crop comparison step:

```typescript
// Trong IdentityVerifier.ts hoặc identity_lock_guard.ts
async function verifyEyeRegion(
    originalImageUrl: string, 
    resultImageUrl: string
): Promise<{ match: boolean; similarity: number }> {
    // Dùng vision model để crop và so sánh vùng mắt
    const prompt = `Compare ONLY the eye region of these two images:
    - Eye shape (round/almond/monolid/hooded)
    - Eye opening height
    - Inter-pupil distance ratio to face width
    - Iris color
    - Eyelid crease visibility
    - Under-eye texture
    
    Return JSON: { "eyes_match": true/false, "confidence": 0.0-1.0, "differences": [] }`
    
    // Call vision model with both images cropped to eye region
}
```

**Impact:** Cao — phát hiện chính xác eye drift
**Effort:** Trung bình — cần thêm 1 API call

---

#### 1D. Stronger hairstyle-specific prompt trong edit_prompt_builder.ts

**Giải pháp:** Thêm explicit face-freeze instruction cho hairstyle scope:

```typescript
// edit_prompt_builder.ts — trong buildScopeInstruction
case 'hairstyle': {
    const faceFreeze = `
FACE FREEZE PROTOCOL (hairstyle edit):
- The face region (forehead hairline → chin) is a FROZEN ZONE.
- BEFORE generating: mentally screenshot the face from the input image.
- AFTER generating: compare your output face against that screenshot.
- Eye shape, eye size, iris color, nose, lips, jawline, skin tone = IDENTICAL.
- The ONLY pixels that may change are above the hairline and around the ears.
- If you notice ANY face difference → REDO with the original face.`
    
    if (headwearMode === 'remove_for_hairstyle') {
        return faceFreeze + '\n' + 'Remove headwear, reconstruct forehead matching skin tone.'
    }
    return faceFreeze + '\n' + 'Keep headwear unchanged, modify only visible uncovered hair.'
}
```

**Impact:** Trung bình-Cao
**Effort:** Thấp

---

### TIER 2 — Medium-term (cần thêm infrastructure)

#### 2A. Inpainting Mask Approach

**Concept:** Thay vì regenerate toàn bộ ảnh, tạo mask chỉ cover vùng tóc → AI chỉ được phép thay đổi pixels trong mask.

```
┌─────────────────────────────────┐
│  Original Image                 │
│  ┌───────────────┐              │
│  │ Hair Region   │ ← MASK ON   │
│  │ (editable)    │              │
│  ├───────────────┤              │
│  │ Face Region   │ ← MASK OFF  │
│  │ (frozen)      │   (pixel-   │
│  │               │    locked)  │
│  └───────────────┘              │
│  Body/Background  ← MASK OFF   │
└─────────────────────────────────┘
```

**Implementation:**

```typescript
// Bước 1: Dùng segmentation model để tạo hair mask
async function generateHairMask(imageUrl: string): Promise<string> {
    // Option A: Dùng Replicate's SAM (Segment Anything) 
    // Option B: Dùng face-parsing model (BiSeNet)
    // Option C: Dùng OpenRouter vision model để output mask coordinates
    
    const segmentResult = await callSegmentationModel(imageUrl, {
        target_class: 'hair',
        include_headwear: true, // mask cả mũ nếu cần remove
        exclude_face: true,     // NEVER include face in mask
        safety_margin: 5,       // 5px buffer away from face
    })
    
    return segmentResult.mask_base64
}

// Bước 2: Gửi mask + image + prompt cho inpainting model
async function inpaintHairstyle(
    imageUrl: string, 
    maskBase64: string, 
    hairstylePrompt: string
): Promise<string> {
    // Flux Inpainting hoặc SDXL Inpainting via Replicate/OpenRouter
    return await callInpaintingModel({
        image: imageUrl,
        mask: maskBase64,
        prompt: hairstylePrompt,
        negative_prompt: 'different face, changed eyes, altered skin tone',
        strength: 0.85, // High enough to change hair, low enough to preserve edges
    })
}
```

**Providers hỗ trợ inpainting:**
- Replicate: `stability-ai/sdxl-inpainting`, `black-forest-labs/flux-fill-pro`
- OpenRouter: Một số model hỗ trợ masked editing
- Gemini: Hỗ trợ editing with mask (Imagen 3)

**Impact:** Rất cao — face pixels literally không bị thay đổi
**Effort:** Trung bình — cần thêm segmentation step + inpainting provider

---

#### 2B. Post-generation Face Compositing

**Concept:** Generate hairstyle bình thường, sau đó paste face gốc trở lại.

```
┌──────────┐     ┌──────────┐     ┌──────────┐
│ Original │     │ AI Result│     │  Final   │
│  Image   │     │(new hair)│     │  Output  │
│          │     │          │     │          │
│  Face A  │ ──► │  Face B  │ ──► │  Face A  │ (original face)
│  Hair X  │     │  Hair Y  │     │  Hair Y  │ (new hair)
│          │     │          │     │          │
└──────────┘     └──────────┘     └──────────┘
     │                                  ▲
     └──── Face segmentation ───────────┘
           + alpha blending
```

**Implementation:**

```typescript
async function compositeOriginalFace(
    originalImageUrl: string,
    aiResultImageUrl: string
): Promise<string> {
    // Step 1: Detect face landmarks in both images
    const [origLandmarks, resultLandmarks] = await Promise.all([
        detectFaceLandmarks(originalImageUrl),
        detectFaceLandmarks(aiResultImageUrl),
    ])
    
    // Step 2: Create face mask from original (eyebrows → chin, ear to ear)
    const faceMask = createFaceMask(origLandmarks, {
        top_boundary: 'eyebrows',      // Include eyebrows
        bottom_boundary: 'chin',        // Full jaw
        side_boundary: 'ears',          // Ear to ear
        feather_radius: 8,              // Smooth blending at edges
        exclude_forehead: true,         // Let new hair show on forehead
    })
    
    // Step 3: Align and composite
    // Warp original face to match result's head position/angle
    const alignedFace = alignFaceToTarget(originalImageUrl, origLandmarks, resultLandmarks)
    
    // Step 4: Alpha-blend original face onto AI result
    return alphaComposite(aiResultImageUrl, alignedFace, faceMask)
}
```

**Ưu điểm:** Works with ANY AI provider, face guaranteed identical
**Nhược điểm:** Có thể tạo seam artifacts ở ranh giới tóc-mặt, cần blending tốt
**Impact:** Rất cao
**Effort:** Trung bình-Cao (cần face alignment + blending logic)

---

#### 2C. IP-Adapter FaceID Conditioning

**Concept:** Inject face embedding trực tiếp vào generation process, model bị "ép" giữ face.

```
┌─────────────┐
│ Face Photo  │──► Face Encoder ──► Face Embedding
└─────────────┘                          │
                                         ▼
┌─────────────┐                   ┌─────────────┐
│ Text Prompt │──► Text Encoder ──►│  Diffusion  │──► Result Image
│ "curly hair"│                   │   Model     │    (same face,
└─────────────┘                   │ + IP-Adapter│     new hair)
                                   └─────────────┘
```

**Providers hỗ trợ:**
- Replicate: `lucataco/ip-adapter-faceid-sdxl`, `InstantX/InstantID`
- Fal.ai: IP-Adapter Face models
- ComfyUI workflows via Replicate

**Implementation trong Fitly:**

```typescript
// Thêm vào process-tryon/index.ts khi scope === 'hairstyle'
if (editScope === 'hairstyle' && provider === 'replicate') {
    const result = await callReplicateIPAdapter({
        face_image: originalPersonImageUrl,  // Face reference
        prompt: `person with ${hairstyleDescription}, same face, same skin tone`,
        negative_prompt: 'different person, changed face, altered eyes',
        face_strength: 0.85,  // How strongly to preserve face
        style_strength: 0.7,  // How strongly to apply hairstyle
    })
}
```

**Impact:** Rất cao — face preservation ở model level, không chỉ prompt level
**Effort:** Trung bình — cần integrate thêm provider, routing logic

---

### TIER 3 — Long-term (kiến trúc mới)

#### 3A. Dedicated Hairstyle Transfer Model

Sử dụng model chuyên biệt cho hairstyle transfer thay vì general-purpose image editing:

- **HairCLIPv2** — text-guided hairstyle editing preserving identity
- **Barbershop** — GAN-based hairstyle transfer
- **HairFastGAN** — real-time hairstyle transfer

#### 3B. Custom LoRA cho Face Preservation

Train LoRA adapter chuyên biệt cho task "change hair, keep face":
- Dataset: pairs of same person with different hairstyles
- Loss function: face similarity loss + hairstyle accuracy loss

#### 3C. Multi-pass Pipeline với Face Swap Back

```
Pass 1: Generate hairstyle (may drift face slightly)
Pass 2: Face swap original face back using InsightFace/FaceSwap
Pass 3: Blend and harmonize lighting
```

---

## Kiến trúc đề xuất (Recommended Implementation)

```mermaid
flowchart TD
    A[User requests hairstyle change] --> B{Scope detection}
    B -->|hairstyle| C[Activate FACE_FREEZE prompts]
    C --> D{Provider supports inpainting?}
    D -->|Yes| E[Generate hair mask via segmentation]
    E --> F[Inpaint only hair region]
    D -->|No| G[Full image generation with strong identity lock]
    F --> H[Eye-region verification]
    G --> H
    H -->|Pass| I[Face API verification - threshold 0.82]
    H -->|Fail eye check| J[Retry with EMERGENCY_FACE_LOCK]
    I -->|Pass| K[Return result]
    I -->|Fail| L{Retry count < 2?}
    L -->|Yes| M[Re-generate with stronger prompts]
    L -->|No| N[Face compositing fallback]
    N --> K
    M --> H
    J --> H
```

---

## Thứ tự triển khai đề xuất

| Phase | Giải pháp | Files cần sửa |
|-------|-----------|----------------|
| Phase 1 | 1A + 1D: Mở rộng eye protocol + stronger prompts | `PromptBuilder.ts`, `edit_prompt_builder.ts` |
| Phase 1 | 1B: Dynamic face threshold | `identity_lock_guard.ts` |
| Phase 2 | 1C: Eye-region verification | `IdentityVerifier.ts` hoặc mới |
| Phase 3 | 2A: Inpainting mask | Mới: `hair_mask_generator.ts`, sửa `process-tryon/index.ts` |
| Phase 4 | 2B: Face compositing fallback | Mới: `face_compositor.ts` |
| Phase 5 | 2C: IP-Adapter integration | Mới: `ip_adapter_executor.ts`, sửa routing |

---

## Skin Tone Preservation (Bonus)

Ngoài face structure, skin tone cũng hay bị drift. Giải pháp bổ sung:

1. **Color histogram matching** — extract skin color histogram từ original, apply color correction lên result
2. **Explicit skin tone hex in prompt** — detect skin tone hex code, inject vào prompt: "skin tone #D4A574"
3. **Post-processing color transfer** — match skin region colors between original và result

```typescript
// Thêm vào PersonDescriber.ts
async function extractSkinToneHex(imageUrl: string): Promise<string> {
    // Sample skin pixels from cheek/forehead region
    // Return dominant skin color as hex
}

// Inject vào prompt
const skinHex = await extractSkinToneHex(personImageUrl)
prompt += `\nSKIN TONE LOCK: The person's skin tone is exactly ${skinHex}. Do NOT lighten, darken, warm, or cool the skin.`
```
