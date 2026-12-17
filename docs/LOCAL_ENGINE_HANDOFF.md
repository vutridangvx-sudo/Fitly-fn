# Fitly Local — engineering handoff
Updated 2026-12-17.

Repository: vutridangvx-sudo/Fitly-fn
Working branch: feat/local-neural-engine. Do not merge before acceptance gates pass.

## Product constraints
- Reuse existing licensed solutions before implementing algorithms.
- Existing Chrome sidebar, guest access, no required login/API key/server/Python at runtime.
- No automatic cloud inference or upload of personal photos.
- Use real person and product photos; do not substitute stock avatars or mock outputs.
- Preserve identity, body proportions, garment color, pattern, logo and design.
- Distinguish observed clothing surface from inferred underlying body; relative depth is not metric size.
- Do not claim completion without actual tests.

## Current implementation
MediaPipe pose and selfie segmentation adapters; local garment cutout and conservative sleeveless torso preview; ONNX adapter (no compatible VTON weights installed); Transformers.js Depth Anything V2 Small adapter, FP16 WebGPU/Q8 WASM packaging and sidebar diagnostic.
New CI: .github/workflows/local-depth-validation.yml and scripts/check-local-depth-browser.mjs. Synthetic inference smoke test only; results not yet verified.
Existing preparation scripts need successful execution and license checks.

## Next work in order
1. Inspect GitHub Actions run/logs for current branch head; repair failures in dependency install, packaging, MV3 runtime or tests. Verify true weights, finite nonconstant output and offline request isolation. Record actual results.
2. Add consented/licensed real human photo fixtures and offline pose/parsing/depth end-to-end validation. Check the model revisions/licenses separately.
3. Reuse existing depth/surface/UV solutions (Depth Anything V2, MoGe, DSINE, Three.js; verify browser support and licenses). Build visible-surface geometry with explicit camera/scale uncertainty, mask discontinuities and reject unreliable regions.
4. Estimate underlying body separately, especially loose clothing. Investigate commercially licensed body-shape models; do not infer accurate measurements from one image.
5. Reuse TPS/appearance-flow and garment landmarks where appropriate; fit garment with ease/strain constraints and occlusion-aware compositing. Preserve protected pixels. Do not call a geometric preview a neural VTON.
6. Evaluate suitable actual VTON weights (FASHN VTON as quality reference, browser port not established). Extend garment categories and layering only when verified.
7. Benchmark real photos, multiple poses/body shapes, white garments, logos, patterns, hair/hands, coats and layers. Test low-memory devices, latency, privacy, UI and offline operation. Package installable extension, then review and merge only when gates pass.
