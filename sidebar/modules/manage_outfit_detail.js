/**
 * File: manage_outfit_detail.js
 * Purpose: Outfit detail studio for editing, exporting, retrying, and deleting saved outfits.
 * Layer: Presentation + Application
 */

let _currentDetailOutfit = null;
let _odBindingsInitialized = false;
let _odSavePending = false;
let _odLayerCounter = 0;
let _odGesture = null;
let _odShouldRestoreOutfitsContainer = false;

const OD_STORAGE_KEY = 'fitly_outfit_editor_drafts';
const OD_MAX_DRAFTS = 80;
const OD_PREVIEW_CANVAS_WIDTH = 340;

const OD_RATIO_PRESETS = {
    '1:1': { aspect: '1 / 1', width: 1080, height: 1080 },
    '4:5': { aspect: '4 / 5', width: 1080, height: 1350 },
    '4:6': { aspect: '2 / 3', width: 1080, height: 1620 },
    '9:16': { aspect: '9 / 16', width: 1080, height: 1920 },
    '16:9': { aspect: '16 / 9', width: 1920, height: 1080 },
    '3:4': { aspect: '3 / 4', width: 1080, height: 1440 }
};

const OD_FONT_FAMILIES = [
    'Playfair Display',
    'Manrope',
    'Cormorant Garamond',
    'Montserrat',
    'Inter'
];

const OD_TEXT_PRESETS = [
    'OOTD Today',
    'New Look ✨',
    'Style Diary',
    '#FitlyLook',
    'Outfit Check',
    'Spring 2025'
];

const OD_BACKGROUND_PRESETS = {
    night: {
        group: 'gradient',
        label: 'Night',
        css: 'linear-gradient(160deg,#2a1a3e,#1a1428,#0a0818)',
        export: { kind: 'gradient', colors: ['#2a1a3e', '#1a1428', '#0a0818'] }
    },
    ocean: {
        group: 'gradient',
        label: 'Ocean',
        css: 'linear-gradient(160deg,#0a2040,#0a1428,#001020)',
        export: { kind: 'gradient', colors: ['#0a2040', '#0a1428', '#001020'] }
    },
    ember: {
        group: 'gradient',
        label: 'Ember',
        css: 'linear-gradient(160deg,#2a1008,#1a0808,#000000)',
        export: { kind: 'gradient', colors: ['#2a1008', '#1a0808', '#000000'] }
    },
    forest: {
        group: 'gradient',
        label: 'Forest',
        css: 'linear-gradient(160deg,#0a2010,#081408,#000000)',
        export: { kind: 'gradient', colors: ['#0a2010', '#081408', '#000000'] }
    },
    sunset: {
        group: 'gradient',
        label: 'Sunset',
        css: 'linear-gradient(135deg,#f5a623,#e060c0,#8060e0)',
        export: { kind: 'gradient', colors: ['#f5a623', '#e060c0', '#8060e0'] }
    },
    noir: {
        group: 'gradient',
        label: 'Noir',
        css: 'linear-gradient(160deg,#1a1a1a,#2a2a2a,#111111)',
        export: { kind: 'gradient', colors: ['#1a1a1a', '#2a2a2a', '#111111'] }
    },
    pastel: {
        group: 'gradient',
        label: 'Pastel',
        css: 'linear-gradient(160deg,#fff8f0,#fff0f8,#f0f0ff)',
        export: { kind: 'gradient', colors: ['#fff8f0', '#fff0f8', '#f0f0ff'] }
    },
    studio: {
        group: 'gradient',
        label: 'Studio',
        css: 'linear-gradient(160deg,#f0f0f0,#e8e8e8,#ffffff)',
        export: { kind: 'gradient', colors: ['#f0f0f0', '#e8e8e8', '#ffffff'] }
    },
    'solid-black': {
        group: 'solid',
        label: 'Black',
        css: '#000000',
        export: { kind: 'solid', color: '#000000' }
    },
    'solid-white': {
        group: 'solid',
        label: 'White',
        css: '#ffffff',
        export: { kind: 'solid', color: '#ffffff' }
    },
    'solid-ink': {
        group: 'solid',
        label: 'Ink',
        css: '#1a1a2e',
        export: { kind: 'solid', color: '#1a1a2e' }
    },
    'solid-navy': {
        group: 'solid',
        label: 'Navy',
        css: '#0d1b2a',
        export: { kind: 'solid', color: '#0d1b2a' }
    },
    'solid-sand': {
        group: 'solid',
        label: 'Sand',
        css: '#fdf6ec',
        export: { kind: 'solid', color: '#fdf6ec' }
    },
    'solid-ash': {
        group: 'solid',
        label: 'Ash',
        css: '#f5f5f5',
        export: { kind: 'solid', color: '#f5f5f5' }
    },
    'solid-bark': {
        group: 'solid',
        label: 'Bark',
        css: '#1a0a08',
        export: { kind: 'solid', color: '#1a0a08' }
    },
    'solid-pine': {
        group: 'solid',
        label: 'Pine',
        css: '#0a1a0a',
        export: { kind: 'solid', color: '#0a1a0a' }
    },
    'solid-violet': {
        group: 'solid',
        label: 'Violet',
        css: '#2d1b69',
        export: { kind: 'solid', color: '#2d1b69' }
    },
    'solid-red': {
        group: 'solid',
        label: 'Red',
        css: '#8b0000',
        export: { kind: 'solid', color: '#8b0000' }
    },
    'scene-street': {
        group: 'scene',
        label: 'Street',
        css: 'linear-gradient(160deg,#2a1838,#1a1020)',
        emoji: '🌆',
        recommendedFrameInset: 30,
        export: { kind: 'gradient', colors: ['#2a1838', '#1a1020'] }
    },
    'scene-cafe': {
        group: 'scene',
        label: 'Cafe',
        css: 'linear-gradient(160deg,#3a2010,#1a0c06)',
        emoji: '☕',
        recommendedFrameInset: 32,
        export: { kind: 'gradient', colors: ['#3a2010', '#1a0c06'] }
    },
    'scene-nature': {
        group: 'scene',
        label: 'Nature',
        css: 'linear-gradient(160deg,#0a2010,#061008)',
        emoji: '🌿',
        recommendedFrameInset: 30,
        export: { kind: 'gradient', colors: ['#0a2010', '#061008'] }
    },
    'scene-beach': {
        group: 'scene',
        label: 'Beach',
        css: 'linear-gradient(160deg,#0a2848,#061428)',
        emoji: '🏖️',
        recommendedFrameInset: 32,
        export: { kind: 'gradient', colors: ['#0a2848', '#061428'] }
    },
    'scene-neon': {
        group: 'scene',
        label: 'Neon',
        css: 'linear-gradient(160deg,#0a0020,#100030)',
        emoji: '🌃',
        recommendedFrameInset: 28,
        export: { kind: 'gradient', colors: ['#0a0020', '#100030'] }
    },
    'scene-city': {
        group: 'scene',
        label: 'City',
        css: 'linear-gradient(160deg,#101828,#080e18)',
        emoji: '🏙️',
        recommendedFrameInset: 30,
        export: { kind: 'gradient', colors: ['#101828', '#080e18'] }
    }
};

const OD_BG_KEY_ALIASES = {
    paper: 'studio',
    oat: 'solid-sand',
    clay: 'pastel',
    moss: 'forest',
    espresso: 'noir',
    marble: 'ocean',
    silk: 'studio',
    slate: 'solid-ash',
    sky: 'solid-white'
};

const OD_FILTER_KEY_ALIASES = {
    soft: 'muted',
    cool: 'neon',
    mono: 'bw',
    vintage: 'film',
    cinematic: 'moody',
    pastel: 'muted'
};

const OD_FILTER_PRESETS = {
    none: {
        label: 'Gốc',
        css: () => 'none'
    },
    film: {
        label: 'Film',
        css: (strength) => `sepia(${(0.72 * strength).toFixed(3)}) contrast(${(1.08 + 0.06 * strength).toFixed(3)}) saturate(${(0.92 - 0.12 * strength).toFixed(3)})`
    },
    neon: {
        label: 'Neon',
        css: (strength) => `saturate(${(1.2 + 0.85 * strength).toFixed(3)}) hue-rotate(${Math.round(180 * strength)}deg) brightness(${(0.92 + 0.08 * strength).toFixed(3)})`
    },
    bw: {
        label: 'B&W',
        css: (strength) => `grayscale(${strength.toFixed(3)}) contrast(${(1 + 0.1 * strength).toFixed(3)})`
    },
    vivid: {
        label: 'Vivid',
        css: (strength) => `brightness(${(1.08 + 0.18 * strength).toFixed(3)}) saturate(${(1.2 + 0.45 * strength).toFixed(3)}) contrast(${(1.02 + 0.1 * strength).toFixed(3)})`
    },
    moody: {
        label: 'Moody',
        css: (strength) => `brightness(${(0.92 - 0.32 * strength).toFixed(3)}) contrast(${(1.05 + 0.28 * strength).toFixed(3)})`
    },
    muted: {
        label: 'Muted',
        css: (strength) => `saturate(${(1 - 0.45 * strength).toFixed(3)}) brightness(${(1.04 + 0.08 * strength).toFixed(3)})`
    },
    paris: {
        label: 'Paris',
        css: (strength) => `contrast(${(1 + 0.1 * strength).toFixed(3)}) saturate(${(1 + 0.15 * strength).toFixed(3)}) sepia(${(0.1 * strength).toFixed(3)}) hue-rotate(-5deg) brightness(${(1 + 0.05 * strength).toFixed(3)})`
    },
    vintage: {
        label: 'Vintage',
        css: (strength) => `sepia(${(0.35 * strength).toFixed(3)}) contrast(${(1 - 0.1 * strength).toFixed(3)}) saturate(${(0.8 + 0.2 * (1 - strength)).toFixed(3)}) brightness(${(1 + 0.05 * strength).toFixed(3)}) hue-rotate(-5deg)`
    },
    fade: {
        label: 'Fade',
        css: (strength) => `contrast(${(1 - 0.2 * strength).toFixed(3)}) brightness(${(1 + 0.1 * strength).toFixed(3)}) saturate(${(1 - 0.15 * strength).toFixed(3)})`
    },
    chrome: {
        label: 'Chrome',
        css: (strength) => `contrast(${(1 + 0.15 * strength).toFixed(3)}) saturate(${(1 + 0.25 * strength).toFixed(3)}) hue-rotate(5deg)`
    },
    noir: {
        label: 'Noir',
        css: (strength) => `grayscale(${strength.toFixed(3)}) contrast(${(1 + 0.15 * strength).toFixed(3)}) brightness(${(1 + 0.05 * strength).toFixed(3)})`
    },
    warm: {
        label: 'Warm',
        css: (strength) => `sepia(${(0.25 * strength).toFixed(3)}) saturate(${(1 + 0.15 * strength).toFixed(3)}) hue-rotate(-10deg) brightness(${(1 + 0.05 * strength).toFixed(3)})`
    },
    cool: {
        label: 'Cool',
        css: (strength) => `saturate(${(1 + 0.1 * strength).toFixed(3)}) hue-rotate(15deg) contrast(${(1 + 0.05 * strength).toFixed(3)}) brightness(${(1 + 0.05 * strength).toFixed(3)})`
    }
};

const OD_STYLE_PRESETS = {
    editorial: {
        label: 'Editorial',
        caption: 'Feed-ready studio',
        ratio: '4:5',
        bgKey: 'studio',
        filterKey: 'muted',
        filterStrength: 22,
        frameInset: 24,
        frameRadius: 30,
        imageScale: 104,
        imageFocusY: 48,
        overlayStrength: 34,
        overlayTone: 'editorial',
        titleStyle: {
            fontFamily: 'Playfair Display',
            color: '#1d1721',
            bold: true,
            italic: false,
            shadow: false,
            hasBg: false
        },
        hashtagStyle: {
            fontFamily: 'Manrope',
            color: 'rgba(29,23,33,0.55)',
            bold: true,
            italic: false,
            shadow: false,
            hasBg: false
        }
    },
    street: {
        label: 'Street',
        caption: 'City glow contrast',
        ratio: '4:5',
        bgKey: 'scene-street',
        filterKey: 'film',
        filterStrength: 58,
        frameInset: 30,
        frameRadius: 28,
        imageScale: 108,
        imageFocusY: 44,
        overlayStrength: 62,
        overlayTone: 'street',
        titleStyle: {
            fontFamily: 'Cormorant Garamond',
            color: '#ffffff',
            bold: true,
            italic: false,
            shadow: true,
            hasBg: false
        },
        hashtagStyle: {
            fontFamily: 'Manrope',
            color: 'rgba(255,255,255,0.74)',
            bold: true,
            italic: false,
            shadow: true,
            hasBg: false
        }
    },
    soft: {
        label: 'Soft Minimal',
        caption: 'Light pastel feed',
        ratio: '1:1',
        bgKey: 'pastel',
        filterKey: 'none',
        filterStrength: 0,
        frameInset: 28,
        frameRadius: 34,
        imageScale: 102,
        imageFocusY: 48,
        overlayStrength: 18,
        overlayTone: 'soft',
        titleStyle: {
            fontFamily: 'Playfair Display',
            color: '#35263b',
            bold: true,
            italic: false,
            shadow: false,
            hasBg: false
        },
        hashtagStyle: {
            fontFamily: 'Manrope',
            color: 'rgba(53,38,59,0.52)',
            bold: true,
            italic: false,
            shadow: false,
            hasBg: false
        }
    },
    'after-dark': {
        label: 'After Dark',
        caption: 'Vertical cinematic story',
        ratio: '9:16',
        bgKey: 'night',
        filterKey: 'moody',
        filterStrength: 72,
        frameInset: 24,
        frameRadius: 28,
        imageScale: 112,
        imageFocusY: 42,
        overlayStrength: 74,
        overlayTone: 'after-dark',
        titleStyle: {
            fontFamily: 'Cormorant Garamond',
            color: '#ffffff',
            bold: true,
            italic: true,
            shadow: true,
            hasBg: false
        },
        hashtagStyle: {
            fontFamily: 'Manrope',
            color: 'rgba(234,235,255,0.78)',
            bold: true,
            italic: false,
            shadow: true,
            hasBg: false
        }
    },
    'sun-kissed': {
        label: 'Sun Kissed',
        caption: 'Warm outdoor pop',
        ratio: '4:5',
        bgKey: 'scene-beach',
        filterKey: 'vivid',
        filterStrength: 64,
        frameInset: 32,
        frameRadius: 30,
        imageScale: 106,
        imageFocusY: 47,
        overlayStrength: 36,
        overlayTone: 'sun-kissed',
        titleStyle: {
            fontFamily: 'Playfair Display',
            color: '#fff6ef',
            bold: true,
            italic: false,
            shadow: true,
            hasBg: false
        },
        hashtagStyle: {
            fontFamily: 'Manrope',
            color: 'rgba(255,246,239,0.76)',
            bold: true,
            italic: false,
            shadow: true,
            hasBg: false
        }
    }
};

const OD_OVERLAY_TONES = {
    editorial: {
        highlight: '#fff7f0',
        wash: '#d8b596',
        accent: '#f3ece4',
        shadow: '#2d160b',
        vignette: '#120908'
    },
    street: {
        highlight: '#ffb38a',
        wash: '#8d6eff',
        accent: '#ffe1a8',
        shadow: '#120a14',
        vignette: '#04030a'
    },
    soft: {
        highlight: '#ffffff',
        wash: '#ffd7e6',
        accent: '#d9c7ff',
        shadow: '#3a243f',
        vignette: '#160d1a'
    },
    'after-dark': {
        highlight: '#7b8cff',
        wash: '#ff72b6',
        accent: '#8bb9ff',
        shadow: '#060811',
        vignette: '#02030b'
    },
    'sun-kissed': {
        highlight: '#ffe7a4',
        wash: '#ff9b78',
        accent: '#fff6de',
        shadow: '#5a2d14',
        vignette: '#231007'
    }
};

const OD_SCENE_ART_CACHE = new Map();

const OD_EDITOR_STATE = {
    ratio: '4:5',
    activeTab: 'od-tool-text',
    styleKey: 'editorial',
    bgKey: 'studio',
    filterKey: 'muted',
    filterStrength: 22,
    frameInset: 24,
    frameRadius: 30,
    imageScale: 104,
    imageFocusY: 48,
    overlayStrength: 34,
    outfitName: 'Outfit',
    selectedLayerId: null,
    editingLayerId: null,
    stickerSelection: '✨',
    layers: []
};

function _odEl(id) {
    return document.getElementById(id);
}

function _odToast(message, type = 'info') {
    if (typeof showToast === 'function' && message) {
        showToast(message, type);
    }
}

function _odT(key, fallback) {
    if (typeof t === 'function') {
        return t(key) || fallback;
    }
    return fallback;
}

function _clamp(value, min, max) {
    return Math.max(min, Math.min(max, Number(value) || 0));
}

function _clampPercent(value, fallback) {
    return _clamp(value ?? fallback ?? 0, 0, 92);
}

function _clampStrength(value) {
    return _clamp(value, 0, 100);
}

function _normalizeHashtag(value) {
    const trimmed = String(value || '').trim();
    if (!trimmed) return '';
    return trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
}

function _sanitizeDraftText(value, fallback = '') {
    const trimmed = String(value || '').trim();
    return trimmed || fallback;
}

function _safeFileName(value, fallback = 'fitly-look') {
    const normalized = String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return normalized || fallback;
}

function _normalizeBgKey(bgKey) {
    if (OD_BACKGROUND_PRESETS[bgKey]) return bgKey;
    return OD_BG_KEY_ALIASES[bgKey] || 'night';
}

function _normalizeFilterKey(filterKey) {
    const nextKey = OD_FILTER_PRESETS[filterKey] ? filterKey : OD_FILTER_KEY_ALIASES[filterKey];
    return OD_FILTER_PRESETS[nextKey] ? nextKey : 'none';
}

function _normalizeStyleKey(styleKey) {
    return OD_STYLE_PRESETS[styleKey] ? styleKey : 'editorial';
}

function _normalizeFontFamily(fontFamily) {
    return OD_FONT_FAMILIES.includes(fontFamily) ? fontFamily : OD_FONT_FAMILIES[0];
}

function _normalizeFrameInset(value) {
    return _clamp(value, 0, 40);
}

function _normalizeFrameRadius(value) {
    return _clamp(value, 12, 40);
}

function _normalizeImageScale(value) {
    return _clamp(value, 100, 140);
}

function _normalizeImageFocusY(value) {
    return _clamp(value, 0, 100);
}

function _normalizeOverlayStrength(value) {
    return _clampStrength(value);
}

function _inferStyleKey(config = {}) {
    const bgKey = _normalizeBgKey(config.bgKey);
    const filterKey = _normalizeFilterKey(config.filterKey);
    const ratio = OD_RATIO_PRESETS[config.ratio] ? config.ratio : '1:1';

    if (ratio === '9:16' || bgKey === 'night' || bgKey === 'ocean' || filterKey === 'moody') {
        return 'after-dark';
    }

    if (bgKey === 'scene-street' || bgKey === 'scene-city' || bgKey === 'scene-neon' || bgKey === 'noir' || filterKey === 'film') {
        return 'street';
    }

    if (bgKey === 'pastel' || bgKey === 'solid-white' || bgKey === 'solid-sand' || bgKey === 'solid-ash') {
        return 'soft';
    }

    if (bgKey === 'scene-beach' || bgKey === 'sunset' || filterKey === 'vivid') {
        return 'sun-kissed';
    }

    return 'editorial';
}

function _getStylePreset(styleKey) {
    return OD_STYLE_PRESETS[_normalizeStyleKey(styleKey)] || OD_STYLE_PRESETS.editorial;
}

function _hexToRgb(hex) {
    const normalized = String(hex || '').replace('#', '').trim();
    if (normalized.length !== 6) return null;

    return {
        r: parseInt(normalized.slice(0, 2), 16),
        g: parseInt(normalized.slice(2, 4), 16),
        b: parseInt(normalized.slice(4, 6), 16)
    };
}

function _colorWithAlpha(color, alpha) {
    const safeAlpha = _clamp(alpha, 0, 1);
    if (!color) return `rgba(0,0,0,${safeAlpha})`;

    if (String(color).startsWith('#')) {
        const rgb = _hexToRgb(color);
        if (rgb) {
            return `rgba(${rgb.r},${rgb.g},${rgb.b},${safeAlpha})`;
        }
    }

    const match = String(color).match(/rgba?\(([^)]+)\)/i);
    if (match) {
        const values = match[1].split(',').map((value) => value.trim());
        return `rgba(${Number(values[0]) || 0},${Number(values[1]) || 0},${Number(values[2]) || 0},${safeAlpha})`;
    }

    return color;
}

function _svgToDataUrl(svg) {
    const compactSvg = String(svg || '')
        .replace(/\s{2,}/g, ' ')
        .replace(/>\s+</g, '><')
        .trim();
    return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(compactSvg)}`;
}

function _buildSceneArtworkSvg(bgKey) {
    const normalized = _normalizeBgKey(bgKey);
    const preset = OD_BACKGROUND_PRESETS[normalized];
    if (!preset || preset.group !== 'scene') return '';

    const [startColor, endColor] = Array.isArray(preset.export?.colors)
        ? preset.export.colors
        : ['#1a1a1a', '#111111'];

    switch (normalized) {
        case 'scene-street':
            return `
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1400" fill="none">
                    <defs>
                        <linearGradient id="bg" x1="140" y1="80" x2="860" y2="1280">
                            <stop offset="0" stop-color="${startColor}" />
                            <stop offset="1" stop-color="${endColor}" />
                        </linearGradient>
                        <linearGradient id="road" x1="500" y1="930" x2="500" y2="1400">
                            <stop offset="0" stop-color="#130d1f" />
                            <stop offset="1" stop-color="#05060c" />
                        </linearGradient>
                        <filter id="blur80" x="-20%" y="-20%" width="140%" height="140%">
                            <feGaussianBlur stdDeviation="80" />
                        </filter>
                    </defs>
                    <rect width="1000" height="1400" fill="url(#bg)" />
                    <circle cx="172" cy="210" r="170" fill="#ff9a62" fill-opacity="0.24" filter="url(#blur80)" />
                    <circle cx="812" cy="188" r="160" fill="#8a63ff" fill-opacity="0.22" filter="url(#blur80)" />
                    <circle cx="536" cy="1010" r="180" fill="#ffd17d" fill-opacity="0.16" filter="url(#blur80)" />
                    <g fill="#0b0c16" fill-opacity="0.82">
                        <rect x="64" y="360" width="124" height="560" rx="18" />
                        <rect x="196" y="280" width="112" height="642" rx="18" />
                        <rect x="324" y="408" width="92" height="516" rx="18" />
                        <rect x="436" y="234" width="146" height="690" rx="18" />
                        <rect x="596" y="328" width="108" height="600" rx="18" />
                        <rect x="716" y="266" width="92" height="662" rx="18" />
                        <rect x="824" y="392" width="102" height="530" rx="18" />
                    </g>
                    <g fill="#ffd8a6" fill-opacity="0.64">
                        <rect x="92" y="430" width="20" height="34" rx="4" />
                        <rect x="124" y="430" width="20" height="34" rx="4" />
                        <rect x="92" y="478" width="20" height="34" rx="4" />
                        <rect x="124" y="478" width="20" height="34" rx="4" />
                        <rect x="228" y="354" width="22" height="36" rx="4" />
                        <rect x="262" y="354" width="22" height="36" rx="4" />
                        <rect x="228" y="404" width="22" height="36" rx="4" />
                        <rect x="262" y="404" width="22" height="36" rx="4" />
                        <rect x="470" y="324" width="24" height="40" rx="4" />
                        <rect x="508" y="324" width="24" height="40" rx="4" />
                        <rect x="470" y="380" width="24" height="40" rx="4" />
                        <rect x="508" y="380" width="24" height="40" rx="4" />
                        <rect x="746" y="344" width="18" height="30" rx="4" />
                        <rect x="774" y="344" width="18" height="30" rx="4" />
                        <rect x="746" y="388" width="18" height="30" rx="4" />
                        <rect x="774" y="388" width="18" height="30" rx="4" />
                    </g>
                    <path d="M0 1032 L414 934 H586 L1000 1032 V1400 H0 Z" fill="url(#road)" />
                    <path d="M438 944 H562 L640 1400 H360 Z" fill="#f8d78c" fill-opacity="0.10" />
                    <path d="M470 936 H530 L568 1400 H432 Z" fill="#ffffff" fill-opacity="0.08" />
                    <path d="M162 1008 C294 938 706 938 838 1008" stroke="#f7c081" stroke-opacity="0.18" stroke-width="20" stroke-linecap="round" />
                </svg>
            `;
        case 'scene-cafe':
            return `
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1400" fill="none">
                    <defs>
                        <linearGradient id="bg" x1="200" y1="120" x2="820" y2="1300">
                            <stop offset="0" stop-color="#5a341d" />
                            <stop offset="1" stop-color="#1b0d07" />
                        </linearGradient>
                        <linearGradient id="window" x1="500" y1="120" x2="500" y2="820">
                            <stop offset="0" stop-color="#f8d1a2" stop-opacity="0.44" />
                            <stop offset="1" stop-color="#ffd18e" stop-opacity="0.06" />
                        </linearGradient>
                        <filter id="blur64" x="-20%" y="-20%" width="140%" height="140%">
                            <feGaussianBlur stdDeviation="64" />
                        </filter>
                    </defs>
                    <rect width="1000" height="1400" fill="url(#bg)" />
                    <circle cx="192" cy="182" r="120" fill="#f6c07a" fill-opacity="0.22" filter="url(#blur64)" />
                    <circle cx="776" cy="214" r="156" fill="#ffddb6" fill-opacity="0.16" filter="url(#blur64)" />
                    <rect x="144" y="120" width="712" height="612" rx="48" fill="url(#window)" />
                    <path d="M500 120 V732" stroke="#f6d2ab" stroke-opacity="0.18" stroke-width="16" />
                    <path d="M144 426 H856" stroke="#f6d2ab" stroke-opacity="0.18" stroke-width="16" />
                    <ellipse cx="500" cy="1180" rx="390" ry="132" fill="#1a0905" fill-opacity="0.72" />
                    <ellipse cx="500" cy="1142" rx="350" ry="86" fill="#5a2c15" fill-opacity="0.44" />
                    <ellipse cx="500" cy="972" rx="146" ry="44" fill="#f7ede5" fill-opacity="0.96" />
                    <path d="M392 820 H608 C630 820 648 838 648 860 V946 C648 1008 598 1056 536 1056 H464 C402 1056 352 1008 352 946 V860 C352 838 370 820 392 820Z" fill="#f3e5d6" />
                    <path d="M648 860 H700 C752 860 780 900 780 942 C780 988 748 1020 708 1020 H668" stroke="#f3e5d6" stroke-width="28" stroke-linecap="round" />
                    <path d="M420 842 H580" stroke="#ffffff" stroke-opacity="0.62" stroke-width="18" stroke-linecap="round" />
                    <path d="M454 750 C430 712 432 676 468 640" stroke="#f9e6d0" stroke-opacity="0.58" stroke-width="18" stroke-linecap="round" />
                    <path d="M534 742 C512 700 516 668 548 628" stroke="#f9e6d0" stroke-opacity="0.48" stroke-width="18" stroke-linecap="round" />
                </svg>
            `;
        case 'scene-nature':
            return `
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1400" fill="none">
                    <defs>
                        <linearGradient id="bg" x1="160" y1="60" x2="820" y2="1320">
                            <stop offset="0" stop-color="#1d5032" />
                            <stop offset="1" stop-color="#07120a" />
                        </linearGradient>
                        <filter id="blur72" x="-20%" y="-20%" width="140%" height="140%">
                            <feGaussianBlur stdDeviation="72" />
                        </filter>
                    </defs>
                    <rect width="1000" height="1400" fill="url(#bg)" />
                    <circle cx="788" cy="204" r="156" fill="#b9ff7f" fill-opacity="0.22" filter="url(#blur72)" />
                    <circle cx="286" cy="260" r="126" fill="#8ef1c2" fill-opacity="0.16" filter="url(#blur72)" />
                    <path d="M0 1064 C178 980 314 966 494 1038 C654 1100 790 1104 1000 1018 V1400 H0 Z" fill="#0b2213" />
                    <path d="M0 1164 C164 1104 298 1094 458 1148 C640 1208 794 1202 1000 1126 V1400 H0 Z" fill="#12331d" />
                    <g fill="#9fe36d" fill-opacity="0.30">
                        <ellipse cx="132" cy="468" rx="40" ry="128" transform="rotate(-14 132 468)" />
                        <ellipse cx="194" cy="554" rx="36" ry="108" transform="rotate(-24 194 554)" />
                        <ellipse cx="864" cy="482" rx="44" ry="140" transform="rotate(18 864 482)" />
                        <ellipse cx="796" cy="566" rx="36" ry="112" transform="rotate(28 796 566)" />
                    </g>
                    <g stroke="#d9f7b2" stroke-opacity="0.34" stroke-width="10" stroke-linecap="round">
                        <path d="M112 794 C160 736 184 672 188 596" />
                        <path d="M846 810 C804 748 786 686 784 602" />
                    </g>
                    <circle cx="500" cy="990" r="182" fill="#d8ff98" fill-opacity="0.08" filter="url(#blur72)" />
                </svg>
            `;
        case 'scene-beach':
            return `
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1400" fill="none">
                    <defs>
                        <linearGradient id="sky" x1="500" y1="0" x2="500" y2="640">
                            <stop offset="0" stop-color="#58b9ff" />
                            <stop offset="1" stop-color="#ffcc95" />
                        </linearGradient>
                        <linearGradient id="sea" x1="500" y1="640" x2="500" y2="1040">
                            <stop offset="0" stop-color="#14a7c9" />
                            <stop offset="1" stop-color="#0a4760" />
                        </linearGradient>
                        <linearGradient id="sand" x1="500" y1="1040" x2="500" y2="1400">
                            <stop offset="0" stop-color="#f6d5a1" />
                            <stop offset="1" stop-color="#d49663" />
                        </linearGradient>
                        <filter id="blur56" x="-20%" y="-20%" width="140%" height="140%">
                            <feGaussianBlur stdDeviation="56" />
                        </filter>
                    </defs>
                    <rect width="1000" height="640" fill="url(#sky)" />
                    <rect y="640" width="1000" height="400" fill="url(#sea)" />
                    <rect y="1040" width="1000" height="360" fill="url(#sand)" />
                    <circle cx="724" cy="236" r="118" fill="#fff1bd" fill-opacity="0.88" />
                    <ellipse cx="724" cy="638" rx="118" ry="34" fill="#fff5da" fill-opacity="0.32" filter="url(#blur56)" />
                    <path d="M0 850 C164 808 312 804 496 846 C684 888 820 892 1000 846" stroke="#ffffff" stroke-opacity="0.28" stroke-width="18" stroke-linecap="round" />
                    <path d="M0 906 C162 874 316 872 500 914 C678 954 830 956 1000 918" stroke="#dff8ff" stroke-opacity="0.24" stroke-width="12" stroke-linecap="round" />
                    <path d="M122 1108 C154 962 180 854 224 712" stroke="#3a2619" stroke-width="16" stroke-linecap="round" />
                    <path d="M222 718 C168 700 130 676 104 642" stroke="#3a2619" stroke-width="14" stroke-linecap="round" />
                    <path d="M222 716 C202 656 198 600 208 538" stroke="#3a2619" stroke-width="14" stroke-linecap="round" />
                    <path d="M226 718 C268 666 318 632 382 618" stroke="#3a2619" stroke-width="14" stroke-linecap="round" />
                    <path d="M0 1048 C232 1000 414 1002 604 1054 C776 1100 902 1102 1000 1074 V1400 H0 Z" fill="#ebc184" fill-opacity="0.32" />
                </svg>
            `;
        case 'scene-neon':
            return `
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1400" fill="none">
                    <defs>
                        <linearGradient id="bg" x1="160" y1="40" x2="820" y2="1320">
                            <stop offset="0" stop-color="#14033a" />
                            <stop offset="1" stop-color="#03030d" />
                        </linearGradient>
                        <filter id="blur70" x="-20%" y="-20%" width="140%" height="140%">
                            <feGaussianBlur stdDeviation="70" />
                        </filter>
                    </defs>
                    <rect width="1000" height="1400" fill="url(#bg)" />
                    <circle cx="256" cy="260" r="156" fill="#ff4bd8" fill-opacity="0.24" filter="url(#blur70)" />
                    <circle cx="760" cy="238" r="148" fill="#36c8ff" fill-opacity="0.28" filter="url(#blur70)" />
                    <circle cx="500" cy="514" r="214" stroke="#54e2ff" stroke-opacity="0.82" stroke-width="16" />
                    <circle cx="500" cy="514" r="254" stroke="#ff47d7" stroke-opacity="0.42" stroke-width="10" />
                    <g stroke="#34d2ff" stroke-opacity="0.28" stroke-width="4">
                        <path d="M0 1400 L500 900 L1000 1400" />
                        <path d="M72 1400 L500 970 L928 1400" />
                        <path d="M156 1400 L500 1034 L844 1400" />
                        <path d="M244 1400 L500 1088 L756 1400" />
                        <path d="M0 1106 H1000" />
                        <path d="M0 1188 H1000" />
                        <path d="M0 1272 H1000" />
                        <path d="M0 1354 H1000" />
                    </g>
                    <g fill="#090d1d" fill-opacity="0.72">
                        <rect x="92" y="332" width="116" height="492" rx="18" />
                        <rect x="236" y="254" width="88" height="570" rx="18" />
                        <rect x="352" y="394" width="92" height="432" rx="18" />
                        <rect x="570" y="286" width="104" height="542" rx="18" />
                        <rect x="704" y="228" width="84" height="598" rx="18" />
                    </g>
                </svg>
            `;
        case 'scene-city':
            return `
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1400" fill="none">
                    <defs>
                        <linearGradient id="bg" x1="120" y1="40" x2="820" y2="1300">
                            <stop offset="0" stop-color="#304661" />
                            <stop offset="1" stop-color="#0a1420" />
                        </linearGradient>
                        <filter id="blur60" x="-20%" y="-20%" width="140%" height="140%">
                            <feGaussianBlur stdDeviation="60" />
                        </filter>
                    </defs>
                    <rect width="1000" height="1400" fill="url(#bg)" />
                    <circle cx="214" cy="214" r="160" fill="#8cc6ff" fill-opacity="0.24" filter="url(#blur60)" />
                    <circle cx="770" cy="170" r="136" fill="#fbe2aa" fill-opacity="0.16" filter="url(#blur60)" />
                    <path d="M0 1080 C174 1024 342 1006 514 1038 C706 1076 846 1080 1000 1038 V1400 H0 Z" fill="#0b1824" />
                    <g fill="#101d2d" fill-opacity="0.86">
                        <rect x="74" y="382" width="110" height="546" rx="18" />
                        <rect x="204" y="266" width="92" height="662" rx="18" />
                        <rect x="324" y="336" width="112" height="596" rx="18" />
                        <rect x="456" y="224" width="154" height="706" rx="18" />
                        <rect x="634" y="314" width="110" height="618" rx="18" />
                        <rect x="764" y="250" width="96" height="680" rx="18" />
                    </g>
                    <g fill="#d5e9ff" fill-opacity="0.46">
                        <rect x="96" y="442" width="18" height="30" rx="4" />
                        <rect x="126" y="442" width="18" height="30" rx="4" />
                        <rect x="96" y="484" width="18" height="30" rx="4" />
                        <rect x="126" y="484" width="18" height="30" rx="4" />
                        <rect x="236" y="336" width="20" height="32" rx="4" />
                        <rect x="268" y="336" width="20" height="32" rx="4" />
                        <rect x="494" y="300" width="24" height="36" rx="4" />
                        <rect x="532" y="300" width="24" height="36" rx="4" />
                        <rect x="494" y="352" width="24" height="36" rx="4" />
                        <rect x="532" y="352" width="24" height="36" rx="4" />
                        <rect x="792" y="320" width="18" height="30" rx="4" />
                        <rect x="820" y="320" width="18" height="30" rx="4" />
                    </g>
                    <path d="M194 1116 H806" stroke="#d2e8ff" stroke-opacity="0.16" stroke-width="18" stroke-linecap="round" />
                </svg>
            `;
        default:
            return '';
    }
}

function _getSceneArtworkDataUrl(bgKey) {
    const normalized = _normalizeBgKey(bgKey);
    if (OD_SCENE_ART_CACHE.has(normalized)) {
        return OD_SCENE_ART_CACHE.get(normalized);
    }

    const svg = _buildSceneArtworkSvg(normalized);
    if (!svg) return '';

    const dataUrl = _svgToDataUrl(svg);
    OD_SCENE_ART_CACHE.set(normalized, dataUrl);
    return dataUrl;
}

function _applyBackgroundSurface(node, bgKey) {
    if (!node) return;

    const normalized = _normalizeBgKey(bgKey);
    const preset = OD_BACKGROUND_PRESETS[normalized] || OD_BACKGROUND_PRESETS.night;

    node.style.background = preset.css || '#111111';
    node.style.backgroundImage = 'none';
    node.style.backgroundSize = '';
    node.style.backgroundPosition = '';
    node.style.backgroundRepeat = '';

    if (preset.group === 'scene') {
        const artworkUrl = _getSceneArtworkDataUrl(normalized);
        if (artworkUrl) {
            node.style.background = 'transparent';
            node.style.backgroundImage = `url("${artworkUrl}")`;
            node.style.backgroundSize = 'cover';
            node.style.backgroundPosition = 'center';
            node.style.backgroundRepeat = 'no-repeat';
        }
    }
}

function _formatFocusLabel(value) {
    const normalized = _normalizeImageFocusY(value);
    if (normalized < 38) return t('outfit_detail.focus.high', { default: 'High' });
    if (normalized > 62) return t('outfit_detail.focus.low', { default: 'Low' });
    return t('outfit_detail.focus.middle', { default: 'Center' });
}

function _nextLayerId() {
    _odLayerCounter += 1;
    return `od-layer-${Date.now()}-${_odLayerCounter}`;
}

function _getDefaultOutfitName(outfit) {
    const explicitName = String(outfit?.name || '').trim();
    if (explicitName && explicitName.toLowerCase() !== 'outfit') {
        return explicitName;
    }

    const localeMap = {
        en: 'en-US',
        vi: 'vi-VN',
        ja: 'ja-JP',
        ko: 'ko-KR',
        zh: 'zh-CN',
        th: 'th-TH',
        id: 'id-ID',
        es: 'es-ES',
        fr: 'fr-FR',
    };
    const localeTag = localeMap[state?.locale] || 'en-US';
    const localeDate = new Intl.DateTimeFormat(localeTag).format(new Date(outfit?.timestamp || Date.now()));
    return `${t('outfit_detail.default_name', { default: 'Outfit' })} ${localeDate}`;
}

function _getDefaultCanvasTitle(outfit) {
    const explicitName = String(outfit?.name || '').trim();
    if (explicitName && explicitName.toLowerCase() !== 'outfit') {
        return explicitName;
    }
    return t('outfit_detail.defaults.canvas_title', { default: 'OOTD Today' });
}

function _buildTextLayer(text, overrides = {}) {
    return {
        id: overrides.id || _nextLayerId(),
        kind: 'text',
        role: overrides.role || null,
        text: String(text || ''),
        x: _clampPercent(overrides.x, 8),
        y: _clampPercent(overrides.y, 12),
        fontFamily: _normalizeFontFamily(overrides.fontFamily || 'Playfair Display'),
        fontSize: _clamp(overrides.fontSize ?? 20, 8, 96),
        color: String(overrides.color || '#ffffff'),
        bold: overrides.bold !== undefined ? Boolean(overrides.bold) : true,
        italic: Boolean(overrides.italic),
        shadow: overrides.shadow !== undefined ? Boolean(overrides.shadow) : true,
        hasBg: Boolean(overrides.hasBg),
        align: ['left', 'center', 'right'].includes(overrides.align) ? overrides.align : 'left',
        src: null
    };
}

function _buildStickerLayer(config = {}) {
    return {
        id: config.id || _nextLayerId(),
        kind: 'sticker',
        role: config.role || null,
        text: String(config.text || ''),
        src: config.src || null,
        x: _clampPercent(config.x, 68),
        y: _clampPercent(config.y, 62),
        fontFamily: '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif',
        fontSize: _clamp(config.fontSize ?? 34, 16, 120),
        color: '#ffffff',
        bold: false,
        italic: false,
        shadow: config.shadow !== undefined ? Boolean(config.shadow) : true,
        hasBg: false,
        align: 'center'
    };
}

function _copyLayer(layer) {
    if (!layer) return null;
    if (layer.kind === 'sticker') {
        return _buildStickerLayer({
            ...layer,
            id: _nextLayerId(),
            role: null,
            x: _clampPercent(layer.x + 4, layer.x),
            y: _clampPercent(layer.y + 4, layer.y)
        });
    }

    return _buildTextLayer(layer.text, {
        ...layer,
        id: _nextLayerId(),
        role: null,
        x: _clampPercent(layer.x + 4, layer.x),
        y: _clampPercent(layer.y + 4, layer.y)
    });
}

function _normalizeLayer(rawLayer) {
    if (!rawLayer || typeof rawLayer !== 'object') return null;

    const kind = rawLayer.kind === 'sticker' || rawLayer.type === 'sticker' ? 'sticker' : 'text';

    if (kind === 'sticker') {
        return _buildStickerLayer({
            id: rawLayer.id,
            role: rawLayer.role,
            text: rawLayer.text,
            src: rawLayer.src || rawLayer.customStickerUrl || null,
            x: rawLayer.x,
            y: rawLayer.y,
            fontSize: rawLayer.fontSize ?? rawLayer.size,
            shadow: rawLayer.shadow
        });
    }

    return _buildTextLayer(rawLayer.text, {
        id: rawLayer.id,
        role: rawLayer.role,
        x: rawLayer.x,
        y: rawLayer.y,
        fontFamily: rawLayer.fontFamily || rawLayer.font,
        fontSize: rawLayer.fontSize ?? rawLayer.size,
        color: rawLayer.color,
        bold: rawLayer.bold,
        italic: rawLayer.italic,
        shadow: rawLayer.shadow,
        hasBg: rawLayer.hasBg,
        align: rawLayer.align
    });
}

function _findLayer(layerId) {
    return OD_EDITOR_STATE.layers.find((layer) => layer.id === layerId) || null;
}

function _getSelectedLayer() {
    return _findLayer(OD_EDITOR_STATE.selectedLayerId);
}

function _getSelectedTextLayer() {
    const layer = _getSelectedLayer();
    return layer?.kind === 'text' ? layer : null;
}

function _getRoleLayer(role) {
    return OD_EDITOR_STATE.layers.find((layer) => layer.role === role) || null;
}

function _getPrimaryTitleLayer() {
    return _getRoleLayer('title') || OD_EDITOR_STATE.layers.find((layer) => layer.kind === 'text') || null;
}

function _getPrimaryHashtagLayer() {
    return _getRoleLayer('hashtag')
        || OD_EDITOR_STATE.layers.find((layer) => layer.kind === 'text' && String(layer.text || '').trim().startsWith('#'))
        || null;
}

function _getPrimaryStickerLayer() {
    return OD_EDITOR_STATE.layers.find((layer) => layer.kind === 'sticker') || null;
}

function _deriveStickerSelection(layers) {
    const stickerLayer = Array.isArray(layers) ? layers.find((layer) => layer.kind === 'sticker') : null;
    if (!stickerLayer || stickerLayer.src) return '';
    return String(stickerLayer.text || '');
}

function _buildDefaultLayers(outfit, stylePreset = _getStylePreset('editorial')) {
    const titleStyle = stylePreset?.titleStyle || {};
    const hashtagStyle = stylePreset?.hashtagStyle || {};

    return [
        _buildTextLayer(_getDefaultCanvasTitle(outfit), {
            role: 'title',
            x: 8,
            y: 12,
            fontFamily: titleStyle.fontFamily || 'Playfair Display',
            fontSize: titleStyle.fontSize ?? 20,
            bold: titleStyle.bold !== undefined ? Boolean(titleStyle.bold) : true,
            italic: Boolean(titleStyle.italic),
            color: titleStyle.color || '#ffffff',
            shadow: titleStyle.shadow !== undefined ? Boolean(titleStyle.shadow) : true,
            hasBg: Boolean(titleStyle.hasBg)
        }),
        _buildTextLayer('#FitlyLook', {
            role: 'hashtag',
            x: 8,
            y: 80,
            fontFamily: hashtagStyle.fontFamily || 'Manrope',
            fontSize: hashtagStyle.fontSize ?? 14,
            bold: hashtagStyle.bold !== undefined ? Boolean(hashtagStyle.bold) : true,
            italic: Boolean(hashtagStyle.italic),
            color: hashtagStyle.color || 'rgba(255,255,255,0.7)',
            shadow: hashtagStyle.shadow !== undefined ? Boolean(hashtagStyle.shadow) : true,
            hasBg: Boolean(hashtagStyle.hasBg)
        })
    ];
}

function _buildDefaultEditorState(outfit) {
    const outfitName = _getDefaultOutfitName(outfit);
    const stylePreset = _getStylePreset('editorial');
    const layers = _buildDefaultLayers(outfit, stylePreset);

    return {
        ratio: stylePreset.ratio,
        activeTab: 'od-tool-text',
        styleKey: 'editorial',
        bgKey: _normalizeBgKey(stylePreset.bgKey),
        filterKey: _normalizeFilterKey(stylePreset.filterKey),
        filterStrength: _clampStrength(stylePreset.filterStrength),
        frameInset: _normalizeFrameInset(stylePreset.frameInset),
        frameRadius: _normalizeFrameRadius(stylePreset.frameRadius),
        imageScale: _normalizeImageScale(stylePreset.imageScale),
        imageFocusY: _normalizeImageFocusY(stylePreset.imageFocusY),
        overlayStrength: _normalizeOverlayStrength(stylePreset.overlayStrength),
        outfitName,
        selectedLayerId: null,
        editingLayerId: null,
        stickerSelection: '✨',
        layers
    };
}

function _buildLayersFromLegacyDraft(outfit, draft) {
    const titleText = _sanitizeDraftText(draft?.title, _getDefaultCanvasTitle(outfit));
    const hashtagText = _normalizeHashtag(draft?.hashtag || '#FitlyLook');
    const fontFamily = _normalizeFontFamily(draft?.fontFamily || 'Playfair Display');

    const layers = [
        _buildTextLayer(titleText, {
            role: 'title',
            x: draft?.titlePos?.x ?? 8,
            y: draft?.titlePos?.y ?? 12,
            fontFamily,
            fontSize: 20,
            bold: true,
            color: '#ffffff',
            shadow: true
        }),
        _buildTextLayer(hashtagText, {
            role: 'hashtag',
            x: draft?.hashtagPos?.x ?? 8,
            y: draft?.hashtagPos?.y ?? 80,
            fontFamily: 'Manrope',
            fontSize: 14,
            bold: true,
            color: 'rgba(255,255,255,0.7)',
            shadow: true
        })
    ];

    if (draft?.sticker || draft?.customStickerUrl) {
        layers.push(_buildStickerLayer({
            text: draft?.sticker || '',
            src: draft?.customStickerUrl || null,
            x: draft?.stickerPos?.x ?? 68,
            y: draft?.stickerPos?.y ?? 62,
            fontSize: draft?.customStickerUrl ? 44 : 34,
            shadow: true
        }));
    }

    return layers;
}

function _serializeLayer(layer) {
    return {
        id: layer.id,
        kind: layer.kind,
        role: layer.role || null,
        text: layer.text,
        src: layer.src || null,
        x: layer.x,
        y: layer.y,
        fontFamily: layer.fontFamily,
        fontSize: layer.fontSize,
        color: layer.color,
        bold: layer.bold,
        italic: layer.italic,
        shadow: layer.shadow,
        hasBg: layer.hasBg,
        align: layer.align
    };
}

function _serializeEditorState() {
    const titleLayer = _getPrimaryTitleLayer();
    const hashtagLayer = _getPrimaryHashtagLayer();
    const stickerLayer = _getPrimaryStickerLayer();

    return {
        ratio: OD_EDITOR_STATE.ratio,
        activeTab: OD_EDITOR_STATE.activeTab,
        styleKey: _normalizeStyleKey(OD_EDITOR_STATE.styleKey),
        bgKey: OD_EDITOR_STATE.bgKey,
        filterKey: OD_EDITOR_STATE.filterKey,
        filterStrength: _clampStrength(OD_EDITOR_STATE.filterStrength),
        frameInset: _normalizeFrameInset(OD_EDITOR_STATE.frameInset),
        frameRadius: _normalizeFrameRadius(OD_EDITOR_STATE.frameRadius),
        imageScale: _normalizeImageScale(OD_EDITOR_STATE.imageScale),
        imageFocusY: _normalizeImageFocusY(OD_EDITOR_STATE.imageFocusY),
        overlayStrength: _normalizeOverlayStrength(OD_EDITOR_STATE.overlayStrength),
        outfitName: _sanitizeDraftText(OD_EDITOR_STATE.outfitName, 'Outfit'),
        stickerSelection: OD_EDITOR_STATE.stickerSelection,
        layers: OD_EDITOR_STATE.layers.map(_serializeLayer),
        title: titleLayer?.text || '',
        hashtag: hashtagLayer?.text || '',
        sticker: stickerLayer?.src ? '' : (stickerLayer?.text || ''),
        customStickerUrl: stickerLayer?.src || null,
        fontFamily: titleLayer?.fontFamily || 'Playfair Display',
        titlePos: titleLayer ? { x: titleLayer.x, y: titleLayer.y } : { x: 8, y: 12 },
        hashtagPos: hashtagLayer ? { x: hashtagLayer.x, y: hashtagLayer.y } : { x: 8, y: 80 },
        stickerPos: stickerLayer ? { x: stickerLayer.x, y: stickerLayer.y } : { x: 68, y: 62 },
        updatedAt: Date.now()
    };
}

function _hydrateEditorState(outfit, draft) {
    const defaults = _buildDefaultEditorState(outfit);
    const nextState = {
        ...defaults,
        layers: defaults.layers.map(_serializeLayer).map(_normalizeLayer)
    };

    if (draft && typeof draft === 'object') {
        nextState.ratio = OD_RATIO_PRESETS[draft.ratio] ? draft.ratio : defaults.ratio;
        nextState.activeTab = typeof draft.activeTab === 'string' ? draft.activeTab : defaults.activeTab;
        nextState.bgKey = _normalizeBgKey(draft.bgKey ?? defaults.bgKey);
        nextState.filterKey = _normalizeFilterKey(draft.filterKey ?? defaults.filterKey);
        nextState.filterStrength = _clampStrength(draft.filterStrength ?? defaults.filterStrength);
        nextState.outfitName = _sanitizeDraftText(draft.outfitName, defaults.outfitName);

        const inferredStyleKey = _normalizeStyleKey(draft.styleKey || _inferStyleKey({
            ratio: nextState.ratio,
            bgKey: nextState.bgKey,
            filterKey: nextState.filterKey
        }));
        const stylePreset = _getStylePreset(inferredStyleKey);

        nextState.styleKey = inferredStyleKey;
        nextState.frameInset = _normalizeFrameInset(draft.frameInset ?? stylePreset.frameInset);
        nextState.frameRadius = _normalizeFrameRadius(draft.frameRadius ?? stylePreset.frameRadius);
        nextState.imageScale = _normalizeImageScale(draft.imageScale ?? stylePreset.imageScale);
        nextState.imageFocusY = _normalizeImageFocusY(draft.imageFocusY ?? stylePreset.imageFocusY);
        nextState.overlayStrength = _normalizeOverlayStrength(draft.overlayStrength ?? stylePreset.overlayStrength);

        if (Array.isArray(draft.layers) && draft.layers.length > 0) {
            nextState.layers = draft.layers.map(_normalizeLayer).filter(Boolean);
        } else {
            nextState.layers = _buildLayersFromLegacyDraft(outfit, draft);
        }
    }

    if (!Array.isArray(nextState.layers) || nextState.layers.length === 0) {
        nextState.layers = _buildDefaultLayers(outfit, _getStylePreset(nextState.styleKey));
    }

    nextState.selectedLayerId = null;
    nextState.editingLayerId = null;
    nextState.stickerSelection = _deriveStickerSelection(nextState.layers) || '✨';

    Object.assign(OD_EDITOR_STATE, nextState);
}

async function _readDraftStore() {
    try {
        const stored = await chrome.storage.local.get([OD_STORAGE_KEY]);
        return stored?.[OD_STORAGE_KEY] || {};
    } catch (_error) {
        try {
            return JSON.parse(localStorage.getItem(OD_STORAGE_KEY) || '{}');
        } catch {
            return {};
        }
    }
}

async function _writeDraftStore(store) {
    const trimmed = Object.fromEntries(
        Object.entries(store || {})
            .sort(([, left], [, right]) => (right?.updatedAt || 0) - (left?.updatedAt || 0))
            .slice(0, OD_MAX_DRAFTS)
    );

    try {
        await chrome.storage.local.set({ [OD_STORAGE_KEY]: trimmed });
    } catch (_error) {
        try {
            localStorage.setItem(OD_STORAGE_KEY, JSON.stringify(trimmed));
        } catch {
            /* ignore storage failure */
        }
    }
}

async function _loadSavedDraft(outfitId) {
    if (!outfitId) return null;
    const store = await _readDraftStore();
    return store[String(outfitId)] || null;
}

async function _persistCurrentDraft() {
    if (!_currentDetailOutfit?.id) return;
    const store = await _readDraftStore();
    store[String(_currentDetailOutfit.id)] = _serializeEditorState();
    await _writeDraftStore(store);
}

function _computeFilterCss() {
    const filterKey = _normalizeFilterKey(OD_EDITOR_STATE.filterKey);
    const preset = OD_FILTER_PRESETS[filterKey];
    if (!preset) return 'none';
    const strength = _clampStrength(OD_EDITOR_STATE.filterStrength) / 100;
    return preset.css(strength);
}

function _setActiveRatio(ratio) {
    if (!OD_RATIO_PRESETS[ratio]) return;
    OD_EDITOR_STATE.ratio = ratio;

    document.querySelectorAll('#outfit-detail-panel .od-ratio-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.ratio === ratio);
    });
}

function _setActiveTab(targetId) {
    if (!targetId) return;
    OD_EDITOR_STATE.activeTab = targetId;

    document.querySelectorAll('#outfit-detail-panel .od-tool-tab').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.target === targetId);
    });

    document.querySelectorAll('#outfit-detail-panel .od-tool-content').forEach((panel) => {
        panel.classList.toggle('active', panel.id === targetId);
    });
}

function _setActiveBg(bgKey, options = {}) {
    const normalized = _normalizeBgKey(bgKey);
    OD_EDITOR_STATE.bgKey = normalized;

    const preset = OD_BACKGROUND_PRESETS[normalized];
    if (options.applyHint && preset?.recommendedFrameInset) {
        OD_EDITOR_STATE.frameInset = Math.max(
            _normalizeFrameInset(OD_EDITOR_STATE.frameInset),
            _normalizeFrameInset(preset.recommendedFrameInset)
        );
    }

    document.querySelectorAll('#outfit-detail-panel .od-bg-chip').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.bgKey === normalized);
    });
}

function _setActiveFilter(filterKey) {
    const normalized = _normalizeFilterKey(filterKey);
    OD_EDITOR_STATE.filterKey = normalized;

    document.querySelectorAll('#outfit-detail-panel .od-filter-chip').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.filterKey === normalized);
    });
}

function _setActiveStylePreset(styleKey) {
    const normalized = _normalizeStyleKey(styleKey);
    OD_EDITOR_STATE.styleKey = normalized;

    document.querySelectorAll('#outfit-detail-panel .od-style-card').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.styleKey === normalized);
    });

    document.querySelectorAll('#outfit-detail-panel .od-bg-look-card').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.styleKey === normalized);
    });

    const caption = _odEl('od-style-caption');
    if (caption) {
        caption.textContent = _getStylePreset(normalized).caption || _getStylePreset(normalized).label;
    }
}

function _setActiveStickerSelection(stickerValue) {
    OD_EDITOR_STATE.stickerSelection = stickerValue || '';

    document.querySelectorAll('#outfit-detail-panel .od-sticker-chip[data-sticker-value]').forEach((btn) => {
        btn.classList.toggle('active', String(btn.dataset.stickerValue || '') === String(OD_EDITOR_STATE.stickerSelection || ''));
    });
}

function _getBackgroundPreset() {
    return OD_BACKGROUND_PRESETS[_normalizeBgKey(OD_EDITOR_STATE.bgKey)] || OD_BACKGROUND_PRESETS.night;
}

function _syncDerivedStyleState() {
    const nextStyleKey = _inferStyleKey({
        ratio: OD_EDITOR_STATE.ratio,
        bgKey: OD_EDITOR_STATE.bgKey,
        filterKey: OD_EDITOR_STATE.filterKey
    });
    _setActiveStylePreset(nextStyleKey);
}

function _syncBackgroundFocusControls() {
    const chips = Array.from(document.querySelectorAll('#outfit-detail-panel .od-bg-depth-chip'));
    if (chips.length === 0) return;

    const frameInset = _normalizeFrameInset(OD_EDITOR_STATE.frameInset);
    let closestInset = Number(chips[0].dataset.frameInset || frameInset);
    let closestDistance = Math.abs(closestInset - frameInset);

    chips.forEach((btn) => {
        const targetInset = Number(btn.dataset.frameInset || frameInset);
        const distance = Math.abs(targetInset - frameInset);
        if (distance < closestDistance) {
            closestInset = targetInset;
            closestDistance = distance;
        }
    });

    chips.forEach((btn) => {
        btn.classList.toggle('active', Number(btn.dataset.frameInset || frameInset) === closestInset);
    });
}

function _syncBackgroundPreviewAssets() {
    document.querySelectorAll('#outfit-detail-panel .od-bg-thumb[data-bg-key]').forEach((node) => {
        _applyBackgroundSurface(node, node.dataset.bgKey);
    });

    document.querySelectorAll('#outfit-detail-panel .od-scene-thumb[data-bg-key]').forEach((node) => {
        _applyBackgroundSurface(node, node.dataset.bgKey);
    });

    document.querySelectorAll('#outfit-detail-panel .od-bg-look-visual[data-style-key]').forEach((node) => {
        const stylePreset = _getStylePreset(node.dataset.styleKey);
        _applyBackgroundSurface(node, stylePreset.bgKey);
    });
}

function _getOverlayTone() {
    const stylePreset = _getStylePreset(OD_EDITOR_STATE.styleKey);
    return OD_OVERLAY_TONES[stylePreset.overlayTone] || OD_OVERLAY_TONES.editorial;
}

function _buildOverlayCss() {
    const tone = _getOverlayTone();
    const intensity = _normalizeOverlayStrength(OD_EDITOR_STATE.overlayStrength) / 100;

    return [
        `radial-gradient(circle at 18% 14%, ${_colorWithAlpha(tone.highlight, 0.16 + intensity * 0.18)} 0%, rgba(255,255,255,0) 56%)`,
        `radial-gradient(circle at 82% 82%, ${_colorWithAlpha(tone.wash, 0.08 + intensity * 0.18)} 0%, rgba(255,255,255,0) 52%)`,
        `linear-gradient(180deg, ${_colorWithAlpha(tone.accent || tone.highlight, 0.04 + intensity * 0.06)} 0%, rgba(255,255,255,0) 38%, ${_colorWithAlpha(tone.shadow, 0.16 + intensity * 0.22)} 100%)`,
        `radial-gradient(circle at 50% 46%, rgba(255,255,255,0) 48%, ${_colorWithAlpha(tone.vignette, 0.08 + intensity * 0.18)} 100%)`
    ].join(',');
}

function _applyLayerStylePreset(layer, styleConfig = {}) {
    if (!layer || !styleConfig) return;
    if (styleConfig.fontFamily) layer.fontFamily = _normalizeFontFamily(styleConfig.fontFamily);
    if (styleConfig.fontSize !== undefined) layer.fontSize = _clamp(styleConfig.fontSize, 8, 96);
    if (styleConfig.color) layer.color = styleConfig.color;
    if (styleConfig.bold !== undefined) layer.bold = Boolean(styleConfig.bold);
    if (styleConfig.italic !== undefined) layer.italic = Boolean(styleConfig.italic);
    if (styleConfig.shadow !== undefined) layer.shadow = Boolean(styleConfig.shadow);
    if (styleConfig.hasBg !== undefined) layer.hasBg = Boolean(styleConfig.hasBg);
    if (styleConfig.align) layer.align = styleConfig.align;
}

function _applyPresetRoleStyles(stylePreset) {
    const titleLayer = _getRoleLayer('title');
    const hashtagLayer = _getRoleLayer('hashtag');

    if (titleLayer) _applyLayerStylePreset(titleLayer, stylePreset.titleStyle);
    if (hashtagLayer) _applyLayerStylePreset(hashtagLayer, stylePreset.hashtagStyle);
}

function _syncStageControls() {
    _setActiveStylePreset(OD_EDITOR_STATE.styleKey);

    const imageScale = _normalizeImageScale(OD_EDITOR_STATE.imageScale);
    const imageFocusY = _normalizeImageFocusY(OD_EDITOR_STATE.imageFocusY);
    const filterStrength = _clampStrength(OD_EDITOR_STATE.filterStrength);

    const imageScaleSlider = _odEl('od-image-scale-slider');
    const imageScaleValue = _odEl('od-image-scale-value');
    const imageFocusSlider = _odEl('od-image-focus-slider');
    const imageFocusValue = _odEl('od-image-focus-value');
    const filterSlider = _odEl('od-filter-strength');
    const filterValue = _odEl('od-filter-strength-value');

    if (imageScaleSlider) imageScaleSlider.value = String(imageScale);
    if (imageScaleValue) imageScaleValue.textContent = `${imageScale}%`;

    if (imageFocusSlider) imageFocusSlider.value = String(imageFocusY);
    if (imageFocusValue) imageFocusValue.textContent = _formatFocusLabel(imageFocusY);

    if (filterSlider) filterSlider.value = String(filterStrength);
    if (filterValue) filterValue.textContent = `${filterStrength}%`;

    _syncBackgroundFocusControls();
}

function _applyStylePreset(styleKey) {
    const preset = _getStylePreset(styleKey);

    OD_EDITOR_STATE.styleKey = _normalizeStyleKey(styleKey);
    OD_EDITOR_STATE.ratio = preset.ratio;
    OD_EDITOR_STATE.bgKey = _normalizeBgKey(preset.bgKey);
    OD_EDITOR_STATE.filterKey = _normalizeFilterKey(preset.filterKey);
    OD_EDITOR_STATE.filterStrength = _clampStrength(preset.filterStrength);
    OD_EDITOR_STATE.frameInset = _normalizeFrameInset(preset.frameInset);
    OD_EDITOR_STATE.frameRadius = _normalizeFrameRadius(preset.frameRadius);
    OD_EDITOR_STATE.imageScale = _normalizeImageScale(preset.imageScale);
    OD_EDITOR_STATE.imageFocusY = _normalizeImageFocusY(preset.imageFocusY);
    OD_EDITOR_STATE.overlayStrength = _normalizeOverlayStrength(preset.overlayStrength);

    _applyPresetRoleStyles(preset);
    _setActiveRatio(OD_EDITOR_STATE.ratio);
    _setActiveBg(OD_EDITOR_STATE.bgKey);
    _setActiveFilter(OD_EDITOR_STATE.filterKey);
    _setActiveStylePreset(OD_EDITOR_STATE.styleKey);
    _applyEditorVisuals();
}

function _getOutfitSourceLabel(outfit) {
    const source = String(outfit?.source || '').toLowerCase();
    if (source === 'external') return 'Web import';
    if (source === 'local') return 'Lưu cục bộ';
    if (source === 'tryon' || source === 'ai') return 'AI try-on';
    return 'Fitly';
}

function _normalizeOutfitImageUrl(url) {
    if (!url) return '';
    try {
        const parsed = new URL(url);
        return `${parsed.origin}${parsed.pathname}`;
    } catch (_error) {
        return url;
    }
}

function _isReferenceOnlyOutfit(outfit) {
    if (!outfit) return false;
    if (outfit.isReferenceOnly === true) return true;
    const source = String(outfit.source || outfit.sourceType || outfit.source_type || '').toLowerCase();
    return source === 'external';
}

function _revealTryOnWorkspaceFromOutfitDetail() {
    closeOutfitDetail();

    const wardrobeSection = _odEl('wardrobe-section');
    if (wardrobeSection) wardrobeSection.classList.add('hidden');

    const mainContent = _odEl('main-content');
    if (mainContent) mainContent.classList.remove('hidden');

    if (typeof hideResultInline === 'function') {
        hideResultInline();
    } else {
        _odEl('inline-result-section')?.classList.add('hidden');
    }
}

function _ensureUserModelSelectionForReferenceOutfit(referenceImageUrl) {
    const userModels = Array.isArray(state.userModels) ? state.userModels : [];
    if (userModels.length === 0) return false;

    const normalizedReferenceUrl = _normalizeOutfitImageUrl(referenceImageUrl);
    const seenCandidateKeys = new Set();
    const currentModelFromUrl = userModels.find((model) =>
        _normalizeOutfitImageUrl(model?.url || model?.imageUrl) === _normalizeOutfitImageUrl(state.modelImage)
    ) || null;
    const orderedCandidates = [
        state.selectedModelId
            ? userModels.find((model) => String(model?.id) === String(state.selectedModelId))
            : null,
        currentModelFromUrl,
        state.defaultModelId
            ? userModels.find((model) => String(model?.id) === String(state.defaultModelId))
            : null,
        ...userModels,
    ].filter((candidate) => {
        if (!candidate) return false;
        const key = String(candidate.id || candidate.url || candidate.imageUrl || '');
        if (!key || seenCandidateKeys.has(key)) return false;
        seenCandidateKeys.add(key);
        return true;
    });

    const nextUserModel = orderedCandidates.find((candidate) => {
        const candidateUrl = candidate?.url || candidate?.imageUrl || '';
        return candidateUrl && _normalizeOutfitImageUrl(candidateUrl) !== normalizedReferenceUrl;
    });

    if (!nextUserModel) return false;

    const nextModelUrl = nextUserModel.url || nextUserModel.imageUrl;
    state.selectedModelId = nextUserModel.id || null;
    state.modelImage = nextModelUrl;
    chrome.storage.local.set({ model_image: nextModelUrl }).catch(() => { });
    return true;
}

function _setMixMatchToggleState(isActive) {
    const mixMatchToggle = _odEl('mix-match-toggle');
    if (!mixMatchToggle) return;
    mixMatchToggle.classList.toggle('active', Boolean(isActive));
}

async function _applyReferenceOutfitToCurrentModel(outfit) {
    if (!outfit?.imageUrl) {
        _odToast('Không tìm thấy ảnh outfit tham chiếu.', 'warning');
        return false;
    }

    _revealTryOnWorkspaceFromOutfitDetail();

    const hasUserModel = _ensureUserModelSelectionForReferenceOutfit(outfit.imageUrl);

    state.currentResultId = null;
    state.selectedResultIds = [];
    state.clothingImage = outfit.imageUrl;
    state.clothingSourceUrl = outfit.sourceUrl || null;
    state.selectedItems = [{
        id: `reference_outfit_${outfit.id || Date.now()}`,
        imageUrl: outfit.imageUrl,
        originalUrl: outfit.imageUrl,
        _originalUrl: outfit.imageUrl,
        category: 'outfit',
        name: outfit.name || 'Outfit reference',
        sourceUrl: outfit.sourceUrl || null,
        transferMode: 'full_outfit',
        imageType: 'on_model',
        isPrimary: true,
        isReferenceOnly: true,
    }];
    state.mixMatchMode = false;
    state.continueStylingMode = false;

    _setMixMatchToggleState(false);
    _odEl('clothing-image-container')?.classList.remove('hidden');

    try {
        await chrome.storage.local.set({ fitly_mix_match_mode: false });
    } catch (_error) {
        // Best-effort persistence only.
    }

    if (window.saveSelectedItems) {
        try {
            await saveSelectedItems();
        } catch (_error) {
            // Keep UI responsive even if persistence fails.
        }
    }

    if (window.updateUI) updateUI();
    if (window.renderClothingHistory) renderClothingHistory();
    if (window.renderOutfitSlotsGrid) renderOutfitSlotsGrid();

    _odToast(
        hasUserModel
            ? _odT('all_outfits.reference_outfit_ready', 'Đã nạp outfit tham chiếu. Bấm "Thử đồ" để chuyển outfit này sang mẫu của bạn.')
            : _odT('all_outfits.reference_outfit_need_model', 'Đã nạp outfit tham chiếu. Hãy chọn ảnh mẫu toàn thân của bạn rồi bấm "Thử đồ".'),
        hasUserModel ? 'success' : 'warning'
    );

    const focusTarget = hasUserModel ? _odEl('try-on-btn') || _odEl('clothing-image-container') : _odEl('model-image-container');
    if (focusTarget && typeof focusTarget.scrollIntoView === 'function') {
        focusTarget.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    return true;
}

function _syncOverviewMeta() {
    const sourceBadge = _odEl('od-source-badge');
    const timeBadge = _odEl('od-time-badge');

    if (sourceBadge) {
        sourceBadge.textContent = _getOutfitSourceLabel(_currentDetailOutfit);
    }

    if (timeBadge) {
        if (_currentDetailOutfit?.timestamp && typeof getTimeAgo === 'function') {
            timeBadge.textContent = getTimeAgo(_currentDetailOutfit.timestamp) || 'Vừa tạo';
        } else {
            timeBadge.textContent = 'Vừa tạo';
        }
    }
}

function _syncLegacyInputs() {
    const outfitNameInput = _odEl('od-outfit-name-input');
    const titleInput = _odEl('od-main-text-input');
    const hashtagInput = _odEl('od-hashtag-input');
    const filterStrength = _odEl('od-filter-strength');
    const fontSelect = _odEl('od-font-select');

    const titleLayer = _getPrimaryTitleLayer();
    const hashtagLayer = _getPrimaryHashtagLayer();
    const selectedTextLayer = _getSelectedTextLayer();

    if (outfitNameInput) outfitNameInput.value = OD_EDITOR_STATE.outfitName || '';
    if (titleInput) titleInput.value = titleLayer?.text || '';
    if (hashtagInput) hashtagInput.value = hashtagLayer?.text || '';
    if (filterStrength) filterStrength.value = String(_clampStrength(OD_EDITOR_STATE.filterStrength));
    if (fontSelect) {
        fontSelect.value = _normalizeFontFamily(selectedTextLayer?.fontFamily || titleLayer?.fontFamily || 'Playfair Display');
    }
}

function _syncTextControls() {
    const textControls = _odEl('od-text-controls');
    const selectedTextLayer = _getSelectedTextLayer();

    if (!textControls) return;

    if (!selectedTextLayer) {
        textControls.classList.remove('show');
        return;
    }

    textControls.classList.add('show');

    const sizeSlider = _odEl('od-size-slider');
    const sizeValue = _odEl('od-size-value');

    if (sizeSlider) sizeSlider.value = String(selectedTextLayer.fontSize);
    if (sizeValue) sizeValue.textContent = String(selectedTextLayer.fontSize);

    document.querySelectorAll('#outfit-detail-panel .od-font-pill').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.font === selectedTextLayer.fontFamily);
    });

    document.querySelectorAll('#outfit-detail-panel .od-color-swatch').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.color === selectedTextLayer.color);
    });

    _odEl('od-style-bold')?.classList.toggle('active', Boolean(selectedTextLayer.bold));
    _odEl('od-style-italic')?.classList.toggle('active', Boolean(selectedTextLayer.italic));
    _odEl('od-style-shadow')?.classList.toggle('active', Boolean(selectedTextLayer.shadow));
    _odEl('od-style-bg')?.classList.toggle('active', Boolean(selectedTextLayer.hasBg));

    document.querySelectorAll('#outfit-detail-panel .od-align-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.align === selectedTextLayer.align);
    });
}

function _applyLayerStyles(layer, node) {
    if (!layer || !node) return;

    if (layer.kind === 'sticker' && layer.src) {
        const size = Math.max(layer.fontSize * 1.45, 34);
        node.textContent = '';
        node.style.width = `${size}px`;
        node.style.height = `${size}px`;
        node.style.backgroundImage = `url(${layer.src})`;
        node.style.backgroundSize = 'contain';
        node.style.backgroundRepeat = 'no-repeat';
        node.style.backgroundPosition = 'center';
        node.style.padding = '0';
        node.style.backgroundColor = 'transparent';
        node.style.borderRadius = '0';
        node.style.textShadow = 'none';
        node.style.whiteSpace = 'nowrap';
        return;
    }

    node.textContent = layer.text || '';
    node.style.width = 'auto';
    node.style.height = 'auto';
    node.style.backgroundImage = 'none';
    node.style.fontSize = `${layer.fontSize}px`;
    node.style.color = layer.color;
    node.style.fontFamily = layer.kind === 'sticker'
        ? '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'
        : `"${layer.fontFamily}", ${layer.fontFamily === 'Playfair Display' || layer.fontFamily === 'Cormorant Garamond' ? 'serif' : 'sans-serif'}`;
    node.style.fontWeight = layer.bold ? '700' : '500';
    node.style.fontStyle = layer.italic ? 'italic' : 'normal';
    node.style.textShadow = layer.shadow ? '0 4px 14px rgba(15, 23, 42, 0.4)' : 'none';
    node.style.background = layer.hasBg ? 'rgba(17, 24, 39, 0.45)' : 'transparent';
    node.style.borderRadius = layer.hasBg ? '12px' : '0';
    node.style.padding = layer.hasBg ? '4px 8px' : '2px 4px';
    node.style.textAlign = layer.align;
    node.style.whiteSpace = layer.kind === 'sticker' ? 'nowrap' : 'pre-wrap';
    node.style.lineHeight = layer.kind === 'sticker' ? '1' : '1.25';
}

function _selectLayer(layerId, options = {}) {
    OD_EDITOR_STATE.selectedLayerId = layerId || null;

    const layer = _getSelectedLayer();
    if (layer?.kind === 'text' && !options.keepTab) {
        _setActiveTab('od-tool-text');
    } else if (layer?.kind === 'sticker') {
        _setActiveStickerSelection(layer.src ? '' : layer.text);
    }

    _renderCanvasLayers();
    _syncLegacyInputs();
    _syncTextControls();
}

function _deselectAll() {
    _selectLayer(null, { keepTab: true });
}

function _renderCanvasLayers() {
    const host = _odEl('od-layer-host');
    if (!host) return;

    host.innerHTML = '';

    OD_EDITOR_STATE.layers.forEach((layer) => {
        const layerEl = document.createElement('div');
        layerEl.className = `od-layer od-layer-${layer.kind}${OD_EDITOR_STATE.selectedLayerId === layer.id ? ' selected' : ''}`;
        layerEl.id = layer.id;
        layerEl.style.left = `${layer.x}%`;
        layerEl.style.top = `${layer.y}%`;

        const handles = document.createElement('div');
        handles.className = 'od-layer-handles';

        if (layer.kind === 'text') {
            const editBtn = document.createElement('button');
            editBtn.className = 'od-layer-action';
            editBtn.type = 'button';
            editBtn.title = 'Sửa';
            editBtn.innerHTML = '<span class="material-symbols-outlined">edit</span>';
            editBtn.addEventListener('click', (event) => {
                event.stopPropagation();
                _openInlineEditor(layer.text || '', layer.id);
            });
            handles.appendChild(editBtn);
        }

        const duplicateBtn = document.createElement('button');
        duplicateBtn.className = 'od-layer-action';
        duplicateBtn.type = 'button';
        duplicateBtn.title = 'Nhân đôi';
        duplicateBtn.innerHTML = '<span class="material-symbols-outlined">content_copy</span>';
        duplicateBtn.addEventListener('click', (event) => {
            event.stopPropagation();
            const clonedLayer = _copyLayer(layer);
            if (!clonedLayer) return;
            OD_EDITOR_STATE.layers.push(clonedLayer);
            _selectLayer(clonedLayer.id);
        });
        handles.appendChild(duplicateBtn);

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'od-layer-action';
        deleteBtn.type = 'button';
        deleteBtn.title = 'Xóa';
        deleteBtn.innerHTML = '<span class="material-symbols-outlined">delete</span>';
        deleteBtn.addEventListener('click', (event) => {
            event.stopPropagation();
            OD_EDITOR_STATE.layers = OD_EDITOR_STATE.layers.filter((entry) => entry.id !== layer.id);
            if (OD_EDITOR_STATE.selectedLayerId === layer.id) {
                OD_EDITOR_STATE.selectedLayerId = null;
            }
            _renderCanvasLayers();
            _syncLegacyInputs();
            _syncTextControls();
        });
        handles.appendChild(deleteBtn);

        const node = document.createElement('div');
        node.className = 'od-layer-node';
        _applyLayerStyles(layer, node);

        const resizeHandle = document.createElement('div');
        resizeHandle.className = 'od-layer-resize';
        resizeHandle.addEventListener('pointerdown', (event) => {
            event.stopPropagation();
            event.preventDefault();
            _startResizeGesture(event, layer.id);
        });

        layerEl.appendChild(handles);
        layerEl.appendChild(node);
        layerEl.appendChild(resizeHandle);

        layerEl.addEventListener('dblclick', (event) => {
            if (layer.kind !== 'text') return;
            event.stopPropagation();
            _openInlineEditor(layer.text || '', layer.id);
        });

        layerEl.addEventListener('pointerdown', (event) => {
            if (event.target.closest('.od-layer-action') || event.target.closest('.od-layer-resize')) return;
            event.preventDefault();
            event.stopPropagation();
            _selectLayer(layer.id);
            _startDragGesture(event, layer.id);
        });

        host.appendChild(layerEl);
    });
}

function _applyEditorVisuals() {
    const canvas = _odEl('od-canvas');
    const bgLayer = _odEl('od-canvas-bg');
    const sceneLayer = _odEl('od-canvas-scene');
    const image = _odEl('od-result-img-preview');
    const frame = _odEl('od-photo-frame');
    const overlay = _odEl('od-canvas-overlay');
    if (!canvas || !bgLayer || !sceneLayer || !image || !frame || !overlay) return;

    const ratioPreset = OD_RATIO_PRESETS[OD_EDITOR_STATE.ratio] || OD_RATIO_PRESETS['1:1'];
    const imageScale = _normalizeImageScale(OD_EDITOR_STATE.imageScale) / 100;
    const imageFocusY = _normalizeImageFocusY(OD_EDITOR_STATE.imageFocusY);

    canvas.style.aspectRatio = ratioPreset.aspect;
    canvas.style.setProperty('--od-frame-inset', `24px`);
    canvas.style.setProperty('--od-frame-radius', `16px`);
    bgLayer.style.background = '#fcfcfc'; // Minimalist clean background
    frame.style.background = `rgba(255,255,255,0.4)`;
    frame.style.boxShadow = `0 18px 40px rgba(82, 66, 51, 0.12)`;
    frame.style.borderRadius = `16px`; // Bo góc tinh tế
    frame.style.overflow = `hidden`;

    sceneLayer.textContent = '';
    sceneLayer.style.background = 'transparent';
    sceneLayer.style.backgroundImage = 'none';
    sceneLayer.style.opacity = '0';
    sceneLayer.style.transform = 'scale(0.96)';
    sceneLayer.style.textShadow = 'none';

    const filterCss = _computeFilterCss();
    image.style.setProperty('--od-filter', filterCss);
    image.style.setProperty('--od-image-scale', String(imageScale));
    image.style.setProperty('--od-image-focus-y', `${imageFocusY}%`);
    image.style.filter = filterCss;
    overlay.style.background = _buildOverlayCss();

    _syncBackgroundPreviewAssets();
    _renderCanvasLayers();
    _syncLegacyInputs();
    _syncTextControls();
    _syncStageControls();
}

function _openInlineEditor(initialValue = '', editingLayerId = null) {
    const modal = _odEl('od-inline-edit');
    const input = _odEl('od-inline-text-input');
    if (!modal || !input) return;

    OD_EDITOR_STATE.editingLayerId = editingLayerId;
    input.value = initialValue || '';
    modal.classList.remove('hidden');

    window.setTimeout(() => {
        input.focus();
        input.select();
    }, 30);
}

function _closeInlineEditor() {
    const modal = _odEl('od-inline-edit');
    if (modal) {
        modal.classList.add('hidden');
    }
    OD_EDITOR_STATE.editingLayerId = null;
}

function _confirmInlineEditor() {
    const input = _odEl('od-inline-text-input');
    if (!input) return;

    const text = String(input.value || '').trim();
    const editingLayerId = OD_EDITOR_STATE.editingLayerId;
    _closeInlineEditor();

    if (!text) return;

    if (editingLayerId) {
        const layer = _findLayer(editingLayerId);
        if (layer?.kind === 'text') {
            layer.text = layer.role === 'hashtag' ? _normalizeHashtag(text) : text;
            _selectLayer(layer.id, { keepTab: true });
        }
        return;
    }

    const isHashtag = text.startsWith('#');
    const stylePreset = _getStylePreset(OD_EDITOR_STATE.styleKey);
    const styleConfig = isHashtag ? (stylePreset.hashtagStyle || {}) : (stylePreset.titleStyle || {});
    const nextLayer = _buildTextLayer(text, {
        x: 8 + Math.random() * 8,
        y: isHashtag ? 76 : 12 + Math.random() * 6,
        fontFamily: styleConfig.fontFamily || (isHashtag ? 'Manrope' : 'Playfair Display'),
        fontSize: styleConfig.fontSize ?? (isHashtag ? 14 : 20),
        color: styleConfig.color || (isHashtag ? 'rgba(255,255,255,0.7)' : '#ffffff'),
        bold: styleConfig.bold !== undefined ? Boolean(styleConfig.bold) : true,
        italic: Boolean(styleConfig.italic),
        shadow: styleConfig.shadow !== undefined ? Boolean(styleConfig.shadow) : true,
        hasBg: Boolean(styleConfig.hasBg)
    });

    OD_EDITOR_STATE.layers.push(nextLayer);
    _selectLayer(nextLayer.id);
}

function _updateOrCreateRoleLayer(role, nextText) {
    let layer = _getRoleLayer(role);
    const stylePreset = _getStylePreset(OD_EDITOR_STATE.styleKey);
    const styleConfig = role === 'hashtag' ? (stylePreset.hashtagStyle || {}) : (stylePreset.titleStyle || {});

    if (!layer) {
        layer = role === 'hashtag'
            ? _buildTextLayer(nextText || '#FitlyLook', {
                role,
                x: 8,
                y: 80,
                fontFamily: styleConfig.fontFamily || 'Manrope',
                fontSize: styleConfig.fontSize ?? 14,
                bold: styleConfig.bold !== undefined ? Boolean(styleConfig.bold) : true,
                italic: Boolean(styleConfig.italic),
                color: styleConfig.color || 'rgba(255,255,255,0.7)',
                shadow: styleConfig.shadow !== undefined ? Boolean(styleConfig.shadow) : true,
                hasBg: Boolean(styleConfig.hasBg)
            })
            : _buildTextLayer(nextText || _getDefaultCanvasTitle(_currentDetailOutfit), {
                role,
                x: 8,
                y: 12,
                fontFamily: styleConfig.fontFamily || 'Playfair Display',
                fontSize: styleConfig.fontSize ?? 20,
                bold: styleConfig.bold !== undefined ? Boolean(styleConfig.bold) : true,
                italic: Boolean(styleConfig.italic),
                color: styleConfig.color || '#ffffff',
                shadow: styleConfig.shadow !== undefined ? Boolean(styleConfig.shadow) : true,
                hasBg: Boolean(styleConfig.hasBg)
            });
        OD_EDITOR_STATE.layers.unshift(layer);
    }

    layer.text = role === 'hashtag' ? _normalizeHashtag(nextText) : String(nextText || '');
    return layer;
}

function _addPresetLayer(text) {
    const isHashtag = String(text || '').trim().startsWith('#');
    const stylePreset = _getStylePreset(OD_EDITOR_STATE.styleKey);
    const styleConfig = isHashtag ? (stylePreset.hashtagStyle || {}) : (stylePreset.titleStyle || {});
    const layer = _buildTextLayer(text, {
        x: 8 + Math.random() * 8,
        y: isHashtag ? 76 : 12 + Math.random() * 6,
        fontFamily: styleConfig.fontFamily || (isHashtag ? 'Manrope' : 'Playfair Display'),
        fontSize: styleConfig.fontSize ?? (isHashtag ? 14 : 20),
        color: styleConfig.color || (isHashtag ? 'rgba(255,255,255,0.7)' : '#ffffff'),
        bold: styleConfig.bold !== undefined ? Boolean(styleConfig.bold) : true,
        italic: Boolean(styleConfig.italic),
        shadow: styleConfig.shadow !== undefined ? Boolean(styleConfig.shadow) : true,
        hasBg: Boolean(styleConfig.hasBg)
    });

    OD_EDITOR_STATE.layers.push(layer);
    _selectLayer(layer.id);
}

function _addStickerLayer(text, config = {}) {
    const layer = _buildStickerLayer({
        text,
        src: config.src || null,
        x: config.x,
        y: config.y,
        fontSize: config.fontSize
    });

    OD_EDITOR_STATE.layers.push(layer);
    _setActiveStickerSelection(config.src ? '' : text);
    _selectLayer(layer.id, { keepTab: true });
}

function _startDragGesture(event, layerId) {
    const canvas = _odEl('od-canvas');
    const layer = _findLayer(layerId);
    if (!canvas || !layer) return;

    _odGesture = {
        type: 'drag',
        layerId,
        startX: event.clientX,
        startY: event.clientY,
        baseX: layer.x,
        baseY: layer.y,
        rect: canvas.getBoundingClientRect()
    };
}

function _startResizeGesture(event, layerId) {
    const canvas = _odEl('od-canvas');
    const layer = _findLayer(layerId);
    if (!canvas || !layer) return;

    _selectLayer(layerId, { keepTab: true });
    _odGesture = {
        type: 'resize',
        layerId,
        startX: event.clientX,
        startFontSize: layer.fontSize,
        rect: canvas.getBoundingClientRect()
    };
}

function _onGlobalPointerMove(event) {
    if (!_odGesture) return;

    const layer = _findLayer(_odGesture.layerId);
    if (!layer) return;

    if (_odGesture.type === 'drag') {
        const deltaXPct = ((event.clientX - _odGesture.startX) / _odGesture.rect.width) * 100;
        const deltaYPct = ((event.clientY - _odGesture.startY) / _odGesture.rect.height) * 100;
        layer.x = _clampPercent(_odGesture.baseX + deltaXPct, layer.x);
        layer.y = _clampPercent(_odGesture.baseY + deltaYPct, layer.y);
    } else if (_odGesture.type === 'resize') {
        const delta = (event.clientX - _odGesture.startX) * 0.28;
        const minSize = layer.kind === 'sticker' ? 16 : 8;
        const maxSize = layer.kind === 'sticker' ? 120 : 96;
        layer.fontSize = _clamp(_odGesture.startFontSize + delta, minSize, maxSize);
    }

    _renderCanvasLayers();
    _syncLegacyInputs();
    _syncTextControls();
}

function _onGlobalPointerUp() {
    _odGesture = null;
}

function _drawCoverImage(ctx, img, targetX, targetY, targetWidth, targetHeight, options = {}) {
    const imageRatio = img.width / img.height;
    const targetRatio = targetWidth / targetHeight;
    const scale = _normalizeImageScale(options.imageScale ?? OD_EDITOR_STATE.imageScale) / 100;
    const imageFocusY = _normalizeImageFocusY(options.imageFocusY ?? OD_EDITOR_STATE.imageFocusY) / 100;
    let drawWidth = targetWidth;
    let drawHeight = targetHeight;

    if (imageRatio > targetRatio) {
        drawHeight = targetHeight;
        drawWidth = targetHeight * imageRatio;
    } else {
        drawWidth = targetWidth;
        drawHeight = targetWidth / imageRatio;
    }

    drawWidth *= scale;
    drawHeight *= scale;

    const overflowX = Math.max(0, drawWidth - targetWidth);
    const overflowY = Math.max(0, drawHeight - targetHeight);
    const drawX = targetX - overflowX / 2;
    const drawY = targetY - overflowY * imageFocusY;

    ctx.drawImage(img, drawX, drawY, drawWidth, drawHeight);
}

function _roundedRectPath(ctx, x, y, width, height, radius) {
    const nextRadius = Math.max(0, Math.min(radius, width / 2, height / 2));
    ctx.beginPath();
    ctx.moveTo(x + nextRadius, y);
    ctx.lineTo(x + width - nextRadius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + nextRadius);
    ctx.lineTo(x + width, y + height - nextRadius);
    ctx.quadraticCurveTo(x + width, y + height, x + width - nextRadius, y + height);
    ctx.lineTo(x + nextRadius, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - nextRadius);
    ctx.lineTo(x, y + nextRadius);
    ctx.quadraticCurveTo(x, y, x + nextRadius, y);
    ctx.closePath();
}

function _clipRoundedRect(ctx, x, y, width, height, radius) {
    _roundedRectPath(ctx, x, y, width, height, radius);
    ctx.clip();
}

function _fillRoundedRect(ctx, x, y, width, height, radius, fillStyle) {
    ctx.save();
    _roundedRectPath(ctx, x, y, width, height, radius);
    ctx.fillStyle = fillStyle;
    ctx.fill();
    ctx.restore();
}

function _loadImage(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = src;
    });
}

function _drawBackground(ctx, width, height) {
    const preset = _getBackgroundPreset();
    const exportDef = preset.export;

    if (!exportDef) {
        ctx.fillStyle = '#f5f5f5';
        ctx.fillRect(0, 0, width, height);
        return;
    }

    if (exportDef.kind === 'solid') {
        ctx.fillStyle = exportDef.color || '#f5f5f5';
        ctx.fillRect(0, 0, width, height);
        return;
    }

    const colors = Array.isArray(exportDef.colors) ? exportDef.colors : ['#f5f5f5', '#ffffff'];
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    const lastIndex = Math.max(colors.length - 1, 1);
    colors.forEach((color, index) => {
        gradient.addColorStop(index / lastIndex, color);
    });
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
}

async function _drawSceneDecoration(ctx, width, height) {
    const preset = _getBackgroundPreset();
    if (preset.group !== 'scene') return;

    const artworkUrl = _getSceneArtworkDataUrl(OD_EDITOR_STATE.bgKey);
    if (!artworkUrl) return;

    try {
        const artwork = await _loadImage(artworkUrl);
        ctx.save();
        ctx.drawImage(artwork, 0, 0, width, height);
        ctx.restore();
    } catch (error) {
        console.warn('[OutfitDetail] Failed loading scene artwork:', error);
    }
}

function _drawCanvasOverlay(ctx, width, height) {
    const tone = _getOverlayTone();
    const intensity = _normalizeOverlayStrength(OD_EDITOR_STATE.overlayStrength) / 100;

    ctx.save();

    const highlight = ctx.createRadialGradient(width * 0.18, height * 0.14, 0, width * 0.18, height * 0.14, width * 0.56);
    highlight.addColorStop(0, _colorWithAlpha(tone.highlight, 0.16 + intensity * 0.18));
    highlight.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = highlight;
    ctx.fillRect(0, 0, width, height);

    const wash = ctx.createRadialGradient(width * 0.82, height * 0.82, 0, width * 0.82, height * 0.82, width * 0.52);
    wash.addColorStop(0, _colorWithAlpha(tone.wash, 0.08 + intensity * 0.18));
    wash.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, width, height);

    const overlay = ctx.createLinearGradient(0, 0, 0, height);
    overlay.addColorStop(0, _colorWithAlpha(tone.accent || tone.highlight, 0.04 + intensity * 0.06));
    overlay.addColorStop(0.38, 'rgba(255,255,255,0)');
    overlay.addColorStop(1, _colorWithAlpha(tone.shadow, 0.16 + intensity * 0.22));
    ctx.fillStyle = overlay;
    ctx.fillRect(0, 0, width, height);

    const vignette = ctx.createRadialGradient(
        width * 0.5,
        height * 0.46,
        Math.min(width, height) * 0.24,
        width * 0.5,
        height * 0.46,
        Math.max(width, height) * 0.88
    );
    vignette.addColorStop(0, 'rgba(255,255,255,0)');
    vignette.addColorStop(1, _colorWithAlpha(tone.vignette, 0.08 + intensity * 0.18));
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
}

function _drawTextLayer(ctx, layer, canvasWidth, canvasHeight) {
    if (!layer.text) return;

    const scale = canvasWidth / OD_PREVIEW_CANVAS_WIDTH;
    const x = Math.round(canvasWidth * (layer.x / 100));
    const y = Math.round(canvasHeight * (layer.y / 100));
    const fontSize = Math.round(layer.fontSize * scale);
    const lines = String(layer.text).split('\n');
    const lineHeight = Math.round(fontSize * 1.2);
    const padX = Math.round(fontSize * 0.35);
    const padY = Math.round(fontSize * 0.22);

    ctx.save();
    ctx.font = `${layer.italic ? 'italic ' : ''}${layer.bold ? '700' : '500'} ${fontSize}px "${layer.fontFamily}", ${layer.fontFamily === 'Playfair Display' || layer.fontFamily === 'Cormorant Garamond' ? 'serif' : 'sans-serif'}`;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';

    const maxTextWidth = Math.max(...lines.map((line) => ctx.measureText(line).width), 0);

    if (layer.hasBg) {
        _fillRoundedRect(
            ctx,
            x - padX,
            y - padY,
            maxTextWidth + padX * 2,
            lineHeight * lines.length + padY * 2,
            Math.round(fontSize * 0.36),
            'rgba(17, 24, 39, 0.45)'
        );
    }

    if (layer.shadow) {
        ctx.shadowColor = 'rgba(15, 23, 42, 0.42)';
        ctx.shadowBlur = Math.round(fontSize * 0.22);
        ctx.shadowOffsetY = Math.max(1, Math.round(fontSize * 0.08));
    }

    ctx.fillStyle = layer.color || '#ffffff';
    lines.forEach((line, index) => {
        ctx.fillText(line, x, y + index * lineHeight);
    });
    ctx.restore();
}

async function _drawStickerLayer(ctx, layer, canvasWidth, canvasHeight) {
    const scale = canvasWidth / OD_PREVIEW_CANVAS_WIDTH;
    const x = Math.round(canvasWidth * (layer.x / 100));
    const y = Math.round(canvasHeight * (layer.y / 100));
    const stickerSize = Math.round(layer.fontSize * scale);

    if (layer.src) {
        const stickerImg = await _loadImage(layer.src);
        ctx.save();
        ctx.drawImage(stickerImg, x, y, stickerSize * 1.45, stickerSize * 1.45);
        ctx.restore();
        return;
    }

    if (!layer.text) return;

    ctx.save();
    if (layer.shadow) {
        ctx.shadowColor = 'rgba(15, 23, 42, 0.28)';
        ctx.shadowBlur = Math.round(stickerSize * 0.18);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `${stickerSize}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    ctx.fillText(layer.text, x, y);
    ctx.restore();
}

function _canvasToBlob(canvas) {
    return new Promise((resolve) => {
        canvas.toBlob((blob) => resolve(blob), 'image/png');
    });
}

async function _renderEditedOutfitBlob() {
    if (!_currentDetailOutfit?.imageUrl) return null;

    const ratioPreset = OD_RATIO_PRESETS[OD_EDITOR_STATE.ratio] || OD_RATIO_PRESETS['1:1'];
    const width = ratioPreset.width;
    const height = ratioPreset.height;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    _drawBackground(ctx, width, height);
    await _drawSceneDecoration(ctx, width, height);

    const frameInset = Math.round(width * (_normalizeFrameInset(OD_EDITOR_STATE.frameInset) / OD_PREVIEW_CANVAS_WIDTH));
    const frameRadius = Math.round(width * (_normalizeFrameRadius(OD_EDITOR_STATE.frameRadius) / OD_PREVIEW_CANVAS_WIDTH));
    const photoX = frameInset;
    const photoY = frameInset;
    const photoWidth = width - frameInset * 2;
    const photoHeight = height - frameInset * 2;

    try {
        const img = await _loadImage(_currentDetailOutfit.imageUrl);
        ctx.save();
        ctx.shadowColor = _colorWithAlpha('#20110c', 0.16 + _normalizeOverlayStrength(OD_EDITOR_STATE.overlayStrength) / 520);
        ctx.shadowBlur = Math.round(width * 0.045);
        ctx.shadowOffsetY = Math.round(width * 0.018);
        _roundedRectPath(ctx, photoX, photoY, photoWidth, photoHeight, frameRadius);
        ctx.fillStyle = _colorWithAlpha('#ffffff', 0.18 + _normalizeFrameInset(OD_EDITOR_STATE.frameInset) / 120);
        ctx.fill();
        ctx.restore();

        ctx.save();
        _clipRoundedRect(ctx, photoX, photoY, photoWidth, photoHeight, frameRadius);
        const filterCss = _computeFilterCss();
        ctx.filter = filterCss === 'none' ? 'none' : filterCss;
        _drawCoverImage(ctx, img, photoX, photoY, photoWidth, photoHeight, {
            imageScale: OD_EDITOR_STATE.imageScale,
            imageFocusY: OD_EDITOR_STATE.imageFocusY
        });
        ctx.restore();
        ctx.filter = 'none';
    } catch (err) {
        console.warn('[OutfitDetail] Failed loading image for export:', err);
    }

    _drawCanvasOverlay(ctx, width, height);

    for (const layer of OD_EDITOR_STATE.layers) {
        if (layer.kind === 'sticker') {
            await _drawStickerLayer(ctx, layer, width, height);
        } else {
            _drawTextLayer(ctx, layer, width, height);
        }
    }

    return _canvasToBlob(canvas);
}

function _downloadBlob(blob, name) {
    if (!blob) return;

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

function _setSaveButtonState(isPending) {
    const saveBtn = _odEl('od-save-btn');
    if (!saveBtn) return;

    saveBtn.disabled = isPending;
    saveBtn.textContent = isPending ? 'Đang lưu...' : 'Lưu';
}

async function _renameOutfitIfNeeded() {
    if (!_currentDetailOutfit?.id) return { success: true };

    const nextName = _sanitizeDraftText(OD_EDITOR_STATE.outfitName, _getDefaultOutfitName(_currentDetailOutfit));
    const currentName = _sanitizeDraftText(_currentDetailOutfit.name, _getDefaultOutfitName(_currentDetailOutfit));

    if (nextName === currentName) {
        return { success: true, skipped: true };
    }

    try {
        const response = await chrome.runtime.sendMessage({
            type: 'RENAME_OUTFIT',
            data: { id: _currentDetailOutfit.id, name: nextName }
        });

        if (response?.success) {
            _currentDetailOutfit.name = nextName;
            if (typeof window.patchAllOutfitRecord === 'function') {
                window.patchAllOutfitRecord(_currentDetailOutfit.id, { name: nextName });
            }
            if (typeof window.renderCreatedOutfitsList === 'function') {
                window.renderCreatedOutfitsList();
            }
            return { success: true };
        }

        return { success: false, error: response?.error || 'RENAME_FAILED' };
    } catch (error) {
        return { success: false, error: error?.message || 'RENAME_FAILED' };
    }
}

async function odSaveChanges() {
    if (_odSavePending || !_currentDetailOutfit) return false;

    _odSavePending = true;
    _setSaveButtonState(true);

    try {
        await _persistCurrentDraft();

        const renameResult = await _renameOutfitIfNeeded();
        if (!renameResult.success) {
            _odToast('Đã lưu bố cục, nhưng chưa thể đổi tên outfit.', 'warning');
            return false;
        }

        _odToast('Đã lưu studio outfit.', 'success');
        return true;
    } catch (error) {
        console.error('[OutfitDetail] Save failed:', error);
        _odToast(_odT('error_generic', 'Có lỗi xảy ra. Vui lòng thử lại.'), 'error');
        return false;
    } finally {
        _odSavePending = false;
        _setSaveButtonState(false);
    }
}

async function _confirmDeleteCurrentOutfit() {
    return showConfirmDialog({
        type: 'delete',
        title: 'Xóa outfit này?',
        message: 'Outfit sẽ bị xóa vĩnh viễn và không thể khôi phục.',
        confirmText: typeof t === 'function' ? t('delete', {default: 'Xóa'}) : 'Xóa',
        cancelText: typeof t === 'function' ? t('cancel', {default: 'Hủy'}) : 'Hủy'
    });
}

async function continueStylingFromOutfit(outfit) {
    if (!outfit?.imageUrl) {
        _odToast('Không tìm thấy ảnh outfit để phối tiếp.', 'warning');
        return false;
    }

    if (_isReferenceOnlyOutfit(outfit)) {
        return _applyReferenceOutfitToCurrentModel(outfit);
    }

    _revealTryOnWorkspaceFromOutfitDetail();

    state.selectedModelId = null;
    state.currentResultId = null;
    state.selectedResultIds = [];
    state.modelImage = outfit.imageUrl;
    state.clothingImage = null;
    state.clothingSourceUrl = null;
    state.selectedItems = [];
    state.mixMatchMode = true;
    state.continueStylingMode = true;

    _setMixMatchToggleState(true);

    // Ẩn vùng upload clothing (placeholder "CHƯA CHỌN ĐỒ") — chỉ hiện outfit slots grid
    const clothingContainer = _odEl('clothing-image-container');
    if (clothingContainer) clothingContainer.classList.add('hidden');

    ['clothing-history-section', 'selected-items-bubbles'].forEach((id) => {
        _odEl(id)?.classList.remove('mix-match-hidden');
    });

    try {
        await chrome.storage.local.set({ fitly_mix_match_mode: true });
    } catch (_error) {
        // Best-effort persistence; the UI state still updates immediately.
    }

    if (window.saveSelectedItems) {
        try {
            await saveSelectedItems();
        } catch (_error) {
            // Ignore persistence failures and still move the user into styling mode.
        }
    }

    if (window.updateUI) updateUI();
    if (window.renderClothingHistory) renderClothingHistory();
    if (window.renderOutfitSlotsGrid) renderOutfitSlotsGrid();

    _odToast(
        _odT('all_outfits.continue_styling_ready', 'This outfit is now your base model. Pick new items to keep styling.'),
        'success'
    );

    const modelContainer = _odEl('model-image-container');
    if (modelContainer && typeof modelContainer.scrollIntoView === 'function') {
        modelContainer.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    return true;
}

async function retryOutfit(outfit) {
    if (!outfit) return false;

    if (_isReferenceOnlyOutfit(outfit)) {
        return _applyReferenceOutfitToCurrentModel(outfit);
    }

    if (outfit.modelUrl) {
        state.modelImage = outfit.modelUrl;
    }

    if (outfit.clothingUrl) {
        state.clothingImage = outfit.clothingUrl;
        state.clothingSourceUrl = outfit.sourceUrl || null;
        state.selectedItems = [{
            id: `retry_${Date.now()}`,
            imageUrl: outfit.clothingUrl,
            originalUrl: outfit.clothingUrl,
            _originalUrl: outfit.clothingUrl,
            category: 'top',
            name: outfit.name || 'Retry',
            sourceUrl: outfit.sourceUrl || null
        }];
    }

    closeOutfitDetail();

    const wardrobeSection = _odEl('wardrobe-section');
    if (wardrobeSection) wardrobeSection.classList.add('hidden');

    const mainContent = _odEl('main-content');
    if (mainContent) mainContent.classList.remove('hidden');

    if (window.updateUI) updateUI();

    if (state.modelImage && (state.selectedItems.length > 0 || state.clothingImage)) {
        _odToast('Đã nạp lại model và outfit. Bấm "Thử đồ" để tạo kết quả mới.', 'info');
        return true;
    }

    _odToast('Thiếu ảnh model hoặc quần áo để thử lại.', 'warning');
    return false;
}

function _handleCustomStickerUpload(file) {
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (loadEvent) => {
        const img = new Image();
        img.onload = () => {
            const maxSize = 256;
            let { width, height } = img;
            if (width > maxSize || height > maxSize) {
                const scale = Math.min(maxSize / width, maxSize / height);
                width *= scale;
                height *= scale;
            }

            const tempCanvas = document.createElement('canvas');
            tempCanvas.width = width;
            tempCanvas.height = height;
            const tempContext = tempCanvas.getContext('2d');
            if (tempContext) {
                tempContext.drawImage(img, 0, 0, width, height);
            }

            _addStickerLayer('', {
                src: tempCanvas.toDataURL('image/png'),
                fontSize: 40,
                x: 64,
                y: 58
            });
        };
        img.src = loadEvent.target?.result;
    };
    reader.readAsDataURL(file);
}

function _initOutfitDetailEditorBindings() {
    if (_odBindingsInitialized) return;
    _odBindingsInitialized = true;

    _odEl('od-back-btn')?.addEventListener('click', closeOutfitDetail);
    _odEl('od-save-btn')?.addEventListener('click', () => {
        odSaveChanges().catch((error) => {
            console.error('[OutfitDetail] Save button failed:', error);
        });
    });
    _odEl('od-delete-btn')?.addEventListener('click', () => {
        odDelete().catch((error) => {
            console.error('[OutfitDetail] Delete button failed:', error);
        });
    });
    _odEl('od-download-btn')?.addEventListener('click', () => {
        odDownload().catch((error) => {
            console.error('[OutfitDetail] Download button failed:', error);
        });
    });
    _odEl('od-share-btn')?.addEventListener('click', odShare);
    _odEl('od-canvas-deselect')?.addEventListener('click', () => {
        _deselectAll();
    });

    document.querySelectorAll('#outfit-detail-panel .od-ratio-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            _setActiveRatio(btn.dataset.ratio);
            _syncDerivedStyleState();
            _applyEditorVisuals();
        });
    });

    document.querySelectorAll('#outfit-detail-panel .od-style-card').forEach((btn) => {
        btn.addEventListener('click', () => {
            _applyStylePreset(btn.dataset.styleKey);
        });
    });

    document.querySelectorAll('#outfit-detail-panel .od-tool-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
            _setActiveTab(btn.dataset.target);
        });
    });

    document.querySelectorAll('#outfit-detail-panel .od-bg-chip').forEach((btn) => {
        btn.addEventListener('click', () => {
            _setActiveBg(btn.dataset.bgKey, { applyHint: true });
            _syncDerivedStyleState();
            _applyEditorVisuals();
        });
    });

    document.querySelectorAll('#outfit-detail-panel .od-filter-chip').forEach((btn) => {
        btn.addEventListener('click', () => {
            _setActiveFilter(btn.dataset.filterKey);
            if (OD_EDITOR_STATE.filterKey === 'none') {
                OD_EDITOR_STATE.filterStrength = 0;
            } else if (_clampStrength(OD_EDITOR_STATE.filterStrength) < 12) {
                OD_EDITOR_STATE.filterStrength = 62;
            }
            _syncDerivedStyleState();
            _applyEditorVisuals();
        });
    });

    document.querySelectorAll('#outfit-detail-panel .od-bg-look-card').forEach((btn) => {
        btn.addEventListener('click', () => {
            _applyStylePreset(btn.dataset.styleKey);
            _setActiveTab('od-tool-bg');
        });
    });

    document.querySelectorAll('#outfit-detail-panel .od-bg-depth-chip').forEach((btn) => {
        btn.addEventListener('click', () => {
            OD_EDITOR_STATE.frameInset = _normalizeFrameInset(btn.dataset.frameInset);
            _applyEditorVisuals();
        });
    });

    document.querySelectorAll('#outfit-detail-panel .od-sticker-chip[data-sticker-value]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const stickerValue = String(btn.dataset.stickerValue || '');
            if (!stickerValue) return;
            _addStickerLayer(stickerValue, {
                x: 64,
                y: 58
            });
        });
    });

    _odEl('od-sticker-upload')?.addEventListener('change', (event) => {
        const file = event.target.files?.[0];
        _handleCustomStickerUpload(file);
        event.target.value = '';
    });

    _odEl('od-outfit-name-input')?.addEventListener('input', (event) => {
        OD_EDITOR_STATE.outfitName = String(event.target.value || '');
    });

    _odEl('od-main-text-input')?.addEventListener('input', (event) => {
        const layer = _updateOrCreateRoleLayer('title', String(event.target.value || ''));
        _selectLayer(layer.id);
    });

    _odEl('od-hashtag-input')?.addEventListener('input', (event) => {
        const layer = _updateOrCreateRoleLayer('hashtag', String(event.target.value || ''));
        _selectLayer(layer.id, { keepTab: true });
    });

    _odEl('od-font-select')?.addEventListener('change', (event) => {
        const selectedTextLayer = _getSelectedTextLayer() || _getPrimaryTitleLayer();
        if (!selectedTextLayer) return;
        selectedTextLayer.fontFamily = _normalizeFontFamily(event.target.value);
        _renderCanvasLayers();
        _syncLegacyInputs();
        _syncTextControls();
    });

    _odEl('od-filter-strength')?.addEventListener('input', (event) => {
        OD_EDITOR_STATE.filterStrength = _clampStrength(event.target.value);
        _applyEditorVisuals();
    });

    _odEl('od-image-scale-slider')?.addEventListener('input', (event) => {
        OD_EDITOR_STATE.imageScale = _normalizeImageScale(event.target.value);
        _applyEditorVisuals();
    });

    _odEl('od-image-focus-slider')?.addEventListener('input', (event) => {
        OD_EDITOR_STATE.imageFocusY = _normalizeImageFocusY(event.target.value);
        _applyEditorVisuals();
    });

    _odEl('od-add-text-btn')?.addEventListener('click', () => {
        _openInlineEditor('', null);
    });

    document.querySelectorAll('#outfit-detail-panel .od-suggestion-pill').forEach((btn) => {
        btn.addEventListener('click', () => {
            const text = String(btn.textContent || '').trim();
            if (!text) return;
            _addPresetLayer(text);
        });
    });

    _odEl('od-size-slider')?.addEventListener('input', (event) => {
        const selectedTextLayer = _getSelectedTextLayer();
        if (!selectedTextLayer) return;
        selectedTextLayer.fontSize = _clamp(event.target.value, 8, 96);
        _renderCanvasLayers();
        _syncLegacyInputs();
        _syncTextControls();
    });

    document.querySelectorAll('#outfit-detail-panel .od-font-pill').forEach((btn) => {
        btn.addEventListener('click', () => {
            const selectedTextLayer = _getSelectedTextLayer();
            if (!selectedTextLayer) return;
            selectedTextLayer.fontFamily = _normalizeFontFamily(btn.dataset.font);
            _renderCanvasLayers();
            _syncLegacyInputs();
            _syncTextControls();
        });
    });

    document.querySelectorAll('#outfit-detail-panel .od-color-swatch').forEach((btn) => {
        btn.addEventListener('click', () => {
            const selectedTextLayer = _getSelectedTextLayer();
            if (!selectedTextLayer) return;
            selectedTextLayer.color = btn.dataset.color || '#ffffff';
            _renderCanvasLayers();
            _syncLegacyInputs();
            _syncTextControls();
        });
    });

    _odEl('od-style-bold')?.addEventListener('click', () => {
        const selectedTextLayer = _getSelectedTextLayer();
        if (!selectedTextLayer) return;
        selectedTextLayer.bold = !selectedTextLayer.bold;
        _renderCanvasLayers();
        _syncTextControls();
    });

    _odEl('od-style-italic')?.addEventListener('click', () => {
        const selectedTextLayer = _getSelectedTextLayer();
        if (!selectedTextLayer) return;
        selectedTextLayer.italic = !selectedTextLayer.italic;
        _renderCanvasLayers();
        _syncTextControls();
    });

    _odEl('od-style-shadow')?.addEventListener('click', () => {
        const selectedTextLayer = _getSelectedTextLayer();
        if (!selectedTextLayer) return;
        selectedTextLayer.shadow = !selectedTextLayer.shadow;
        _renderCanvasLayers();
        _syncTextControls();
    });

    _odEl('od-style-bg')?.addEventListener('click', () => {
        const selectedTextLayer = _getSelectedTextLayer();
        if (!selectedTextLayer) return;
        selectedTextLayer.hasBg = !selectedTextLayer.hasBg;
        _renderCanvasLayers();
        _syncTextControls();
    });

    document.querySelectorAll('#outfit-detail-panel .od-align-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const selectedTextLayer = _getSelectedTextLayer();
            if (!selectedTextLayer) return;
            selectedTextLayer.align = btn.dataset.align || 'left';
            _renderCanvasLayers();
            _syncTextControls();
        });
    });

    _odEl('od-inline-cancel-btn')?.addEventListener('click', _closeInlineEditor);
    _odEl('od-inline-confirm-btn')?.addEventListener('click', _confirmInlineEditor);
    _odEl('od-inline-text-input')?.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            _confirmInlineEditor();
        }
        if (event.key === 'Escape') {
            event.preventDefault();
            _closeInlineEditor();
        }
    });

    _odEl('od-result-img-preview')?.addEventListener('dragstart', (event) => event.preventDefault());

    document.removeEventListener('pointermove', _onGlobalPointerMove);
    document.removeEventListener('pointerup', _onGlobalPointerUp);
    document.removeEventListener('pointercancel', _onGlobalPointerUp);
    document.addEventListener('pointermove', _onGlobalPointerMove);
    document.addEventListener('pointerup', _onGlobalPointerUp);
    document.addEventListener('pointercancel', _onGlobalPointerUp);
}

async function _loadEditorStateFromOutfit(outfit) {
    const savedDraft = await _loadSavedDraft(outfit?.id);
    _hydrateEditorState(outfit, savedDraft);

    _setActiveRatio(OD_EDITOR_STATE.ratio);
    _setActiveTab(OD_EDITOR_STATE.activeTab);
    _setActiveStylePreset(OD_EDITOR_STATE.styleKey);
    _setActiveBg(OD_EDITOR_STATE.bgKey);
    _setActiveFilter(OD_EDITOR_STATE.filterKey);
    _setActiveStickerSelection(OD_EDITOR_STATE.stickerSelection);
    _syncOverviewMeta();
    _applyEditorVisuals();
}

async function openOutfitDetail(outfit) {
    if (!outfit || !outfit.imageUrl) return;
    _initOutfitDetailEditorBindings();

    _currentDetailOutfit = {
        ...outfit,
        source: outfit.source || outfit.sourceType || outfit.source_type || 'ai',
        isReferenceOnly: outfit.isReferenceOnly === true || _isReferenceOnlyOutfit(outfit),
    };
    const panel = _odEl('outfit-detail-panel');
    if (!panel) return;

    const resultImg = _odEl('od-result-img-preview');
    if (resultImg) {
        resultImg.style.color = 'transparent';
        resultImg.src = _currentDetailOutfit.imageUrl;
        resultImg.alt = _currentDetailOutfit.name || 'Outfit result';
        resultImg.onload = function onImageLoad() {
            this.style.color = '';
        };
        resultImg.onerror = function onImageError() {
            if (window.fixBrokenImage) fixBrokenImage(this);
        };
    }

    panel.classList.remove('hidden');

    const outfitsContainer = _odEl('wardrobe-outfits-container');
    _odShouldRestoreOutfitsContainer = Boolean(outfitsContainer && !outfitsContainer.classList.contains('hidden'));
    if (outfitsContainer) outfitsContainer.classList.add('hidden');

    try {
        await _loadEditorStateFromOutfit(_currentDetailOutfit);
    } catch (error) {
        console.error('[OutfitDetail] Failed to load draft:', error);
        _hydrateEditorState(_currentDetailOutfit, null);
        _syncOverviewMeta();
        _applyEditorVisuals();
    }

    const bodyEl = panel.querySelector('.od-body-v2');
    if (bodyEl && typeof bodyEl.scrollTo === 'function') {
        bodyEl.scrollTo({ top: 0, behavior: 'auto' });
    } else if (bodyEl) {
        bodyEl.scrollTop = 0;
    }
}

function closeOutfitDetail() {
    const panel = _odEl('outfit-detail-panel');
    if (panel) panel.classList.add('hidden');

    const outfitsContainer = _odEl('wardrobe-outfits-container');
    const wardrobeSection = _odEl('wardrobe-section');
    const isWardrobeVisible = Boolean(wardrobeSection && !wardrobeSection.classList.contains('hidden'));
    const isOutfitsTabActive = Boolean(document.querySelector('.wardrobe-seg-btn.active[data-wtab="outfits"]'));
    const shouldRestoreOutfitsContainer = _odShouldRestoreOutfitsContainer && isWardrobeVisible && isOutfitsTabActive;
    if (outfitsContainer) {
        outfitsContainer.classList.toggle('hidden', !shouldRestoreOutfitsContainer);
    }

    _currentDetailOutfit = null;
    _odGesture = null;
    _odShouldRestoreOutfitsContainer = false;
    _deselectAll();
    _closeInlineEditor();
    _setSaveButtonState(false);
    _odSavePending = false;
}

async function odDownload() {
    if (!_currentDetailOutfit?.imageUrl) return;

    try {
        const blob = await _renderEditedOutfitBlob();
        if (!blob) throw new Error('Cannot create export blob');

        const exportName = _safeFileName(
            OD_EDITOR_STATE.outfitName || _getPrimaryTitleLayer()?.text || _currentDetailOutfit.name,
            'fitly-look'
        );
        _downloadBlob(blob, `${exportName}-${Date.now()}.png`);
        _odToast(_odT('image_downloaded', 'Đã tải ảnh về!'), 'success');
    } catch (error) {
        console.error('[OutfitDetail] Download failed:', error);
        _odToast(_odT('error_generic', 'Có lỗi xảy ra. Vui lòng thử lại.'), 'error');
    }
}

async function odShare() {
    if (!_currentDetailOutfit?.imageUrl) return;

    try {
        const blob = await _renderEditedOutfitBlob();
        if (!blob) throw new Error('Cannot create share blob');

        const primaryTitle = _getPrimaryTitleLayer()?.text || 'Fitly studio';
        const fileName = `${_safeFileName(OD_EDITOR_STATE.outfitName || _currentDetailOutfit.name, 'fitly-look')}-${Date.now()}.png`;
        const file = new File([blob], fileName, { type: 'image/png' });
        const canShareFile = typeof navigator !== 'undefined'
            && typeof navigator.share === 'function'
            && typeof navigator.canShare === 'function'
            && navigator.canShare({ files: [file] });

        if (canShareFile) {
            await navigator.share({
                title: OD_EDITOR_STATE.outfitName || _currentDetailOutfit.name || 'Fitly Look',
                text: primaryTitle,
                files: [file]
            });
            _odToast(_odT('shared_success', 'Đã chia sẻ!'), 'success');
            return;
        }

        if (window.openShareModal) {
            const tempUrl = URL.createObjectURL(blob);
            openShareModal(tempUrl, OD_EDITOR_STATE.outfitName || 'Fitly Look');
            setTimeout(() => URL.revokeObjectURL(tempUrl), 15000);
            _odToast('Đã mở hộp chia sẻ.', 'success');
            return;
        }

        _downloadBlob(blob, fileName);
        _odToast('Trình duyệt chưa hỗ trợ share file. Ảnh đã được tải về để bạn chia sẻ thủ công.', 'info');
    } catch (error) {
        if (error?.name === 'AbortError') return;
        console.error('[OutfitDetail] Share failed:', error);
        _odToast(_odT('cannot_share', 'Không thể chia sẻ'), 'error');
    }
}

function odRetry() {
    if (!_currentDetailOutfit) return;
    retryOutfit(_currentDetailOutfit);
}

async function odDelete() {
    if (!_currentDetailOutfit) return;

    const confirmed = await _confirmDeleteCurrentOutfit();
    if (!confirmed) return;

    const id = _currentDetailOutfit.id;
    closeOutfitDetail();

    if (window.deleteOutfit) {
        await deleteOutfit(id);
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', _initOutfitDetailEditorBindings);
} else {
    _initOutfitDetailEditorBindings();
}

window.openOutfitDetail = openOutfitDetail;
window.closeOutfitDetail = closeOutfitDetail;
window.odDownload = odDownload;
window.odShare = odShare;
window.odRetry = odRetry;
window.odDelete = odDelete;
window.odSaveChanges = odSaveChanges;
window.continueStylingFromOutfit = continueStylingFromOutfit;
window.retryOutfit = retryOutfit;
