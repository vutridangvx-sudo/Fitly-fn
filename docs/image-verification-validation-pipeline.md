# Fitly — Image Verification & Validation Pipeline
## Technical Design Document v1.0

> **Status:** Phase 1 Partially Implemented ✅
> **Authors:** Fitly Engineering
> **Date:** 2026-04-04
> **Audience:** Engineering Team, Product
>
> **Implemented in this phase:**
> - `lib/error_image_detector.ts` — 4-signal error/placeholder detection ✅
> - `lib/identity_lock_guard.ts` — structured JSON + Face API fallback ✅
> - `lib/garment_fidelity_guard.ts` — histogram + color name ✅
> - Guard 1 wired into `process-tryon/index.ts` ✅

---

## 1. Executive Summary

Fitly's current image-generation pipeline has three known failure modes that are **not adequately caught today**:

| Failure Mode | Current Detection | Severity |
|---|---|---|
| Silent API failure returning a placeholder/error image (HTTP 200) | ✅ **Fixed** — Guard 1: entropy + uniformity + edge + vision signals | **Closed** |
| AI hallucinated anatomical artifacts (extra limbs, melted hands) | ⬜ Planned — Guard 2 (Phase 2): LLM-as-judge artifact detection | **High** |
| Body/face identity drift | ✅ **Hardened** — structured JSON + Face API tiebreaker added | **Medium** |

This document proposes a **two-phase validation pipeline** that can be implemented progressively without disrupting the existing flow. Phase 1 delivers quick wins with minimal latency impact. Phase 2 adds GPU-accelerated quantitative scoring for production-grade reliability.

---

## 2. Current Architecture Baseline

```
[Sidebar: handle_tryon_processing.js]
  └─ processTryOn() → chrome.runtime.sendMessage(PROCESS_TRYON)
        ↓
[Service Worker: process_tryon.js]
  └─ handleProcessTryOn() → POST /functions/v1/process-tryon
        ↓
[Supabase Edge Function: process-tryon/index.ts]
  ├─ Auth → Rate Limit → Gem Deduct → Cache Check
  ├─ Image Upload → Prompt Build → AI Generation (OpenRouter → Replicate)
  ├─ [Existing Guards] identity_lock_guard.ts + garment_fidelity_guard.ts
  └─ Storage Upload → DB Update → Response
        ↓
[Sidebar: validateTryOnResult()]
  └─ Client-side image load check (10s timeout, 1 retry)
```

**Existing guard coverage:**
- `identity_lock_guard.ts`: Uses Gemini Flash prompt ("MATCH"/"MISMATCH") — fragile, no quantitative score
- `garment_fidelity_guard.ts`: Uses Gemini Flash JSON verdict — same fragility
- `image_validator.ts`: Only checks MIME magic bytes and file size (<10MB)

**Gap:** No hallucination detection, no quantitative identity scoring, no placeholder/error image classification, no structural similarity scoring.

---

## 3. Phase 1: Quick Wins — Robust Failure Detection & Guard Hardening

**Goal:** Close the critical gaps within 2–3 weeks of development. No new infrastructure required.

### 3.1 API Failure & Error Image Detection

#### Problem
When the AI API (OpenRouter or Replicate) fails, it sometimes returns a 200 OK with:
- A single-color placeholder image (white/black/solid color)
- A broken-image token/URL
- A low-entropy noise image
- An HTTP error page rendered as an image

The current pipeline treats these as successes because `response.success === true` is set server-side based on HTTP status, not image content.

#### Solution: `error_image_detector.ts` — A Multi-Signal Classifier

Deploy as a **synchronous guard** in `process-tryon/index.ts` immediately after the AI result is received (before any upload or DB write).

**Signal 1 — Entropy Check (O(1), ~5ms)**
```typescript
// Computes Shannon entropy of the image histogram
// Low entropy (<2.5 bits) = solid color / nearly uniform image = error placeholder
// High entropy (>7.5 bits) = likely real image
function computeHistogramEntropy(buffer: ArrayBuffer): number {
  // JPEG QF stripping via canvas redraw normalizes quality variance
  // Result: 0 (solid) → 8+ bits (complex real image)
}
```

**Signal 2 — Dominant Color Uniformity (O(n), ~10ms)**
```typescript
// If >95% of pixels fall within 3 HSL bins → very likely a placeholder
// Real human photos always have significant background + subject color diversity
function isColorUniform(buffer: ArrayBuffer, threshold = 0.95): boolean
```

**Signal 3 — Edge Density (O(n), ~15ms)**
```typescript
// Real images have rich edge structures (hair, clothing boundaries, skin)
// Placeholder/error images have near-zero edges
// Threshold: Sobel edge magnitude mean > 8 for real images
function hasEdgeStructure(buffer: ArrayBuffer): boolean
```

**Signal 4 — Semantic Classification via Vision Model (150–500ms, ~$0.0001/image)**
```typescript
// Use Gemini Flash (already in use) to classify the output image
const prompt = `Analyze this image. Is this:
A) A real photograph of a person wearing clothing (VALID)
B) A solid-color placeholder, error image, or blank image (INVALID)
C) An obviously corrupted or distorted image (INVALID)

Respond with exactly one word: VALID or INVALID`

// This catches edge cases that heuristics miss
async function isSemanticallyValidImage(imageUrl: string): Promise<boolean>
```

**Decision Matrix:**
```
IF entropy < 2.5             → REJECT (error placeholder)
ELSE IF color_uniformity > 95% → REJECT (solid color)
ELSE IF edge_density < threshold → REJECT (flat/corrupt)
ELSE IF vision_model says INVALID → REJECT (corrupt/placeholder)
ELSE → ACCEPT for further guards
```

**Implementation location:** `supabase/functions/process-tryon/index.ts`, after line where `aiResultImageUrl` is resolved. Insert before the Identity Lock Guard call.

**Pros:**
- Low latency: ~30–80ms for all signals combined (Vision API adds 150–500ms only on borderline cases)
- No new infrastructure — runs on existing Edge Function
- Zero additional API cost for the 3 heuristic signals
- Vision API call is the same model already used for identity/garment guards

**Cons:**
- Heuristic thresholds may need tuning as the AI models evolve
- Vision API call adds ~200–500ms to P99 latency on edge cases
- Not a 100% guarantee — heuristics can be fooled by some generated images

---

### 3.2 Hardened Identity Lock Guard

#### Problem
The current `identity_lock_guard.ts` uses a free-form text prompt to Gemini Flash expecting "MATCH" or "MISMATCH". This is fragile because:
1. The model sometimes returns "Match" (capitalization), "MATCH!", or surrounding text
2. There's no confidence score — borderline cases always resolve one way
3. No quantitative metric to compare against future model changes
4. Refinement pass is a single regeneration with the same fragile logic

#### Solution: Structured Prompt + Quantitative Face Embedding Fallback

**Step 1 — Fix the prompt parsing (30-min fix, immediate improvement):**
```typescript
// Instead of regex /MATCH|MISMATCH/ — use a structured JSON response
const response = await callGeminiVision({
  image: resultImage,
  prompt: `You are a quality control system for AI-generated fashion images.
Compare the person in IMAGE A (original) to IMAGE B (generated result).

Does IMAGE B show the SAME person as IMAGE A?
Consider: face shape, skin tone, hair color/style, body proportions.

Respond with ONLY valid JSON:
{
  "verdict": "MATCH" | "MISMATCH" | "UNCERTAIN",
  "confidence": 0.0-1.0,
  "reason": "brief explanation"
}`
});
// Parse JSON — no more regex fragility
```

**Step 2 — Add face embedding comparison for ambiguous cases (Phase 1B):**

When `verdict === "UNCERTAIN"` or `confidence < 0.75`, use **face embedding comparison** as a tiebreaker.

**Technology options:**

| Option | Model | Latency | Cost | Accuracy | Integration |
|---|---|---|---|---|---|
| **Face++** (Megvii) | Cloud API | 200–400ms | $0.002/imgs | Excellent (face-specific) | REST API, no GPU needed |
| **Azure Face API** | Cloud API | 200–400ms | ~$1.50/1000 imgs | Excellent | REST API, no GPU needed |
| **DeepFace (self-hosted)** | PyTorch | 500–2000ms | Free (compute) | Good | GPU server required |
| **ArcFace ONNX (self-hosted)** | ONNX Runtime | 50–200ms | Free (compute) | Excellent | GPU server required |
| **Pimeyes (face search)** | Cloud API | 500ms–2s | $0.01–0.05/query | Good | Search-focused, not comparison |

**Recommendation for Phase 1:** Use **Face++ or Azure Face API** as a tiebreaker only. This avoids needing GPU infrastructure while still getting professional-grade face comparison.

```typescript
// In identity_lock_guard.ts
async function verifyIdentityWithFallback(
  originalUrl: string,
  resultUrl: string
): Promise<{ match: boolean; confidence: number; source: 'vision' | 'face_api' }> {

  // Step 1: Fast vision check (existing logic, hardened)
  const visionResult = await callGeminiVisionStructured(originalUrl, resultUrl);

  if (visionResult.verdict === 'MATCH' && visionResult.confidence >= 0.85) {
    return { match: true, confidence: visionResult.confidence, source: 'vision' };
  }
  if (visionResult.verdict === 'MISMATCH' && visionResult.confidence >= 0.85) {
    return { match: false, confidence: visionResult.confidence, source: 'vision' };
  }

  // Step 2: Face embedding tiebreaker (ambiguous cases)
  const faceApiResult = await compareFaceEmbeddings(originalUrl, resultUrl);
  // faceApiResult.similarity: 0.0–1.0

  if (faceApiResult.similarity >= 0.68) { // Face++ similarity threshold
    return { match: true, confidence: faceApiResult.similarity, source: 'face_api' };
  } else {
    return { match: false, confidence: faceApiResult.similarity, source: 'face_api' };
  }
}
```

**Face++ vs Azure Face — Decision:**

| Criteria | Face++ | Azure Face |
|---|---|---|
| Free tier | 1000 calls/month free | 30K calls/month free (F0 tier) |
| Per-call cost | ~$0.001–0.002 | ~$0.0015 (beyond free) |
| Similarity score | Native 0–1 | Native 0–1 |
| Ease of Supabase EF | REST, no special deps | REST, no special deps |
| Recommended | ✓ Start with this | ✓ If already Azure shop |

---

### 3.3 Hardened Garment Fidelity Guard

#### Problem
`garment_fidelity_guard.ts` suffers the same prompt-fragility as the identity guard. Additionally, it only checks color — not structural garment features (fit, silhouette, visible garment elements).

#### Solution: Color Histogram Comparison + Color Name Extraction

**Step 1 — Quantitative color histogram (O(n), ~20ms):**

```typescript
// Compare color distribution between reference garment and result garment
// Using CIEDE2000 or simple RGB histogram intersection

function computeColorHistogram(imageBuffer: ArrayBuffer): ColorHistogram {
  // Convert to LAB color space for perceptual accuracy
  // Compute 3D histogram (L × a × b), 16 bins each = 4096 total bins
  // Returns normalized probability distribution
}

function histogramIntersection(h1: ColorHistogram, h2: ColorHistogram): number {
  // Returns 0 (completely different) → 1 (identical)
  return sum(min(h1.bin[i], h2.bin[i])) // Bhattacharyya-inspired
}
```

**Threshold:** `intersection < 0.45` → hard mismatch → refund

**Step 2 — Dominant color name comparison:**

```typescript
// Use Gemini Flash to extract "the dominant color name" from both images
// Compare color names (not hex codes) — e.g., "Navy blue" vs "Royal blue" → ACCEPT
// but "Navy blue" vs "Coral red" → MISMATCH

const [refColors, resultColors] = await Promise.all([
  extractDominantColors(referenceGarmentImage),
  extractDominantColors(resultGarmentRegion)
]);

const colorMatch = colorsMatchSemantically(refColors, resultColors);
// "Sage green" ≈ "Olive green" → true
// "Sage green" vs "Crimson" → false
```

**Step 3 — Guard chain:**

```
Histogram Intersection ≥ 0.65 → ACCEPT (color match)
Histogram Intersection 0.45–0.65 → Color name check → proceed
Histogram Intersection < 0.45 → MISMATCH → refund
```

**Pros:**
- Fast: all histogram computation is pure JS, no API calls for color
- Deterministic: no LLM prompt parsing issues
- Complements existing visual guard (keeps the Gemini check as a backup)

**Cons:**
- Histogram comparison is color-only — doesn't catch fit/structural garment issues
- Phase 2 addresses structural garment validation

---

## 4. Phase 2: Production-Grade Validation

### 4.1 Hallucination & Artifact Detection

#### Problem
Current pipeline has **no detection whatsoever** for:
- Extra limbs (3+ arms, 3+ legs)
- Melting/deformed hands and feet
- Anatomically impossible body proportions
- Floating/clipped clothing items
- Face duplication or distortion beyond identity drift

#### Solution: LLM-as-a-Judge (Vision) + Structural Anomaly Detector

**Option A — LLM-as-a-Judge (Recommended for Phase 2)**

Use the **same Gemini Flash model** already in use, with a structured artifact detection prompt:

```typescript
const ARTIFACT_DETECTION_PROMPT = `You are an expert quality control system for AI-generated fashion photos.

Inspect IMAGE B carefully for any of the following defects:
1. Anatomical errors: extra limbs, missing limbs, deformed hands/feet, fused fingers, extra heads
2. Body distortion: unnaturally elongated/shrunk body parts, asymmetric limbs
3. Floating elements: clothing not touching body, disconnected sleeves, floating accessories
4. Blending errors: clothing that appears painted on without proper fabric folds, visible seams that don't match garment
5. Background artifacts: person merged with background, extra body parts merged with objects
6. Face issues: duplicated faces on one head, face partially missing

Respond with ONLY valid JSON:
{
  "has_artifact": true/false,
  "artifact_types": ["LIST", "OF", "TYPES"] // empty if no artifacts
  "severity": "none"/"minor"/"moderate"/"severe",
  "description": "specific description of what is wrong"
}
`;

// Cost: ~$0.0002–0.0008 per image via OpenRouter
// Latency: 1–3s via OpenRouter
// Runs AFTER AI generation, BEFORE result is returned to user
```

**Why this works better than specialized models:**
- Gemini Flash is multimodal — it sees the full image context
- Can identify "this looks wrong" holistically, not just pixel patterns
- Updated for free when Google improves the base model
- Single API call, no model hosting required

**Performance data (estimated via OpenRouter pricing):**
- Gemini Flash input + output ~1500 tokens: ~$0.0003/image
- 1000 generations/month = $0.30/month in validation cost
- Latency: 1–3 seconds added to each generation

**Option B — Specialized Artifact Detection Models (Optional / Defense-in-Depth)**

For defense-in-depth, consider running a lightweight specialized model alongside the LLM judge:

| Model | Purpose | Size | Latency | Notes |
|---|---|---|---|---|
| **CLIP** (OpenAI) | Detect "unusual" images via embedding anomaly | 150MB | 50–200ms | Compare img embedding to "normal fashion photo" cluster |
| **DINOv2** (Meta) | Self-supervised structural anomaly detection | 300MB | 100–300ms | Detect pixel-level irregularities |
| **Stable Diffusion's NSFW/artifact detector** | Existing pipeline tool | Varies | Fast | Already in use in some SD-based pipelines |
| **BLIP-2** | Image captioning for sanity check | 400MB | 200–400ms | Check if caption is plausible |

**Recommendation:** Deploy Option A (LLM-as-a-Judge) first. It covers 90% of hallucination cases. Add Option B as a defense layer only if production data shows persistent failure modes.

#### Solution: Hallucination Guard Chain

```typescript
async function checkForHallucinations(
  originalUrl: string,
  resultUrl: string,
  clothingImageUrls: string[]
): Promise<HallucinationCheckResult> {

  // Signal 1: Fast heuristic — body part count estimate
  const bodyPartEstimate = await estimateBodyPartsViaVision(resultUrl);
  if (bodyPartEstimate.numPeople !== 1) {
    return { hasArtifact: true, severity: 'severe', reason: 'Multi-person detected' };
  }
  if (bodyPartEstimate.numArms > 2 || bodyPartEstimate.numLegs > 2) {
    return { hasArtifact: true, severity: 'severe', reason: 'Extra limbs detected' };
  }

  // Signal 2: LLM-as-a-judge (primary)
  const llmResult = await callGeminiWithStructuredOutput({
    images: [resultUrl],
    prompt: ARTIFACT_DETECTION_PROMPT
  });

  if (llmResult.has_artifact && llmResult.severity === 'severe') {
    return { hasArtifact: true, severity: 'severe', reason: llmResult.description };
  }

  // Signal 3: Structural similarity (secondary — catches severe distortions)
  const ssim = await computeSSIM(originalUrl, resultUrl); // See 4.2
  if (ssim < 0.25) { // Very low structural similarity despite identity match
    return { hasArtifact: true, severity: 'moderate', reason: 'Severe structural distortion' };
  }

  return { hasArtifact: false, severity: 'none' };
}
```

---

### 4.2 Structural Similarity Scoring (SSIM / DSR)

#### Problem
No quantitative measure of how structurally similar the generated person is to the original. Two images could both pass identity (face matches) but be completely different poses/body shapes.

#### Solution: SSIM + Deep Feature Extraction

**Compute SSIM (Structural Similarity Index Measure):**

```typescript
// SSIM compares luminance, contrast, and structure between two images
// SSIM = 1.0 → identical, SSIM = 0 → completely different
// For fashion VTO: expected SSIM 0.35–0.75 (clothing changes, not identity)

// Implementation: Use `@nicethings/ssim` or `patches-store/ssim` (pure JS)
// No GPU required. ~100–300ms per 512×512 image pair.

async function computeSSIM(originalBuffer: ArrayBuffer, resultBuffer: ArrayBuffer): Promise<number> {
  // 1. Resize both to 256×256 (normalization)
  // 2. Convert to grayscale
  // 3. Compute SSIM with window size 8×8
  return ssim(original, result);
}

// Thresholds (tune with production data):
// SSIM < 0.20 → likely failed generation or wrong person
// SSIM 0.20–0.35 → review manually or flag for re-generation
// SSIM 0.35–0.75 → expected range for good VTO
// SSIM > 0.75 → suspiciously similar (possible copy-paste / not personalized)
```

**Deep Feature Extraction with DINOv2 (Phase 2B — GPU server):**

```typescript
// DINOv2 extracts high-level semantic features (pose, silhouette, composition)
// Embedding distance between original and result:
// - Very low distance (<0.3) → same person, similar pose
// - Medium distance (0.3–0.7) → same person, different pose (expected)
// - High distance (>0.7) → likely different person or severe distortion

import { torch } from 'x/torch'; // or Python microservice call

async function computeDinoV2Similarity(originalUrl: string, resultUrl: string): Promise<number> {
  // Run DINOv2-S/14 on both images (requires GPU)
  // Return cosine similarity of [CLS] token embeddings
  // 512-dim embedding → cosine similarity computation
}
```

**SSIM + DINOv2 hybrid scoring:**

```typescript
function computeIdentityScore(params: {
  ssim: number;
  dinoSimilarity?: number; // optional, available only on GPU server
  faceSimilarity: number;
  visionVerdict: 'MATCH' | 'MISMATCH' | 'UNCERTAIN';
  visionConfidence: number;
}): IdentityScore {

  // Weighted combination
  const visionWeight = 0.3;
  const ssimWeight = 0.25;
  const dinoWeight = 0.25;
  const faceWeight = 0.2;

  const score = (
    (params.visionVerdict === 'MATCH' ? 1 : 0) * params.visionConfidence * visionWeight +
    params.ssim * ssimWeight +
    (params.dinoSimilarity ?? params.ssim) * dinoWeight +  // fallback to SSIM
    params.faceSimilarity * faceWeight
  );

  return {
    score, // 0.0–1.0
    grade: score >= 0.7 ? 'PASS' : score >= 0.5 ? 'REVIEW' : 'FAIL',
    reasons: [] // populated for REVIEW/FAIL cases
  };
}
```

---

### 4.3 CLIP-Based Semantic Consistency Score

#### Problem
CLIP (Contrastive Language-Image Pretraining) can measure semantic similarity between an image and a text description. We can use this to verify the generated image matches the *intent* of the generation.

#### Solution: CLIP Score for Fashion Intent

```typescript
// Use OpenAI CLIP (via API or self-hosted ONNX)
// Cost: Free if self-hosted (ONNX Runtime), ~$0.0001/image via Replicate-hosted

async function computeCLIPScore(
  imageUrl: string,
  textDescription: string  // e.g., "a person wearing a red cotton t-shirt"
): Promise<number> {
  // CLIP encodes both image and text into a shared embedding space
  // cosine similarity of the two embeddings = CLIP score
  // 0 = completely unrelated, 1 = perfect match
  return clip.cosineSimilarity(imageUrl, textDescription);
}

// Example thresholds:
// CLIP score > 0.28 → image semantically matches text description
// CLIP score < 0.20 → generated image doesn't match the clothing intent
// (Thresholds calibrated empirically on fashion domain)

async function checkFashionIntent(
  resultUrl: string,
  clothingDescriptions: string[]  // from garment_fidelity_guard metadata
): Promise<{ pass: boolean; score: number }> {
  const description = `a person wearing ${clothingDescriptions.join(' and ')}`;
  const score = await computeCLIPScore(resultUrl, description);
  return { pass: score >= 0.25, score };
}
```

**CLIP Deployment Options:**

| Option | Cost | Latency | Best For |
|---|---|---|---|
| **Replicate CLIP API** | ~$0.001/image | 300–800ms | Quick integration, no infra |
| **Self-hosted ONNX (GPU server)** | Free (compute only) | 30–100ms | High-volume production |
| **CLIP-as-Service (Banana/Modal)** | ~$0.0002/image | 50–150ms | Custom deployment, cost efficiency |

---

## 5. Implementation Architecture

### 5.1 Infrastructure Decision

| Option | Pros | Cons | Cost | Best For |
|---|---|---|---|---|
| **Supabase Edge Functions (current)** | No new infra, auto-scales, free tier | 50MB memory limit, no GPU, cold starts 200–500ms | Free (included) + AI API costs | Phase 1 — all heuristic + vision guards |
| **Dedicated GPU Server** | Fast CLIP/DINOv2, full control, no cold starts | DevOps overhead, cost, maintenance | $100–500/month (e.g., AWS g4dn.xlarge) | Phase 2B — embedding models |
| **Third-Party API (Replicate/Custom)** | Zero infra, managed scaling | Vendor lock-in, latency per call, cost per image | $0.001–0.01/image | Phase 2A — managed model serving |
| **Cloud GPU Functions (Modal/CentML)** | GPU on-demand, pay-per-second | Setup complexity, network overhead | $0.0001–0.001/second | Burst GPU workloads |

**Recommendation:**
- **Phase 1:** Supabase Edge Functions only — all heuristics + Face API + Gemini Flash guards
- **Phase 2A:** Add GPU server for DINOv2 + CLIP (self-hosted ONNX for cost efficiency)
- **Phase 2B:** Keep Supabase EF as orchestration layer, GPU server as compute worker

### 5.2 Recommended Guard Execution Order

```
AI Result Received (aiResultImageUrl resolved)
  │
  ▼
[Guard 1] error_image_detector.ts     ── REJECT ──► Auto-refund (ERROR_IMAGE)
  │  (Entropy + Color Uniformity + Edges + Vision classification)
  │  ~30–80ms
  ▼
[Guard 2] hallucination_guard.ts       ── REJECT ──► Auto-refund (HALLUCINATION)
  │  (LLM artifact detection + body part count)
  │  ~1–3s (async, parallelizable)
  ▼
[Guard 3] identity_lock_guard.ts       ── REJECT ──► Auto-refund (IDENTITY_DRIFT)
  │  (Structured vision + Face++ fallback)
  │  ~500ms–2s
  ▼
[Guard 4] garment_fidelity_guard.ts    ── REJECT ──► Auto-refund (GARMENT_MISMATCH)
  │  (Histogram + color name + visual check)
  │  ~500ms–1s
  ▼
[Guard 5] clip_intent_guard.ts          ── FLAG  ──► Warning tag (low confidence)
  │  (CLIP score vs. clothing description)
  │  ~300ms–1s (GPU server call)
  ▼
[Guard 6] structural_guard.ts           ── FLAG  ──► Re-generate (SSIM < threshold)
     (SSIM + DINOv2 similarity)
     ~200ms–500ms
  ▼
  PASS → Storage Upload → DB Update → Response to client
```

**Note:** Guards 2–6 can run **in parallel** (Promise.all) since they only read `aiResultImageUrl`. Only Guard 1 must run synchronously first (fastest rejection path).

### 5.3 Sequence Diagram (Full Pipeline with Verification)

```mermaid
sequenceDiagram
    participant SW as Service Worker<br/>(process_tryon.js)
    participant EF as Supabase Edge Fn<br/>(process-tryon)
    participant OpenRouter as OpenRouter API
    participant Replicate as Replicate API
    participant Vision as Gemini Flash<br/>(Vision Guard)
    participant FaceAPI as Face++ / Azure<br/>(Face Embedding)
    participant ClipSvc as CLIP Service<br/>(GPU Server)
    participant Storage as Supabase<br/>Storage

    rect rgb(220, 240, 220)
        Note over SW,EF: PHASE 1 — Quick Wins (No new infra)
    end

    SW->>EF: POST /functions/v1/process-tryon<br/>(model_image, clothing_images, quality)
    EF->>EF: Auth JWT → Rate Limit → Deduct Gems → Cache Check
    EF->>EF: Image Upload to Storage

    alt Cache Hit
        EF-->>SW: { success: true, result_image_url, from_cache: true }
    else Cache Miss
        EF->>OpenRouter: callOpenRouter(base64 images + prompt)
        Note over OpenRouter: Primary AI Generation

        alt OpenRouter Success (200 + base64)
            OpenRouter-->>EF: { base64_image_data }
        else OpenRouter Failure / Timeout
            EF->>Replicate: createReplicatePrediction()
            Replicate-->>EF: { prediction_id }
            loop Poll every 2s (max 120s)
                EF->>Replicate: getPredictionStatus(prediction_id)
                Replicate-->>EF: { status: "succeeded" / "failed" }
            end
            alt Replicate Succeeded
                Replicate-->>EF: { output_url }
            else Replicate Failed / Timeout
                EF-->>SW: { success: false, error: "AI_PROCESSING_FAILED" }
                EF->>EF: refund_gems_atomic()
            end
        end

        rect rgb(240, 220, 220)
            Note over EF,FaceAPI: GUARD 1 — Error Image Detection (SYNC, ~50ms)
            EF->>EF: computeHistogramEntropy(resultBuffer)
            EF->>EF: computeColorUniformity(resultBuffer)
            EF->>EF: computeEdgeDensity(resultBuffer)
            alt Heuristic indicates error image
                EF->>EF: refund_gems_atomic()
                EF-->>SW: { success: false, error: "ERROR_IMAGE" }
            end
        end

        rect rgb(230, 240, 255)
            Note over EF,FaceAPI: GUARD 2 — Hallucination Detection (ASYNC, parallel, ~2s)
            EF->>Vision: analyzeImage(resultUrl, ARTIFACT_DETECTION_PROMPT)
            EF->>FaceAPI: estimateBodyParts(resultUrl)
            Note over Vision,FaceAPI: Runs in parallel with other guards

            alt Artifact detected (severity: severe)
                EF->>EF: refund_gems_atomic()
                EF-->>SW: { success: false, error: "HALLUCINATION", details }
            end
        end

        rect rgb(255, 240, 230)
            Note over EF,FaceAPI: GUARD 3 — Identity Lock (ASYNC, ~500ms–2s)
            EF->>Vision: structuredIdentityCheck(originalUrl, resultUrl)
            Note over Vision: { verdict, confidence, reason }

            alt Uncertain + low confidence (<0.75)
                EF->>FaceAPI: compareFaces(originalUrl, resultUrl)
                FaceAPI-->>EF: { similarity: 0.0–1.0 }

                alt FaceAPI similarity ≥ 0.68
                    Note over EF: PASS — face match confirmed
                else FaceAPI similarity < 0.68
                    EF->>EF: refund_gems_atomic()
                    EF-->>SW: { success: false, error: "IDENTITY_DRIFT" }
                end
            end
        end

        rect rgb(240, 255, 240)
            Note over EF,ClipSvc: GUARD 4 — Garment Fidelity (ASYNC, ~500ms)
            EF->>Vision: garmentFidelityCheck(refGarmentUrl, resultUrl)
            EF->>EF: computeColorHistogram(refGarmentBuffer, resultGarmentBuffer)

            alt Hard mismatch (histogram < 0.45 OR vision says hard)
                EF->>EF: refund_gems_atomic()
                EF-->>SW: { success: false, error: "GARMENT_MISMATCH" }
            end
        end

        rect rgb(250, 240, 255)
            Note over EF,ClipSvc: GUARD 5 — CLIP Intent Score (ASYNC, ~300ms, Phase 2)
            EF->>ClipSvc: computeCLIPScore(resultUrl, "person wearing {clothes}")
            ClipSvc-->>EF: { score: 0.0–1.0 }

            alt Score < 0.25
                Note over EF: Flag as low-confidence warning<br/>(not a refund, just tag)
            end
        end

        EF->>Storage: uploadResult(resultBuffer)
        EF->>EF: UPDATE tryon_history SET status='completed', result_image_url

        EF-->>SW: { success: true, result_image_url, quality_warnings? }
    end

    SW->>SW: validateTryOnResult() [client-side load check]
    alt Image fails to load on client
        SW->>EF: GET /functions/v1/get-tryon-status
        EF-->>SW: Current status from DB
    end
```

---

## 6. Error Codes Extension

Add to the existing error code system in `process-tryon/index.ts`:

| New Code | Guard Trigger | Action | Phase |
|---|---|---|---|
| `ERROR_IMAGE` | Guard 1 — Entropy/Uniformity/Edge heuristics | Auto-refund | 1 |
| `HALLUCINATION` | Guard 2 — LLM artifact detection | Auto-refund | 1 |
| `IDENTITY_DRIFT` | Guard 3 — Vision + Face API mismatch | Auto-refund | 1 |
| `GARMENT_MISMATCH` | Guard 4 — Histogram + vision mismatch | Auto-refund | 1 |
| `LOW_INTENT_SCORE` | Guard 5 — CLIP score below threshold | Warning tag only | 2 |
| `STRUCTURAL_DISTORTION` | Guard 6 — SSIM/DINOv2 below threshold | Flag for re-generation | 2 |

---

## 7. Latency & Cost Analysis

### 7.1 Latency Breakdown (Per Guard)

| Guard | Method | Latency (P50) | Latency (P99) | Blocking? |
|---|---|---|---|---|
| Guard 1 — Error Image | Heuristics (JS) | 30ms | 80ms | **Yes** (sync first) |
| Guard 2 — Hallucination | Gemini Flash Vision | 800ms | 2,500ms | No (parallel) |
| Guard 3 — Identity | Gemini Flash + Face API | 600ms | 2,000ms | No (parallel) |
| Guard 4 — Garment | Histogram (JS) + Vision | 400ms | 1,200ms | No (parallel) |
| Guard 5 — CLIP Intent | CLIP (GPU server) | 150ms | 400ms | No (parallel) |
| Guard 6 — Structural | SSIM (JS) + DINOv2 (GPU) | 200ms | 800ms | No (parallel) |

**Total added latency (worst case, sequential):** ~2,500ms
**Total added latency (all guards parallel after Guard 1):** ~800ms P50, ~2,500ms P99
**Perceived impact on user:** Minimal — guards run **server-side** after AI generation completes. AI generation itself is 5–30s. Guards add ~0.8–2.5s to server processing time, which is not user-facing.

### 7.2 Cost Breakdown (Per Generation)

| Guard | Method | Cost/Generation | 10K Generations/Month |
|---|---|---|---|
| Guard 1 — Error Image | Pure JS | $0 | $0 |
| Guard 2 — Hallucination | Gemini Flash Vision (~1500 tokens) | $0.0003 | $3.00 |
| Guard 3 — Identity | Gemini Flash Vision (~800 tokens) + 1 Face API call | $0.0002 + $0.002 | $22.00 |
| Guard 4 — Garment | Gemini Flash Vision (~800 tokens) | $0.0002 | $2.00 |
| Guard 5 — CLIP Intent | Self-hosted ONNX | $0 (compute only) | ~$5–20 (GPU compute) |
| Guard 6 — Structural | SSIM (JS, free) + DINOv2 (GPU) | $0 + GPU cost | ~$5–15 (GPU compute) |
| **Total** | | **~$0.0027 + GPU** | **~$37–62/month** |

**Note:** At 10K generations/month, the Phase 1 additional cost is ~$27/month. Phase 2 adds ~$10–35/month in GPU compute (depending on usage). This is negligible compared to the AI generation cost (~$0.02–0.10/generation × 10K = $200–1,000/month).

---

## 8. Implementation Roadmap

### Phase 1 — Quick Wins (Weeks 1–3)

| # | Task | Status | Files Changed | Dependencies |
|---|---|---|---|---|
| 1.1 | Implement `error_image_detector.ts` (entropy, uniformity, edge density) | ✅ Done | `lib/error_image_detector.ts` | None |
| 1.2 | Add semantic classification to Guard 1 (Gemini Flash INVALID/VALID) | ✅ Done | `lib/error_image_detector.ts` | Task 1.1 |
| 1.3 | Harden `identity_lock_guard.ts` — structured JSON output | ✅ Done | `lib/identity_lock_guard.ts` | None |
| 1.4 | Integrate Face++ / Azure Face as identity tiebreaker | ✅ Done | `lib/identity_lock_guard.ts` | Face++ / Azure account |
| 1.5 | Harden `garment_fidelity_guard.ts` — histogram + color name | ✅ Done | `lib/garment_fidelity_guard.ts` | None |
| 1.6 | Wire Guard 1 into `process-tryon/index.ts` execution chain | ✅ Done | `process-tryon/index.ts` | Tasks 1.1–1.2 |
| 1.7 | Add new error codes to client + service worker | ✅ Done | `call_edge_with_retry.js`, `process_tryon.js`, `handle_tryon_processing.js` | Tasks 1.1–1.6 |
| 1.8 | Document and validate Face API env vars | ✅ Done | `identity_lock_guard.ts`, Supabase project settings | Task 1.4 |
| 1.9 | Unit tests + integration tests for all new guards | ✅ Done | `tests/` | All above |

### Phase 1 Operational Setup

Set these Supabase Edge Function environment variables before relying on the Face API tiebreaker in production:

```bash
FACE_API_PROVIDER=facepp
FACEPP_API_KEY=<facepp-api-key>
FACEPP_API_SECRET=<facepp-api-secret>
```

Azure Face API is also supported:

```bash
FACE_API_PROVIDER=azure
AZURE_FACE_KEY=<azure-face-key>
AZURE_FACE_ENDPOINT=<azure-face-endpoint>
```

`FACE_API_PROVIDER` defaults to `facepp`. If the selected provider is missing required credentials, `identity_lock_guard.ts` treats Face API as unconfigured and keeps the vision-only identity decision path.

### Phase 2 — Production Grade (Weeks 4–8)

| # | Task | Effort | Files Changed | Dependencies |
|---|---|---|---|---|
| 2.1 | Implement `hallucination_guard.ts` (LLM-as-judge) | 2 days | `lib/hallucination_guard.ts`, `process-tryon/index.ts` | Task 1.1 |
| 2.2 | Deploy GPU server with DINOv2 + CLIP ONNX | 3 days | Infrastructure (new) | Cloud GPU VM |
| 2.3 | Implement `structural_guard.ts` (SSIM + DINOv2) | 3 days | `lib/structural_guard.ts`, GPU server code | Task 2.2 |
| 2.4 | Implement `clip_intent_guard.ts` | 2 days | `lib/clip_intent_guard.ts`, GPU server code | Task 2.2 |
| 2.5 | Parallelize all guards (after Guard 1) | 2 days | `process-tryon/index.ts` | Tasks 2.1–2.4 |
| 2.6 | Tune all thresholds from production data | Ongoing | Guard configs | Phase 1 deployed |
| 2.7 | Add guard metrics to `tryon_history` + observability dashboard | 2 days | `process-tryon/index.ts`, DB migration | None |

---

## 9. Open Questions & Risks

1. ~~Face++ vs Azure Face:~~ **RESOLVED** — Both providers are now wired in. Set `FACE_API_PROVIDER=facepp` (recommended) or `azure` via Supabase Edge Function environment variables. Requires `FACEPP_API_KEY` + `FACEPP_API_SECRET` OR `AZURE_FACE_KEY` + `AZURE_FACE_ENDPOINT`.

2. **Guard thresholds:** The SSIM/entropy/histogram thresholds proposed in this document are based on general knowledge. They **must be tuned against production data** — generate 100 known-good and 50 known-bad images, then plot the score distributions to find optimal cutoffs.

3. **Latency vs. accuracy tradeoff:** Running all guards in parallel maximizes speed but increases cost (all vision calls fire regardless). Consider a **cascade mode**: run Guard 1 → if pass, run Guards 2–6 in parallel → aggregate results. This avoids firing expensive guards on obvious failures.

4. **Guard failure rate monitoring:** `guard_results` is now included in every response and persisted to `tryon_history`. Add guard-outcome metrics to the DB and a lightweight dashboard. High `HALLUCINATION` or `ERROR_IMAGE` rates indicate upstream AI model degradation — critical operational signal.

5. **False positive rate:** Guards that are too strict will trigger unnecessary refunds, degrading revenue. Recommend: start with conservative thresholds (high recall, lower precision), then tighten based on production false-positive data.

6. **Phase 2 GPU server cost:** DINOv2 + CLIP ONNX on a g4dn.xlarge (AWS) costs ~$0.50–0.80/hour on-demand. Use spot instances for 60–70% savings. Expected usage: ~3–5 hours/month for 10K generations = ~$2–4/month.

7. **New Supabase Edge Function environment variables** (required for Phase 1):
   - `FACE_API_PROVIDER` — `'facepp'` (recommended) or `'azure'`
   - `FACEPP_API_KEY` + `FACEPP_API_SECRET` — Face++ developer credentials (free tier: 1000 calls/month)
   - `AZURE_FACE_KEY` + `AZURE_FACE_ENDPOINT` — Azure Face API credentials (free tier: 30K calls/month)
   - Face API is **optional** for Phase 1 — if not configured, identity guard falls back to vision-only with conservative "no match = refund" behavior

---

## Appendix A — File Change Summary

```
supabase/functions/lib/
  error_image_detector.ts          [NEW] Entropy + uniformity + edge + vision classification
  hallucination_guard.ts           [NEW] LLM-as-judge artifact detection
  structural_guard.ts              [NEW] SSIM + DINOv2 similarity scoring
  clip_intent_guard.ts             [NEW] CLIP score vs. clothing description
  identity_lock_guard.ts           [MOD] Structured JSON output + Face API fallback
  garment_fidelity_guard.ts        [MOD] Histogram + color name addition

supabase/functions/process-tryon/
  index.ts                         [MOD] Insert guards in execution chain

supabase/migrations/
  00XX_add_guard_metrics.sql       [NEW] Add guard_outcome columns to tryon_history

tests/
  error_image_detector.test.ts     [NEW]
  hallucination_guard.test.ts      [NEW]
  identity_lock_guard.test.ts      [MOD]
  garment_fidelity_guard.test.ts   [MOD]
  call_edge_guard_errors.test.js   [NEW] Guard metadata passthrough from Edge errors
  process_tryon_guard_error_passthrough.test.js [NEW] Background guard error passthrough
  handle_tryon_guard_errors.test.js [NEW] Sidebar guard refund/balance handling
  identity_lock_face_api_config.test.js [NEW] Face API env config coverage
```

---

## Appendix B — Technology Quick Reference

| Need | Recommended Tool | Free Tier | Latency | Notes |
|---|---|---|---|---|
| Face comparison | Face++ Compare API | 1000/month | 200ms | Best accuracy/price for Phase 1 |
| Artifact detection | Gemini Flash (OpenRouter) | N/A (pay-per-token) | 800ms | Already in use — extend prompt |
| Structural similarity | SSIM.js (pure JS) | Free | 200ms | No infra needed |
| Semantic similarity | CLIP (self-hosted ONNX) | Free | 30–100ms | Requires GPU server (Phase 2) |
| Deep features | DINOv2 (self-hosted ONNX) | Free | 50–200ms | Requires GPU server (Phase 2) |
| Error/placeholder images | Entropy + Histogram (JS) | Free | 30ms | No API call needed |
| Color comparison | CIEDE2000 / RGB histogram (JS) | Free | 20ms | No API call needed |
