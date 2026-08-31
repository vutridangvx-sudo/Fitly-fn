/**
 * File: openrouter_executor_retry.test.js
 * Purpose: Regression tests for OpenRouter retry classification.
 */

import { describe, it, expect, afterEach, vi } from 'vitest';
import {
    OPENROUTER_IMAGE_MAX_TOKENS,
    callOpenRouter,
    callOpenRouterWithRetry,
} from '../supabase/functions/lib/openrouter_executor.ts';

describe('OpenRouter retry handling', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('caps OpenRouter image requests to avoid unaffordable default token budgets', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
            id: 'chatcmpl-test',
            model: 'google/model-a',
            choices: [{
                finish_reason: 'stop',
                message: {
                    role: 'assistant',
                    content: null,
                    images: [{
                        type: 'image_url',
                        image_url: { url: 'data:image/png;base64,abc123' },
                    }],
                },
            }],
        }), { status: 200 }));

        await expect(callOpenRouter(
            'test-key',
            [{ type: 'text', text: 'Generate an image.' }],
            'google/model-a',
        )).resolves.toBe('data:image/png;base64,abc123');

        const requestBody = JSON.parse(fetchMock.mock.calls[0][1].body);
        expect(requestBody.max_tokens).toBe(OPENROUTER_IMAGE_MAX_TOKENS);
    });

    it('does not retry or switch OpenRouter models when the account has insufficient credits', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
            error: {
                message: 'This request requires more credits, or fewer max_tokens.',
                code: 402,
            },
        }), { status: 402 }));

        await expect(callOpenRouterWithRetry(
            'test-key',
            [{ type: 'text', text: 'Generate an image.' }],
            2,
            ['google/model-a', 'google/model-b'],
        )).rejects.toThrow(/OpenRouter API error 402/);

        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});
