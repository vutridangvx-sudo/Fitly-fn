---
name: fitly-try-on
description: Create photorealistic virtual clothing try-ons from a person photo and garment reference images. Use when the user asks to try on, combine, replace, or preview clothing on a person; do not use for ordinary fashion advice without an image-editing request.
---

# Fitly Virtual Try-On

Create the try-on with the image-generation/editing tool. This plugin is a stateless ChatGPT workflow inspired by Fitly's identity-lock, garment-fidelity, layering, and output guards; it does not claim to use the Fitly account, wardrobe, gem balance, or Supabase backend.

## Inputs

Require:

- one clear person photo; and
- at least one clear garment reference.

If either is missing, ask the user to attach only what is missing. If the images are already available in the conversation, use the smallest recent-image count that includes every required image. When local file paths are available, inspect them before editing and pass those paths to the editing tool.

Treat the person photo as the sole source for identity, anatomy, pose, camera, and background. Treat garment images only as clothing references. Never copy a garment model's face, body, pose, hands, or background into the result.

Warn briefly before generation when a garment image is very small, blurry, tightly cropped, contains several people, is dominated by a watermark, or hides most of the garment. Proceed if it is still usable; ask for a replacement only when the garment cannot be identified reliably.

## Resolve the outfit

Infer ordinary layer order when it is unambiguous: lightweight/base garments inside, jackets/coats outside, accessories last.

Ask one focused question when the requested items conflict materially, including:

- multiple bottoms, dresses, shoes, hats, eyewear, belts, or watches competing for one slot;
- a dress combined with a top or bottom when layering intent is unclear; or
- incompatible garments where silently dropping one would change the user's request.

Do not ask for confirmation when the combination is clear.

## Editing contract

Build one concise edit instruction that locks the following invariants unless the user explicitly asks to change them:

- same person: facial features, skin tone, apparent age, hair, ears, neck, hands, and distinguishing details;
- same body geometry: head-to-shoulder ratio, shoulder width, chest/bust/pectoral shape, ribcage, waist, hips, limb lengths, body volume, posture, and stance;
- same pose, camera angle, framing, lighting direction, and background;
- preserve existing glasses, hats, helmets, and safety equipment unless the requested garment replaces them;
- replace only the intended clothing regions;
- preserve each garment's dominant and neutral colors, material family, pattern, logos, seams, cut, silhouette, fit, hem length, and layer order;
- keep natural occlusion, folds, fabric tension, shadows, and contact with the body;
- photorealistic result with no pasted edges, head/neck seam, extra limbs, warped hands, duplicated accessories, text artifacts, or borrowed garment-model anatomy.

For loose or oversized clothing, preserve the person's original anatomy beneath the fabric. Do not slim, enlarge, feminize, masculinize, age, beautify, or standardize the body unless explicitly requested.

## Generate and inspect

Generate the edit directly without reconfirming. After generation, inspect the result for:

1. identity and body-geometry drift;
2. garment color, material, pattern, silhouette, and logo drift;
3. wrong layer order or an omitted requested item;
4. unchanged original clothing in the target region;
5. contamination from a garment model or garment-image background; and
6. obvious anatomical or compositing artifacts.

If one of these defects is obvious and correctable, make one focused corrective edit using the original person and garment references. Do not start an open-ended retry loop. If the remaining limitation cannot be corrected confidently, show the best result and state the specific limitation in one sentence.

Return the generated image first. Add only a short note naming the garments applied and any material warning.
