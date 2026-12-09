import { createHash } from 'node:crypto';
import type {
  ProviderExecutionContext,
  ProviderOutcome,
  SearchEvidence,
  WebSearchProvider,
} from '../../src/types/providers';
import { isSearchEvidence } from '../../src/types/providers';
import type { ServerProviderCredential } from './config';

const SEARCH_ENDPOINT = 'https://api.tavily.com/search';
const MAX_QUERY_LENGTH = 2000;
const MAX_RESULTS = 5;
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

function isValidPublicationDate(value: string): boolean {
  if (value.length > 100 || value.trim() !== value) return false;

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (dateOnly) {
    const [, year, month, day] = dateOnly;
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    return (
      date.getUTCFullYear() === Number(year) &&
      date.getUTCMonth() === Number(month) - 1 &&
      date.getUTCDate() === Number(day)
    );
  }

  return Number.isFinite(Date.parse(value));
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

function createEvidenceId(url: string): string {
  const digest = createHash('sha256').update(url).digest('hex');
  return `tavily-${digest}`;
}

function parseSearchEvidence(
  value: unknown,
  retrievedAt: string
): SearchEvidence | null {
  if (!isRecord(value)) return null;

  const { id: providerRecordId, title, url, content, score, published_date } =
    value;
  if (
    !isBoundedString(title, 1000) ||
    !isBoundedString(url, 2048) ||
    !isBoundedString(content, 8000) ||
    typeof score !== 'number' ||
    !Number.isFinite(score) ||
    score < 0 ||
    score > 1 ||
    (providerRecordId !== undefined &&
      !isBoundedString(providerRecordId, 512)) ||
    (published_date !== undefined &&
      published_date !== null &&
      (typeof published_date !== 'string' ||
        !isValidPublicationDate(published_date)))
  ) {
    return null;
  }

  const evidence: SearchEvidence = {
    id: createEvidenceId(url),
    providerId: 'tavily',
    ...(providerRecordId !== undefined
      ? { providerRecordId }
      : {}),
    title,
    url,
    excerpt: content,
    retrievedAt,
    relevanceScore: score,
    ...(typeof published_date === 'string'
      ? { publishedAt: published_date }
      : {}),
  };

  return isSearchEvidence(evidence) ? evidence : null;
}

function outcome(
  status: ProviderOutcome<SearchEvidence>['status'],
  items: SearchEvidence[],
  errorCode?: string,
  retryAfterMs?: number
): ProviderOutcome<SearchEvidence> {
  return {
    providerId: 'tavily',
    status,
    items,
    completedAt: new Date().toISOString(),
    ...(errorCode ? { errorCode } : {}),
    ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
  };
}

export class TavilySearchProvider implements WebSearchProvider {
  readonly id = 'tavily' as const;

  constructor(private readonly credential: ServerProviderCredential) {}

  async search(
    input: { query: string; maxResults: number },
    context: ProviderExecutionContext
  ): Promise<ProviderOutcome<SearchEvidence>> {
    const apiKey = this.credential.enabled
      ? this.credential.apiKey?.trim()
      : undefined;

    if (!apiKey) {
      return outcome('unavailable', [], 'TAVILY_MISSING_API_KEY');
    }

    if (
      typeof input.query !== 'string' ||
      input.query.trim().length === 0 ||
      input.query.length > MAX_QUERY_LENGTH
    ) {
      return outcome('error', [], 'TAVILY_INVALID_QUERY');
    }

    const timeoutMs = context.deadlineAt - Date.now();
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      return outcome('unavailable', [], 'TAVILY_TIMEOUT');
    }
    if (context.signal.aborted) {
      return outcome('unavailable', [], 'TAVILY_REQUEST_ABORTED');
    }

    const controller = new AbortController();
    let timedOut = false;
    let cancelled = false;
    const abortFromParent = () => {
      cancelled = true;
      controller.abort();
    };
    context.signal.addEventListener('abort', abortFromParent, { once: true });

    if (context.signal.aborted) {
      abortFromParent();
    }

    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      const response = await fetch(SEARCH_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          query: input.query.trim(),
          search_depth: 'basic',
          max_results: MAX_RESULTS,
          include_answer: false,
          include_raw_content: false,
          include_published_date: true,
        }),
        signal: controller.signal,
      });

      if (timedOut || Date.now() >= context.deadlineAt) {
        return outcome('unavailable', [], 'TAVILY_TIMEOUT');
      }
      if (cancelled || context.signal.aborted) {
        return outcome('unavailable', [], 'TAVILY_REQUEST_ABORTED');
      }

      if (response.status === 401) {
        return outcome('error', [], 'TAVILY_UNAUTHORIZED');
      }
      if (response.status === 429) {
        return outcome(
          'rate_limited',
          [],
          'TAVILY_RATE_LIMITED',
          parseRetryAfter(response.headers.get('Retry-After'))
        );
      }
      if (response.status === 432) {
        return outcome('error', [], 'TAVILY_USAGE_LIMIT');
      }
      if (response.status === 433) {
        return outcome('error', [], 'TAVILY_PAY_AS_YOU_GO_LIMIT');
      }
      if (response.status === 434) {
        return outcome('unavailable', [], 'TAVILY_LIVE_FETCH_UNAVAILABLE');
      }
      if (response.status >= 500) {
        return outcome('unavailable', [], 'TAVILY_SERVER_ERROR');
      }
      if (!response.ok) {
        return outcome('error', [], 'TAVILY_HTTP_ERROR');
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        if (timedOut || Date.now() >= context.deadlineAt) {
          return outcome('unavailable', [], 'TAVILY_TIMEOUT');
        }
        if (cancelled || context.signal.aborted) {
          return outcome('unavailable', [], 'TAVILY_REQUEST_ABORTED');
        }
        return outcome('error', [], 'TAVILY_INVALID_RESPONSE');
      }

      if (timedOut || Date.now() >= context.deadlineAt) {
        return outcome('unavailable', [], 'TAVILY_TIMEOUT');
      }
      if (cancelled || context.signal.aborted) {
        return outcome('unavailable', [], 'TAVILY_REQUEST_ABORTED');
      }

      if (!isRecord(payload) || !Array.isArray(payload.results)) {
        return outcome('error', [], 'TAVILY_INVALID_RESPONSE');
      }
      if (payload.results.length > MAX_RESULTS) {
        return outcome('error', [], 'TAVILY_INVALID_RESPONSE');
      }
      if (payload.results.length === 0) {
        return outcome('no_results', []);
      }

      const retrievedAt = new Date().toISOString();
      const items: SearchEvidence[] = [];
      for (const result of payload.results) {
        const item = parseSearchEvidence(result, retrievedAt);
        if (!item) {
          return outcome('error', [], 'TAVILY_INVALID_RESPONSE');
        }
        items.push(item);
      }

      return outcome('success', items);
    } catch {
      if (timedOut || Date.now() >= context.deadlineAt) {
        return outcome('unavailable', [], 'TAVILY_TIMEOUT');
      }
      if (cancelled || context.signal.aborted) {
        return outcome('unavailable', [], 'TAVILY_REQUEST_ABORTED');
      }
      return outcome('unavailable', [], 'TAVILY_NETWORK_ERROR');
    } finally {
      clearTimeout(timeout);
      context.signal.removeEventListener('abort', abortFromParent);
    }
  }
}
