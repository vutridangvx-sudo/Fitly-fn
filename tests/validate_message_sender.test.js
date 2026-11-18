/** File: validate_message_sender.test.js | Purpose: Content scripts may only send safe message types to the service worker | Layer: Testing | Domain: Messaging | Deps: vitest, background/validate_message_sender.js */

import { describe, expect, it } from 'vitest';
import { isMessageAllowedFromSender, isExtensionPageSender } from '../background/validate_message_sender.js';

const ID = 'abcdefghijklmnopabcdefghijklmnop';
const sidebar = { id: ID, url: `chrome-extension://${ID}/sidebar/index.html` };
const sidebarIframeInTab = { id: ID, url: `chrome-extension://${ID}/sidebar/index.html`, tab: { id: 3 } };
const shopPage = { id: ID, url: 'https://shop.example.com/product/1', tab: { id: 3 } };
const fitlyWeb = { id: ID, url: 'https://fitly.app/auth/callback', tab: { id: 4 } };

describe('validate_message_sender', () => {
    it('trusts extension pages, including the sidebar iframe hosted in a tab', () => {
        expect(isExtensionPageSender(ID, sidebar)).toBe(true);
        expect(isExtensionPageSender(ID, sidebarIframeInTab)).toBe(true);
        expect(isMessageAllowedFromSender(ID, { type: 'REFUND_GEMS' }, sidebar).allowed).toBe(true);
        expect(isMessageAllowedFromSender(ID, { type: 'DELETE_USER_DATA' }, sidebarIframeInTab).allowed).toBe(true);
    });

    it('allows content-script message types from web pages', () => {
        for (const type of ['CONTEXT_TRYON_IMAGE', 'INJECT_FASHION_SCRIPTS', 'CAPTURE_REGION', 'FETCH_IMAGE_FOR_CACHE', 'GOOGLE_SIGN_IN']) {
            expect(isMessageAllowedFromSender(ID, { type }, shopPage).allowed).toBe(true);
        }
    });

    it('rejects privileged messages coming from web-page content scripts', () => {
        for (const type of ['REFUND_GEMS', 'DELETE_USER_DATA', 'LOGOUT', 'PROCESS_TRYON', 'UPDATE_SETTINGS', undefined]) {
            expect(isMessageAllowedFromSender(ID, { type }, shopPage)).toEqual({ allowed: false, reason: 'not_allowed_from_content_script' });
        }
    });

    it('accepts auth bridge messages only from the official web origin', () => {
        expect(isMessageAllowedFromSender(ID, { type: 'AUTH_SUCCESS' }, fitlyWeb).allowed).toBe(true);
        expect(isMessageAllowedFromSender(ID, { type: 'STORE_AUTH_TOKEN' }, fitlyWeb).allowed).toBe(true);
        expect(isMessageAllowedFromSender(ID, { type: 'AUTH_SUCCESS' }, shopPage).allowed).toBe(false);
        const lookalike = { id: ID, url: 'https://fitly.app.evil.com/x' };
        expect(isMessageAllowedFromSender(ID, { type: 'STORE_AUTH_TOKEN' }, lookalike).allowed).toBe(false);
    });

    it('rejects senders from other extensions', () => {
        expect(isMessageAllowedFromSender(ID, { type: 'GET_AUTH_STATE' }, { id: 'other', url: 'chrome-extension://other/x.html' }).allowed).toBe(false);
        expect(isMessageAllowedFromSender(ID, { type: 'GET_AUTH_STATE' }, undefined).allowed).toBe(false);
    });
});
