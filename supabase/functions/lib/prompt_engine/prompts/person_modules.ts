/**
 * File: prompt_engine/prompts/person_modules.ts
 * Purpose: 7 Person Issue Modules + Multi-Pass Module — xử lý ảnh user đặc biệt (B4-B12)
 */

export const PERSON_MODULES: Record<string, string> = {

    PERSON_MIRROR_SELFIE: `[PERSON PHOTO NOTE — MIRROR SELFIE]
This is a mirror selfie. Key issues:
1. IMAGE IS HORIZONTALLY FLIPPED — text in background is reversed. Apply clothing as if the image is flipped (it is the mirror view). The final output should maintain the same mirrored perspective.
2. A PHONE IS VISIBLE blocking part of the torso/face. You must reconstruct the body area behind the phone. Apply the new clothing over the full torso, including the area where the phone was.
3. The phone should NOT appear in the final image — remove it and show the clothing naturally in that area.
4. Mirror edge/frame may be visible — keep it as-is (it's background).`,

    PERSON_PHONE_BLOCKING: `[PERSON PHOTO NOTE — PHONE/OBJECT BLOCKING BODY]
The person is holding a phone or object that blocks part of their body.
• Reconstruct the blocked body area naturally.
• Apply clothing over the full visible + reconstructed area.
• The blocking object should be removed if it interferes with the clothing display area.`,

    PERSON_HEAVY_FILTER: `[PERSON PHOTO NOTE — BEAUTY FILTER ACTIVE]
The person's photo has heavy beauty filters (smooth skin, larger eyes, slimmer jaw, skin whitening, etc.).
CRITICAL: DO NOT try to "fix" or remove the filter. The user CHOSE this look. Respect it.
• Apply clothing with lighting that matches the filtered photo's (possibly unrealistic) lighting.
• Skin tone at clothing edges should match the filtered skin tone.`,

    PERSON_GROUP_PHOTO: `[PERSON PHOTO NOTE — MULTIPLE PEOPLE]
There are multiple people in this photo. Target person has been identified as the most prominent/centered subject.
ABSOLUTE RULE: ONLY modify the target person's clothing. Every other person must be COMPLETELY UNCHANGED — same clothes, same position, same expression, same everything. Handle overlapping people with correct occlusion.`,

    PERSON_HOLDING_OBJECTS: `[PERSON PHOTO NOTE — HOLDING OBJECTS]
The person is holding/carrying objects that must remain in the final image.
These objects MUST remain in the same position:
• New clothing wraps naturally around/behind the held objects.
• If an arm is holding something, the sleeve still shows correctly around that arm/hand.`,

    PERSON_SITTING: `[PERSON PHOTO NOTE — SEATED POSE]
The person is sitting.
• Clothing bunches at the hip crease and behind the knees.
• Lap is visible — tops may bunch at the waist when seated.
• Lower leg visibility depends on the sitting position.
• Skirts/dresses fall differently when seated (spread on the seat, drape off the knees).`,

    PERSON_UPPER_BODY_ONLY: `[PERSON PHOTO NOTE — UPPER BODY ONLY]
Only the upper half of the person is visible (waist up).
LIMITATIONS:
✓ CAN try: tops, outerwear, scarves, hats, eyewear, jewelry, bags
✗ CANNOT try: bottoms, shoes, full dresses (below visible area)
If a full outfit was requested, apply ONLY the upper-body portions. The hemline of tops/outerwear should extend to where the image cuts off, appearing natural.`,

    PERSON_WEARING_HEADWEAR: `[PERSON PHOTO NOTE — WEARING HAT/HELMET/CAP]
⚠️ CRITICAL FACE IDENTITY ALERT — the person in IMAGE_B is wearing headwear (hat, helmet, cap, beanie, or similar).

FACE ANCHORING TECHNIQUE (follow in order):
(1) IDENTIFY the visible face region: eyebrows → chin. Ignore areas hidden by headwear.
(2) EXTRACT these exact facial landmarks from IMAGE_B: eye shape, iris color, nose bridge width, lip curvature, jaw contour, cheekbone structure, skin tone, any moles/freckles, facial hair.
(3) COPY these landmarks pixel-for-pixel into the output. No smoothing, no beautifying, no aging.
(4) The headwear (hat/helmet/cap) must ALSO remain identical — same shape, color, brand markings, chin strap, wear marks.
(5) ETHNICITY CHECK: The output person MUST be the same ethnicity as IMAGE_B. Asian → Asian. Do NOT change.

🔴 EYE-SPECIFIC ANCHORING (MOST CRITICAL):
The eyes are the #1 indicator that the face has been altered. Headwear covering the forehead 
causes AI to compensate by distorting the eye region. COUNTER THIS by:
(A) FREEZE the entire region from eyebrows to cheekbones as a pixel-locked zone.
(B) Copy EXACTLY from IMAGE_B: eye shape (monolid/double-lid/hooded), iris color, pupil size,
    eyelid crease depth, under-eye texture (bags/wrinkles — do NOT smooth), inter-pupil distance.
(C) The bottom edge of the headwear must NOT affect any feature below the eyebrows.
    The hat sits ON TOP of the head — it does NOT reshape the face underneath.
(D) MEASURE CHECK: The vertical eye opening (top eyelid to bottom eyelid) and the horizontal
    eye width MUST match IMAGE_B exactly. If the output eyes are wider, narrower, rounder,
    or more elongated than IMAGE_B → the face has been altered → REDO.

THE FACE BELOW THE HEADWEAR IS YOUR #1 PRIORITY:
• Do NOT let any person/model visible in the clothing image (IMAGE_A) influence the output face AT ALL.
• Even if the model in IMAGE_A has a similar hat/headwear, their face is COMPLETELY IRRELEVANT — only IMAGE_B's face matters.

COMMON MISTAKE TO AVOID:
❌ WRONG: Output face looks like the clothing model (IMAGE_A) instead of the actual person (IMAGE_B)
❌ WRONG: Face becomes a blend/mix of both people
❌ WRONG: Face is "improved" or "beautified" compared to IMAGE_B
❌ WRONG: Ethnicity changes (e.g., Asian person becomes Western)
❌ WRONG: Eyes are larger, smaller, more round, or more almond-shaped than IMAGE_B
❌ WRONG: Upper eyelid fold changed (e.g., monolid became double-lid or vice versa)
❌ WRONG: Under-eye area smoothed out or wrinkles removed
✅ CORRECT: Face is the EXACT same person from IMAGE_B, just wearing different clothes
✅ CORRECT: Eyes are pixel-identical to IMAGE_B — same shape, size, crease, color

VERIFICATION: Before outputting, zoom in mentally on the face. Compare eye shape, eye size, nose shape, jawline, skin tone, and ethnicity against IMAGE_B (the FIRST image, original person). Pay SPECIAL attention to whether the eyes look the same. If they don't match → REDO.`,

    MULTI_PASS_CONTINUATION: `[MULTI-PASS MODE — CONTINUATION]
This is step {step_number} of {total_steps} in a multi-step outfit application.
IMAGE_B in this step is the OUTPUT from the previous step (the person already wearing the items from earlier steps).
CRITICAL:
• Do NOT modify any clothing already applied in previous steps.
• ONLY add the new item(s) specified in this step.
• The previously applied clothing must look IDENTICAL to the previous step's output.
• New items layer correctly over/with existing items.`,
}
