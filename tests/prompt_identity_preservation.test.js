/**
 * File: prompt_identity_preservation.test.js
 * Purpose: Verify identity preservation, ethnicity lock, background lock,
 *          and headwear face-anchoring rules exist in all prompt layers
 * Layer: Testing
 * Domain: Prompt Engine — Identity & Environment Preservation
 *
 * Validates prompt improvements from real testing (conversation 6ea3236d):
 *   - CORE_IDENTITY enhanced with ethnicity + face details
 *   - ETHNICITY_PRESERVATION block added
 *   - BACKGROUND_ABSOLUTE_LOCK block added
 *   - HEADWEAR_FACE_LOCK enhanced with face anchoring technique
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const SUPABASE_LIB = resolve(
    __dirname,
    '../supabase/functions/lib/prompt_engine'
);

function readPromptFile(relPath) {
    return readFileSync(resolve(SUPABASE_LIB, relPath), 'utf-8');
}

// ── PromptBuilder.ts — CORE_IDENTITY ─────────────────

describe('PromptBuilder.ts — CORE_IDENTITY enhanced', () => {
    const src = readPromptFile('PromptBuilder.ts');

    it('contains ethnicity/race lock in CORE_IDENTITY', () => {
        expect(src).toContain('ETHNICITY/RACE must NOT change');
    });

    it('lists specific face details to preserve', () => {
        expect(src).toContain('eye shape');
        expect(src).toContain('nose bridge width');
        expect(src).toContain('jaw angle');
        expect(src).toContain('cheekbone structure');
    });

    it('locks torso silhouette details to the original person', () => {
        expect(src).toContain('chest / bust / pectoral size');
        expect(src).toContain('underbust line');
        expect(src).toContain('Do NOT feminize or masculinize the torso');
        expect(src).toContain('Do NOT idealize, standardize, athleticize');
        expect(src).toContain('The person must not become fitter, more muscular');
    });

    it('requires output person to be recognizable', () => {
        expect(src).toContain('recognizable as the SAME individual');
    });
});

// ── PromptBuilder.ts — ETHNICITY_PRESERVATION ────────

describe('PromptBuilder.ts — ETHNICITY_PRESERVATION block', () => {
    const src = readPromptFile('PromptBuilder.ts');

    it('ETHNICITY_PRESERVATION block exists', () => {
        expect(src).toContain("id: 'ETHNICITY_PRESERVATION'");
    });

    it('mentions Asian person must stay Asian', () => {
        expect(src).toContain('Asian person, output MUST be Asian');
    });

    it('has CORE_DIRECTIVE category', () => {
        // Check the block has core category
        const blockMatch = src.match(/id: 'ETHNICITY_PRESERVATION'[\s\S]*?category: '(\w+)'/);
        expect(blockMatch).not.toBeNull();
        expect(blockMatch[1]).toBe('CORE_DIRECTIVE');
    });
});

// ── PromptBuilder.ts — BACKGROUND_ABSOLUTE_LOCK ──────

describe('PromptBuilder.ts — BACKGROUND_ABSOLUTE_LOCK block', () => {
    const src = readPromptFile('PromptBuilder.ts');

    it('BACKGROUND_ABSOLUTE_LOCK block exists', () => {
        expect(src).toContain("id: 'BACKGROUND_ABSOLUTE_LOCK'");
    });

    it('forbids moving person to studio', () => {
        expect(src).toContain('Do NOT move the person to a studio');
    });

    it('requires same location appearance', () => {
        expect(src).toContain('SAME location');
    });

    it('has ENVIRONMENT_CONTROL category', () => {
        const blockMatch = src.match(/id: 'BACKGROUND_ABSOLUTE_LOCK'[\s\S]*?category: '(\w+)'/);
        expect(blockMatch).not.toBeNull();
        expect(blockMatch[1]).toBe('ENVIRONMENT_CONTROL');
    });

    it('is always active (no condition)', () => {
        // Find the block and check it has no condition
        const blockRegion = src.match(/id: 'BACKGROUND_ABSOLUTE_LOCK'[\s\S]*?\},/);
        expect(blockRegion).not.toBeNull();
        expect(blockRegion[0]).not.toContain('condition:');
    });
});

// ── PromptBuilder.ts — HEADWEAR_FACE_LOCK enhanced ───

describe('PromptBuilder.ts — HEADWEAR_FACE_LOCK enhanced', () => {
    const src = readPromptFile('PromptBuilder.ts');

    it('contains FACE ANCHORING TECHNIQUE', () => {
        expect(src).toContain('FACE ANCHORING TECHNIQUE');
    });

    it('lists 5-step anchoring process', () => {
        expect(src).toContain('(1) IDENTIFY');
        expect(src).toContain('(2) EXTRACT');
        expect(src).toContain('(3) COPY');
        expect(src).toContain('(5) VERIFICATION CHECK');
    });

    it('mentions iris color in facial landmarks', () => {
        expect(src).toContain('iris color');
    });
});

// ── base.ts — RULE 1 ethnicity ───────────────────────

describe('base.ts — RULE 1 ethnicity lock', () => {
    const src = readPromptFile('prompts/base.ts');

    it('RULE 1 contains ethnicity preservation', () => {
        expect(src).toContain('ETHNICITY/RACE must NOT change');
    });
});

// ── person_modules.ts — headwear face anchoring ──────

describe('person_modules.ts — PERSON_WEARING_HEADWEAR enhanced', () => {
    const src = readPromptFile('prompts/person_modules.ts');

    it('contains FACE ANCHORING TECHNIQUE', () => {
        expect(src).toContain('FACE ANCHORING TECHNIQUE');
    });

    it('lists iris color in facial landmarks', () => {
        expect(src).toContain('iris color');
    });

    it('has ETHNICITY CHECK step', () => {
        expect(src).toContain('ETHNICITY CHECK');
    });

    it('explicitly forbids ethnicity changes in mistake list', () => {
        expect(src).toContain('Ethnicity changes');
    });
});
