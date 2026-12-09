import { GoogleGenAI } from '@google/genai';
import type {
  AiLanguageModelProvider,
  ClaimUnderstanding,
  ProviderExecutionContext,
  ProviderOutcome,
} from '../../src/types/providers';
import { isClaimUnderstanding } from '../../src/types/providers';
import type { ServerProviderCredential } from './config';

const MODEL = 'gemini-2.5-flash';
const MAX_CLAIM_LENGTH = 4000;

const CLAIM_UNDERSTANDING_SCHEMA = {
  type: 'object',
  properties: {
    subclaims: {
      type: 'array',
      items: { type: 'string' },
      minItems: 1,
      maxItems: 20,
    },
    language: { type: 'string' },
  },
  required: ['subclaims', 'language'],
  additionalProperties: false,
};

function outcome(
  status: ProviderOutcome<ClaimUnderstanding>['status'],
  items: ClaimUnderstanding[],
  errorCode?: string
): ProviderOutcome<ClaimUnderstanding> {
  return {
    providerId: 'gemini',
    status,
    items,
    completedAt: new Date().toISOString(),
    ...(errorCode ? { errorCode } : {}),
  };
}

function getHttpStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object' || !('status' in error)) {
    return undefined;
  }
  const status = error.status;
  return typeof status === 'number' ? status : undefined;
}

export class GeminiClaimUnderstandingProvider
  implements AiLanguageModelProvider
{
  readonly id = 'gemini' as const;

  constructor(private readonly credential: ServerProviderCredential) {}

  async understandClaim(
    input: { claim: string },
    context: ProviderExecutionContext
  ): Promise<ProviderOutcome<ClaimUnderstanding>> {
    const apiKey = this.credential.enabled
      ? this.credential.apiKey
      : undefined;

    if (!apiKey) {
      return outcome('unavailable', [], 'GEMINI_MISSING_API_KEY');
    }

    if (
      typeof input.claim !== 'string' ||
      input.claim.trim().length === 0 ||
      input.claim.length > MAX_CLAIM_LENGTH
    ) {
      return outcome('error', [], 'GEMINI_INVALID_CLAIM');
    }

    const controller = new AbortController();
    const timeoutMs = Math.max(0, context.deadlineAt - Date.now());
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const abortFromParent = () => controller.abort();
    context.signal.addEventListener('abort', abortFromParent, { once: true });

    if (context.signal.aborted) {
      abortFromParent();
    }

    try {
      const ai = new GoogleGenAI({ apiKey });
      const response = await ai.models.generateContent({
        model: MODEL,
        contents: input.claim,
        config: {
          abortSignal: controller.signal,
          responseMimeType: 'application/json',
          responseJsonSchema: CLAIM_UNDERSTANDING_SCHEMA,
          temperature: 0,
          maxOutputTokens: 1024,
          systemInstruction:
            'Decompose the user claim into concise, independently assessable subclaims. Return only the requested JSON structure. Do not judge truth, provide evidence, sources, URLs, citations, or confidence scores.',
        },
      });

      if (timedOut) {
        return outcome('error', [], 'GEMINI_TIMEOUT');
      }

      let parsed: unknown;
      try {
        const text = response.text;
        if (typeof text !== 'string' || text.length === 0) {
          return outcome('error', [], 'GEMINI_INVALID_MODEL_RESPONSE');
        }
        parsed = JSON.parse(text);
      } catch {
        return outcome('error', [], 'GEMINI_INVALID_MODEL_RESPONSE');
      }

      if (!isClaimUnderstanding(parsed)) {
        return outcome('error', [], 'GEMINI_INVALID_MODEL_RESPONSE');
      }

      return outcome('success', [parsed]);
    } catch (error) {
      if (timedOut || (error instanceof Error && error.name === 'RequestTimeoutError')) {
        return outcome('error', [], 'GEMINI_TIMEOUT');
      }

      if (getHttpStatus(error) === 429) {
        return outcome('rate_limited', [], 'GEMINI_RATE_LIMITED');
      }

      return outcome('error', [], 'GEMINI_API_ERROR');
    } finally {
      clearTimeout(timeout);
      context.signal.removeEventListener('abort', abortFromParent);
    }
  }
}
