import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TavilySearchProvider } from '../server/providers/tavilySearch';
import type { ProviderExecutionContext } from '../src/types/providers';

const fetchMock = vi.fn();
const apiKey = 'tavily-server-only-test-key';
const enabledCredential = { enabled: true, apiKey };

function context(
  deadlineMs = 1000,
  signal: AbortSignal = new AbortController().signal
): ProviderExecutionContext {
  return {
    requestId: 'tavily-test-request',
    signal,
    deadlineAt: Date.now() + deadlineMs,
  };
}

function httpResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {}
): Response {
  const responseBody =
    typeof body === 'string' ? body : JSON.stringify(body);
  return new Response(responseBody, {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
  });
}

function result(overrides: Record<string, unknown> = {}) {
  return {
    id: 'tavily-result-1',
    title: 'Example article',
    url: 'https://example.org/article',
    content: 'A source-attributed search snippet.',
    score: 0.87,
    published_date: '2026-12-01',
    ...overrides,
  };
}

function search(
  provider = new TavilySearchProvider(enabledCredential),
  requestContext = context(),
  input = { query: '  Example claim  ', maxResults: 99 }
) {
  return provider.search(input, requestContext);
}

describe('Tavily search provider', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses the required endpoint, authentication, and bounded request body', async () => {
    fetchMock.mockResolvedValue(
      httpResponse({ results: [result()], answer: 'Not evidence.' })
    );

    const outcome = await search();
    const [url, options] = fetchMock.mock.calls[0];

    expect(url).toBe('https://api.tavily.com/search');
    expect(options.method).toBe('POST');
    expect(options.headers).toEqual({
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(options.body)).toEqual({
      query: 'Example claim',
      search_depth: 'basic',
      max_results: 5,
      include_answer: false,
      include_raw_content: false,
      include_published_date: true,
    });
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(outcome.items).toHaveLength(1);
    expect(outcome.items[0].excerpt).toBe('A source-attributed search snippet.');
    expect(JSON.stringify(outcome)).not.toContain('Not evidence.');
  });

  it('returns unavailable without making a request when the key is missing', async () => {
    const outcome = await search(
      new TavilySearchProvider({
        enabled: false,
        disabledReason: 'missing_credentials',
      })
    );

    expect(outcome.status).toBe('unavailable');
    expect(outcome.errorCode).toBe('TAVILY_MISSING_API_KEY');
    expect(JSON.stringify(outcome)).not.toContain(apiKey);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps all valid results and preserves provider metadata', async () => {
    fetchMock.mockResolvedValue(
      httpResponse({
        results: [
          result(),
          result({
            id: 'tavily-result-2',
            title: 'Another article',
            url: 'https://example.net/story',
            content: 'Another source snippet.',
            score: 0.42,
            published_date: '2025-11-30T12:00:00Z',
          }),
        ],
        answer: 'This must not become evidence.',
      })
    );

    const outcome = await search();

    expect(outcome.status).toBe('success');
    expect(outcome.items).toHaveLength(2);
    expect(outcome.items[0]).toMatchObject({
      providerId: 'tavily',
      providerRecordId: 'tavily-result-1',
      title: 'Example article',
      url: 'https://example.org/article',
      excerpt: 'A source-attributed search snippet.',
      publishedAt: '2026-12-01',
      relevanceScore: 0.87,
    });
    expect(outcome.items[1]).toMatchObject({
      providerRecordId: 'tavily-result-2',
      publishedAt: '2025-11-30T12:00:00Z',
      relevanceScore: 0.42,
    });
    expect(outcome.items[0].id).toMatch(/^tavily-[a-f0-9]{64}$/);
    expect(outcome.items[0].retrievedAt).toBeTruthy();
    expect(JSON.stringify(outcome)).not.toContain('This must not become evidence.');
  });

  it('returns no_results for a valid empty results array', async () => {
    fetchMock.mockResolvedValue(httpResponse({ results: [], answer: 'Ignored.' }));

    const outcome = await search();

    expect(outcome.status).toBe('no_results');
    expect(outcome.items).toEqual([]);
  });

  it('accepts a result with no provider ID or publication date without inventing either', async () => {
    fetchMock.mockResolvedValue(
      httpResponse({
        results: [
          result({
            id: undefined,
            published_date: undefined,
          }),
        ],
      })
    );

    const outcome = await search();

    expect(outcome.status).toBe('success');
    expect(outcome.items[0].providerRecordId).toBeUndefined();
    expect(outcome.items[0].publishedAt).toBeUndefined();
  });

  it.each([
    ['invalid publication date', { published_date: '2026-02-31' }],
    ['unsafe URL scheme', { url: 'javascript:alert(1)' }],
    ['URL with embedded credentials', { url: 'https://user:pass@example.org' }],
    ['invalid score below range', { score: -0.01 }],
    ['invalid score above range', { score: 1.01 }],
    ['non-finite score', { score: Number.NaN }],
    ['non-numeric score', { score: '0.5' }],
    ['oversized title', { title: 't'.repeat(1001) }],
    ['oversized content', { content: 'c'.repeat(8001) }],
    ['malformed provider ID', { id: '' }],
    ['malformed publication metadata', { published_date: 42 }],
  ])('rejects a result with %s', async (_label, overrides) => {
    fetchMock.mockResolvedValue(httpResponse({ results: [result(overrides)] }));

    const outcome = await search();

    expect(outcome.status).toBe('error');
    expect(outcome.errorCode).toBe('TAVILY_INVALID_RESPONSE');
    expect(outcome.items).toEqual([]);
  });

  it('rejects responses with malformed JSON, structure, or too many results', async () => {
    const cases = [
      httpResponse('{'),
      httpResponse({ results: {} }),
      httpResponse({
        results: Array.from({ length: 6 }, (_, index) =>
          result({ id: `result-${index}` })
        ),
      }),
    ];

    for (const response of cases) {
      fetchMock.mockResolvedValueOnce(response);
      const outcome = await search();
      expect(outcome.status).toBe('error');
      expect(outcome.errorCode).toBe('TAVILY_INVALID_RESPONSE');
      expect(outcome.items).toEqual([]);
    }
  });

  it.each([
    [401, 'error', 'TAVILY_UNAUTHORIZED'],
    [429, 'rate_limited', 'TAVILY_RATE_LIMITED'],
    [432, 'error', 'TAVILY_USAGE_LIMIT'],
    [433, 'error', 'TAVILY_PAY_AS_YOU_GO_LIMIT'],
    [434, 'unavailable', 'TAVILY_LIVE_FETCH_UNAVAILABLE'],
    [503, 'unavailable', 'TAVILY_SERVER_ERROR'],
  ] as const)(
    'maps HTTP %s to a sanitized %s outcome',
    async (status, expectedStatus, errorCode) => {
      fetchMock.mockResolvedValue(
        httpResponse(
          { message: `raw response containing ${apiKey}` },
          status,
          status === 429 ? { 'Retry-After': '2' } : {}
        )
      );

      const outcome = await search();

      expect(outcome.status).toBe(expectedStatus);
      expect(outcome.errorCode).toBe(errorCode);
      expect(outcome.items).toEqual([]);
      expect(JSON.stringify(outcome)).not.toContain(apiKey);
      expect(JSON.stringify(outcome)).not.toContain('raw response');
      if (status === 429) {
        expect(outcome.retryAfterMs).toBe(2000);
      }
    }
  );

  it('accepts a valid HTTP-date Retry-After and ignores malformed or excessive values', async () => {
    const retryAt = new Date(Date.now() + 3000).toUTCString();
    fetchMock.mockResolvedValueOnce(
      httpResponse({}, 429, { 'Retry-After': retryAt })
    );
    const validOutcome = await search();
    expect(validOutcome.retryAfterMs).toBeGreaterThan(0);
    expect(validOutcome.retryAfterMs).toBeLessThanOrEqual(3000);

    fetchMock.mockResolvedValueOnce(
      httpResponse({}, 429, { 'Retry-After': 'not-a-delay' })
    );
    const malformedOutcome = await search();
    expect(malformedOutcome.retryAfterMs).toBeUndefined();

    fetchMock.mockResolvedValueOnce(
      httpResponse({}, 429, { 'Retry-After': '604801' })
    );
    const excessiveOutcome = await search();
    expect(excessiveOutcome.retryAfterMs).toBeUndefined();
  });

  it('returns unavailable for network failures without leaking the error or key', async () => {
    fetchMock.mockRejectedValue(
      new Error(`request failed with ${apiKey} and private provider details`)
    );

    const outcome = await search();

    expect(outcome.status).toBe('unavailable');
    expect(outcome.errorCode).toBe('TAVILY_NETWORK_ERROR');
    expect(JSON.stringify(outcome)).not.toContain(apiKey);
    expect(JSON.stringify(outcome)).not.toContain('private provider details');
  });

  it('aborts the fetch at the supplied deadline and returns unavailable', async () => {
    fetchMock.mockImplementation(
      (_url: string, options: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener(
            'abort',
            () => reject(new DOMException('aborted', 'AbortError')),
            { once: true }
          );
        })
    );

    const outcome = await search(
      undefined,
      context(20)
    );

    expect(outcome.status).toBe('unavailable');
    expect(outcome.errorCode).toBe('TAVILY_TIMEOUT');
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it('cancels the fetch when the parent signal is aborted', async () => {
    const controller = new AbortController();
    fetchMock.mockImplementation(
      (_url: string, options: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener(
            'abort',
            () => reject(new DOMException('aborted', 'AbortError')),
            { once: true }
          );
        })
    );

    const pending = search(undefined, context(1000, controller.signal));
    controller.abort();
    const outcome = await pending;

    expect(outcome.status).toBe('unavailable');
    expect(outcome.errorCode).toBe('TAVILY_REQUEST_ABORTED');
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it('rejects empty and oversized queries before making a request', async () => {
    const empty = await search(
      undefined,
      context(),
      { query: '  ', maxResults: 5 }
    );
    const oversized = await search(
      undefined,
      context(),
      { query: 'q'.repeat(2001), maxResults: 5 }
    );

    expect(empty.errorCode).toBe('TAVILY_INVALID_QUERY');
    expect(oversized.errorCode).toBe('TAVILY_INVALID_QUERY');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
