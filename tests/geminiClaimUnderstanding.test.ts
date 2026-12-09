import { beforeEach, describe, expect, it, vi } from 'vitest';

const { generateContentMock, googleGenAIMock } = vi.hoisted(() => ({
  generateContentMock: vi.fn(),
  googleGenAIMock: vi.fn(),
}));

vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { generateContent: generateContentMock };

    constructor(options: unknown) {
      googleGenAIMock(options);
    }
  },
}));

import { GeminiClaimUnderstandingProvider } from '../server/providers/geminiClaimUnderstanding';
import type { ProviderExecutionContext } from '../src/types/providers';

const enabledCredential = {
  enabled: true,
  apiKey: 'server-only-test-key',
};

function context(deadlineMs = 1000): ProviderExecutionContext {
  return {
    requestId: 'test-request',
    signal: new AbortController().signal,
    deadlineAt: Date.now() + deadlineMs,
  };
}

function modelResponse(text: string) {
  return { text };
}

describe('Gemini claim understanding provider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns validated structured subclaims without a final verdict', async () => {
    generateContentMock.mockResolvedValue(
      modelResponse(
        JSON.stringify({
          subclaims: ['The policy retains data for 30 days.'],
          language: 'en',
        })
      )
    );

    const result = await new GeminiClaimUnderstandingProvider(
      enabledCredential
    ).understandClaim({ claim: 'The policy retains data for 30 days.' }, context());

    expect(result.status).toBe('success');
    expect(result.items).toEqual([{
      subclaims: ['The policy retains data for 30 days.'],
      language: 'en',
    }]);
    expect(JSON.stringify(result)).not.toContain('server-only-test-key');
    expect(generateContentMock).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({
          responseMimeType: 'application/json',
          responseJsonSchema: expect.objectContaining({
            additionalProperties: false,
          }),
          temperature: 0,
          abortSignal: expect.any(AbortSignal),
        }),
      })
    );
  });

  it('returns unavailable without initializing the SDK when the API key is missing', async () => {
    const result = await new GeminiClaimUnderstandingProvider({
      enabled: false,
      disabledReason: 'missing_credentials',
    }).understandClaim({ claim: 'A sufficiently long claim.' }, context());

    expect(result.status).toBe('unavailable');
    expect(result.errorCode).toBe('GEMINI_MISSING_API_KEY');
    expect(googleGenAIMock).not.toHaveBeenCalled();
  });

  it('rejects empty and oversized claims before calling Gemini', async () => {
    const provider = new GeminiClaimUnderstandingProvider(enabledCredential);

    const emptyResult = await provider.understandClaim(
      { claim: '   ' },
      context()
    );
    const oversizedResult = await provider.understandClaim(
      { claim: 'x'.repeat(4001) },
      context()
    );

    expect(emptyResult.errorCode).toBe('GEMINI_INVALID_CLAIM');
    expect(oversizedResult.errorCode).toBe('GEMINI_INVALID_CLAIM');
    expect(googleGenAIMock).not.toHaveBeenCalled();
  });

  it('maps API timeouts to a distinct error outcome', async () => {
    generateContentMock.mockImplementation(
      (params: { config?: { abortSignal?: AbortSignal } }) =>
        new Promise((_resolve, reject) => {
          params.config?.abortSignal?.addEventListener(
            'abort',
            () => reject(new Error('aborted')),
            { once: true }
          );
        })
    );

    const result = await new GeminiClaimUnderstandingProvider(
      enabledCredential
    ).understandClaim(
      { claim: 'A sufficiently long claim.' },
      context(10)
    );

    expect(result.status).toBe('error');
    expect(result.errorCode).toBe('GEMINI_TIMEOUT');
  });

  it('maps HTTP 429 to rate_limited', async () => {
    generateContentMock.mockRejectedValue({ status: 429 });

    const result = await new GeminiClaimUnderstandingProvider(
      enabledCredential
    ).understandClaim({ claim: 'A sufficiently long claim.' }, context());

    expect(result.status).toBe('rate_limited');
    expect(result.errorCode).toBe('GEMINI_RATE_LIMITED');
  });

  it('maps other SDK failures to a generic error without leaking provider text', async () => {
    generateContentMock.mockRejectedValue(
      new Error('request included server-only-test-key')
    );

    const result = await new GeminiClaimUnderstandingProvider(
      enabledCredential
    ).understandClaim({ claim: 'A sufficiently long claim.' }, context());

    expect(result.status).toBe('error');
    expect(result.errorCode).toBe('GEMINI_API_ERROR');
    expect(JSON.stringify(result)).not.toContain('server-only-test-key');
    expect(JSON.stringify(result)).not.toContain('request included');
  });

  it.each([
    ['malformed JSON', '{'],
    ['empty subclaims', JSON.stringify({ subclaims: [], language: 'en' })],
    [
      'too many subclaims',
      JSON.stringify({
        subclaims: Array.from({ length: 21 }, (_, index) => `Claim ${index}`),
        language: 'en',
      }),
    ],
    [
      'unexpected fields',
      JSON.stringify({
        subclaims: ['A claim.'],
        language: 'en',
        verdict: 'Supported',
      }),
    ],
  ])('rejects %s and returns no model-generated result', async (_label, text) => {
    generateContentMock.mockResolvedValue(modelResponse(text));

    const result = await new GeminiClaimUnderstandingProvider(
      enabledCredential
    ).understandClaim({ claim: 'A sufficiently long claim.' }, context());

    expect(result.status).toBe('error');
    expect(result.errorCode).toBe('GEMINI_INVALID_MODEL_RESPONSE');
    expect(result.items).toEqual([]);
  });
});
