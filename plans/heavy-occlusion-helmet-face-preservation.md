# Plan: Xử lý Heavy Occlusion — Mũ bảo hộ che khuôn mặt

## Vấn đề cụ thể

Khi người dùng đội mũ bảo hộ (hard hat/helmet):
- Mũ trùm hết phần tóc, che toàn bộ trán
- Vành mũ kéo xuống gần mắt → AI biến dạng mắt
- Quai mũ che từ tai xuống cằm → AI thay đổi hình dạng hàm
- Tỉ lệ đầu-thân bị sai do thể tích mũ ≠ thể tích đầu thật

### Tại sao hệ thống hiện tại xử lý kém

| Vấn đề | Nguyên nhân gốc |
|---------|-----------------|
| Biến dạng mắt | AI cố "nhìn xuyên" vành mũ, hallucinate vùng mắt bị che |
| Sai tỉ lệ đầu | Khi remove mũ, AI không biết kích thước đầu thật |
| Thay đổi jaw/chin | Quai mũ che cằm → AI đoán sai hình dạng hàm |
| Face embedding yếu | InsightFace/ArcFace nhận diện kém khi face bị che >30% |
| Prompt không đủ | Text prompt không thể "lock" pixels khi face visibility thấp |

---

## Giải pháp đề xuất — 3 Tiers

### TIER 1: Occlusion-Aware Prompt + Verification

Cải thiện trong kiến trúc hiện tại, không cần thêm model/service mới.

#### 1A. Occlusion Severity Detection

Dùng vision model hiện có để phân loại mức độ occlusion trước khi generate:

```
Input Image → Vision Model → Occlusion Report
                              ├── occlusion_level: heavy/medium/light
                              ├── occluded_regions: [forehead, eyes_partial, chin, jaw]
                              ├── face_visibility_percent: 55%
                              ├── headwear_type: hard_hat_with_strap
                              └── has_chin_strap: true
```

Khi `occlusion_level === 'heavy'`:
- Activate HEAVY_OCCLUSION_PROTOCOL trong prompt
- Tăng identity threshold lên 0.85+
- Enable multi-pass generation (generate 3x, pick best)

#### 1B. Heavy Occlusion Prompt Protocol

Thêm vào `edit_prompt_builder.ts`:

```
HEAVY OCCLUSION FACE PROTOCOL:
- The subject is wearing a hard hat/helmet that covers forehead and approaches eyes.
- A chin strap partially occludes the jaw area.
- CRITICAL RULES:
  1. The visible face area (eyes, nose, cheeks, mouth) is PIXEL-LOCKED.
  2. Do NOT attempt to "reveal" or "reconstruct" hidden face areas.
  3. Eye shape, eye opening, pupil position = EXACTLY as visible in input.
  4. The hat brim shadow on the face is PART OF THE FACE — preserve it.
  5. Jaw/chin shape under the strap = maintain the visible contour.
  6. Head size WITHOUT hat = approximately 85% of hat volume.
```

#### 1C. Eye-Region Anchor Verification

Sau khi generate, verify riêng vùng mắt:

```
Original (cropped eyes) vs Result (cropped eyes)
→ Compare: eye shape, opening height, iris position, eyelid crease
→ If mismatch > threshold → reject and retry
```

---

### TIER 2: Inpainting-Based Approach — Face Pixel Lock

Giữ nguyên face pixels, chỉ edit vùng mũ/tóc.

#### Pipeline Flow

```mermaid
flowchart TD
    A[Input: Person with Helmet] --> B[SAM2 Segmentation]
    B --> C{Segment Classes}
    C --> D[Helmet Region - EDITABLE]
    C --> E[Face Region - FROZEN]
    C --> F[Body Region - FROZEN]
    C --> G[Chin Strap - EDITABLE]
    
    D --> H[Create Binary Mask]
    G --> H
    
    H --> I[Inpainting Model]
    E --> I
    A --> I
    
    I --> J[Result: Hat removed or changed]
    J --> K[CodeFormer Face Enhancement]
    K --> L[Boundary Blending]
    L --> M[Identity Verification]
    
    M -->|Pass| N[Final Output]
    M -->|Fail| O[Retry with stronger conditioning]
    O --> I
```

#### Segmentation Step — SAM2 / GroundedSAM

```
Prompt: "hard hat, helmet, chin strap"
→ SAM2 outputs precise mask of helmet + strap
→ Dilate mask 3-5px to cover edges
→ SUBTRACT face region (detected via face landmarks)
→ Final mask = only helmet/strap pixels
```

**Repos:**
- `facebookresearch/sam2` — Segment Anything Model 2
- Available on Replicate: `meta/sam-2`

#### Inpainting Step — Flux Fill Pro

Fitly đã dùng Replicate, Flux Fill Pro hỗ trợ inpainting:

```
Input:
  - image: original photo
  - mask: helmet + strap region only
  - prompt: "natural hair, forehead visible, no headwear"
  
Output: Image with helmet replaced by hair/forehead
Face pixels = UNCHANGED (outside mask)
```

**Repos/APIs:**
- `black-forest-labs/flux-fill-pro` — trên Replicate
- `stability-ai/stable-diffusion-xl-inpainting` — backup option

#### Post-processing — CodeFormer

Xử lý boundary artifacts tại ranh giới mask:

```
- Apply CodeFormer only on face region for quality enhancement
- Poisson blending at mask boundary for seamless transition
- Skin tone matching between revealed forehead and existing face
```

**Repo:** `sczhou/CodeFormer` — available on Replicate

---

### TIER 3: Identity-Conditioned Generation

Dùng face embedding để "ép" AI giữ identity, kể cả khi face bị che nhiều.

#### Approach A: InstantID

```mermaid
flowchart LR
    A[Occluded Face Photo] --> B[InsightFace Encoder]
    B --> C[Face Embedding - partial]
    
    D[Clean Reference Photo - optional] --> E[InsightFace Encoder]
    E --> F[Face Embedding - full]
    
    C --> G[InstantID Model]
    F --> G
    H[Prompt: same person without hat] --> G
    I[Pose from original] --> G
    
    G --> J[Generated Image - identity preserved]
```

**Ưu điểm:** Mạnh nhất cho identity preservation
**Nhược điểm:** Cần face embedding chất lượng, occluded face cho embedding yếu
**Giải pháp:** Yêu cầu user cung cấp thêm 1 ảnh không đội mũ làm reference

**Repo:** `InstantID/InstantID` — available on Replicate as `zsxkib/instant-id`

#### Approach B: PuLID — Pure and Lightning ID

Nhẹ hơn InstantID, inject identity vào diffusion process:

```
- Extract ID embedding from visible face portion
- Inject vào SDXL/Flux generation process
- Generate full image with identity lock
- Không cần ControlNet riêng cho pose
```

**Repo:** `ToTheBeginning/PuLID`
**Paper:** "PuLID: Pure and Lightning ID Customization via Contrastive Alignment" (2024)

#### Approach C: IP-Adapter FaceID Plus

Kết hợp face embedding + face structure:

```
- face_image: ảnh gốc (dù bị che)
- face_image_2: ảnh reference không che (nếu có)
- s_scale: 1.2 (tăng identity strength)
- shortcut: true (faster inference)
```

**Repo:** `tencent-ailab/IP-Adapter`
**Replicate:** `lucataco/ip-adapter-faceid-sdxl`

#### Approach D: Multi-Reference Strategy

Khi user có nhiều ảnh:

```
Photo 1 (with helmet) → pose + body reference
Photo 2 (without helmet) → face identity reference
Photo 3 (different angle) → additional identity signal

Combined → Strong identity embedding + correct pose
```

---

## Papers nghiên cứu chính

| Paper | Năm | Relevance | Link |
|-------|-----|-----------|------|
| InstantID: Zero-shot Identity-Preserving Generation | 2024 | Face identity conditioning | arxiv.org/abs/2401.07519 |
| PuLID: Pure and Lightning ID Customization | 2024 | Lightweight identity injection | arxiv.org/abs/2404.16022 |
| IP-Adapter: Text Compatible Image Prompt Adapter | 2023 | Image-based conditioning | arxiv.org/abs/2308.06721 |
| PhotoMaker: Customizing Realistic Human Photos | 2023 | Multi-reference identity | arxiv.org/abs/2312.04461 |
| ConsistentID: Portrait Generation with Multimodal Fine-Grained Identity Preserving | 2024 | Fine-grained face control | arxiv.org/abs/2404.16771 |
| SAM 2: Segment Anything in Images and Videos | 2024 | Precise segmentation | arxiv.org/abs/2408.00714 |
| CodeFormer: Robust Blind Face Restoration | 2022 | Face quality enhancement | arxiv.org/abs/2206.11253 |
| Towards Robust Blind Face Restoration with Codebook Lookup Transformer | 2022 | Face restoration | NeurIPS 2022 |
| Face De-occlusion using 3D Morphable Model and Generative Adversarial Network | 2022 | Face completion | ECCV Workshop |
| When Face Completion Meets Irregular Holes | 2023 | Occluded face inpainting | CVPR |

---

## Repos chính — có API/Replicate availability

| Repo | Mục đích | Replicate Available |
|------|----------|---------------------|
| `facebookresearch/sam2` | Precise helmet segmentation | Yes — `meta/sam-2` |
| `InstantID/InstantID` | Identity-preserving generation | Yes — `zsxkib/instant-id` |
| `ToTheBeginning/PuLID` | Lightweight identity injection | Yes — `fofr/pulid` |
| `tencent-ailab/IP-Adapter` | Face embedding conditioning | Yes — `lucataco/ip-adapter-faceid` |
| `TencentARC/PhotoMaker` | Multi-reference identity | Yes — `tencentarc/photomaker` |
| `sczhou/CodeFormer` | Face restoration post-process | Yes — `sczhou/codeformer` |
| `deepinsight/insightface` | Face detection + embedding | Python lib / self-host |
| `black-forest-labs/flux` | Inpainting base model | Yes — `flux-fill-pro` |
| `zllrunning/face-parsing.PyTorch` | Face region segmentation | Self-host |
| `JDAI-CV/FaceX-Zoo` | Face analysis toolkit | Self-host |

---

## Đề xuất Implementation Roadmap

### Phase 1 — Quick wins trong hệ thống hiện tại

```
1. Thêm occlusion detection vào vision analysis step
2. Thêm HEAVY_OCCLUSION_PROTOCOL prompt
3. Tăng identity threshold cho heavy occlusion cases
4. Thêm eye-region specific verification
5. Multi-pass generation (3 attempts, pick best identity score)
```

### Phase 2 — Inpainting pipeline

```
1. Integrate SAM2 via Replicate cho helmet segmentation
2. Integrate Flux Fill Pro inpainting với mask
3. Add CodeFormer post-processing step
4. Boundary blending logic
5. A/B test: inpainting vs current full-generation approach
```

### Phase 3 — Identity conditioning

```
1. Integrate InsightFace cho face embedding extraction
2. Add InstantID/PuLID via Replicate cho identity-conditioned generation
3. Multi-reference support: cho phép user upload ảnh reference không đội mũ
4. Fallback chain: InstantID → PuLID → IP-Adapter → current approach
5. Face compositing as ultimate fallback
```

---

## Kiến trúc tổng thể đề xuất

```mermaid
flowchart TD
    subgraph Detection
        A[Input Image] --> B[Occlusion Analyzer]
        B --> C{Occlusion Level}
    end
    
    subgraph Light Occlusion
        C -->|light| D[Current Pipeline]
        D --> D1[Prompt Engineering]
        D1 --> D2[Generate]
        D2 --> D3[Identity Verify]
    end
    
    subgraph Heavy Occlusion
        C -->|heavy| E[Heavy Occlusion Pipeline]
        E --> F{Has Reference Photo?}
        
        F -->|Yes| G[InstantID/PuLID Path]
        G --> G1[Extract embedding from reference]
        G1 --> G2[Identity-conditioned generation]
        G2 --> G3[Face composite if needed]
        
        F -->|No| H[Inpainting Path]
        H --> H1[SAM2 Segment helmet]
        H1 --> H2[Create precise mask]
        H2 --> H3[Flux Fill Pro inpaint]
        H3 --> H4[CodeFormer enhance]
    end
    
    subgraph Verification
        D3 --> I[Final Output]
        G3 --> J[Identity Verify - strict]
        H4 --> J
        J -->|Pass| I
        J -->|Fail| K[Retry / Fallback]
        K --> E
    end
```

---

## RÀNG BUỘC: ZERO ADDITIONAL API COST

Tất cả giải pháp dưới đây KHÔNG phát sinh thêm chi phí API. Chỉ tận dụng:
- Các API call đã có sẵn trong pipeline (PersonDescriber, main generation, IdentityVerifier)
- Local image processing trong Deno Edge Function (CPU only)
- Prompt engineering tốt hơn trong cùng 1 API call

---

## Giải pháp Zero-Cost — Chi tiết Implementation

### Solution A: Piggyback Occlusion Detection lên PersonDescriber

PersonDescriber đã gọi Gemini Vision để mô tả người — chỉ cần THÊM FIELDS vào prompt hiện tại, không tốn thêm API call.

**File:** `supabase/functions/lib/prompt_engine/PersonDescriber.ts`

Thêm vào `PERSON_DESCRIBE_PROMPT`:

```
HEADWEAR_OCCLUSION: [none/light/medium/heavy] + describe what is covered
- none: no headwear
- light: cap/beanie covering only top of head, face fully visible
- medium: hat with brim casting shadow near eyes, face mostly visible
- heavy: helmet/hard hat covering forehead + approaching eyes, chin strap present
FACE_VISIBILITY_PERCENT: [estimated % of face visible - 100 means fully visible]
OCCLUDED_REGIONS: [list which face parts are partially hidden: forehead, eyes_partial, jaw, chin]
```

**Cost:** $0 extra — same API call, just more text in prompt and output

---

### Solution B: Heavy Occlusion Prompt Protocol trong edit_prompt_builder

Khi PersonDescriber trả về `HEADWEAR_OCCLUSION: heavy`, inject thêm protocol vào generation prompt.

**File:** `supabase/functions/lib/edit_prompt_builder.ts`

Thêm block mới trong `buildScopeRules` hoặc `buildSharedEditRules`:

```
HEAVY OCCLUSION FACE PROTOCOL:
- The subject wears a hard hat/helmet that covers the forehead and approaches the eye area.
- A chin strap partially occludes the jaw/chin region.
- CRITICAL PRESERVATION RULES:
  1. The VISIBLE face area (eyes, nose, cheeks, mouth) is PIXEL-LOCKED — zero changes allowed.
  2. Do NOT attempt to reveal, reconstruct, or imagine hidden face areas under the helmet.
  3. Eye shape, eye opening height, pupil position, iris color = EXACTLY as visible in input.
  4. The shadow cast by the hat brim onto the face is PART OF THE SCENE — preserve it exactly.
  5. Jaw/chin contour visible below the strap = maintain exactly.
  6. Head size estimation: actual head WITHOUT helmet = approximately 80-85% of helmet volume.
  7. Do NOT enlarge or shrink the head relative to the body when removing/changing headwear.
  8. Forehead reconstruction (if removing hat): match skin tone from visible cheeks/nose bridge area.
```

**Cost:** $0 extra — same generation call, better prompt text

---

### Solution C: Local Face Compositing (Post-Generation)

Sau khi AI generate xong, dùng local image processing để paste vùng mặt gốc trở lại. Chạy hoàn toàn trên CPU trong Deno Edge Function.

**Approach:**

```
Original Image → Extract face region (bounding box from PersonDescriber output)
AI Result      → Detect corresponding face position
                → Alpha-blend original face onto AI result
                → Feather edges for seamless transition
```

**Implementation trong Deno:**

```typescript
// Dùng sharp (available in Deno via npm:sharp) hoặc canvas API
// KHÔNG cần API call — pure image manipulation

async function compositeFaceFromOriginal(
    originalImageBuffer: Uint8Array,
    resultImageBuffer: Uint8Array,
    faceRegion: { x: number, y: number, width: number, height: number }
): Promise<Uint8Array> {
    // 1. Crop face from original
    // 2. Create feathered mask (soft edges)
    // 3. Overlay onto result at same position
    // 4. Return composited image
}
```

**Repos/libs cần dùng (local, free):**
- `npm:sharp` — image processing, runs in Deno
- `face-api.js` hoặc `@mediapipe/face_mesh` — face detection chạy local
- Hoặc: parse face coordinates từ PersonDescriber output (đã có sẵn)

**Cost:** $0 — chỉ CPU time trong Edge Function (~50-200ms)

**Lưu ý:** Cần face bounding box. Có 2 cách lấy:
1. Parse từ PersonDescriber output (thêm field `FACE_BBOX: [x, y, w, h]` vào prompt — free)
2. Dùng lightweight face detection lib chạy local trong Deno

---

### Solution D: Dynamic Identity Threshold

Khi phát hiện heavy occlusion, tăng strictness của IdentityVerifier hiện tại.

**File:** `supabase/functions/lib/identity_lock_guard.ts`

```typescript
function getIdentityThreshold(occlusionLevel: string): number {
    switch (occlusionLevel) {
        case 'heavy': return 0.82  // Stricter — face must be nearly identical
        case 'medium': return 0.75
        default: return 0.68       // Current default
    }
}
```

**Cost:** $0 — IdentityVerifier đã chạy rồi, chỉ thay đổi threshold

---

### Solution E: Smarter Reference Image Usage

Hệ thống đã gửi ảnh gốc làm reference (IMAGE 2). Cải thiện cách sử dụng nó:

**File:** `supabase/functions/lib/edit_prompt_builder.ts` — trong `buildIsolatedEditPromptWithReference`

Thêm instruction cụ thể cho heavy occlusion:

```
IDENTITY REFERENCE USAGE (heavy occlusion case):
- IMAGE 2 shows the person with a helmet/hard hat partially covering their face.
- Despite the occlusion, use the VISIBLE portions of the face as absolute ground truth.
- The visible eye region in IMAGE 2 is your PRIMARY identity anchor.
- Match: exact eye shape, exact skin tone, exact nose bridge width, exact lip shape.
- Do NOT infer or imagine what the hidden parts look like differently from what is visible.
```

**Cost:** $0 — same API call, better instruction text

---

## Implementation Roadmap (Zero-Cost)

### Phase 1: Prompt Enhancement

```
1. Thêm HEADWEAR_OCCLUSION + FACE_BBOX fields vào PersonDescriber prompt
2. Parse occlusion level từ PersonDescriber output
3. Inject HEAVY_OCCLUSION_PROTOCOL vào generation prompt khi detected
4. Cải thiện reference image instructions cho occluded cases
```

### Phase 2: Local Face Compositing

```
1. Thêm face bbox extraction từ PersonDescriber output
2. Implement local face crop + composite logic bằng sharp
3. Apply feathered alpha blending tại face boundary
4. Integrate vào post-generation pipeline (trước IdentityVerifier)
```

### Phase 3: Threshold Tuning

```
1. Dynamic identity threshold dựa trên occlusion level
2. Nếu heavy occlusion + identity fail → apply face composite automatically
3. Log occlusion cases để track improvement metrics
```

---

## Kiến trúc Zero-Cost

```mermaid
flowchart TD
    subgraph Existing Pipeline - No Extra Cost
        A[Input Image] --> B[PersonDescriber - ENHANCED]
        B --> B1[Parse occlusion_level + face_bbox]
        B1 --> C{Heavy Occlusion?}
        
        C -->|No| D[Current Generation Flow]
        C -->|Yes| E[Inject HEAVY_OCCLUSION_PROTOCOL]
        E --> F[Same Generation Call - better prompt]
        
        D --> G[AI Result]
        F --> G
        
        G --> H{Face Composite Needed?}
        H -->|Yes| I[Local Face Composite - CPU only]
        I --> J[Composited Result]
        H -->|No| J
        
        J --> K[IdentityVerifier - stricter threshold]
        K -->|Pass| L[Final Output]
        K -->|Fail + has composite| L
        K -->|Fail + no composite| I
    end
```

---

## Papers/Repos vẫn relevant cho local processing

| Repo | Mục đích | Cost |
|------|----------|------|
| `npm:sharp` | Image crop, composite, blend trong Deno | Free - local |
| `face-api.js` | Face detection + landmarks chạy local | Free - local |
| MediaPipe Face Mesh | 468 face landmarks, chạy local | Free - local |
| Poisson Blending algorithm | Seamless face compositing | Free - algorithm |

**Lưu ý:** face-api.js và MediaPipe có thể nặng cho Edge Function. Approach ưu tiên là parse face bbox từ PersonDescriber output (đã trả về trong cùng API call).

---

## Rủi ro và Mitigation

| Rủi ro | Mitigation |
|--------|-----------|
| SAM2 segment sai vùng mũ | Dùng text-prompted segmentation + manual fallback |
| Inpainting tạo artifact ở boundary | Poisson blending + CodeFormer |
| Face embedding quá yếu từ occluded face | Request reference photo từ user |
| Latency tăng do multi-step | Parallel processing where possible, cache embeddings |
| Cost tăng do nhiều API calls | Chỉ activate heavy pipeline khi occlusion detected |
| InstantID output không match pose | Dùng ControlNet pose từ original image |
