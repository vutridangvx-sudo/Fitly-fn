/** File: check_studio_offline.e2e.js | Purpose: Exercise offline rendering without GPU or external network | Layer: Test | Domain: Offline styling | Deps: Playwright */
const { test, expect, chromium } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');

test('offline studio samples local colors and exports a PNG without GPU', async ({}, info) => {
    const browser = await chromium.launch({
        channel: process.env.FITLY_BROWSER || undefined, headless: true, args: ['--disable-gpu'],
    });
    try {
        const page = await browser.newPage({ viewport: { width: 340, height: 720 } });
        const errors = [];
        const remote = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/*', async route => {
            const url = new URL(route.request().url());
            if (url.origin !== 'https://fitly.test') {
                remote.push(url.origin);
                return route.abort();
            }
            const file = path.resolve(root, '.' + url.pathname);
            if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.abort();
            if (!file.endsWith('index.html')) return route.fulfill({ path: file });
            // Use the real sidebar, styles, locale files and manifest CSP, isolating the extension APIs.
            const body = fs.readFileSync(file, 'utf8')
                .replace(/<script[^>]*src="(?!\.\.\/lib\/(?:locales|i18n)|modules\/state_and_config|offline\/)[^"]+"[^>]*><\/script>/g, '')
                .replace(/<img[^>]+>/g, '');
            return route.fulfill({ body, contentType: 'text/html', headers: {
                'Content-Security-Policy': require('../../manifest.json').content_security_policy.extension_pages,
            } });
        });
        await page.goto('https://fitly.test/sidebar/index.html');
        await page.evaluate(() => {
            window.state.locale = 'vi';
            window.state.selectedItems = [];
            document.querySelector('#sidebar-loading-section').classList.add('hidden');
            document.querySelector('#auth-section').classList.remove('hidden');
        });
        await page.locator('#offline-guest').click({ timeout: 4000 });
        await expect(page.locator('#offline-heading')).toHaveText('Phòng phối màu trang phục');
        await page.locator('#offline-jacket').click();
        await expect(page.locator('#offline-visible')).toBeChecked();
        const source = await page.evaluate(() => {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 32;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#276555';
            ctx.fillRect(0, 0, 32, 32);
            ctx.fillStyle = 'white';
            ctx.fillRect(16, 16, 2, 2);
            return canvas.toDataURL();
        });
        await page.locator('#offline-file').setInputFiles({
            name: 'coat.png', mimeType: 'image/png', buffer: Buffer.from(source.split(',')[1], 'base64'),
        });
        await expect(page.locator('#offline-color')).toHaveValue('#276555');
        await page.locator('#offline-body').press('ArrowRight');
        expect(await page.evaluate(() => JSON.parse(localStorage.getItem('fitly_offline_look')).body)).toBe(101);
        await page.locator('#offline-studio').screenshot({ path: info.outputPath('studio.png') });
        const download = page.waitForEvent('download');
        await page.locator('#offline-save').click();
        expect((await download).suggestedFilename()).toBe('fitly-outfit.png');
        await page.locator('#offline-reset').click();
        await expect(page.locator('#offline-body')).toHaveValue('100');
        await page.keyboard.press('Escape');
        await expect(page.locator('#offline-studio')).toBeHidden();
        await page.evaluate(url => {
            window.state.selectedItems = [{ category: 'dress', imageUrl: url },
                { category: 'shoes', imageUrl: 'https://blocked.test/shoes.png' }];
        }, source);
        await page.locator('#offline-guest').click();
        await expect(page.locator('#offline-dress')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('#offline-color')).toHaveValue('#276555');
        await page.evaluate(() => window.dispatchEvent(new Event('fitly-clear-offline')));
        await expect(page.locator('#offline-studio')).toBeHidden();
        expect(await page.evaluate(() => localStorage.getItem('fitly_offline_look'))).toBeNull();
        expect(errors).toEqual([]);
        expect(remote).toEqual([]);
    } finally {
        await browser.close();
    }
});
