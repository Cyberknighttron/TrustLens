import { createHash } from 'node:crypto';
import type {
  ExternalFactCheckRecord,
  FactCheckProvider,
  ProviderExecutionContext,
  ProviderOutcome,
} from '../../src/types/providers';
import { isExternalFactCheckRecord } from '../../src/types/providers';
import type { ServerProviderCredential } from './config';

const SEARCH_ENDPOINT =
  'https://factchecktools.googleapis.com/v1alpha1/claims:search';
const MAX_CLAIM_LENGTH = 2_000;
const MAX_RESPONSE_BYTES = 1_000_000;
const MAX_CLAIMS = 5;
const MAX_REVIEWS = 20;
const MAX_TIMEOUT_MS = 10_000;
const MAX_RETRY_AFTER_MS = 604_800_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isBoundedString(value: unknown, maxLength: number): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= maxLength
  );
}

function isHttpUrl(value: unknown): value is string {
  if (!isBoundedString(value, 2048)) return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.username === '' &&
      url.password === ''
    );
  } catch {
    return false;
  }
}

function isValidLanguageCode(value: string): boolean {
  return /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(value) && value.length <= 35;
}

function parseRetryAfter(
  value: string | null,
  now = Date.now()
): number | undefined {
  if (!value) return undefined;
  const normalized = value.trim();
  let delayMs: number;
  if (/^\d+(?:\.\d+)?$/.test(normalized)) {
    delayMs = Number(normalized) * 1000;
  } else {
    const retryAt = Date.parse(normalized);
    if (!Number.isFinite(retryAt)) return undefined;
    delayMs = Math.max(0, retryAt - now);
  }

  return Number.isFinite(delayMs) &&
    delayMs >= 0 &&
    delayMs <= MAX_RETRY_AFTER_MS
    ? Math.round(delayMs)
    : undefined;
}

function createOutcome(
  status: ProviderOutcome<ExternalFactCheckRecord>['status'],
  items: ExternalFactCheckRecord[],
  errorCode?: string,
  retryAfterMs?: number
): ProviderOutcome<ExternalFactCheckRecord> {
  return {
    providerId: 'google_fact_check',
    status,
    items,
    completedAt: new Date().toISOString(),
    ...(errorCode ? { errorCode } : {}),
    ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
  };
}

async function readBoundedBody(
  response: Response,
  signal: AbortSignal
): Promise<string> {
  const contentLength = response.headers.get('Content-Length');
  if (
    contentLength &&
    /^\d+$/.test(contentLength) &&
    Number(contentLength) > MAX_RESPONSE_BYTES
  ) {
    throw new Error('RESPONSE_TOO_LARGE');
  }
  if (!response.body) throw new Error('MISSING_RESPONSE_BODY');

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      if (signal.aborted) throw new Error('REQUEST_ABORTED');
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error('RESPONSE_TOO_LARGE');
      }
      chunks.push(value);
    }

    const body = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder().decode(body);
  } finally {
    reader.releaseLock();
  }
}

function createRecordId(reviewUrl: string, claim: string): string {
  const digest = createHash('sha256')
    .update(`${reviewUrl}\n${claim}`)
    .digest('hex');
  return `google-fact-check-${digest}`;
}

function parseClaims(
  payload: unknown,
  retrievedAt: string
): ExternalFactCheckRecord[] | null {
  if (!isRecord(payload)) return null;

  const claims = payload.claims === undefined ? [] : payload.claims;
  if (
    !Array.isArray(claims) ||
    claims.length > MAX_CLAIMS ||
    (payload.nextPageToken !== undefined &&
      (typeof payload.nextPageToken !== 'string' ||
        payload.nextPageToken.length > 2048))
  ) {
    return null;
  }

  const records: ExternalFactCheckRecord[] = [];
  for (const claim of claims) {
    if (
      !isRecord(claim) ||
      !isBoundedString(claim.text, 4000) ||
      (claim.claimant !== undefined &&
        !isBoundedString(claim.claimant, 1000)) ||
      (claim.claimDate !== undefined &&
        (typeof claim.claimDate !== 'string' ||
          !Number.isFinite(Date.parse(claim.claimDate)))) ||
      !Array.isArray(claim.claimReview)
    ) {
      return null;
    }

    for (const review of claim.claimReview) {
      if (
        !isRecord(review) ||
        !isRecord(review.publisher) ||
        !isBoundedString(review.publisher.name, 1000) ||
        (review.publisher.site !== undefined &&
          !isBoundedString(review.publisher.site, 253)) ||
        !isHttpUrl(review.url) ||
        !isBoundedString(review.textualRating, 1000) ||
        (review.title !== undefined && !isBoundedString(review.title, 1000)) ||
        (review.reviewDate !== undefined &&
          (typeof review.reviewDate !== 'string' ||
            !Number.isFinite(Date.parse(review.reviewDate)))) ||
        (review.languageCode !== undefined &&
          (typeof review.languageCode !== 'string' ||
            !isValidLanguageCode(review.languageCode)))
      ) {
        return null;
      }

      const record: ExternalFactCheckRecord = {
        id: createRecordId(review.url, claim.text),
        providerId: 'google_fact_check',
        claimReviewed: claim.text,
        ...(typeof claim.claimant === 'string'
          ? { claimant: claim.claimant }
          : {}),
        ...(typeof claim.claimDate === 'string'
          ? { claimDate: claim.claimDate }
          : {}),
        textualRating: review.textualRating,
        publisher: {
          name: review.publisher.name,
          ...(typeof review.publisher.site === 'string'
            ? { site: review.publisher.site }
            : {}),
        },
        ...(typeof review.title === 'string'
          ? { reviewTitle: review.title }
          : {}),
        ...(typeof review.languageCode === 'string'
          ? { languageCode: review.languageCode }
          : {}),
        reviewUrl: review.url,
        ...(typeof review.reviewDate === 'string'
          ? { reviewDate: review.reviewDate }
          : {}),
        retrievedAt,
      };

      if (!isExternalFactCheckRecord(record)) return null;
      records.push(record);
      if (records.length > MAX_REVIEWS) return null;
    }
  }
  return records;
}

export class GoogleFactCheckProvider implements FactCheckProvider {
  readonly id = 'google_fact_check' as const;

  constructor(private readonly credential: ServerProviderCredential) {}

  async search(
    input: { claim: string; language?: string },
    context: ProviderExecutionContext
  ): Promise<ProviderOutcome<ExternalFactCheckRecord>> {
    const apiKey = this.credential.enabled
      ? this.credential.apiKey?.trim()
      : undefined;
    if (!apiKey) {
      return createOutcome('unavailable', [], 'GOOGLE_FACT_CHECK_MISSING_API_KEY');
    }
    if (
      typeof input.claim !== 'string' ||
      !input.claim.trim() ||
      input.claim.length > MAX_CLAIM_LENGTH ||
      (input.language !== undefined &&
        (!isValidLanguageCode(input.language) || input.language.length > 35))
    ) {
      return createOutcome('error', [], 'GOOGLE_FACT_CHECK_INVALID_REQUEST');
    }
    if (context.signal.aborted) {
      return createOutcome('unavailable', [], 'GOOGLE_FACT_CHECK_REQUEST_ABORTED');
    }

    const remainingMs = context.deadlineAt - Date.now();
    if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
      return createOutcome('unavailable', [], 'GOOGLE_FACT_CHECK_TIMEOUT');
    }

    const controller = new AbortController();
    let timedOut = false;
    let cancelled = false;
    const abortFromParent = () => {
      cancelled = true;
      controller.abort();
    };
    context.signal.addEventListener('abort', abortFromParent, { once: true });
    if (context.signal.aborted) abortFromParent();

    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, Math.min(remainingMs, MAX_TIMEOUT_MS));

    try {
      const url = new URL(SEARCH_ENDPOINT);
      url.searchParams.set('query', input.claim.trim());
      url.searchParams.set('pageSize', String(MAX_CLAIMS));
      if (input.language) url.searchParams.set('languageCode', input.language);

      const response = await fetch(url, {
        method: 'GET',
        headers: { 'X-Goog-Api-Key': apiKey },
        signal: controller.signal,
      });

      if (timedOut || Date.now() >= context.deadlineAt) {
        return createOutcome('unavailable', [], 'GOOGLE_FACT_CHECK_TIMEOUT');
      }
      if (cancelled || context.signal.aborted) {
        return createOutcome('unavailable', [], 'GOOGLE_FACT_CHECK_REQUEST_ABORTED');
      }
      if (response.status === 401) {
        return createOutcome('error', [], 'GOOGLE_FACT_CHECK_UNAUTHORIZED');
      }
      if (response.status === 403) {
        return createOutcome('error', [], 'GOOGLE_FACT_CHECK_FORBIDDEN');
      }
      if (response.status === 429) {
        return createOutcome(
          'rate_limited',
          [],
          'GOOGLE_FACT_CHECK_RATE_LIMITED',
          parseRetryAfter(response.headers.get('Retry-After'))
        );
      }
      if (response.status >= 500) {
        return createOutcome('unavailable', [], 'GOOGLE_FACT_CHECK_SERVER_ERROR');
      }
      if (!response.ok) {
        return createOutcome('error', [], 'GOOGLE_FACT_CHECK_HTTP_ERROR');
      }

      let payload: unknown;
      try {
        payload = JSON.parse(await readBoundedBody(response, controller.signal));
      } catch {
        if (timedOut || Date.now() >= context.deadlineAt) {
          return createOutcome('unavailable', [], 'GOOGLE_FACT_CHECK_TIMEOUT');
        }
        if (cancelled || context.signal.aborted) {
          return createOutcome(
            'unavailable',
            [],
            'GOOGLE_FACT_CHECK_REQUEST_ABORTED'
          );
        }
        return createOutcome('error', [], 'GOOGLE_FACT_CHECK_INVALID_RESPONSE');
      }

      if (timedOut || Date.now() >= context.deadlineAt) {
        return createOutcome('unavailable', [], 'GOOGLE_FACT_CHECK_TIMEOUT');
      }
      if (cancelled || context.signal.aborted) {
        return createOutcome(
          'unavailable',
          [],
          'GOOGLE_FACT_CHECK_REQUEST_ABORTED'
        );
      }

      const records = parseClaims(payload, new Date().toISOString());
      if (!records) {
        return createOutcome('error', [], 'GOOGLE_FACT_CHECK_INVALID_RESPONSE');
      }
      return records.length > 0
        ? createOutcome('success', records)
        : createOutcome('no_results', []);
    } catch {
      if (timedOut || Date.now() >= context.deadlineAt) {
        return createOutcome('unavailable', [], 'GOOGLE_FACT_CHECK_TIMEOUT');
      }
      if (cancelled || context.signal.aborted) {
        return createOutcome(
          'unavailable',
          [],
          'GOOGLE_FACT_CHECK_REQUEST_ABORTED'
        );
      }
      return createOutcome('unavailable', [], 'GOOGLE_FACT_CHECK_NETWORK_ERROR');
    } finally {
      clearTimeout(timeout);
      context.signal.removeEventListener('abort', abortFromParent);
    }
  }
}
