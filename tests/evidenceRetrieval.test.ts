import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { createServer, type Server } from 'node:http';
import express from 'express';
import type { Request, Response as ExpressResponse } from 'express';
import { loadServerProviderConfiguration } from '../server/providers/config';
import {
  InMemoryClaimRequestLimiter,
} from '../server/providers/claimUnderstandingRoute';
import {
  buildSearchQuery,
  createEvidenceRequestLifecycle,
  EvidenceRetrievalProviderError,
  MAX_EVIDENCE_REQUEST_TIMEOUT_MS,
  createProviderExecutionContext,
  registerEvidenceRetrievalRoute,
  retrieveEvidence,
} from '../server/providers/evidenceRetrieval';
import type {
  LegacyEvidenceProvider,
  RetrievedEvidenceItem,
} from '../server/providers/evidenceRetrieval';
import { TavilySearchProvider } from '../server/providers/tavilySearch';
import type {
  ProviderOutcome,
  ProviderOutcomeStatus,
  SearchEvidence,
  WebSearchProvider,
} from '../src/types/providers';

const originalClaim = 'The original claim states ocean water contains salt';
const fetchMock = vi.fn();

interface RunningEvidenceServer {
  server: Server;
  limiter: InMemoryClaimRequestLimiter;
  url: string;
}

const runningEvidenceServers: RunningEvidenceServer[] = [];

function context(
  signal: AbortSignal = new AbortController().signal,
  deadlineMs = 5000
) {
  return createProviderExecutionContext(signal, Date.now() + deadlineMs);
}

function evidence(
  providerId: SearchEvidence['providerId'],
  id: string,
  url = `https://example.org/${id}`
): SearchEvidence {
  return {
    id,
    providerId,
    ...(providerId === 'tavily'
      ? {
          providerRecordId: `${id}-record`,
          publishedAt: '2026-12-01',
          relevanceScore: 0.87,
        }
      : {}),
    title: `Result ${id}`,
    url,
    excerpt: `Evidence snippet for ${id}.`,
    retrievedAt: '2026-12-08T10:00:00.000Z',
  };
}

function legacyItem(
  id: string,
  provider: string,
  url = `https://example.org/${id}`
): RetrievedEvidenceItem {
  return {
    id,
    title: `Result ${id}`,
    url,
    summary: `Evidence snippet for ${id}.`,
    provider,
    retrievedAt: '2026-12-08T10:00:00.000Z',
  };
}

function outcome<T>(
  providerId: ProviderOutcome<T>['providerId'],
  status: ProviderOutcomeStatus,
  items: T[] = [],
  extra: Partial<ProviderOutcome<T>> = {}
): ProviderOutcome<T> {
  return {
    providerId,
    status,
    items,
    completedAt: '2026-12-08T10:00:00.000Z',
    ...extra,
  };
}

function tavily(
  search: WebSearchProvider['search']
): WebSearchProvider {
  return { id: 'tavily', search: vi.fn(search) };
}

function legacy(
  id: 'wikipedia' | 'duckduckgo',
  search: LegacyEvidenceProvider['search']
): LegacyEvidenceProvider {
  return { id, search: vi.fn(search) };
}

function retrieve(
  tavilyProvider: WebSearchProvider,
  legacyProviders: LegacyEvidenceProvider[],
  requestContext = context(),
  subclaims: string[] = []
) {
  return retrieveEvidence(
    { originalClaim, subclaims },
    { tavily: tavilyProvider, legacy: legacyProviders },
    requestContext
  );
}

async function startEvidenceServer(
  providers: {
    tavily: WebSearchProvider;
    legacy: LegacyEvidenceProvider[];
  },
  options: {
    requestsPerWindow?: number;
    windowMs?: number;
    maxConcurrent?: number;
    requestTimeoutMs?: number;
    simulateAlreadyAbortedFirstRequest?: boolean;
  } = {}
): Promise<RunningEvidenceServer> {
  const app = express();
  app.use(express.json({ limit: '64kb' }));
  if (options.simulateAlreadyAbortedFirstRequest) {
    let firstRequest = true;
    app.use((request, response, next) => {
      if (firstRequest) {
        firstRequest = false;
        Object.defineProperty(request, 'aborted', { value: true });
        response.end();
      }
      next();
    });
  }
  const limiter = new InMemoryClaimRequestLimiter(options);
  registerEvidenceRetrievalRoute(
    app,
    providers,
    limiter,
    options.requestTimeoutMs
  );
  const server = createServer(app);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Test server did not bind to a TCP port.');
  }

  const running = {
    server,
    limiter,
    url: `http://127.0.0.1:${address.port}/api/evidence/retrieve`,
  };
  runningEvidenceServers.push(running);
  return running;
}

function postEvidence(
  url: string,
  options: {
    signal?: AbortSignal;
    headers?: Record<string, string>;
    payload?: unknown;
  } = {}
): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
    body: JSON.stringify(
      options.payload ?? { query: originalClaim, subclaims: [] }
    ),
    signal: options.signal,
  });
}

describe('evidence retrieval aggregation', () => {
  afterEach(async () => {
    vi.unstubAllGlobals();
    await Promise.all(
      runningEvidenceServers.splice(0).map(
        ({ server, limiter }) =>
          new Promise<void>((resolve) => {
            limiter.dispose();
            server.close(() => resolve());
            server.closeAllConnections();
          })
      )
    );
  });

  it.each([
    ['Vaccines do not cause disease X.', 'not'],
    ['The product never collects personal data.', 'never'],
    ['No evidence supports the claim.', 'no'],
    ['Neither treatment reduces mortality.', 'neither'],
  ])('preserves negation in the search query for %s', (claim, negation) => {
    const query = buildSearchQuery(claim);

    expect(query.toLowerCase().split(/\s+/)).toContain(negation);
  });

  it('preserves meaning-changing qualifiers while filtering ordinary stopwords and bounding terms', () => {
    const query = buildSearchQuery(
      'The product does not always collect any personal data.'
    );
    const tokens = query.toLowerCase().split(/\s+/);

    expect(tokens).toContain('not');
    expect(tokens).toContain('always');
    expect(tokens).toContain('any');
    expect(tokens).not.toContain('the');
    expect(tokens).not.toContain('does');
    expect(tokens.length).toBeLessThanOrEqual(7);

    const qualifierTokens = buildSearchQuery(
      'All users receive only the most useful data.'
    ).toLowerCase().split(/\s+/);
    expect(qualifierTokens).toEqual([
      'all',
      'users',
      'receive',
      'only',
      'most',
      'useful',
      'data',
    ]);
  });

  it('uses the bounded original-claim query for Tavily and keeps it first for fallback searches', async () => {
    const tavilySearch = vi.fn(async () =>
      outcome('tavily', 'success', [evidence('tavily', 'tavily-1')])
    );
    const wikiSearch = vi.fn(async (_query: string) => []);
    const ddgSearch = vi.fn(async (_query: string) => []);
    const result = await retrieve(
      tavily(tavilySearch),
      [
        legacy('wikipedia', wikiSearch),
        legacy('duckduckgo', ddgSearch),
      ],
      context(),
      ['Ocean water contains salt']
    );

    expect(tavilySearch).toHaveBeenCalledWith(
      { query: 'original states ocean water contains salt', maxResults: 5 },
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(wikiSearch.mock.calls[0][0]).toBe(
      'original states ocean water contains salt'
    );
    expect(result.status).toBe('ok');
    expect(result.items[0]).toMatchObject({
      provider: 'Tavily Search',
      providerId: 'tavily',
      providerRecordId: 'tavily-1-record',
      publishedAt: '2026-12-01',
      relevanceScore: 0.87,
    });
  });

  it('keeps Wikipedia evidence when Tavily is unavailable', async () => {
    const result = await retrieve(
      tavily(async () => outcome('tavily', 'unavailable', [], {
        errorCode: 'TAVILY_MISSING_API_KEY',
      })),
      [
        legacy('wikipedia', async () => [
          legacyItem('wiki-1', 'Wikipedia Public Encyclopedia'),
        ]),
        legacy('duckduckgo', async () => []),
      ]
    );

    expect(result.status).toBe('ok');
    expect(result.items.map((item) => item.id)).toContain('wiki-1');
    expect(result.providerOutcomes[0]).toMatchObject({
      providerId: 'tavily',
      status: 'unavailable',
      errorCode: 'TAVILY_MISSING_API_KEY',
    });
  });

  it('keeps DuckDuckGo evidence when Tavily is rate limited', async () => {
    const result = await retrieve(
      tavily(async () =>
        outcome('tavily', 'rate_limited', [], {
          errorCode: 'TAVILY_RATE_LIMITED',
          retryAfterMs: 2500,
        })
      ),
      [
        legacy('wikipedia', async () => []),
        legacy('duckduckgo', async () => [
          legacyItem('ddg-1', 'DuckDuckGo Instant Answer'),
        ]),
      ]
    );

    expect(result.status).toBe('ok');
    expect(result.items.map((item) => item.id)).toContain('ddg-1');
    expect(result.providerOutcomes[0]).toMatchObject({
      providerId: 'tavily',
      status: 'rate_limited',
      errorCode: 'TAVILY_RATE_LIMITED',
      retryAfterMs: 2500,
    });
  });

  it('returns no_results only when all attempted providers return successful empty results', async () => {
    const result = await retrieve(
      tavily(async () => outcome('tavily', 'no_results')),
      [
        legacy('wikipedia', async () => []),
        legacy('duckduckgo', async () => []),
      ]
    );

    expect(result.status).toBe('no_results');
    expect(result.items).toEqual([]);
    expect(result.providerOutcomes.map((item) => item.status)).toEqual([
      'no_results',
      'no_results',
      'no_results',
    ]);
  });

  it('exposes failure when every provider fails', async () => {
    const result = await retrieve(
      tavily(async () => outcome('tavily', 'error', [], {
        errorCode: 'TAVILY_INVALID_RESPONSE',
      })),
      [
        legacy('wikipedia', async () => {
          throw new EvidenceRetrievalProviderError(
            'unavailable',
            'WIKIPEDIA_TIMEOUT'
          );
        }),
        legacy('duckduckgo', async () => {
          throw new EvidenceRetrievalProviderError(
            'unavailable',
            'DUCKDUCKGO_NETWORK_ERROR'
          );
        }),
      ]
    );

    expect(result.status).toBe('unavailable');
    expect(result.items).toEqual([]);
    expect(result.providerOutcomes.map((item) => item.status)).toEqual([
      'error',
      'unavailable',
      'unavailable',
    ]);
  });

  it('preserves successful results and independent failures in a mixed response', async () => {
    const result = await retrieve(
      tavily(async () => outcome('tavily', 'success', [
        evidence('tavily', 'tavily-success'),
      ])),
      [
        legacy('wikipedia', async () => {
          throw new EvidenceRetrievalProviderError(
            'rate_limited',
            'WIKIPEDIA_RATE_LIMITED',
            4000
          );
        }),
        legacy('duckduckgo', async () => []),
      ]
    );

    expect(result.status).toBe('ok');
    expect(result.items.map((item) => item.id)).toContain('tavily-success');
    expect(result.providerOutcomes).toContainEqual({
      providerId: 'wikipedia',
      status: 'rate_limited',
      errorCode: 'WIKIPEDIA_RATE_LIMITED',
      retryAfterMs: 4000,
    });
    expect(result.providerOutcomes).toContainEqual({
      providerId: 'duckduckgo',
      status: 'no_results',
    });
  });

  it('does not count a fulfilled empty array as provider success', async () => {
    const result = await retrieve(
      tavily(async () => outcome('tavily', 'unavailable', [], {
        errorCode: 'TAVILY_NETWORK_ERROR',
      })),
      [
        legacy('wikipedia', async () => []),
        legacy('duckduckgo', async () => {
          throw new EvidenceRetrievalProviderError(
            'unavailable',
            'DUCKDUCKGO_NETWORK_ERROR'
          );
        }),
      ]
    );

    expect(result.status).toBe('unavailable');
    expect(result.providerOutcomes).toContainEqual({
      providerId: 'wikipedia',
      status: 'no_results',
    });
    expect(result.providerOutcomes.every((item) => item.status !== 'success'))
      .toBe(true);
  });

  it('propagates cancellation and waits for provider operations to settle', async () => {
    const controller = new AbortController();
    const pendingOutcome = <T>(providerId: 'tavily' | 'wikipedia' | 'duckduckgo') =>
      new Promise<ProviderOutcome<T>>((resolve) => {
        controller.signal.addEventListener(
          'abort',
          () => resolve(outcome(providerId, 'unavailable', [], {
            errorCode: `${providerId.toUpperCase()}_REQUEST_ABORTED`,
          })),
          { once: true }
        );
      });
    const tavilySearch = vi.fn(() => pendingOutcome<SearchEvidence>('tavily'));
    const wikiSearch = vi.fn((_query: string) => pendingOutcome<RetrievedEvidenceItem>('wikipedia')
      .then(() => []));
    const ddgSearch = vi.fn((_query: string) => pendingOutcome<RetrievedEvidenceItem>('duckduckgo')
      .then(() => []));

    const pending = retrieve(
      tavily(tavilySearch),
      [
        legacy('wikipedia', wikiSearch),
        legacy('duckduckgo', ddgSearch),
      ],
      context(controller.signal)
    );
    expect(tavilySearch).toHaveBeenCalled();
    expect(wikiSearch).toHaveBeenCalled();
    expect(ddgSearch).toHaveBeenCalled();

    controller.abort();
    const result = await pending;

    expect(result.status).toBe('unavailable');
    expect(result.providerOutcomes.every((item) => item.status === 'unavailable'))
      .toBe(true);
  });

  it('marks deadline-expired providers unavailable without starting legacy searches', async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    const tavilyProvider = new TavilySearchProvider({
      enabled: true,
      apiKey: 'integration-test-secret',
    });
    const wikiSearch = vi.fn(async (_query: string) => []);
    const ddgSearch = vi.fn(async (_query: string) => []);
    const expiredContext = createProviderExecutionContext(
      new AbortController().signal,
      Date.now() - 1
    );

    const result = await retrieve(
      tavilyProvider,
      [
        legacy('wikipedia', wikiSearch),
        legacy('duckduckgo', ddgSearch),
      ],
      expiredContext
    );

    expect(result.status).toBe('unavailable');
    expect(result.providerOutcomes[0].errorCode).toBe('TAVILY_TIMEOUT');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(wikiSearch).not.toHaveBeenCalled();
    expect(ddgSearch).not.toHaveBeenCalled();
    expect(result.providerOutcomes.map((item) => item.errorCode)).toContain(
      'WIKIPEDIA_TIMEOUT'
    );
  });

  it.each(['request abort', 'response close'])(
    'aborts provider signals on %s and removes request listeners',
    (disconnectSource) => {
      const request = Object.assign(new EventEmitter(), { aborted: false });
      const response = Object.assign(new EventEmitter(), {
        writableEnded: false,
        destroyed: false,
      });
      const lifecycle = createEvidenceRequestLifecycle(
        request as unknown as Request,
        response as unknown as ExpressResponse,
        1000
      );

      if (disconnectSource === 'request abort') {
        request.emit('aborted');
      } else {
        response.emit('close');
      }

      expect(lifecycle.context.signal.aborted).toBe(true);
      expect(lifecycle.clientDisconnected).toBe(true);
      lifecycle.dispose();
      expect(request.listenerCount('aborted')).toBe(0);
      expect(response.listenerCount('close')).toBe(0);
    }
  );

  it('aborts provider signals when the request-wide deadline expires', async () => {
    const request = Object.assign(new EventEmitter(), { aborted: false });
    const response = Object.assign(new EventEmitter(), {
      writableEnded: false,
      destroyed: false,
    });
    const lifecycle = createEvidenceRequestLifecycle(
      request as unknown as Request,
      response as unknown as ExpressResponse,
      15
    );

    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(lifecycle.deadlineExpired).toBe(true);
    expect(lifecycle.context.signal.aborted).toBe(true);
    lifecycle.dispose();
    expect(request.listenerCount('aborted')).toBe(0);
    expect(response.listenerCount('close')).toBe(0);
  });

  it('clears the deadline timer when request processing finishes', async () => {
    const request = Object.assign(new EventEmitter(), { aborted: false });
    const response = Object.assign(new EventEmitter(), {
      writableEnded: false,
      destroyed: false,
    });
    const lifecycle = createEvidenceRequestLifecycle(
      request as unknown as Request,
      response as unknown as ExpressResponse,
      30
    );

    lifecycle.dispose();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(lifecycle.deadlineExpired).toBe(false);
    expect(lifecycle.context.signal.aborted).toBe(false);
  });

  it('keeps fallback working when no Tavily API key is configured', async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    const config = loadServerProviderConfiguration({});
    const result = await retrieve(
      new TavilySearchProvider(config.tavily),
      [
        legacy('wikipedia', async () => [
          legacyItem('wiki-keyless', 'Wikipedia Public Encyclopedia'),
        ]),
        legacy('duckduckgo', async () => []),
      ]
    );

    expect(result.status).toBe('ok');
    expect(result.items.map((item) => item.id)).toContain('wiki-keyless');
    expect(result.providerOutcomes[0]).toMatchObject({
      providerId: 'tavily',
      status: 'unavailable',
      errorCode: 'TAVILY_MISSING_API_KEY',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sanitizes thrown provider errors and never returns credential text', async () => {
    const secret = 'never-return-this-provider-key';
    const result = await retrieve(
      tavily(async () => {
        throw new Error(`raw response included ${secret}`);
      }),
      [
        legacy('wikipedia', async () => []),
        legacy('duckduckgo', async () => []),
      ]
    );

    expect(result.status).toBe('unavailable');
    expect(result.providerOutcomes[0]).toMatchObject({
      providerId: 'tavily',
      status: 'unavailable',
      errorCode: 'TAVILY_NETWORK_ERROR',
    });
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(JSON.stringify(result)).not.toContain('raw response');
  });

  it('rejects whitespace-only claims with HTTP 400', async () => {
    const search = vi.fn<WebSearchProvider['search']>(async () =>
      outcome<SearchEvidence>('tavily', 'no_results')
    );
    const running = await startEvidenceServer(
      {
        tavily: tavily(search),
        legacy: [],
      }
    );

    const response = await postEvidence(running.url, {
      payload: { query: ' \t ', subclaims: [] },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      status: 'error',
      message: 'A non-empty string query is required for evidence retrieval.',
    });
    expect(search).not.toHaveBeenCalled();
  });

  it('rejects claims longer than 2,000 characters', async () => {
    const search = vi.fn<WebSearchProvider['search']>(async () =>
      outcome<SearchEvidence>('tavily', 'no_results')
    );
    const running = await startEvidenceServer({ tavily: tavily(search), legacy: [] });

    const response = await postEvidence(running.url, {
      payload: { query: 'x'.repeat(2_001), subclaims: [] },
    });

    expect(response.status).toBe(400);
    expect((await response.json()).message).toContain('2000 characters');
    expect(search).not.toHaveBeenCalled();
  });

  it('rejects oversized or malformed subclaims instead of dropping them', async () => {
    const search = vi.fn<WebSearchProvider['search']>(async () =>
      outcome<SearchEvidence>('tavily', 'no_results')
    );
    const running = await startEvidenceServer({ tavily: tavily(search), legacy: [] });

    const oversized = await postEvidence(running.url, {
      payload: { query: originalClaim, subclaims: ['x'.repeat(1_001)] },
    });
    expect(oversized.status).toBe(400);
    expect((await oversized.json()).message).toContain('1000 characters');

    const malformed = await postEvidence(running.url, {
      payload: { query: originalClaim, subclaims: ['valid subclaim', 42] },
    });
    expect(malformed.status).toBe(400);
    expect((await malformed.json()).message).toContain('Each subclaim');

    const tooMany = await postEvidence(running.url, {
      payload: {
        query: originalClaim,
        subclaims: ['one', 'two', 'three', 'four', 'five'],
      },
    });
    expect(tooMany.status).toBe(400);
    expect((await tooMany.json()).message).toContain('No more than 4');
    expect(search).not.toHaveBeenCalled();
  });

  it('accepts a 2,000-character claim and four 1,000-character subclaims', async () => {
    const search = vi.fn<WebSearchProvider['search']>(async () =>
      outcome<SearchEvidence>('tavily', 'no_results')
    );
    const running = await startEvidenceServer({ tavily: tavily(search), legacy: [] });
    const claim = 'x '.repeat(1_000);
    const subclaims = Array.from({ length: 4 }, () => 'sub '.repeat(250));

    expect(claim).toHaveLength(2_000);
    expect(subclaims.every((subclaim) => subclaim.length === 1_000)).toBe(true);
    const response = await postEvidence(running.url, {
      payload: { query: claim, subclaims },
    });

    expect(response.status).toBe(200);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['zero', 0],
    ['negative', -1],
    ['NaN', Number.NaN],
    ['infinity', Number.POSITIVE_INFINITY],
    ['above maximum', MAX_EVIDENCE_REQUEST_TIMEOUT_MS + 1],
  ])('rejects %s request timeout configuration', (_label, timeout) => {
    const app = express();
    const providers = {
      tavily: tavily(async () => outcome<SearchEvidence>('tavily', 'no_results')),
      legacy: [],
    };

    expect(() =>
      registerEvidenceRetrievalRoute(
        app,
        providers,
        new InMemoryClaimRequestLimiter(),
        timeout
      )
    ).toThrow(
      `requestTimeoutMs must be a finite positive number no greater than ${MAX_EVIDENCE_REQUEST_TIMEOUT_MS}ms.`
    );
  });

  it('accepts the maximum configured request timeout', () => {
    const app = express();
    const providers = {
      tavily: tavily(async () => outcome<SearchEvidence>('tavily', 'no_results')),
      legacy: [],
    };

    expect(() =>
      registerEvidenceRetrievalRoute(
        app,
        providers,
        new InMemoryClaimRequestLimiter(),
        MAX_EVIDENCE_REQUEST_TIMEOUT_MS
      )
    ).not.toThrow();
  });

  it('does not consume a limiter slot for an already-aborted request', async () => {
    const search = vi.fn<WebSearchProvider['search']>(async () =>
      outcome<SearchEvidence>('tavily', 'no_results')
    );
    const running = await startEvidenceServer(
      { tavily: tavily(search), legacy: [] },
      {
        requestsPerWindow: 1,
        windowMs: 60_000,
        maxConcurrent: 1,
        simulateAlreadyAbortedFirstRequest: true,
      }
    );

    expect((await postEvidence(running.url)).status).toBe(200);
    const validResponse = await postEvidence(running.url);

    expect(validResponse.status).toBe(200);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('returns HTTP 429 with Retry-After per socket IP and ignores forwarded IP headers', async () => {
    const tavilySearch = vi.fn(
      async (): Promise<ProviderOutcome<SearchEvidence>> =>
        outcome<SearchEvidence>('tavily', 'no_results')
    );
    const running = await startEvidenceServer(
      {
        tavily: tavily(tavilySearch),
        legacy: [
          legacy('wikipedia', async () => []),
          legacy('duckduckgo', async () => []),
        ],
      },
      { requestsPerWindow: 1, windowMs: 60_000, maxConcurrent: 4 }
    );

    expect((await postEvidence(running.url)).status).toBe(200);
    const limited = await postEvidence(running.url, {
      headers: { 'X-Forwarded-For': '203.0.113.42' },
    });

    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('60');
    expect(await limited.json()).toMatchObject({
      status: 'unavailable',
      message: 'Evidence retrieval rate limit exceeded.',
      items: [],
    });
    expect(tavilySearch).toHaveBeenCalledTimes(1);
  });

  it('returns HTTP 503 with Retry-After when global retrieval concurrency is full', async () => {
    let releaseFirst: (() => void) | undefined;
    let markStarted: (() => void) | undefined;
    const firstStarted = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let calls = 0;
    const tavilySearch = vi.fn<WebSearchProvider['search']>(async () => {
      calls += 1;
      if (calls === 1) {
        markStarted?.();
        await firstGate;
      }
      return outcome<SearchEvidence>('tavily', 'no_results');
    });
    const running = await startEvidenceServer(
      {
        tavily: tavily(tavilySearch),
        legacy: [
          legacy('wikipedia', async () => []),
          legacy('duckduckgo', async () => []),
        ],
      },
      { requestsPerWindow: 10, maxConcurrent: 1 }
    );

    const firstRequest = postEvidence(running.url);
    await firstStarted;
    const saturated = await postEvidence(running.url);

    expect(saturated.status).toBe(503);
    expect(saturated.headers.get('retry-after')).toBe('1');
    expect(await saturated.json()).toMatchObject({
      status: 'unavailable',
      message: 'Evidence retrieval capacity is temporarily full.',
      items: [],
    });

    releaseFirst?.();
    expect((await firstRequest).status).toBe(200);
    expect((await postEvidence(running.url)).status).toBe(200);
    expect(calls).toBe(2);
  });

  it('holds a concurrency slot after disconnect until provider work settles', async () => {
    let markStarted: (() => void) | undefined;
    let markAborted: (() => void) | undefined;
    let markSettled: (() => void) | undefined;
    const firstStarted = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const providerAborted = new Promise<void>((resolve) => {
      markAborted = resolve;
    });
    const providerSettled = new Promise<void>((resolve) => {
      markSettled = resolve;
    });
    let calls = 0;
    const tavilySearch = vi.fn<WebSearchProvider['search']>(
      (_input, context) => {
        calls += 1;
        if (calls > 1) {
          return Promise.resolve(
            outcome<SearchEvidence>('tavily', 'no_results')
          );
        }
        markStarted?.();
        return new Promise((resolve) => {
          context.signal.addEventListener(
            'abort',
            () => {
              markAborted?.();
              setTimeout(() => {
                markSettled?.();
                resolve(
                  outcome<SearchEvidence>('tavily', 'unavailable', [], {
                    errorCode: 'TAVILY_REQUEST_ABORTED',
                  })
                );
              }, 80);
            },
            { once: true }
          );
        });
      }
    );
    const running = await startEvidenceServer(
      {
        tavily: { id: 'tavily', search: tavilySearch },
        legacy: [
          legacy('wikipedia', async () => []),
          legacy('duckduckgo', async () => []),
        ],
      },
      { requestsPerWindow: 10, maxConcurrent: 1 }
    );
    const clientController = new AbortController();
    const disconnectedRequest = postEvidence(running.url, {
      signal: clientController.signal,
    }).catch(() => undefined);
    await firstStarted;
    clientController.abort();
    await providerAborted;

    const saturated = await postEvidence(running.url);
    expect(saturated.status).toBe(503);
    await providerSettled;
    await disconnectedRequest;
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect((await postEvidence(running.url)).status).toBe(200);
    expect(calls).toBe(2);
  });

  it('holds a concurrency slot after deadline expiration until provider work settles', async () => {
    let markAborted: (() => void) | undefined;
    let markSettled: (() => void) | undefined;
    const providerAborted = new Promise<void>((resolve) => {
      markAborted = resolve;
    });
    const providerSettled = new Promise<void>((resolve) => {
      markSettled = resolve;
    });
    let calls = 0;
    const tavilySearch = vi.fn<WebSearchProvider['search']>(
      (_input, context) => {
        calls += 1;
        if (calls > 1) {
          return Promise.resolve(
            outcome<SearchEvidence>('tavily', 'no_results')
          );
        }
        return new Promise((resolve) => {
          context.signal.addEventListener(
            'abort',
            () => {
              markAborted?.();
              setTimeout(() => {
                markSettled?.();
                resolve(
                  outcome<SearchEvidence>('tavily', 'unavailable', [], {
                    errorCode: 'TAVILY_TIMEOUT',
                  })
                );
              }, 80);
            },
            { once: true }
          );
        });
      }
    );
    const running = await startEvidenceServer(
      {
        tavily: { id: 'tavily', search: tavilySearch },
        legacy: [
          legacy('wikipedia', async () => []),
          legacy('duckduckgo', async () => []),
        ],
      },
      {
        requestsPerWindow: 10,
        maxConcurrent: 1,
        requestTimeoutMs: 20,
      }
    );

    const firstRequest = postEvidence(running.url);
    await providerAborted;
    const saturated = await postEvidence(running.url);

    expect(saturated.status).toBe(503);
    await providerSettled;
    const firstResponse = await firstRequest;
    expect(firstResponse.status).toBe(200);
    const firstResult = await firstResponse.json();
    expect(firstResult.status).toBe('unavailable');
    expect(firstResult.providerOutcomes).toContainEqual({
      providerId: 'tavily',
      status: 'unavailable',
      errorCode: 'TAVILY_TIMEOUT',
    });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((await postEvidence(running.url)).status).toBe(200);
    expect(calls).toBe(2);
  });
});
