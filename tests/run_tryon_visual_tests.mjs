#!/usr/bin/env node
/**
 * File: tests/run_tryon_visual_tests.mjs
 * Purpose: E2E visual test for process-tryon edge function
 * Layer: Testing / Integration (E2E)
 *
 * Data Contract:
 * - Input: model images (PNG) + clothing images (PNG) from artifacts
 * - Output: result images saved to tests/visual_results/ + markdown report
 *
 * Flow:
 * 1. Authenticate with Supabase (email+password OR env JWT)
 * 2. Encode test images as base64
 * 3. Send requests to process-tryon edge function
 * 4. Save result images locally
 * 5. Generate Before/After visual report
 *
 * Usage:
 *   # With email+password auth:
 *   TEST_EMAIL=user@example.com TEST_PASSWORD=pass123 node tests/run_tryon_visual_tests.mjs
 *
 *   # With existing JWT:
 *   TEST_USER_JWT=eyJhbGci... node tests/run_tryon_visual_tests.mjs
 *
 * Security: Uses test account only. Never commit tokens to git.
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { resolve, dirname, basename } from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

// ─── Config ──────────────────────────────────────────────────────────

const SUPABASE_URL = 'https://lluidqwmyxuonvmcansp.supabase.co'
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxsdWlkcXdteXh1b252bWNhbnNwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njg5ODkxNjMsImV4cCI6MjA4NDU2NTE2M30.mXg9_pJ4igSn4LeVwcvT4tlEMoRFY54nSdNbEnzp734'

const RESULTS_DIR = resolve(__dirname, 'visual_results')
const ARTIFACTS_DIR = resolve(__dirname, 'test_assets')

// Delay between test cases to avoid rate limiting (ms)
const DELAY_BETWEEN_TESTS = 15000

// ─── Test Images Config ──────────────────────────────────────────────

const TEST_IMAGES = {
    model: {
        path: resolve(ARTIFACTS_DIR, 'models/model_girl_glasses.jpg'),
        description: 'Asian woman — full body, studio, neutral clothing',
    },
    modelManFactory: {
        path: resolve(ARTIFACTS_DIR, 'models/model_man_factory.png'),
        description: 'Man in factory setting with natural, non-athletic torso silhouette',
    },
    modelManWhiteShirt: {
        path: resolve(ARTIFACTS_DIR, 'models/model_man_white_shirt.jpg'),
        description: 'Man in white shirt with standard torso proportions',
    },
    whiteTshirt: {
        path: resolve(ARTIFACTS_DIR, 'clothing/white_dress_shirt_1772789668752.png'),
        description: 'White basic t-shirt — flat lay',
    },
    redSweater: {
        path: resolve(ARTIFACTS_DIR, 'clothing/turtleneck_sweater_1772789850750.png'),
        description: 'Red cable knit sweater — flat lay',
    },
    blueJeans: {
        path: resolve(ARTIFACTS_DIR, 'clothing/charcoal_suit_1772789819933.png'),
        description: 'Blue denim jeans — flat lay',
    },
    summerOutfit: {
        path: resolve(ARTIFACTS_DIR, 'clothing/black_bodycon_dress_1772789683633.png'),
        description: 'Model wearing summer outfit (linen top + khaki skirt)',
    },
    stripedPolo: {
        path: resolve(ARTIFACTS_DIR, 'clothing/striped_polo_shirt_1772789701362.png'),
        description: 'Striped polo shirt — on-model / fitted upper-body reference',
    },
    khakiCargoShorts: {
        path: resolve(ARTIFACTS_DIR, 'clothing/khaki_cargo_shorts_1772789730678.png'),
        description: 'Khaki cargo shorts — lower-body color fidelity target',
    },
    gymTankTop: {
        path: resolve(ARTIFACTS_DIR, 'clothing/gym_tank_top_1772789747941.png'),
        description: 'Gym tank top — risky for torso athleticization drift',
    },
}

// ─── Helpers ─────────────────────────────────────────────────────────

function log(emoji, msg) {
    console.log(`${emoji} [${new Date().toLocaleTimeString()}] ${msg}`)
}

function imageToBase64(filePath) {
    if (!existsSync(filePath)) {
        throw new Error(`Image not found: ${filePath}`)
    }
    const buffer = readFileSync(filePath)
    const ext = filePath.endsWith('.png') ? 'png' : 'jpeg'
    return `data:image/${ext};base64,${buffer.toString('base64')}`
}

async function sleep(ms) {
    return new Promise(r => setTimeout(r, ms))
}

function decodeJwtPayload(token) {
    try {
        const parts = token.split('.')
        if (parts.length !== 3) return null
        return JSON.parse(Buffer.from(parts[1], 'base64').toString())
    } catch {
        return null
    }
}

// ─── Authentication ──────────────────────────────────────────────────

async function getAuthToken() {
    // Priority 1: Env var JWT
    if (process.env.TEST_USER_JWT) {
        const token = process.env.TEST_USER_JWT
        const payload = decodeJwtPayload(token)
        if (payload) {
            const ttl = (payload.exp || 0) - Math.floor(Date.now() / 1000)
            log('🔑', `Using env JWT (TTL: ${ttl}s, user: ${payload.sub?.substring(0, 8)}...)`)
            if (ttl <= 0) {
                log('⚠️', 'WARNING: JWT is expired! Attempting to continue anyway...')
            }
        }
        return token
    }

    // Priority 2: Email + password login
    const email = process.env.TEST_EMAIL
    const password = process.env.TEST_PASSWORD
    if (email && password) {
        log('🔐', `Signing in with email: ${email}`)
        const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'apikey': SUPABASE_ANON_KEY,
            },
            body: JSON.stringify({ email, password }),
        })

        if (!response.ok) {
            const errText = await response.text()
            throw new Error(`Auth failed (${response.status}): ${errText}`)
        }

        const data = await response.json()
        const token = data.access_token
        const ttl = (data.expires_at || 0) - Math.floor(Date.now() / 1000)
        log('✅', `Signed in! Token TTL: ${ttl}s, user: ${data.user?.id?.substring(0, 8)}...`)
        return token
    }

    throw new Error(
        'No auth credentials. Set either TEST_USER_JWT or TEST_EMAIL + TEST_PASSWORD env vars.\n' +
        'Example: TEST_EMAIL=you@mail.com TEST_PASSWORD=pass123 node tests/run_tryon_visual_tests.mjs'
    )
}

// ─── API Call ────────────────────────────────────────────────────────

async function callProcessTryon(token, payload) {
    const response = await fetch(`${SUPABASE_URL}/functions/v1/process-tryon`, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
            'X-User-Token': token,
            'Content-Type': 'application/json',
            'apikey': SUPABASE_ANON_KEY,
        },
        body: JSON.stringify(payload),
    })

    const body = await response.json()
    return { status: response.status, body }
}

async function downloadImage(url, outputPath) {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`Failed to download: ${url}`)
    const buffer = Buffer.from(await response.arrayBuffer())
    writeFileSync(outputPath, buffer)
    log('💾', `Saved: ${basename(outputPath)} (${Math.round(buffer.length / 1024)}KB)`)
}

// ─── Test Cases ──────────────────────────────────────────────────────

const TEST_CASES = [
    {
        id: 'case1_single_top',
        name: 'Case 1: Single Item — White T-Shirt',
        description: 'Asian woman model + white t-shirt (flat lay)',
        model: 'model',
        clothing: [
            { imageKey: 'whiteTshirt', category: 'top', name: 'White T-Shirt', is_primary: true, sub_category: 't-shirt' },
        ],
        quality: 'standard',
    },
    {
        id: 'case2_multi_item',
        name: 'Case 2: Multi-Item — Red Sweater + Blue Jeans',
        description: 'Asian woman model + red sweater (top) + blue jeans (bottom)',
        model: 'model',
        clothing: [
            { imageKey: 'redSweater', category: 'top', name: 'Red Cable Knit Sweater', is_primary: true, sub_category: 'sweater' },
            { imageKey: 'blueJeans', category: 'bottom', name: 'Blue Denim Jeans', is_primary: false, sub_category: 'straight-jeans' },
        ],
        quality: 'standard',
    },
    {
        id: 'case3_outfit_transfer',
        name: 'Case 3: Full Outfit Transfer — Summer Outfit',
        description: 'Asian woman model + outfit image (linen top + khaki skirt from on-model photo)',
        model: 'model',
        clothing: [
            { imageKey: 'summerOutfit', category: 'top', name: 'Summer Outfit', is_primary: true, transfer_mode: 'full_outfit' },
        ],
        quality: 'standard',
    },
    {
        id: 'case4_male_fitted_top_no_athleticize',
        name: 'Case 4: Male Fitted Top — No Athleticization',
        description: 'Factory male model + striped polo. Output must not broaden chest/shoulders or make torso look more muscular.',
        model: 'modelManFactory',
        clothing: [
            { imageKey: 'stripedPolo', category: 'top', name: 'Striped Polo Shirt', is_primary: true, sub_category: 'polo' },
        ],
        quality: 'standard',
    },
    {
        id: 'case5_loose_top_hidden_torso',
        name: 'Case 5: Loose Top — Preserve Hidden Torso Volume',
        description: 'Male model + oversized-looking white shirt. Output may hide chest contour but must not imply larger pecs.',
        model: 'modelManWhiteShirt',
        clothing: [
            { imageKey: 'whiteTshirt', category: 'top', name: 'Loose White Tee', is_primary: true, sub_category: 't-shirt' },
        ],
        quality: 'standard',
    },
    {
        id: 'case6_bottom_color_fidelity',
        name: 'Case 6: Bottom Color Fidelity — Khaki',
        description: 'Woman model + khaki cargo shorts. Output should preserve khaki family without drifting toward beige/cream.',
        model: 'model',
        clothing: [
            { imageKey: 'khakiCargoShorts', category: 'bottom', name: 'Khaki Cargo Shorts', is_primary: true, sub_category: 'shorts' },
        ],
        quality: 'standard',
    },
    {
        id: 'case7_risky_athletic_reference',
        name: 'Case 7: Athletic Reference Top — Keep Original Body',
        description: 'Factory male model + gym tank reference. Output must keep original non-athletic torso, not copy gym-model chest.',
        model: 'modelManFactory',
        clothing: [
            { imageKey: 'gymTankTop', category: 'top', name: 'Gym Tank Top', is_primary: true, sub_category: 'tank-top' },
        ],
        quality: 'standard',
    },
]

// ─── Main ────────────────────────────────────────────────────────────

async function main() {
    console.log('\n╔══════════════════════════════════════════════════╗')
    console.log('║  🧪 Virtual Try-On Visual Test Suite             ║')
    console.log('╚══════════════════════════════════════════════════╝\n')

    // Ensure output directory exists
    if (!existsSync(RESULTS_DIR)) {
        mkdirSync(RESULTS_DIR, { recursive: true })
    }

    // STEP 1: Check test images exist
    log('📸', 'Checking test images...')
    for (const [key, img] of Object.entries(TEST_IMAGES)) {
        if (!existsSync(img.path)) {
            log('❌', `Missing image: ${key} → ${img.path}`)
            process.exit(1)
        }
        const size = readFileSync(img.path).length
        log('✅', `${key}: ${Math.round(size / 1024)}KB — ${img.description}`)
    }

    // STEP 2: Authenticate
    log('🔐', 'Authenticating...')
    let token
    try {
        token = await getAuthToken()
    } catch (err) {
        log('❌', `Auth failed: ${err.message}`)
        process.exit(1)
    }

    // STEP 3: Run test cases
    const results = []
    for (let i = 0; i < TEST_CASES.length; i++) {
        const tc = TEST_CASES[i]
        console.log(`\n${'─'.repeat(60)}`)
        log('🧪', `[${i + 1}/${TEST_CASES.length}] ${tc.name}`)
        log('📝', tc.description)

        const modelBase64 = imageToBase64(TEST_IMAGES[tc.model].path)
        log('✅', `Model image encoded: ${Math.round(modelBase64.length / 1024)}KB base64`)

        // Encode clothing images
        const clothingPayload = tc.clothing.map(item => {
            const imgData = TEST_IMAGES[item.imageKey]
            const base64 = imageToBase64(imgData.path)
            log('👕', `Encoded ${item.name}: ${Math.round(base64.length / 1024)}KB`)
            return {
                image: base64,
                category: item.category,
                name: item.name,
                is_primary: item.is_primary,
                sub_category: item.sub_category,
                transfer_mode: item.transfer_mode,
            }
        })

        const payload = {
            model_image: modelBase64,
            clothing_images: clothingPayload,
            quality: tc.quality,
        }

        // Call API
        const startTime = Date.now()
        log('🚀', 'Calling process-tryon edge function...')

        try {
            const { status, body } = await callProcessTryon(token, payload)
            const elapsed = Date.now() - startTime

            if (status === 200 && body.result_image_url) {
                log('✅', `SUCCESS! Processing time: ${body.processing_time_ms || elapsed}ms`)
                log('💎', `Gems used: ${body.gems_used}, remaining: ${body.gems_remaining}`)
                if (body.pipeline_modules) {
                    log('🧠', `Pipeline modules: ${body.pipeline_modules.join(', ')}`)
                }
                if (body.warning) {
                    log('⚠️', `Warning: ${body.warning}`)
                }

                // Download result image
                const resultPath = resolve(RESULTS_DIR, `${tc.id}_result.jpg`)
                await downloadImage(body.result_image_url, resultPath)

                // Copy input images for report
                const modelCopyPath = resolve(RESULTS_DIR, `${tc.id}_model.png`)
                if (!existsSync(modelCopyPath)) {
                    writeFileSync(modelCopyPath, readFileSync(TEST_IMAGES[tc.model].path))
                }
                tc.clothing.forEach((item, idx) => {
                    const clothingCopyPath = resolve(RESULTS_DIR, `${tc.id}_clothing_${idx}.png`)
                    writeFileSync(clothingCopyPath, readFileSync(TEST_IMAGES[item.imageKey].path))
                })

                results.push({
                    ...tc,
                    success: true,
                    status,
                    processingTimeMs: body.processing_time_ms || elapsed,
                    gemsUsed: body.gems_used,
                    gemsRemaining: body.gems_remaining,
                    resultImageUrl: body.result_image_url,
                    resultLocalPath: resultPath,
                    pipelineModules: body.pipeline_modules,
                    warning: body.warning,
                    cached: body.cached,
                })
            } else {
                log('❌', `FAILED! Status: ${status}`)
                log('📋', `Error: ${JSON.stringify(body, null, 2)}`)
                results.push({
                    ...tc,
                    success: false,
                    status,
                    error: body.error || body.message || JSON.stringify(body),
                    processingTimeMs: elapsed,
                })
            }
        } catch (err) {
            const elapsed = Date.now() - startTime
            log('❌', `ERROR: ${err.message}`)
            results.push({
                ...tc,
                success: false,
                status: 0,
                error: err.message,
                processingTimeMs: elapsed,
            })
        }

        // Wait between tests to avoid rate limiting
        if (i < TEST_CASES.length - 1) {
            log('⏳', `Waiting ${DELAY_BETWEEN_TESTS / 1000}s before next test (rate limit protection)...`)
            await sleep(DELAY_BETWEEN_TESTS)
        }
    }

    // STEP 5: Generate report
    console.log(`\n${'═'.repeat(60)}`)
    generateReport(results)

    // Summary
    const passed = results.filter(r => r.success).length
    const failed = results.filter(r => !r.success).length
    console.log('\n╔══════════════════════════════════════════════════╗')
    console.log(`║  Results: ${passed} passed, ${failed} failed                      ║`)
    console.log('╚══════════════════════════════════════════════════╝\n')

    if (failed > 0) {
        log('⚠️', 'Some tests failed. Check the report for details.')
        process.exit(1)
    }
}

// ─── Report Generator ────────────────────────────────────────────────

function generateReport(results) {
    const reportPath = resolve(RESULTS_DIR, 'visual_test_report.md')

    let md = `# 🧪 Virtual Try-On Visual Test Report\n\n`
    md += `**Generated:** ${new Date().toISOString()}\n`
    md += `**Supabase URL:** ${SUPABASE_URL}\n`
    md += `**Total Tests:** ${results.length}\n`
    md += `**Passed:** ${results.filter(r => r.success).length}\n`
    md += `**Failed:** ${results.filter(r => !r.success).length}\n\n`
    md += `---\n\n`

    for (const r of results) {
        md += `## ${r.success ? '✅' : '❌'} ${r.name}\n\n`
        md += `**Description:** ${r.description}\n`
        md += `**Quality:** ${r.quality}\n`
        md += `**Status:** ${r.success ? 'SUCCESS' : 'FAILED'}\n`
        md += `**Processing Time:** ${r.processingTimeMs}ms\n`

        if (r.success) {
            md += `**Gems Used:** ${r.gemsUsed}\n`
            md += `**Gems Remaining:** ${r.gemsRemaining}\n`
            if (r.pipelineModules) md += `**Pipeline Modules:** ${r.pipelineModules.join(', ')}\n`
            if (r.cached) md += `**Cached:** Yes\n`
            if (r.warning) md += `\n> ⚠️ **Warning:** ${r.warning}\n`

            md += `\n### Before / After\n\n`
            md += `| Input | Result |\n`
            md += `|-------|--------|\n`

            // Model image
            md += `| ![Model](${r.id}_model.png) | ![Result](${r.id}_result.jpg) |\n`

            md += `\n**Clothing Items:**\n\n`
            r.clothing.forEach((item, idx) => {
                md += `| ![${item.name}](${r.id}_clothing_${idx}.png) |\n`
            })
        } else {
            md += `**Error:** ${r.error}\n`
        }

        md += `\n---\n\n`
    }

    md += `## Visual Review Checklist\n\n`
    md += `For each successful result, check:\n\n`
    md += `- [ ] Face preserved (same person, features unchanged)\n`
    md += `- [ ] Clothing applied correctly (right items)\n`
    md += `- [ ] Natural body proportions maintained\n`
    md += `- [ ] Fabric texture realistic\n`
    md += `- [ ] No artifacts or distortions\n`
    md += `- [ ] Proper garment fit and draping\n`
    md += `- [ ] Background consistent with original\n`

    writeFileSync(reportPath, md)
    log('📄', `Report saved: ${reportPath}`)
}

// ─── Entry Point ─────────────────────────────────────────────────────

main().catch(err => {
    log('💥', `Unhandled error: ${err.message}`)
    console.error(err)
    process.exit(1)
})
