import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const scriptCode = readFileSync(
    join(__dirname, '..', 'content_scripts', 'inject_image_hover_button.js'),
    'utf-8'
);

function defineRect(element, { left, top, width, height }) {
    const rect = {
        left,
        top,
        width,
        height,
        right: left + width,
        bottom: top + height,
        x: left,
        y: top,
        toJSON() {
            return this;
        }
    };

    element.getBoundingClientRect = () => rect;
    return rect;
}

function markLoadedImage(img, url) {
    img.src = url;
    Object.defineProperty(img, 'complete', {
        configurable: true,
        get: () => true
    });
    Object.defineProperty(img, 'naturalWidth', {
        configurable: true,
        get: () => 1200
    });
    Object.defineProperty(img, 'naturalHeight', {
        configurable: true,
        get: () => 1600
    });
    Object.defineProperty(img, 'currentSrc', {
        configurable: true,
        get: () => url
    });
}

async function flushAsyncWork() {
    await Promise.resolve();
    await Promise.resolve();
}

function buildRelatedProductCard({
    primaryUrl = 'https://cdn.example.com/card-primary.jpg',
    secondaryUrl = null,
    ariaHiddenLink = true,
    insideHiddenModal = false,
}) {
    const productBlock = document.createElement('div');
    productBlock.className = 'product-block';

    const imageCont = document.createElement('div');
    imageCont.className = secondaryUrl
        ? 'image-cont image-cont--with-secondary-image'
        : 'image-cont';

    const productLink = document.createElement('a');
    productLink.className = 'product-link';
    productLink.href = '/products/example';
    if (ariaHiddenLink) {
        productLink.setAttribute('aria-hidden', 'true');
        productLink.tabIndex = -1;
    }

    const imageLabelWrap = document.createElement('div');
    imageLabelWrap.className = 'image-label-wrap';
    const imageStack = document.createElement('div');

    const primaryWrapper = document.createElement('div');
    primaryWrapper.className = 'product-block__image product-block__image--primary product-block__image--active';
    const primaryAspect = document.createElement('div');
    primaryAspect.className = 'img-ar img-ar--cover';
    const primaryImage = document.createElement('img');
    markLoadedImage(primaryImage, primaryUrl);
    primaryAspect.appendChild(primaryImage);
    primaryWrapper.appendChild(primaryAspect);
    imageStack.appendChild(primaryWrapper);

    let secondaryImage = null;
    if (secondaryUrl) {
        const secondaryWrapper = document.createElement('div');
        secondaryWrapper.className = 'product-block__image product-block__image--secondary product-block__image--show-on-hover';
        const secondaryAspect = document.createElement('div');
        secondaryAspect.className = 'img-ar img-ar--cover';
        secondaryImage = document.createElement('img');
        markLoadedImage(secondaryImage, secondaryUrl);
        secondaryImage.style.opacity = '0';
        secondaryAspect.appendChild(secondaryImage);
        secondaryWrapper.appendChild(secondaryAspect);
        imageStack.appendChild(secondaryWrapper);
    }

    imageLabelWrap.appendChild(imageStack);
    productLink.appendChild(imageLabelWrap);
    imageCont.appendChild(productLink);

    const quickBuy = document.createElement('a');
    quickBuy.className = 'btn btn--secondary quickbuy-toggle';
    quickBuy.href = '/products/example?quickbuy=1';
    quickBuy.textContent = 'Quick buy';
    imageCont.appendChild(quickBuy);

    productBlock.appendChild(imageCont);

    let mountNode = productBlock;
    if (insideHiddenModal) {
        const modal = document.createElement('div');
        modal.className = 'modal';
        modal.setAttribute('aria-hidden', 'true');
        modal.appendChild(productBlock);
        mountNode = modal;
    }

    document.body.appendChild(mountNode);

    defineRect(productBlock, { left: 40, top: 40, width: 320, height: 470 });
    defineRect(imageCont, { left: 40, top: 40, width: 320, height: 470 });
    defineRect(productLink, { left: 40, top: 40, width: 320, height: 470 });
    defineRect(imageLabelWrap, { left: 40, top: 40, width: 320, height: 470 });
    defineRect(imageStack, { left: 40, top: 40, width: 320, height: 470 });
    defineRect(primaryWrapper, { left: 40, top: 40, width: 320, height: 470 });
    defineRect(primaryAspect, { left: 40, top: 40, width: 320, height: 470 });
    defineRect(primaryImage, { left: 40, top: 40, width: 320, height: 470 });
    defineRect(quickBuy, { left: 50, top: 390, width: 300, height: 48 });

    if (secondaryImage) {
        const secondaryWrapper = secondaryImage.closest('.product-block__image');
        const secondaryAspect = secondaryImage.parentElement;
        defineRect(secondaryWrapper, { left: 40, top: 40, width: 320, height: 470 });
        defineRect(secondaryAspect, { left: 40, top: 40, width: 320, height: 470 });
        defineRect(secondaryImage, { left: 40, top: 40, width: 320, height: 470 });
    }

    return { mountNode, productBlock, imageCont, productLink, primaryImage, secondaryImage, quickBuy };
}

describe('inject_image_hover_button', () => {
    /** Track MutationObservers to disconnect between tests */
    let activeObservers = [];

    beforeEach(() => {
        vi.useFakeTimers();
        document.body.innerHTML = '';
        delete window.__fitlyHoverScriptLoaded;
        delete window.__fitlyIsProductPage;
        delete window.__fitlyIsGenericProductPage;
        delete window.__fitlyDetectFashionPage;
        window.__fitlyIsFashionPage = true;
        window.__fitlyIsLikelyClothingImage = vi.fn(() => true);
        window.i18n = {
            t: vi.fn(() => 'Fitly')
        };

        chrome.runtime.sendMessage.mockReset();
        chrome.runtime.sendMessage.mockResolvedValue({ success: true });
        chrome.storage.local.get.mockResolvedValue({});
        chrome.storage.onChanged = {
            addListener: vi.fn()
        };

        // Track MutationObservers created during script execution
        activeObservers = [];
        const OriginalMO = MutationObserver;
        vi.spyOn(globalThis, 'MutationObserver').mockImplementation(function(cb) {
            const observer = new OriginalMO(cb);
            activeObservers.push(observer);
            return observer;
        });

        const originalAttachShadow = Element.prototype.attachShadow;
        vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function attachShadow(init) {
            return originalAttachShadow.call(this, { ...init, mode: 'open' });
        });

        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function getContext() {
            const canvas = this;
            return {
                drawImage: (img) => {
                    canvas.__fitlyDrawnSrc = img.currentSrc || img.src || '';
                }
            };
        });
        vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function toDataURL() {
            return `data:image/jpeg;base64,${btoa(this.__fitlyDrawnSrc || 'unknown')}`;
        });
    });

    afterEach(() => {
        // Disconnect all MutationObservers from this test BEFORE clearing DOM
        activeObservers.forEach(obs => { try { obs.disconnect(); } catch (_) {} });
        activeObservers = [];
        vi.runOnlyPendingTimers();
        vi.useRealTimers();
        vi.restoreAllMocks();
        document.body.innerHTML = '';
        delete window.__fitlyHoverScriptLoaded;
        delete window.__fitlyIsFashionPage;
        delete window.__fitlyIsProductPage;
        delete window.__fitlyIsGenericProductPage;
        delete window.__fitlyIsLikelyClothingImage;
        delete window.__fitlyExtractProductMetadata;
        delete window.i18n;
    });

    it('captures the currently visible image when a product card swaps slides on hover', async () => {
        const card = document.createElement('div');
        card.className = 'product-card';
        card.style.position = 'relative';

        const firstImage = document.createElement('img');
        const secondImage = document.createElement('img');
        firstImage.style.opacity = '1';
        secondImage.style.opacity = '0';

        markLoadedImage(firstImage, 'https://cdn.example.com/look-1.jpg');
        markLoadedImage(secondImage, 'https://cdn.example.com/look-2.jpg');

        card.append(firstImage, secondImage);
        document.body.appendChild(card);

        defineRect(card, { left: 100, top: 60, width: 320, height: 460 });
        defineRect(firstImage, { left: 100, top: 60, width: 320, height: 460 });
        defineRect(secondImage, { left: 100, top: 60, width: 320, height: 460 });

        let visibleImage = firstImage;
        document.elementsFromPoint = vi.fn(() => [visibleImage, card, visibleImage === firstImage ? secondImage : firstImage]);

        window.eval(scriptCode);
        await vi.advanceTimersByTimeAsync(700);

        const host = card.querySelector('[data-fitly-shadow-host]');
        expect(host).not.toBeNull();

        const tryButton = host.shadowRoot.querySelector('.fitly-hover-btn.fitly-btn-tryon');
        expect(tryButton).not.toBeNull();

        firstImage.style.opacity = '0';
        secondImage.style.opacity = '1';
        visibleImage = secondImage;

        tryButton.click();
        await flushAsyncWork();

        expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
            type: 'CONTEXT_TRYON_IMAGE',
            data: expect.objectContaining({
                srcUrl: `data:image/jpeg;base64,${btoa('https://cdn.example.com/look-2.jpg')}`,
                originalUrl: 'https://cdn.example.com/look-2.jpg',
                pageUrl: window.location.href,
            })
        }));
    });

    it('reinjects the hover button onto the active product-gallery slide when carousel state changes', async () => {
        window.__fitlyIsProductPage = true;

        const mediaGallery = document.createElement('div');
        mediaGallery.className = 'main-image';

        const sliderGrid = document.createElement('div');
        sliderGrid.className = 'slider__grid';

        function createSlide(url, { active, left }) {
            const slide = document.createElement('div');
            slide.className = active ? 'slider__item is-active' : 'slider__item';
            slide.dataset.mediaId = url;

            const mediaWrapper = document.createElement('div');
            mediaWrapper.className = 'product-media-wrapper';

            const aspectBox = document.createElement('div');
            aspectBox.className = 'img-ar img-ar--contain';

            const img = document.createElement('img');
            markLoadedImage(img, url);

            aspectBox.appendChild(img);
            mediaWrapper.appendChild(aspectBox);
            slide.appendChild(mediaWrapper);
            sliderGrid.appendChild(slide);

            defineRect(slide, { left, top: 40, width: 320, height: 460 });
            defineRect(mediaWrapper, { left, top: 40, width: 320, height: 460 });
            defineRect(aspectBox, { left, top: 40, width: 320, height: 460 });
            defineRect(img, { left, top: 40, width: 320, height: 460 });

            return { slide, aspectBox };
        }

        const firstSlide = createSlide('https://cdn.example.com/gallery-1.jpg', { active: true, left: 20 });
        const secondSlide = createSlide('https://cdn.example.com/gallery-2.jpg', { active: false, left: 380 });

        mediaGallery.appendChild(sliderGrid);
        document.body.appendChild(mediaGallery);

        window.eval(scriptCode);
        await vi.advanceTimersByTimeAsync(700);

        expect(firstSlide.slide.querySelector('[data-fitly-shadow-host]')).not.toBeNull();
        expect(secondSlide.slide.querySelector('[data-fitly-shadow-host]')).toBeNull();

        firstSlide.slide.classList.remove('is-active');
        secondSlide.slide.classList.add('is-active');

        await vi.advanceTimersByTimeAsync(400);

        expect(firstSlide.slide.querySelector('[data-fitly-shadow-host]')).toBeNull();
        expect(secondSlide.slide.querySelector('[data-fitly-shadow-host]')).not.toBeNull();
    });

    it('injects hover controls on Shopify related-product cards wrapped by aria-hidden product links', async () => {
        const card = buildRelatedProductCard({
            primaryUrl: 'https://cdn.example.com/related-card.jpg',
        });

        window.eval(scriptCode);
        await vi.advanceTimersByTimeAsync(700);

        const host = card.productLink.querySelector('[data-fitly-shadow-host]');
        expect(host).not.toBeNull();
        expect(host.shadowRoot.querySelector('.fitly-hover-btn.fitly-btn-tryon')).not.toBeNull();
    });

    it('captures the visible secondary image on a Shopify related-product card with hover-swap media', async () => {
        const card = buildRelatedProductCard({
            primaryUrl: 'https://cdn.example.com/shopify-primary.jpg',
            secondaryUrl: 'https://cdn.example.com/shopify-secondary.jpg',
        });

        let visibleImage = card.primaryImage;
        document.elementsFromPoint = vi.fn(() => [visibleImage, card.productLink, card.imageCont, card.productBlock]);

        window.eval(scriptCode);
        await vi.advanceTimersByTimeAsync(700);

        const host = card.productLink.querySelector('[data-fitly-shadow-host]');
        expect(host).not.toBeNull();

        const tryButton = host.shadowRoot.querySelector('.fitly-hover-btn.fitly-btn-tryon');
        expect(tryButton).not.toBeNull();

        card.primaryImage.style.opacity = '0';
        card.secondaryImage.style.opacity = '1';
        visibleImage = card.secondaryImage;

        tryButton.click();
        await flushAsyncWork();

        expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
            type: 'CONTEXT_TRYON_IMAGE',
            data: expect.objectContaining({
                srcUrl: `data:image/jpeg;base64,${btoa('https://cdn.example.com/shopify-secondary.jpg')}`,
                originalUrl: 'https://cdn.example.com/shopify-secondary.jpg',
            })
        }));
    });

    it('does not inject hover controls inside truly hidden modal content', async () => {
        const card = buildRelatedProductCard({
            primaryUrl: 'https://cdn.example.com/modal-hidden.jpg',
            insideHiddenModal: true,
        });

        window.eval(scriptCode);
        await vi.advanceTimersByTimeAsync(700);

        expect(card.mountNode.querySelector('[data-fitly-shadow-host]')).toBeNull();
    });

    it('attaches button to shared container when two stacked hover-swap images are present', async () => {
        const container = document.createElement('div');
        container.className = 'product-card';
        container.style.position = 'relative';

        const frontImage = document.createElement('img');
        const backImage = document.createElement('img');

        markLoadedImage(frontImage, 'https://cdn.example.com/front.jpg');
        markLoadedImage(backImage, 'https://cdn.example.com/back.jpg');

        container.append(frontImage, backImage);
        document.body.appendChild(container);

        // Both images occupy the same space (stacked)
        defineRect(container, { left: 50, top: 50, width: 400, height: 500 });
        defineRect(frontImage, { left: 50, top: 50, width: 400, height: 500 });
        defineRect(backImage, { left: 50, top: 50, width: 400, height: 500 });

        document.elementsFromPoint = vi.fn(() => [frontImage, container]);

        window.eval(scriptCode);
        await vi.advanceTimersByTimeAsync(700);

        // Button should be on the container, not individual images
        const containerHost = container.querySelector('[data-fitly-shadow-host]');
        expect(containerHost).not.toBeNull();

        // There should be exactly 1 shadow host (on container), not 2 (on each img)
        const allHosts = document.querySelectorAll('[data-fitly-shadow-host]');
        expect(allHosts.length).toBe(1);
    });

    it('keeps the compact trigger visible long enough for the pointer to reach it', async () => {
        const productLink = document.createElement('a');
        productLink.className = 'compact-card';
        productLink.href = '/products/compact-card';

        const compactImage = document.createElement('img');
        markLoadedImage(compactImage, 'https://cdn.example.com/compact-card.jpg');
        productLink.appendChild(compactImage);
        document.body.appendChild(productLink);

        defineRect(productLink, { left: 80, top: 60, width: 220, height: 320 });
        defineRect(compactImage, { left: 80, top: 60, width: 220, height: 320 });

        window.eval(scriptCode);
        await vi.advanceTimersByTimeAsync(700);

        const host = productLink.querySelector('[data-fitly-shadow-host]');
        expect(host).not.toBeNull();

        const trigger = host.shadowRoot.querySelector('.fitly-compact-trigger');
        expect(trigger).not.toBeNull();

        productLink.dispatchEvent(new MouseEvent('mouseenter'));
        expect(trigger.classList.contains('visible')).toBe(true);

        productLink.dispatchEvent(new MouseEvent('mouseleave'));
        // COMPACT_TRIGGER_HIDE_DELAY_MS = 1800ms — still visible at 1200ms
        await vi.advanceTimersByTimeAsync(1200);
        expect(trigger.classList.contains('visible')).toBe(true);

        // 700ms more (1900ms total) — well past the 1800ms threshold
        await vi.advanceTimersByTimeAsync(700);
        expect(trigger.classList.contains('visible')).toBe(false);
    });

    it('keeps the full hover actions visible while the pointer moves from the image to a shadow-dom button', async () => {
        const productLink = document.createElement('a');
        productLink.className = 'full-card';
        productLink.href = '/products/full-card';

        const fullImage = document.createElement('img');
        markLoadedImage(fullImage, 'https://cdn.example.com/full-card.jpg');
        productLink.appendChild(fullImage);
        document.body.appendChild(productLink);

        defineRect(productLink, { left: 100, top: 80, width: 320, height: 440 });
        defineRect(fullImage, { left: 100, top: 80, width: 320, height: 440 });

        window.eval(scriptCode);
        await vi.advanceTimersByTimeAsync(700);

        const host = productLink.querySelector('[data-fitly-shadow-host]');
        expect(host).not.toBeNull();

        const container = host.shadowRoot.querySelector('.fitly-hover-container');
        const tryButton = host.shadowRoot.querySelector('.fitly-hover-btn.fitly-btn-tryon');

        expect(container).not.toBeNull();
        expect(tryButton).not.toBeNull();

        productLink.dispatchEvent(new MouseEvent('mouseenter'));
        expect(container.classList.contains('visible')).toBe(true);

        productLink.dispatchEvent(new MouseEvent('mouseleave'));
        await vi.advanceTimersByTimeAsync(250);
        expect(container.classList.contains('visible')).toBe(true);

        container.dispatchEvent(new MouseEvent('mouseenter'));
        await vi.advanceTimersByTimeAsync(600);
        expect(container.classList.contains('visible')).toBe(true);

        tryButton.click();
        await flushAsyncWork();

        expect(chrome.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
            type: 'CONTEXT_TRYON_IMAGE',
            data: expect.objectContaining({
                originalUrl: 'https://cdn.example.com/full-card.jpg',
            })
        }));
    });

    it('does not reinject product-gallery buttons while hover controls are active', async () => {
        window.__fitlyIsProductPage = true;

        const mediaGallery = document.createElement('div');
        mediaGallery.className = 'main-image';

        const slide = document.createElement('div');
        slide.className = 'slider__item is-active';
        slide.dataset.mediaId = 'active-slide';

        const mediaWrapper = document.createElement('div');
        mediaWrapper.className = 'product-media-wrapper';

        const aspectBox = document.createElement('div');
        aspectBox.className = 'img-ar img-ar--contain';

        const img = document.createElement('img');
        markLoadedImage(img, 'https://cdn.example.com/hover-stability.jpg');

        aspectBox.appendChild(img);
        mediaWrapper.appendChild(aspectBox);
        slide.appendChild(mediaWrapper);
        mediaGallery.appendChild(slide);
        document.body.appendChild(mediaGallery);

        defineRect(slide, { left: 60, top: 50, width: 340, height: 470 });
        defineRect(mediaWrapper, { left: 60, top: 50, width: 340, height: 470 });
        defineRect(aspectBox, { left: 60, top: 50, width: 340, height: 470 });
        defineRect(img, { left: 60, top: 50, width: 340, height: 470 });

        window.eval(scriptCode);
        await vi.advanceTimersByTimeAsync(700);

        const host = aspectBox.querySelector('[data-fitly-shadow-host]');
        expect(host).not.toBeNull();

        const container = host.shadowRoot.querySelector('.fitly-hover-container');
        expect(container).not.toBeNull();

        aspectBox.dispatchEvent(new MouseEvent('mouseenter'));
        expect(container.classList.contains('visible')).toBe(true);

        slide.classList.add('is-hovered-by-site');
        await vi.advanceTimersByTimeAsync(400);

        expect(host.isConnected).toBe(true);
        expect(aspectBox.querySelector('[data-fitly-shadow-host]')).toBe(host);
        expect(container.classList.contains('visible')).toBe(true);
    });

    it('stores real product metadata for context-menu imports on Google result cards', async () => {
        const locationSpy = vi.spyOn(window, 'location', 'get')
            .mockReturnValue(new URL('https://www.google.com/search?q=blue+tee'));

        window.__fitlyExtractProductMetadata = vi.fn(() => ({
            altText: 'Blue Tee',
            productTitle: 'Blue Tee Classic',
            nearbyText: 'shop.example.com'
        }));

        const resultCard = document.createElement('div');
        resultCard.setAttribute('data-id', 'google-card-1');
        resultCard.setAttribute('data-purl', 'https://shop.example.com/products/blue-tee');

        const resultLink = document.createElement('a');
        resultLink.href = 'https://www.google.com/url?q=https%3A%2F%2Fshop.example.com%2Fproducts%2Fblue-tee';

        const resultImage = document.createElement('img');
        markLoadedImage(resultImage, 'https://encrypted-tbn0.gstatic.com/images?q=tbn:fitly');
        resultImage.alt = 'fallback alt';

        resultLink.appendChild(resultImage);
        resultCard.appendChild(resultLink);
        document.body.appendChild(resultCard);

        window.eval(scriptCode);
        await vi.advanceTimersByTimeAsync(700);

        resultImage.dispatchEvent(new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            composed: true,
        }));
        await flushAsyncWork();

        expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
            type: 'STORE_CONTEXT_MENU_IMAGE',
            data: expect.objectContaining({
                url: 'https://encrypted-tbn0.gstatic.com/images?q=tbn:fitly',
                altText: 'Blue Tee',
                nearbyText: 'shop.example.com',
                productTitle: 'Blue Tee Classic',
                productUrl: 'https://shop.example.com/products/blue-tee',
            })
        });

        locationSpy.mockRestore();
    });

    it('detects active slides in a Slick carousel and only attaches button to active slide', async () => {
        window.__fitlyIsProductPage = true;

        const slickSlider = document.createElement('div');
        slickSlider.className = 'slick-slider product-gallery';

        const slickList = document.createElement('div');
        slickList.className = 'slick-list';

        const slickTrack = document.createElement('div');
        slickTrack.className = 'slick-track';

        function createSlide(url, { active, left }) {
            const slide = document.createElement('div');
            slide.className = active ? 'slick-slide slick-active slick-current' : 'slick-slide';
            slide.setAttribute('data-slick-index', active ? '0' : '1');

            const img = document.createElement('img');
            markLoadedImage(img, url);

            slide.appendChild(img);
            slickTrack.appendChild(slide);

            defineRect(slide, { left, top: 40, width: 320, height: 460 });
            defineRect(img, { left, top: 40, width: 320, height: 460 });

            return { slide, img };
        }

        const firstSlide = createSlide('https://cdn.example.com/slick-1.jpg', { active: true, left: 20 });
        const secondSlide = createSlide('https://cdn.example.com/slick-2.jpg', { active: false, left: 380 });

        slickList.appendChild(slickTrack);
        slickSlider.appendChild(slickList);
        document.body.appendChild(slickSlider);

        window.eval(scriptCode);
        await vi.advanceTimersByTimeAsync(700);

        // Active slide should have button
        expect(firstSlide.slide.querySelector('[data-fitly-shadow-host]')).not.toBeNull();
        // Inactive slide should NOT have button
        expect(secondSlide.slide.querySelector('[data-fitly-shadow-host]')).toBeNull();
    });
});
