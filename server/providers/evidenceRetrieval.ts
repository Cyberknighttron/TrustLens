import { randomUUID } from 'node:crypto';
import type { Application, Request, Response } from 'express';
import type {
  ExternalFactCheckRecord,
  FactCheckProvider,
  ProviderExecutionContext,
  ProviderOutcome,
  ProviderOutcomeStatus,
  ProviderId,
  SearchEvidence,
  WebSearchProvider,
} from '../../src/types/providers';
import {
  isExternalFactCheckRecord,
  isSearchEvidence,
  parseProviderOutcome,
} from '../../src/types/providers';

const STOPWORDS = new Set([
  'about',
  'after',
  'all',
  'also',
  'always',
  'and',
  'any',
  'are',
  'because',
  'been',
  'between',
  'but',
  'can',
  'claim',
  'claims',
  'could',
  'does',
  'each',
  'every',
  'for',
  'from',
  'has',
  'have',
  'how',
  'into',
  'its',
  'may',
  'more',
  'most',
  'never',
  'not',
  'only',
  'our',
  'over',
  'some',
  'such',
  'than',
  'that',
  'the',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'this',
  'those',
  'through',
  'under',
  'using',
  'very',
  'was',
  'were',
  'what',
  'when',
  'where',
  'which',
  'while',
  'who',
  'will',
  'with',
  'would',
  'your',
]);

const MEANING_CHANGING_TERMS = new Set([
  'not',
  'never',
  'no',
  'neither',
  'nor',
  'none',
  'all',
  'any',
  'each',
  'every',
  'some',
  'most',
  'more',
  'less',
  'only',
  'always',
  'also',
  'between',
  'over',
  'under',
  'than',
  'may',
  'can',
  'could',
  'will',
  'would',
]);

// Cap request timers at 10 seconds to bound resource retention under load.
export const MAX_EVIDENCE_REQUEST_TIMEOUT_MS = 10_000;
const MAX_ORIGINAL_CLAIM_LENGTH = 2_000;
const MAX_SUBCLAIM_LENGTH = 1_000;
const MAX_SUBCLAIMS = 4;

const PROVIDER_CODES: Record<'wikipedia' | 'duckduckgo', string> = {
  wikipedia: 'WIKIPEDIA',
  duckduckgo: 'DUCKDUCKGO',
};

export interface RetrievedEvidenceItem {
  id: string;
  title: string;
  url: string;
  summary: string;
  provider: string;
  retrievedAt: string;
  providerId?: SearchEvidence['providerId'];
  providerRecordId?: string;
  publishedAt?: string;
  relevanceScore?: number;
}

export interface LegacyEvidenceProvider {
  readonly id: 'wikipedia' | 'duckduckgo';
  search(
    query: string,
    context: ProviderExecutionContext
  ): Promise<RetrievedEvidenceItem[]>;
}

export interface ProviderOutcomeSummary {
  providerId: ProviderId;
  status: ProviderOutcomeStatus;
  errorCode?: string;
  retryAfterMs?: number;
}

export interface EvidenceRetrievalResult {
  status: 'ok' | 'no_results' | 'unavailable' | 'error';
  message: string;
  items: RetrievedEvidenceItem[];
  providerOutcomes: ProviderOutcomeSummary[];
  factCheckOutcomes?: ProviderOutcome<ExternalFactCheckRecord>[];
}

export interface EvidenceRequestLifecycle {
  context: ProviderExecutionContext;
  readonly deadlineExpired: boolean;
  readonly clientDisconnected: boolean;
  dispose(): void;
}

export interface EvidenceRequestLimiter {
  acquire(clientId: string):
    | { allowed: true; release: () => void }
    | {
        allowed: false;
        reason: 'rate_limit' | 'concurrency_limit';
        retryAfterSeconds: number;
      };
}

export class EvidenceRetrievalProviderError extends Error {
  constructor(
    readonly outcomeStatus: ProviderOutcomeStatus,
    readonly errorCode: string,
    readonly retryAfterMs?: number
  ) {
    super(errorCode);
    this.name = 'EvidenceRetrievalProviderError';
  }
}

export function buildSearchQuery(input: string): string {
  let sourceText = input;
  const trimmed = input.trim();
  if (/^https?:\/\/[^\s]+$/i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const hostParts = parsed.hostname.replace(/^www\./i, '').split('.');
      const domainRoot = hostParts.slice(0, -1).join(' ');
      const pathWords = parsed.pathname.replace(/[-_/.,]+/g, ' ');
      sourceText = `${domainRoot} ${pathWords}`;
    } catch {
      sourceText = trimmed;
    }
  }

  const cleaned = sourceText
    .replace(/https?:\/\/[^\s]+/gi, ' ')
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .trim();
  const tokens = cleaned
    .split(/\s+/)
    .filter((token) => {
      const normalized = token.toLowerCase();
      return (
        token.length >= 2 &&
        (!STOPWORDS.has(normalized) || MEANING_CHANGING_TERMS.has(normalized))
      );
    });
  return tokens.slice(0, 7).join(' ') || cleaned.slice(0, 60);
}

export function createProviderExecutionContext(
  signal: AbortSignal,
  deadlineAt: number
): ProviderExecutionContext {
  return {
    requestId: randomUUID(),
    signal,
    deadlineAt,
  };
}

export function createEvidenceRequestLifecycle(
  request: Request,
  response: Response,
  timeoutMs: number
): EvidenceRequestLifecycle {
  const controller = new AbortController();
  const deadlineAt = Date.now() + timeoutMs;
  let deadlineExpired = false;
  let clientDisconnected = false;
  const deadlineTimer = setTimeout(() => {
    deadlineExpired = true;
    controller.abort();
  }, timeoutMs);
  const abortOnRequest = () => {
    clientDisconnected = true;
    controller.abort();
  };
  const abortOnResponseClose = () => {
    if (!response.writableEnded) {
      clientDisconnected = true;
      controller.abort();
    }
  };

  request.on('aborted', abortOnRequest);
  response.on('close', abortOnResponseClose);
  if (request.aborted || response.destroyed) abortOnRequest();

  return {
    context: createProviderExecutionContext(controller.signal, deadlineAt),
    get deadlineExpired() {
      return deadlineExpired;
    },
    get clientDisconnected() {
      return clientDisconnected;
    },
    dispose() {
      clearTimeout(deadlineTimer);
      request.off('aborted', abortOnRequest);
      response.off('close', abortOnResponseClose);
    },
  };
}

export async function withProviderTimeout<T>(
  providerId: 'wikipedia' | 'duckduckgo',
  context: ProviderExecutionContext,
  timeoutMs: number,
  operation: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const providerCode = PROVIDER_CODES[providerId];
  if (context.signal.aborted) {
    throw new EvidenceRetrievalProviderError(
      'unavailable',
      `${providerCode}_REQUEST_ABORTED`
    );
  }

  const remainingMs = context.deadlineAt - Date.now();
  if (remainingMs <= 0) {
    throw new EvidenceRetrievalProviderError('unavailable', `${providerCode}_TIMEOUT`);
  }

  const controller = new AbortController();
  let timedOut = false;
  const abortFromParent = () => controller.abort();
  context.signal.addEventListener('abort', abortFromParent, { once: true });

  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, Math.min(timeoutMs, remainingMs));

  try {
    const result = await operation(controller.signal);
    if (timedOut || Date.now() >= context.deadlineAt) {
      throw new EvidenceRetrievalProviderError(
        'unavailable',
        `${providerCode}_TIMEOUT`
      );
    }
    if (context.signal.aborted) {
      throw new EvidenceRetrievalProviderError(
        'unavailable',
        `${providerCode}_REQUEST_ABORTED`
      );
    }
    return result;
  } catch (error) {
    if (error instanceof EvidenceRetrievalProviderError) throw error;
    if (timedOut || Date.now() >= context.deadlineAt) {
      throw new EvidenceRetrievalProviderError(
        'unavailable',
        `${providerCode}_TIMEOUT`
      );
    }
    if (context.signal.aborted) {
      throw new EvidenceRetrievalProviderError(
        'unavailable',
        `${providerCode}_REQUEST_ABORTED`
      );
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    context.signal.removeEventListener('abort', abortFromParent);
  }
}

export function providerHttpError(
  providerId: 'wikipedia' | 'duckduckgo',
  status: number,
  retryAfterMs?: number
): EvidenceRetrievalProviderError {
  const providerCode = PROVIDER_CODES[providerId];
  if (status === 429) {
    return new EvidenceRetrievalProviderError(
      'rate_limited',
      `${providerCode}_RATE_LIMITED`,
      retryAfterMs
    );
  }
  if (status >= 500) {
    return new EvidenceRetrievalProviderError(
      'unavailable',
      `${providerCode}_SERVER_ERROR`
    );
  }
  return new EvidenceRetrievalProviderError('error', `${providerCode}_HTTP_ERROR`);
}

function failureOutcome(
  providerId: ProviderId,
  error: unknown,
  context: ProviderExecutionContext
): ProviderOutcome<SearchEvidence> {
  if (error instanceof EvidenceRetrievalProviderError) {
    return {
      providerId,
      status: error.outcomeStatus,
      items: [],
      completedAt: new Date().toISOString(),
      errorCode: error.errorCode,
      ...(error.retryAfterMs !== undefined
        ? { retryAfterMs: error.retryAfterMs }
        : {}),
    };
  }

  const prefix =
    providerId === 'wikipedia'
      ? 'WIKIPEDIA'
      : providerId === 'duckduckgo'
        ? 'DUCKDUCKGO'
        : 'TAVILY';
  const timedOut = Date.now() >= context.deadlineAt;
  return {
    providerId,
    status: 'unavailable',
    items: [],
    completedAt: new Date().toISOString(),
    errorCode: context.signal.aborted || timedOut
      ? `${prefix}_${timedOut ? 'TIMEOUT' : 'REQUEST_ABORTED'}`
      : `${prefix}_NETWORK_ERROR`,
  };
}

function summarizeOutcome(
  outcome: ProviderOutcome<SearchEvidence>
): ProviderOutcomeSummary {
  return {
    providerId: outcome.providerId,
    status: outcome.status,
    ...(outcome.errorCode ? { errorCode: outcome.errorCode } : {}),
    ...(outcome.retryAfterMs !== undefined
      ? { retryAfterMs: outcome.retryAfterMs }
      : {}),
  };
}

async function runTavily(
  provider: WebSearchProvider,
  query: string,
  context: ProviderExecutionContext
): Promise<ProviderOutcome<SearchEvidence>> {
  try {
    if (!query) {
      throw new EvidenceRetrievalProviderError('error', 'TAVILY_INVALID_QUERY');
    }
    const result = await provider.search({ query, maxResults: 5 }, context);
    if (context.signal.aborted || Date.now() >= context.deadlineAt) {
      throw new EvidenceRetrievalProviderError(
        'unavailable',
        `TAVILY_${
          Date.now() >= context.deadlineAt ? 'TIMEOUT' : 'REQUEST_ABORTED'
        }`
      );
    }
    const parsed = parseProviderOutcome(result, isSearchEvidence);
    if (
      !parsed ||
      parsed.providerId !== 'tavily' ||
      parsed.items.length > 5
    ) {
      throw new EvidenceRetrievalProviderError(
        'error',
        'TAVILY_INVALID_OUTCOME'
      );
    }
    return parsed;
  } catch (error) {
    return failureOutcome('tavily', error, context);
  }
}

async function runLegacySearch(
  provider: LegacyEvidenceProvider,
  query: string,
  context: ProviderExecutionContext
): Promise<ProviderOutcome<SearchEvidence>> {
  try {
    if (context.signal.aborted || Date.now() >= context.deadlineAt) {
      throw new EvidenceRetrievalProviderError(
        'unavailable',
        `${PROVIDER_CODES[provider.id]}_${
          Date.now() >= context.deadlineAt ? 'TIMEOUT' : 'REQUEST_ABORTED'
        }`
      );
    }

    const retrievedItems = await provider.search(query, context);
    if (context.signal.aborted || Date.now() >= context.deadlineAt) {
      throw new EvidenceRetrievalProviderError(
        'unavailable',
        `${PROVIDER_CODES[provider.id]}_${
          Date.now() >= context.deadlineAt ? 'TIMEOUT' : 'REQUEST_ABORTED'
        }`
      );
    }
    if (!Array.isArray(retrievedItems) || retrievedItems.length > 5) {
      throw new EvidenceRetrievalProviderError(
        'error',
        `${PROVIDER_CODES[provider.id]}_INVALID_RESPONSE`
      );
    }

    const items: SearchEvidence[] = [];
    for (const item of retrievedItems) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new EvidenceRetrievalProviderError(
          'error',
          `${PROVIDER_CODES[provider.id]}_INVALID_RESPONSE`
        );
      }
      const evidence: SearchEvidence = {
        id: item.id,
        providerId: provider.id,
        title: item.title,
        url: item.url,
        excerpt: item.summary,
        retrievedAt: item.retrievedAt,
      };
      if (!isSearchEvidence(evidence)) {
        throw new EvidenceRetrievalProviderError(
          'error',
          `${PROVIDER_CODES[provider.id]}_INVALID_RESPONSE`
        );
      }
      items.push(evidence);
    }

    return {
      providerId: provider.id,
      status: items.length > 0 ? 'success' : 'no_results',
      items,
      completedAt: new Date().toISOString(),
    };
  } catch (error) {
    return failureOutcome(provider.id, error, context);
  }
}

function providerLabel(providerId: SearchEvidence['providerId']): string {
  if (providerId === 'wikipedia') return 'Wikipedia Public Encyclopedia';
  if (providerId === 'duckduckgo') return 'DuckDuckGo Instant Answer';
  return 'Tavily Search';
}

function toRetrievedItem(evidence: SearchEvidence): RetrievedEvidenceItem {
  return {
    id: evidence.id,
    title: evidence.title,
    url: evidence.url,
    summary: evidence.excerpt,
    provider: providerLabel(evidence.providerId),
    retrievedAt: evidence.retrievedAt,
    providerId: evidence.providerId,
    ...(evidence.providerRecordId
      ? { providerRecordId: evidence.providerRecordId }
      : {}),
    ...(evidence.publishedAt ? { publishedAt: evidence.publishedAt } : {}),
    ...(evidence.relevanceScore !== undefined
      ? { relevanceScore: evidence.relevanceScore }
      : {}),
  };
}

function overallStatus(
  outcomes: ProviderOutcome<SearchEvidence>[],
  itemCount: number
): EvidenceRetrievalResult['status'] {
  if (itemCount > 0) return 'ok';
  if (outcomes.length === 0 || outcomes.every((item) => item.status === 'no_results')) {
    return 'no_results';
  }
  if (
    outcomes.some(
      (item) => item.status === 'unavailable' || item.status === 'rate_limited'
    )
  ) {
    return 'unavailable';
  }
  return 'error';
}

export async function retrieveEvidence(
  input: {
    originalClaim: string;
    subclaims: string[];
  },
  providers: {
    tavily: WebSearchProvider;
    legacy: LegacyEvidenceProvider[];
  },
  context: ProviderExecutionContext
): Promise<EvidenceRetrievalResult> {
  const searchTerms = Array.from(
    new Set(
      [input.originalClaim, ...input.subclaims]
        .map((query) => buildSearchQuery(query))
        .filter((query) => query.length >= 2)
    )
  ).slice(0, 3);

  if (searchTerms.length === 0) {
    return {
      status: 'no_results',
      message: 'No searchable topic keywords could be extracted from the entered text.',
      items: [],
      providerOutcomes: [],
    };
  }

  const tavilyQuery = buildSearchQuery(input.originalClaim);
  const tavilyPromise = runTavily(providers.tavily, tavilyQuery, context);
  const legacyPromise = (async () => {
    const outcomes: ProviderOutcome<SearchEvidence>[] = [];
    for (const term of searchTerms) {
      if (context.signal.aborted || Date.now() >= context.deadlineAt) {
        for (const provider of providers.legacy) {
          outcomes.push(
            failureOutcome(
              provider.id,
              new EvidenceRetrievalProviderError(
                'unavailable',
                `${PROVIDER_CODES[provider.id]}_${
                  Date.now() >= context.deadlineAt ? 'TIMEOUT' : 'REQUEST_ABORTED'
                }`
              ),
              context
            )
          );
        }
        break;
      }
      const attempts = await Promise.all(
        providers.legacy.map((provider) =>
          runLegacySearch(provider, term, context)
        )
      );
      outcomes.push(...attempts);
    }
    return outcomes;
  })();

  const [tavilyOutcome, legacyOutcomes] = await Promise.all([
    tavilyPromise,
    legacyPromise,
  ]);
  const outcomes = [tavilyOutcome, ...legacyOutcomes];
  const collected = [...legacyOutcomes, tavilyOutcome].flatMap((item) =>
    item.status === 'success' ? item.items.map(toRetrievedItem) : []
  );
  const dedupedMap = new Map<string, RetrievedEvidenceItem>();
  for (const item of collected) {
    if (!dedupedMap.has(item.url)) dedupedMap.set(item.url, item);
  }
  const items = Array.from(dedupedMap.values()).slice(0, 6);
  const status = overallStatus(outcomes, items.length);

  let message: string;
  if (status === 'ok') {
    message = `Retrieved ${items.length} public source record(s).`;
  } else if (status === 'no_results') {
    message =
      'Search completed across available public sources, but no evidence was returned.';
  } else if (status === 'error') {
    message = 'Evidence retrieval failed because providers returned invalid responses.';
  } else {
    message = 'One or more public evidence providers were unavailable or rate limited.';
  }

  return {
    status,
    message,
    items,
    providerOutcomes: outcomes.map(summarizeOutcome),
  };
}

function factCheckFailure(
  status: ProviderOutcomeStatus,
  errorCode: string
): ProviderOutcome<ExternalFactCheckRecord> {
  return {
    providerId: 'google_fact_check',
    status,
    items: [],
    completedAt: new Date().toISOString(),
    errorCode,
  };
}

async function runFactCheckSearch(
  provider: FactCheckProvider,
  claim: string,
  context: ProviderExecutionContext
): Promise<ProviderOutcome<ExternalFactCheckRecord>> {
  try {
    if (context.signal.aborted || Date.now() >= context.deadlineAt) {
      return factCheckFailure(
        'unavailable',
        Date.now() >= context.deadlineAt
          ? 'GOOGLE_FACT_CHECK_TIMEOUT'
          : 'GOOGLE_FACT_CHECK_REQUEST_ABORTED'
      );
    }

    const response = await provider.search({ claim }, context);
    if (context.signal.aborted || Date.now() >= context.deadlineAt) {
      return factCheckFailure(
        'unavailable',
        Date.now() >= context.deadlineAt
          ? 'GOOGLE_FACT_CHECK_TIMEOUT'
          : 'GOOGLE_FACT_CHECK_REQUEST_ABORTED'
      );
    }

    const parsed = parseProviderOutcome(response, isExternalFactCheckRecord);
    if (!parsed || parsed.providerId !== 'google_fact_check') {
      return factCheckFailure('error', 'GOOGLE_FACT_CHECK_INVALID_OUTCOME');
    }
    return parsed;
  } catch {
    return factCheckFailure(
      'unavailable',
      context.signal.aborted
        ? 'GOOGLE_FACT_CHECK_REQUEST_ABORTED'
        : Date.now() >= context.deadlineAt
          ? 'GOOGLE_FACT_CHECK_TIMEOUT'
          : 'GOOGLE_FACT_CHECK_PROVIDER_FAILURE'
    );
  }
}

export function registerEvidenceRetrievalRoute(
  app: Application,
  providers: {
    tavily: WebSearchProvider;
    legacy: LegacyEvidenceProvider[];
    factCheck?: FactCheckProvider;
  },
  limiter: EvidenceRequestLimiter,
  requestTimeoutMs = 6000
): void {
  if (
    !Number.isFinite(requestTimeoutMs) ||
    requestTimeoutMs <= 0 ||
    requestTimeoutMs > MAX_EVIDENCE_REQUEST_TIMEOUT_MS
  ) {
    throw new RangeError(
      `requestTimeoutMs must be a finite positive number no greater than ${MAX_EVIDENCE_REQUEST_TIMEOUT_MS}ms.`
    );
  }

  app.post('/api/evidence/retrieve', async (request: Request, response: Response) => {
    const rawClaim: unknown = request.body?.query;

    if (typeof rawClaim !== 'string' || !rawClaim.trim()) {
      response.status(400).json({
        status: 'error',
        message: 'A non-empty string query is required for evidence retrieval.',
        items: [],
        providerOutcomes: [],
      });
      return;
    }

    if (rawClaim.length > MAX_ORIGINAL_CLAIM_LENGTH) {
      response.status(400).json({
        status: 'error',
        message: `The query must not exceed ${MAX_ORIGINAL_CLAIM_LENGTH} characters.`,
        items: [],
        providerOutcomes: [],
      });
      return;
    }

    const originalClaim = rawClaim.trim();
    const rawSubclaims: unknown = request.body?.subclaims;
    if (rawSubclaims !== undefined && !Array.isArray(rawSubclaims)) {
      response.status(400).json({
        status: 'error',
        message: 'Subclaims must be an array of non-empty strings.',
        items: [],
        providerOutcomes: [],
      });
      return;
    }
    if (Array.isArray(rawSubclaims) && rawSubclaims.length > MAX_SUBCLAIMS) {
      response.status(400).json({
        status: 'error',
        message: `No more than ${MAX_SUBCLAIMS} subclaims are allowed.`,
        items: [],
        providerOutcomes: [],
      });
      return;
    }

    const subclaims: string[] = [];
    for (const rawSubclaim of Array.isArray(rawSubclaims) ? rawSubclaims : []) {
      if (typeof rawSubclaim !== 'string' || !rawSubclaim.trim()) {
        response.status(400).json({
          status: 'error',
          message: 'Each subclaim must be a non-empty string.',
          items: [],
          providerOutcomes: [],
        });
        return;
      }
      if (rawSubclaim.length > MAX_SUBCLAIM_LENGTH) {
        response.status(400).json({
          status: 'error',
          message: `Each subclaim must not exceed ${MAX_SUBCLAIM_LENGTH} characters.`,
          items: [],
          providerOutcomes: [],
        });
        return;
      }
      subclaims.push(rawSubclaim.trim());
    }

    if (request.aborted || response.destroyed) return;

    const clientId = request.socket.remoteAddress || 'unknown';
    const lease = limiter.acquire(clientId);

    if (!lease.allowed) {
      const rateLimited = lease.reason === 'rate_limit';
      response
        .set('Retry-After', String(lease.retryAfterSeconds))
        .status(rateLimited ? 429 : 503)
        .json({
          status: 'unavailable',
          message: rateLimited
            ? 'Evidence retrieval rate limit exceeded.'
            : 'Evidence retrieval capacity is temporarily full.',
          items: [],
          providerOutcomes: [],
        });
      return;
    }

    const lifecycle = createEvidenceRequestLifecycle(
      request,
      response,
      requestTimeoutMs
    );

    try {
      const [result, factCheckOutcome] = await Promise.all([
        retrieveEvidence(
          { originalClaim, subclaims },
          providers,
          lifecycle.context
        ),
        providers.factCheck
          ? runFactCheckSearch(
              providers.factCheck,
              originalClaim,
              lifecycle.context
            )
          : Promise.resolve(undefined),
      ]);
      if (lifecycle.clientDisconnected || request.aborted || response.destroyed) return;
      response.json({
        ...result,
        ...(factCheckOutcome ? { factCheckOutcomes: [factCheckOutcome] } : {}),
      });
    } catch {
      if (lifecycle.clientDisconnected || request.aborted || response.destroyed) return;
      response.json({
        status: lifecycle.deadlineExpired ? 'unavailable' : 'error',
        message: lifecycle.deadlineExpired
          ? 'Evidence retrieval exceeded its request deadline.'
          : 'Evidence retrieval encountered an internal failure.',
        items: [],
        providerOutcomes: [],
      });
    } finally {
      lifecycle.dispose();
      lease.release();
    }
  });
}

export function parseRetryAfterMs(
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
    delayMs <= 604_800_000
    ? Math.round(delayMs)
    : undefined;
}
