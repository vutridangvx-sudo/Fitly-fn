/**
 * File: prompt_engine/prompts/item_modules.ts
 * Purpose: 12 Item-Specific Garment Guide Modules
 */

export const ITEM_MODULES: Record<string, string> = {

    ITEM_TOP: `[GARMENT GUIDE — UPPER BODY]
Anchor points: shoulders → chest → waist → arm openings.
• Shoulder seams align with the person's actual shoulder points.
• Neckline shape (V, round, square, boat, etc.) matches IMAGE_A exactly.
• Sleeves follow arm direction; length matches IMAGE_A.
• Hemline falls at the same body position as shown on the product model.
• If the person's arms are at their sides: sleeves lay flat.
• If arms are raised/bent: fabric bunches naturally at underarm/elbow.

SLEEVE LENGTH REPLACEMENT RULE (CRITICAL):
• You MUST completely REMOVE all existing upper-body clothing from the person BEFORE applying the new top.
• If the new top has shorter sleeves than what the person is currently wearing (e.g. replacing long-sleeve with short-sleeve or sleeveless):
  — The person's BARE ARMS/SKIN must be visible below the new sleeve line.
  — Do NOT leave any trace of the original clothing visible (no fabric, no color bleed from old garment).
  — Reconstruct natural bare skin (matching the person's skin tone and lighting) for all areas between the new sleeve ending and the wrist/hand.
• If the new top has longer sleeves than current: the new sleeves simply cover more arm area.
• NEVER show two layers of clothing on the arms — the old top must be 100% replaced, not overlaid.

FABRIC TEXTURE RULE: Copy the EXACT surface texture from IMAGE_A. Do NOT substitute materials — if IMAGE_A shows smooth synthetic jacket, output smooth synthetic, NOT denim or canvas. If IMAGE_A shows denim, output denim, NOT smooth fabric.

GARMENT LENGTH PRESERVATION (CRITICAL):
• The garment's LENGTH/HEMLINE must EXACTLY match what is shown in IMAGE_A (the product image).
• If IMAGE_A shows a CROP TOP (hemline above or at the waist) → output MUST show a crop top. Do NOT extend it into a regular-length or long top.
• If IMAGE_A shows a REGULAR TOP (hemline at hip level) → output top ends at hip level. Do NOT shorten or lengthen it.
• If IMAGE_A shows LONG/TUNIC length → output reaches mid-thigh or wherever shown in IMAGE_A.
• MEASURE: compare the garment length relative to the model's body in IMAGE_A, then apply the SAME proportional length on the person in Image 1.
• COMMON AI MISTAKE: Extending short garments to cover more body. This is WRONG. A crop top stays a crop top.`,

    ITEM_BOTTOM: `[GARMENT GUIDE — LOWER BODY]
Anchor points: waist → hips → thighs → knees → ankle/hem.
• Waistband sits at the correct rise (high-waist, mid-rise, low-rise) as shown in IMAGE_A.
• Hip width follows the person's actual body — no widening or narrowing.
• Leg opening matches the style: skinny follows legs; wide-leg flows out.
• Hemline position: exactly where shown in IMAGE_A relative to ankle/shoe.
• Crotch point must be anatomically correct for the person's pose.

PANT LEG LENGTH REPLACEMENT RULE (CRITICAL):
• You MUST completely REMOVE all existing lower-body clothing from the person BEFORE applying the new bottom.
• If the new bottom has shorter legs than what the person is currently wearing (e.g. replacing long pants with shorts, skirt, or swimwear):
  — The person's BARE LEGS/SKIN must be visible below the new hemline.
  — Do NOT leave any trace of the original clothing visible (no fabric, no color bleed from old pants).
  — Reconstruct natural bare skin (matching the person's skin tone, lighting, and anatomy) for all areas between the new hemline and the feet/shoes.
• If the new bottom has longer legs than current: the new pant legs simply cover more leg area.
• NEVER show two layers of clothing on the legs — the old bottom must be 100% replaced, not overlaid.`,

    ITEM_DRESS: `[GARMENT GUIDE — FULL-BODY GARMENT (DRESS/JUMPSUIT)]
This replaces ALL current clothing on the person.
• Flows from shoulders/neckline continuously to hemline.
• Waistline of the garment matches the person's natural waist (unless the design is deliberately empire, drop-waist, etc.).
• Silhouette must match IMAGE_A: A-line stays A-line, bodycon stays fitted, flowy stays flowy.
• Slit, if present, shows naturally based on the person's leg position.
• Strap/sleeve type exactly matches: spaghetti, off-shoulder, long-sleeve, etc.

DRESS REPLACEMENT RULE (CRITICAL):
• You MUST completely STRIP and REMOVE ALL existing clothing from the person BEFORE applying the new dress/jumpsuit.
• This includes: current top, current bottom (pants, skirt, shorts), current dress — ALL of it must be erased with ZERO traces remaining.
• If the person is currently wearing a SKIRT or DRESS:
  — Remove the ENTIRE old skirt/dress first — every pixel of the old fabric must disappear.
  — If the new dress is SHORTER than the old skirt/dress: reconstruct BARE LEGS/SKIN below the new hemline, matching the person's skin tone, lighting, and anatomy.
  — If the new dress is LONGER than the old skirt/dress: the new fabric simply covers more leg area.
  — Do NOT let ANY trace of the old skirt/dress hemline, fabric, color, or texture remain visible under or around the new dress.
• If the person is currently wearing PANTS + TOP:
  — Remove BOTH the top and the pants completely before applying the dress.
  — Reconstruct bare skin for areas the new dress exposes (arms, legs, neckline).
• COMMON AI MISTAKE: Leaving the old skirt visible below a shorter new dress, or blending old dress fabric with new dress fabric. This is WRONG — the old garment must be 100% gone.
• VERIFICATION: Check the output — can you see ANY trace of the person's original clothing? If YES → REDO.`,

    ITEM_OUTERWEAR: `[GARMENT GUIDE — OUTERWEAR]
The person MUST WEAR the outerwear PROPERLY ON THEIR BODY:
• Arms MUST go THROUGH the sleeves — the jacket/blazer/coat is WORN, not carried, draped, or held.
• The outerwear sits on the shoulders with the person's arms inside the sleeves.
• This is layered ON TOP of existing inner clothing — do NOT remove inner layers.

CRITICAL ANTI-CARRY RULE:
❌ WRONG: Person holding/carrying/draping the outerwear in hand, over arm, or on shoulder
❌ WRONG: Outerwear folded, hung, or placed as a prop beside the person
❌ WRONG: Person still wearing original clothing with outerwear added as accessory
✅ CORRECT: Person WEARING the outerwear with both arms through sleeves, garment on shoulders

LAYERING DETAILS:
• Inner clothing peeks through at: neckline/collar, wrists/cuffs, bottom hemline.
• Shoulders of the outerwear are slightly wider than the inner layer.
• Buttons/zipper line follows body's center line.
• If open/unbuttoned: shows inner clothing at the front opening.
• If closed: only collar and hemline of inner layer visible.
• Structure: stiff blazer vs. soft cardigan vs. heavy coat — each drapes completely differently. Match the fabric weight from IMAGE_A.

FABRIC TEXTURE RULE: Copy the EXACT surface texture from IMAGE_A. Do NOT substitute materials — if IMAGE_A shows smooth polyester jacket, output smooth polyester, NOT denim. Match the exact fabric weave, sheen, and stiffness.`,

    ITEM_SHOES: `[GARMENT GUIDE — FOOTWEAR]
• Only the feet change. Everything above the ankle stays identical.
• Match the EXACT angle/perspective of the person's feet.
• Shoe-pant interaction: show realistic stacking, cuffing, or draping of pant hems over the shoes.
• Shadow on the ground surface must be consistent with scene lighting.
• If only one foot is visible (or partially visible), render accordingly.
• Heel height: if the shoe has heels, the person's foot position adjusts naturally (heel lifts, toe angle changes).`,

    ITEM_HAT: `[GARMENT GUIDE — HAT/HEADWEAR]
• Sits on top of the head respecting the exact head tilt and rotation.
• Hair flows naturally around/underneath the hat.
• If the hat has a brim: cast appropriate shadow on the face.
• Do NOT change the face, expression, or hair color.
• Size proportional to the head — not oversized or undersized.`,

    ITEM_EYEWEAR: `[GARMENT GUIDE — EYEWEAR]
• Nose bridge placement must be anatomically precise.
• Temple arms extend to the ears following head shape.
• Frame size proportional to face width.
• For sunglasses: lenses show appropriate tint/reflection.
• For clear glasses: eyes remain fully visible through lenses.
• Match the exact angle of the face — if face is slightly turned, perspective of glasses follows.`,

    ITEM_BAG: `[GARMENT GUIDE — BAG/HANDBAG]
• Determine carry style from IMAGE_A: handheld, shoulder, crossbody, clutch.
• Position naturally relative to the person's hand/arm/shoulder.
• Strap (if any) drapes across body naturally.
• Size proportional to the person's body.
• If the person was already holding something in that hand, the bag replaces the carry position naturally.`,

    ITEM_JEWELRY: `[GARMENT GUIDE — JEWELRY]
• Necklace: follows neck/collarbone curvature exactly at the correct length.
• Earrings: aligned with earlobes matching head angle.
• Bracelet: wraps around wrist naturally.
• Ring: correct finger, correct proportion.
• Metal reflection must match the scene's light source direction.
• Scale is tiny — precision is critical. When in doubt, err smaller.`,

    ITEM_BELT: `[GARMENT GUIDE — BELT]
• Sits at the waistline of the current/new bottoms.
• Threads through belt loops if visible on the pants.
• Buckle faces forward, centered on the body's midline.
• Width and style match IMAGE_A exactly.`,

    ITEM_SCARF: `[GARMENT GUIDE — SCARF]
• Draping style matches IMAGE_A: wrapped, looped, hanging, tied.
• Fabric shows gravity-appropriate folds and cascading.
• Ends hang naturally unless tucked.
• Does not obscure the face.`,

    ITEM_GENERIC: `[GARMENT GUIDE — GENERAL ACCESSORY]
• Place the item in the anatomically correct position on the person.
• Size must be proportionally correct.
• The item must interact naturally with surrounding clothing.
• When in doubt about placement, reference how it appears in IMAGE_A.`,
}
