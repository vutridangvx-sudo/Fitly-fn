/**
 * File: tests/polar_payment_utils.test.js
 * Purpose: Regression coverage for Polar checkout + webhook helpers.
 */

import { describe, expect, it } from 'vitest';

import {
    buildPolarCheckoutRequest,
    computePolarRefundRatio,
    extractPolarOrderContext,
    resolvePolarCheckoutEndpoint,
} from '../supabase/functions/lib/polar.ts';

describe('Polar payment helpers', () => {
    it('normalizes legacy Polar checkout endpoints to the current session endpoint', () => {
        expect(resolvePolarCheckoutEndpoint({
            POLAR_API_URL: 'https://api.polar.sh/v1/checkouts/custom/',
        })).toBe('https://api.polar.sh/v1/checkouts');

        expect(resolvePolarCheckoutEndpoint({
            POLAR_API_BASE_URL: 'https://sandbox-api.polar.sh/',
        })).toBe('https://sandbox-api.polar.sh/v1/checkouts');
    });

    it('builds checkout payloads with product IDs when available', () => {
        const payload = buildPolarCheckoutRequest({
            gemPackage: {
                id: 'pkg-1',
                name: 'Starter Pack',
                gems: 50,
                gateway_product_id: 'prod-123',
                gateway_price_id: 'price-legacy',
            },
            user: {
                id: 'user-1',
                email: 'fitly@example.com',
            },
            locale: 'vi',
            successUrl: 'https://fitly.app/payment/success',
            returnUrl: 'https://fitly.app/payment/cancel',
        });

        expect(payload).toMatchObject({
            products: ['prod-123'],
            external_customer_id: 'user-1',
            customer_email: 'fitly@example.com',
            locale: 'vi',
            success_url: 'https://fitly.app/payment/success',
            return_url: 'https://fitly.app/payment/cancel',
            metadata: {
                user_id: 'user-1',
                package_id: 'pkg-1',
                package_name: 'Starter Pack',
                gems: 50,
            },
        });
        expect(payload).not.toHaveProperty('product_price_id');
    });

    it('falls back to legacy product_price_id payloads when only a price id is configured', () => {
        const payload = buildPolarCheckoutRequest({
            gemPackage: {
                id: 'pkg-legacy',
                name: 'Legacy Pack',
                gems: 120,
                gateway_price_id: 'price-legacy',
            },
            user: { id: 'user-legacy' },
        });

        expect(payload).toMatchObject({
            product_price_id: 'price-legacy',
            external_customer_id: 'user-legacy',
        });
        expect(payload).not.toHaveProperty('products');
    });

    it('extracts user and package context from an order.paid payload', () => {
        const context = extractPolarOrderContext({
            id: 'ord_123',
            product_id: 'prod_123',
            customer: {
                external_id: 'user_123',
            },
            metadata: {
                user_id: 'user_123',
                package_id: 'pkg_123',
                package_name: 'Pro Pack',
                gems: 300,
            },
            items: [
                { product_price_id: 'price_123' },
            ],
        });

        expect(context).toEqual({
            orderId: 'ord_123',
            userId: 'user_123',
            packageId: 'pkg_123',
            productId: 'prod_123',
            productPriceId: 'price_123',
            packageName: 'Pro Pack',
            gems: 300,
        });
    });

    describe('computePolarRefundRatio', () => {
        it('treats a fully refunded order as a full reversal', () => {
            expect(computePolarRefundRatio({ status: 'refunded', refunded_amount: 0 })).toBe(1);
        });

        it('computes partial refunds against the pre-tax net amount', () => {
            expect(computePolarRefundRatio({ status: 'partially_refunded', net_amount: 1000, refunded_amount: 250 })).toBe(0.25);
        });

        it('falls back to subtotal minus discount when net_amount is missing', () => {
            expect(computePolarRefundRatio({ status: 'partially_refunded', subtotal_amount: 1200, discount_amount: 200, refunded_amount: 500 })).toBe(0.5);
        });

        it('caps the ratio at 1', () => {
            expect(computePolarRefundRatio({ net_amount: 1000, refunded_amount: 1500 })).toBe(1);
        });

        it('returns null when the refund cannot be quantified (never guesses)', () => {
            expect(computePolarRefundRatio({ status: 'paid' })).toBeNull();
            expect(computePolarRefundRatio({ status: 'partially_refunded', refunded_amount: 300 })).toBeNull();
            expect(computePolarRefundRatio(null)).toBeNull();
        });
    });
});
