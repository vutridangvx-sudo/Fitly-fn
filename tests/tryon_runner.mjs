#!/usr/bin/env node
/**
 * File: tests/tryon_runner.mjs
 * Purpose: Unified CLI runner for all virtual try-on E2E tests
 * Layer: Testing / Integration (E2E)
 *
 * Data Contract:
 * - Input: JSON test suites from tests/suites/ + model/clothing images from test_assets/
 * - Output: result images + markdown report in tests/visual_results/
 *
 * Usage:
 *   # Run ALL suites:
 *   TEST_EMAIL=user@email.com TEST_PASSWORD=pass node tests/tryon_runner.mjs
 *
 *   # Run specific suite:
 *   node tests/tryon_runner.mjs --suite hardhat
 *
 *   # Filter by case ID:
 *   node tests/tryon_runner.mjs --filter "hardhat_01"
 *
 *   # Custom delay (ms) between tests:
 *   node tests/tryon_runner.mjs --delay 5000
 *
 *   # Dry-run (list cases without executing):
 *   node tests/tryon_runner.mjs --dry-run
 *
 *   # Custom output directory:
 *   node tests/tryon_runner.mjs --output tests/visual_results/run_2026_03_10
 *
 * Security: Uses test account only. Never commit tokens to git.
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { resolve, dirname, basename, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { getAuthToken } from './lib/auth.mjs'
import { callProcessTryon, downloadImage } from './lib/api.mjs'
import { imageToBase64, checkImagesExist } from './lib/image_utils.mjs'
import { generateReport, printSummary } from './lib/reporter.mjs'
import { ASSETS_DIR, RESULTS_DIR, SUITES_DIR, DEFAULT_DELAY_MS } from './lib/config.mjs'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

// ─── Logger ──────────────────────────────────────────────────────────

function log(emoji, msg) {
    console.log(`${emoji} [${new Date().toLocaleTimeString()}] ${msg}`)
}

async function sleep(ms) {
    return new Promise(r => setTimeout(r, ms))
}

// ─── CLI Args ────────────────────────────────────────────────────────

function parseCLIArgs() {
    const { values } = parseArgs({
        options: {
            suite: { type: 'string', short: 's' },
            filter: { type: 'string', short: 'f' },
            delay: { type: 'string', short: 'd' },
            output: { type: 'string', short: 'o' },
            profile: { type: 'string', short: 'p' },
            'dry-run': { type: 'boolean' },
            help: { type: 'boolean', short: 'h' },
        },
        strict: false,
    })

    if (values.help) {
        console.log(`
╔══════════════════════════════════════════════════════════╗
║  🧪 Fitly Try-On Test Runner                            ║
╚══════════════════════════════════════════════════════════╝

Usage: node tests/tryon_runner.mjs [options]

Options:
  -s, --suite <name>     Run specific suite (e.g. hardhat, single_item)
  -f, --filter <pattern> Filter cases by ID (substring match)
  -d, --delay <ms>       Delay between tests in ms (default: ${DEFAULT_DELAY_MS})
  -o, --output <dir>     Output directory for results
  -p, --profile <name>   Model profile: seedream | gemini_lite | gemini
                         (server must set ALLOW_CLIENT_MODEL_PROFILE=true — staging only)
      --dry-run          List test cases without executing
  -h, --help             Show this help

Environment variables:
  TEST_USER_JWT          JWT token for authentication
  TEST_EMAIL             Email for password-based auth
  TEST_PASSWORD          Password for password-based auth

Examples:
  node tests/tryon_runner.mjs                              # Run all suites
  node tests/tryon_runner.mjs --suite hardhat              # Run hardhat suite only
  node tests/tryon_runner.mjs --filter "hardhat_01"        # Run one specific case
  node tests/tryon_runner.mjs --delay 5000 --suite single_item
  node tests/tryon_runner.mjs --dry-run                    # List all cases
  node tests/tryon_runner.mjs --suite single_item --profile seedream -o tests/results/seedream
`)
        process.exit(0)
    }

    return {
        suiteName: values.suite || null,
        filterPattern: values.filter || null,
        delayMs: values.delay ? parseInt(values.delay, 10) : DEFAULT_DELAY_MS,
        outputDir: values.output ? resolve(process.cwd(), values.output) : RESULTS_DIR,
        dryRun: values['dry-run'] || false,
        modelProfile: values.profile || null,
    }
}

// ─── Suite Loader ────────────────────────────────────────────────────

function discoverSuites(suiteFilter) {
    if (!existsSync(SUITES_DIR)) {
        log('❌', `Suites directory not found: ${SUITES_DIR}`)
        process.exit(1)
    }

    const files = readdirSync(SUITES_DIR)
        .filter(f => f.endsWith('.json'))
        .sort()

    if (suiteFilter) {
        const match = files.filter(f => basename(f, '.json') === suiteFilter)
        if (match.length === 0) {
            log('❌', `Suite "${suiteFilter}" not found. Available: ${files.map(f => basename(f, '.json')).join(', ')}`)
            process.exit(1)
        }
        return match
    }

    return files
}

function loadSuites(files, filterPattern) {
    const suites = []

    for (const file of files) {
        const filePath = resolve(SUITES_DIR, file)
        const raw = readFileSync(filePath, 'utf-8')
        const suite = JSON.parse(raw)
        const suiteName = basename(file, '.json')

        // Apply filter if provided
        let cases = suite.cases || []
        if (filterPattern) {
            cases = cases.filter(c =>
                c.id.includes(filterPattern) || c.name.toLowerCase().includes(filterPattern.toLowerCase())
            )
        }

        if (cases.length > 0) {
            suites.push({
                name: suiteName,
                title: suite.name,
                description: suite.description,
                cases,
            })
        }
    }

    return suites
}

// ─── Resolve image paths in test case ────────────────────────────────

function resolveTestCase(tc) {
    const modelPath = resolve(ASSETS_DIR, tc.model)
    const modelExt = extname(tc.model).replace('.', '') || 'jpg'

    const clothing = tc.clothing.map(item => ({
        ...item,
        resolvedPath: resolve(ASSETS_DIR, item.image),
    }))

    return { ...tc, modelPath, modelExt, clothing }
}

// ─── Collect all required images ─────────────────────────────────────

function collectImagePaths(suites) {
    const paths = new Set()

    for (const suite of suites) {
        for (const tc of suite.cases) {
            paths.add(resolve(ASSETS_DIR, tc.model))
            for (const item of tc.clothing) {
                paths.add(resolve(ASSETS_DIR, item.image))
            }
        }
    }

    return [...paths]
}

// ─── Execute single test case ────────────────────────────────────────

async function executeTestCase(tc, token, outputDir, modelProfile = null) {
    const resolved = resolveTestCase(tc)

    // Encode model image
    const modelBase64 = imageToBase64(resolved.modelPath)
    log('🖼️', `Model encoded: ${Math.round(modelBase64.length / 1024)}KB`)

    // Encode clothing images
    const clothingPayload = resolved.clothing.map(item => {
        const base64 = imageToBase64(item.resolvedPath)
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
        quality: tc.quality || 'standard',
        ...(modelProfile ? { model_profile: modelProfile, bypass_cache: true } : {}),
    }

    const startTime = Date.now()
    log('🚀', 'Calling process-tryon edge function...')

    try {
        const { status, body } = await callProcessTryon(token, payload)
        const elapsed = Date.now() - startTime

        if (status === 200 && body.result_image_url) {
            log('✅', `SUCCESS! Processing time: ${body.processing_time_ms || elapsed}ms`)
            log('💎', `Gems used: ${body.gems_used}, remaining: ${body.gems_remaining}`)
            log('🤖', `Model: ${body.model || 'n/a'} (profile=${body.model_profile || 'n/a'})`)

            if (body.pipeline_modules) {
                log('🧠', `Pipeline modules: ${body.pipeline_modules.join(', ')}`)
            }
            if (body.warning) {
                log('⚠️', `Warning: ${body.warning}`)
            }

            // Download result image
            const resultPath = resolve(outputDir, `${tc.id}_result.jpg`)
            await downloadImage(body.result_image_url, resultPath, log)

            // Copy model image for report
            const modelCopyPath = resolve(outputDir, `${tc.id}_model.${resolved.modelExt}`)
            if (!existsSync(modelCopyPath)) {
                writeFileSync(modelCopyPath, readFileSync(resolved.modelPath))
            }

            // Copy clothing images for report
            resolved.clothing.forEach((item, idx) => {
                const clothingCopyPath = resolve(outputDir, `${tc.id}_clothing_${idx}.png`)
                writeFileSync(clothingCopyPath, readFileSync(item.resolvedPath))
            })

            return {
                ...tc,
                modelExt: resolved.modelExt,
                success: true,
                status,
                processingTimeMs: body.processing_time_ms || elapsed,
                gemsUsed: body.gems_used,
                gemsRemaining: body.gems_remaining,
                resultImageUrl: body.result_image_url,
                resultLocalPath: resultPath,
                pipelineModules: body.pipeline_modules,
                model: body.model,
                modelProfile: body.model_profile,
                promptBlocksApplied: body.prompt_blocks_applied,
                warning: body.warning,
                cached: body.cached,
            }
        } else {
            log('❌', `FAILED! Status: ${status}`)
            log('📋', `Response: ${JSON.stringify(body, null, 2)}`)
            return {
                ...tc,
                success: false,
                status,
                error: body.error || body.message || JSON.stringify(body),
                processingTimeMs: elapsed,
            }
        }
    } catch (err) {
        const elapsed = Date.now() - startTime
        log('❌', `ERROR: ${err.message}`)
        return {
            ...tc,
            success: false,
            status: 0,
            error: err.message,
            processingTimeMs: elapsed,
        }
    }
}

// ─── Main ────────────────────────────────────────────────────────────

async function main() {
    const args = parseCLIArgs()

    console.log('\n╔══════════════════════════════════════════════════════════╗')
    console.log('║  🧪 Fitly Virtual Try-On — Automated Test Runner        ║')
    console.log('╚══════════════════════════════════════════════════════════╝\n')

    // Step 1: Discover and load suites
    log('📂', 'Discovering test suites...')
    const suiteFiles = discoverSuites(args.suiteName)
    const suites = loadSuites(suiteFiles, args.filterPattern)

    const totalCases = suites.reduce((sum, s) => sum + s.cases.length, 0)

    if (totalCases === 0) {
        log('⚠️', 'No test cases matched. Check --suite and --filter values.')
        process.exit(1)
    }

    log('📋', `Loaded ${suites.length} suite(s) with ${totalCases} test case(s):`)
    for (const suite of suites) {
        log('  ', `📦 ${suite.title} (${suite.name}) — ${suite.cases.length} case(s)`)
        for (const tc of suite.cases) {
            log('  ', `   └─ ${tc.id}: ${tc.name}`)
        }
    }

    // Dry-run mode → exit after listing
    if (args.dryRun) {
        console.log('\n🏁 Dry-run complete. No API calls made.')
        process.exit(0)
    }

    // Step 2: Validate all images exist
    log('📸', 'Validating test images...')
    const allImagePaths = collectImagePaths(suites)
    const { missing, found } = checkImagesExist(allImagePaths)

    if (missing.length > 0) {
        log('❌', `Missing ${missing.length} image(s):`)
        missing.forEach(p => log('  ', `❌ ${p}`))
        process.exit(1)
    }
    log('✅', `All ${found.length} test images verified`)

    // Step 3: Ensure output directory
    if (!existsSync(args.outputDir)) {
        mkdirSync(args.outputDir, { recursive: true })
    }
    log('📁', `Results will be saved to: ${args.outputDir}`)

    // Step 4: Authenticate
    log('🔐', 'Authenticating...')
    let token
    try {
        token = await getAuthToken(log)
    } catch (err) {
        log('❌', `Auth failed: ${err.message}`)
        process.exit(1)
    }

    // Step 5: Run all test cases
    const allResults = []
    let caseIndex = 0

    for (const suite of suites) {
        console.log(`\n${'═'.repeat(60)}`)
        log('📦', `Suite: ${suite.title} (${suite.cases.length} cases)`)
        console.log(`${'═'.repeat(60)}`)

        for (let i = 0; i < suite.cases.length; i++) {
            const tc = suite.cases[i]
            caseIndex++

            console.log(`\n${'─'.repeat(60)}`)
            log('🧪', `[${caseIndex}/${totalCases}] ${tc.name}`)
            log('📝', tc.description)

            const result = await executeTestCase(tc, token, args.outputDir, args.modelProfile)
            result.suiteName = suite.name
            allResults.push(result)

            // Delay between tests (rate limit protection)
            const isLast = (caseIndex === totalCases)
            if (!isLast) {
                log('⏳', `Waiting ${args.delayMs / 1000}s before next test...`)
                await sleep(args.delayMs)
            }
        }
    }

    // Step 6: Generate report and summary
    console.log(`\n${'═'.repeat(60)}`)

    const suiteName = args.suiteName || 'all'
    const reportPath = generateReport(allResults, {
        title: `🧪 Fitly Try-On Test Report — ${suiteName}`,
        suiteName,
        outputDir: args.outputDir,
    })
    log('📄', `Report saved: ${reportPath}`)

    printSummary(allResults, log)

    // Exit with appropriate code
    const failed = allResults.filter(r => !r.success).length
    if (failed > 0) {
        process.exit(1)
    }
}

// ─── Entry Point ─────────────────────────────────────────────────────

main().catch(err => {
    log('💥', `Unhandled error: ${err.message}`)
    console.error(err)
    process.exit(1)
})
