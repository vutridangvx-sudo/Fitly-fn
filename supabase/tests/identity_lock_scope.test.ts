// @ts-nocheck — Deno runtime file: deno.land imports and Deno.test are not recognized by VS Code TS server
/**
 * File: identity_lock_scope.test.ts
 * Purpose: Guard identity-lock prompts remain aware of requested try-on item scope.
 * Layer: Application / Testing
 *
 * Data Contract:
 * - Input: requested try-on categories
 * - Output: verifier/refiner prompt instructions that allow expected garment-zone changes
 *   while preserving anatomy, framing, and unrequested regions.
 */

import { assertStringIncludes } from "https://deno.land/std@0.208.0/assert/mod.ts";
import {
  buildIdentityLockChangeScopeInstruction,
  buildIdentityRefinementContentParts,
  buildIdentityVerificationContentParts,
} from "../functions/lib/identity_lock_guard.ts";

Deno.test({
  name: "Identity lock scope allows bottom garment changes without relaxing body lock",
  fn: () => {
    const instruction = buildIdentityLockChangeScopeInstruction({
      requestedCategories: ["bottom"],
    });

    assertStringIncludes(instruction, "bottom");
    assertStringIncludes(instruction, "lower-body garment surface");
    assertStringIncludes(instruction, "Do NOT mark MISMATCH solely");
    assertStringIncludes(instruction, "pant-leg width");
    assertStringIncludes(instruction, "anatomical waist/hip position");
    assertStringIncludes(instruction, "unrequested region changes");
  },
});

Deno.test({
  name: "Identity verification prompt includes requested category scope",
  fn: () => {
    const parts = buildIdentityVerificationContentParts({
      originalPersonImageUrl: "https://example.test/original.jpg",
      candidateResultImageUrl: "https://example.test/result.jpg",
      requestedCategories: ["bottom", "hairstyle"],
      allowHeadwearReplacement: true,
    });

    const prompt = String(parts[0].text || "");

    assertStringIncludes(prompt, "REQUESTED CHANGE SCOPE");
    assertStringIncludes(prompt, "bottom");
    assertStringIncludes(prompt, "hairstyle");
    assertStringIncludes(prompt, "unrequested region changes");
  },
});

Deno.test({
  name: "Identity refinement prompt includes requested category scope",
  fn: () => {
    const parts = buildIdentityRefinementContentParts({
      draftResultImageUrl: "https://example.test/draft.jpg",
      originalPersonImageUrl: "https://example.test/original.jpg",
      clothingReferenceImageUrls: ["https://example.test/pants.jpg"],
      clothingReferenceLabels: ["Pants"],
      requestedCategories: ["bottom"],
    });

    const prompt = String(parts[0].text || "");

    assertStringIncludes(prompt, "REQUESTED CHANGE SCOPE");
    assertStringIncludes(prompt, "lower-body garment surface");
    assertStringIncludes(prompt, "Compare anatomy and landmarks");
  },
});
