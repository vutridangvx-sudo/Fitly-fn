// @vitest-environment node
/** File: test_cheapergen_routing.test.js | Purpose: Verify Seedream provider routing | Layer: Test | Domain: Virtual try-on | Deps: Vitest, Seedream primary provider */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateSeedreamPrimary } from '../supabase/functions/lib/generate_seedream_primary.ts';

const api = 'https://cheapergen.com/api/v1';
const submitUrl = `${api}/run/bytedance/seedream-5.0-flash/edit`;
const generationUrl = `${api}/generations/gen_1`;
const resultUrl = 'https://cdn.cheapergen.com/outputs/a.png';
const parts = [
  { type: 'text', text: 'Apply the garment to the model.' },
  { type: 'image_url', image_url: { url: 'https://example.com/model.png' } },
];

const json = (body, status = 200) => Response.json(body, { status });

describe('CheaperGen Seedream routing', () => {
  let fetchMock;
  let isActive;

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock = vi.fn();
    isActive = vi.fn().mockResolvedValue(true);
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function expectSingleSubmission() {
    const submissions = fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST');
    expect(submissions).toHaveLength(1);
    expect(submissions[0][0]).toBe(submitUrl);
  }

  it('submits once and polls queued and running generations until they succeed', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ id: 'gen_1', status: 'queued' }, 202))
      .mockResolvedValueOnce(json({ id: 'gen_1', status: 'queued' }))
      .mockResolvedValueOnce(json({ id: 'gen_1', status: 'running' }))
      .mockResolvedValueOnce(json({
        id: 'gen_1',
        status: 'succeeded',
        output: { images: [{ url: resultUrl }] },
      }));

    const result = expect(generateSeedreamPrimary('test-key', parts, isActive)).resolves.toBe(resultUrl);
    await vi.runAllTimersAsync();
    await result;

    expectSingleSubmission();
    const request = fetchMock.mock.calls[0][1];
    expect(request.headers.Authorization).toBe('Bearer test-key');
    expect(JSON.parse(request.body)).toEqual({
      prompt: parts[0].text, image_urls: [parts[1].image_url.url], size: '2K', aspect_ratio: '3:4',
    });
    expect(fetchMock.mock.calls.slice(1).map(([url, options]) => [url, options?.method ?? 'GET']))
      .toEqual(Array.from({ length: 3 }, () => [generationUrl, 'GET']));
  });

  it.each([402, 429])('allows fallback when submission returns HTTP %i', async (status) => {
    fetchMock.mockResolvedValueOnce(json({}, status));

    await expect(generateSeedreamPrimary('test-key', parts, isActive)).resolves.toBeNull();
    expectSingleSubmission();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('allows fallback without submitting when there are more than ten input images', async () => {
    const tooManyImages = [parts[0], ...Array.from({ length: 11 }, (_, index) => ({
      type: 'image_url',
      image_url: { url: `https://example.com/input-${index}.png` },
    }))];

    await expect(generateSeedreamPrimary('test-key', tooManyImages, isActive)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects an ambiguous submission network failure without retrying', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Network unavailable'));

    await expect(generateSeedreamPrimary('test-key', parts, isActive)).rejects.toThrow();
    expectSingleSubmission();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects a canceled generation without resubmitting', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ id: 'gen_1', status: 'queued' }, 202))
      .mockResolvedValueOnce(json({ id: 'gen_1', status: 'canceled' }));

    const result = expect(generateSeedreamPrimary('test-key', parts, isActive)).rejects.toThrow();
    await vi.runAllTimersAsync();
    await result;

    expectSingleSubmission();
    expect(fetchMock.mock.calls[1][0]).toBe(generationUrl);
  });

  it('rejects an inactive request before submitting', async () => {
    isActive.mockResolvedValue(false);

    await expect(generateSeedreamPrimary('test-key', parts, isActive)).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses a refunded, retryable failure to authorize fallback', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'gen_1', status: 'failed',
      error: { reason: 'upstream_error', refunded: true, retryable: true } }));
    await expect(generateSeedreamPrimary('test-key', parts, isActive)).resolves.toBeNull();
    expectSingleSubmission();
  });

  it.each([
    { reason: 'content_blocked', refunded: true, retryable: true },
    { reason: 'upstream_error', refunded: false, retryable: true },
  ])('stops after a restricted or unrefunded result %o', async error => {
    fetchMock.mockResolvedValueOnce(json({ id: 'gen_1', status: 'failed', error }));
    await expect(generateSeedreamPrimary('test-key', parts, isActive)).rejects.toThrow();
    expectSingleSubmission();
  });

  it('retries only status reads when the job is already running', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: 'gen_1', status: 'running' }, 202))
      .mockRejectedValueOnce(new Error('disconnected'))
      .mockResolvedValueOnce(json({ id: 'gen_1', status: 'succeeded', output: { images: [{ url: resultUrl }] } }));
    const result = expect(generateSeedreamPrimary('test-key', parts, isActive)).resolves.toBe(resultUrl);
    await vi.runAllTimersAsync();
    await result;
    expectSingleSubmission();
  });
});
