(function () {
    'use strict';

    function isRestrictedPageUrl(url) {
        return typeof url === 'string'
            && (
                url.startsWith('chrome://')
                || url.startsWith('chrome-extension://')
                || url.startsWith('about:')
                || url.startsWith('edge://')
            );
    }

    async function startFitlyPageImagePicker(tab, options = {}) {
        const {
            showToast = () => { },
            showCannotSelectModal = () => { },
            translate = (key) => key,
            scriptingApi = window.chrome?.scripting,
        } = options;

        if (!tab?.id) {
            return { success: false, reason: 'missing_tab' };
        }

        if (isRestrictedPageUrl(tab.url || '')) {
            showCannotSelectModal('protected');
            return { success: false, reason: 'protected' };
        }

        if (!scriptingApi?.executeScript) {
            showCannotSelectModal('script');
            return { success: false, reason: 'script' };
        }

        try {
            await scriptingApi.executeScript({
                target: { tabId: tab.id },
                files: ['content_scripts/image_picker_mode.js']
            });
            showToast(translate('click_clothing_hint'));
            return { success: true };
        } catch (error) {
            console.warn('[Fitly] Failed to inject image picker from sidebar:', error?.message || error);
            showCannotSelectModal('script');
            return { success: false, reason: 'script', error };
        }
    }

    window.startFitlyPageImagePicker = startFitlyPageImagePicker;
})();
