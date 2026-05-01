/**
 * File: tests/infer_clothing_category.test.js
 * Purpose: Test inferCategoryFromUrl — pure function cho category detection
 * Layer: Testing
 */

import { describe, it, expect } from 'vitest'
import { inferCategoryFromUrl } from '../background/infer_clothing_category_from_url.js'

describe('inferCategoryFromUrl', () => {
    // ── DRESS ──
    describe('dress detection', () => {
        it('detects English dress keywords', () => {
            expect(inferCategoryFromUrl('https://shop.com/summer-dress.jpg')).toBe('dress')
            expect(inferCategoryFromUrl('', 'https://shop.com/jumpsuit-collection')).toBe('dress')
            expect(inferCategoryFromUrl('', '', 'Floral Romper Spring 2024')).toBe('dress')
        })

        it('detects Vietnamese dress keywords', () => {
            expect(inferCategoryFromUrl('', '', 'Váy đỏ thiết kế')).toBe('dress')
            expect(inferCategoryFromUrl('', '', 'Đầm dạ hội')).toBe('dress')
        })
    })

    // ── OUTERWEAR ──
    describe('outerwear detection', () => {
        it('detects jacket/coat/blazer', () => {
            expect(inferCategoryFromUrl('https://img.com/leather-jacket.webp')).toBe('outerwear')
            expect(inferCategoryFromUrl('', 'https://shop.com/winter-coat')).toBe('outerwear')
            expect(inferCategoryFromUrl('', '', 'Navy Blue Blazer')).toBe('outerwear')
        })

        it('detects hoodie/cardigan/bomber', () => {
            expect(inferCategoryFromUrl('', '', 'Oversized Hoodie')).toBe('outerwear')
            expect(inferCategoryFromUrl('', '', 'Knit Cardigan')).toBe('outerwear')
            expect(inferCategoryFromUrl('', '', 'Bomber jacket vintage')).toBe('outerwear')
        })

        it('detects Vietnamese outerwear', () => {
            expect(inferCategoryFromUrl('', '', 'Áo khoác mùa đông')).toBe('outerwear')
        })
    })

    // ── BOTTOM ──
    describe('bottom detection', () => {
        it('detects pants/jeans/shorts', () => {
            expect(inferCategoryFromUrl('', 'https://shop.com/slim-pants')).toBe('bottom')
            expect(inferCategoryFromUrl('https://cdn.com/jean-blue.jpg')).toBe('bottom')
            expect(inferCategoryFromUrl('', '', 'Cargo Shorts')).toBe('bottom')
        })

        it('detects skirt/leggings', () => {
            expect(inferCategoryFromUrl('', '', 'Pleated Skirt')).toBe('bottom')
            expect(inferCategoryFromUrl('', '', 'High Waist Legging')).toBe('bottom')
        })

        it('detects Vietnamese bottom keywords', () => {
            expect(inferCategoryFromUrl('', '', 'Quần dài nam')).toBe('bottom')
            // Note: 'Chân váy' contains 'váy' → matches dress (higher priority)
            expect(inferCategoryFromUrl('', '', 'Quần jean skinny')).toBe('bottom')
        })
    })

    // ── SHOES ──
    describe('shoes detection', () => {
        it('detects shoe/sneaker/boot', () => {
            expect(inferCategoryFromUrl('https://img.com/running-shoe.jpg')).toBe('shoes')
            expect(inferCategoryFromUrl('', '', 'White Sneaker')).toBe('shoes')
            expect(inferCategoryFromUrl('', '', 'Leather Boot')).toBe('shoes')
        })

        it('detects Vietnamese shoes', () => {
            expect(inferCategoryFromUrl('', '', 'Giày thể thao')).toBe('shoes')
            expect(inferCategoryFromUrl('', '', 'Dép quai hậu')).toBe('shoes')
        })
    })

    // ── ACCESSORIES ──
    describe('accessories detection', () => {
        it('detects bags/hats/watches', () => {
            expect(inferCategoryFromUrl('', '', 'Leather Handbag')).toBe('accessories')
            expect(inferCategoryFromUrl('', '', 'Baseball Cap')).toBe('accessories')
            expect(inferCategoryFromUrl('', '', 'Gold Watch')).toBe('accessories')
        })

        it('detects jewelry', () => {
            expect(inferCategoryFromUrl('', '', 'Silver Necklace')).toBe('accessories')
            expect(inferCategoryFromUrl('', '', 'Hoop Earring')).toBe('accessories')
        })

        it('detects Vietnamese accessories', () => {
            expect(inferCategoryFromUrl('', '', 'Túi xách nữ')).toBe('accessories')
            expect(inferCategoryFromUrl('', '', 'Mũ bucket')).toBe('accessories')
        })
    })

    // ── TOP ──
    describe('top detection', () => {
        it('detects shirt/tshirt/blouse', () => {
            expect(inferCategoryFromUrl('', '', 'Cotton T-Shirt')).toBe('top')
            expect(inferCategoryFromUrl('', '', 'Silk Blouse')).toBe('top')
            expect(inferCategoryFromUrl('', '', 'Polo Shirt')).toBe('top')
        })

        it('detects Vietnamese top keywords', () => {
            expect(inferCategoryFromUrl('', '', 'Áo sơ mi trắng')).toBe('top')
            expect(inferCategoryFromUrl('', '', 'Áo thun basic')).toBe('top')
        })
    })

    // ── FALLBACK ──
    describe('fallback behavior', () => {
        it('returns "unknown" for unrecognized text (triggers QuickCategoryPicker)', () => {
            expect(inferCategoryFromUrl('', '', 'random text here')).toBe('unknown')
        })

        it('returns "unknown" for empty inputs (triggers QuickCategoryPicker)', () => {
            expect(inferCategoryFromUrl()).toBe('unknown')
            expect(inferCategoryFromUrl('', '', '')).toBe('unknown')
        })
    })

    // ── PRIORITY ──
    describe('category priority', () => {
        it('dress beats top when both keywords present', () => {
            // "dress shirt" should match dress first (dress has higher priority)
            expect(inferCategoryFromUrl('', '', 'dress shirt')).toBe('dress')
        })

        it('outerwear beats top when both keywords present', () => {
            expect(inferCategoryFromUrl('', '', 'jacket top layer')).toBe('outerwear')
        })
    })

    // ── INPUT SOURCES ──
    describe('input source combination', () => {
        it('detects from srcUrl', () => {
            expect(inferCategoryFromUrl('https://cdn.com/blue-jean-001.webp')).toBe('bottom')
        })

        it('detects from pageUrl', () => {
            expect(inferCategoryFromUrl('', 'https://shop.com/products/sneaker-air-max')).toBe('shoes')
        })

        it('detects from contextText', () => {
            expect(inferCategoryFromUrl('', '', 'Beautiful summer dress')).toBe('dress')
        })

        it('combines all inputs for detection', () => {
            expect(inferCategoryFromUrl(
                'https://cdn.com/img123.jpg',
                'https://shop.com/item/456',
                'Premium Leather Boot'
            )).toBe('shoes')
        })
    })
})
