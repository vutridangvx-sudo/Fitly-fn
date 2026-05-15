/**
 * File: edit_request_builder.js
 * Purpose: Build compact edit instructions for quick-edit presets.
 * Layer: Application / Prompt Construction
 *
 * The Edge Function currently enforces a short raw `edit_prompt`, so this
 * builder keeps the client-side instruction concise while still anchoring
 * identity, body geometry, and background.
 */

const VALID_EDIT_SCOPES = new Set(['auto', 'general', 'color', 'accessory', 'style', 'scene', 'hairstyle']);

const SCENE_REQUEST_PATTERN = /\b(background|scene|setting|location|studio|office|street|coffee shop|cafe|sunset|minimalist)\b/i;
const COLOR_REQUEST_PATTERN = /\bcolor\b|\bwhite\b|\bblack\b|\bblue\b|\bred\b|\bbeige\b|\bnavy\b|\bgreen\b/i;
const ACCESSORY_REQUEST_PATTERN = /\b(sunglasses|watch|hat|handbag|belt|earrings)\b/i;
const STYLE_REQUEST_PATTERN = /\b(tuck|roll up|unbutton|blazer|neater|fitted|casual)\b/i;
const HAIRSTYLE_REQUEST_PATTERN = /\b(hair|hairstyle|haircut|kiểu tóc|tóc)\b/i;

export function resolveEditScope(editRequest = '', editScope = 'auto') {
    const normalizedScope = typeof editScope === 'string' ? editScope.trim().toLowerCase() : 'auto';
    if (VALID_EDIT_SCOPES.has(normalizedScope) && normalizedScope !== 'auto') {
        return normalizedScope;
    }

    const normalizedRequest = typeof editRequest === 'string' ? editRequest.replace(/\s+/g, ' ').trim() : '';
    if (!normalizedRequest) return 'general';
    if (SCENE_REQUEST_PATTERN.test(normalizedRequest)) return 'scene';
    if (COLOR_REQUEST_PATTERN.test(normalizedRequest)) return 'color';
    if (ACCESSORY_REQUEST_PATTERN.test(normalizedRequest)) return 'accessory';
    if (HAIRSTYLE_REQUEST_PATTERN.test(normalizedRequest)) return 'hairstyle';
    if (STYLE_REQUEST_PATTERN.test(normalizedRequest)) return 'style';
    return 'general';
}

function buildScopeInstruction(scope, headwearMode = 'preserve_original') {
    switch (scope) {
        case 'color':
            return 'Change only the garment color; keep garment fit, texture, seams, folds, logos, and layering.';
        case 'accessory':
            return 'Add or adjust only the requested accessory; keep the outfit and scene unchanged except for natural placement.';
        case 'style':
            return 'Make only the requested styling tweak; keep the same outfit pieces, body shape, and scene unchanged.';
        case 'scene':
            return 'Change only the background behind the person. Keep body size in frame, floor contact, and perspective unchanged.';
        case 'hairstyle':
            if (headwearMode === 'remove_for_hairstyle') {
                return 'Change only hairstyle; remove hair-covering headwear only as needed, while preserving face, body, pose, crop, clothing, and background.';
            }
            return 'Change only visible uncovered hair; keep hat, helmet, hood, headscarf, cap, glasses, and safety gear unchanged.';
        default:
            return 'Change only the specifically requested detail. Leave everything else untouched.';
    }
}

export function buildProtectedEditRequest(editRequest, editScope = 'auto', headwearMode = 'preserve_original') {
    const normalizedRequest = typeof editRequest === 'string' ? editRequest.replace(/\s+/g, ' ').trim() : '';
    const scope = resolveEditScope(normalizedRequest, editScope);
    const identityLock = scope === 'scene'
        ? 'Keep same face, identity, hair, skin tone, pose, framing, camera angle, lighting, clothing, and hardhat/safety gear.'
        : scope === 'hairstyle'
            ? 'Keep the exact same person identity, face, skin tone, pose, framing, camera angle, lighting, clothing, and hardhat/safety gear.'
        : 'Keep the exact same person identity, face, hair, skin tone, pose, framing, camera angle, lighting, and hardhat/safety gear.';
    const bodyLock = scope === 'scene'
        ? 'Keep same body proportions: head size, shoulders, torso, arms, and legs. Do not slim, stretch, enlarge, shorten, or reshape the person.'
        : 'Keep the same body geometry and proportions: same head size, shoulders, torso, arms, and legs. Do not slim, stretch, enlarge, shorten, or reshape the person.';

    return [
        `Apply only this edit: ${normalizedRequest}.`,
        identityLock,
        bodyLock,
        scope === 'scene'
            ? 'Do not change the subject or clothing while replacing the environment.'
            : 'Keep the exact same background, location, objects, and composition.',
        buildScopeInstruction(scope, headwearMode),
    ].join(' ');
}
