import {
  ProviderId,
  ProviderRequest,
  ProviderResponse,
  ProviderResultItem,
  ProviderOutcome,
  AggregatedEvidence,
  ProviderStatus,
  PROVIDER_CONFIGS,
} from '../types/providers';
import { evidenceCache, CacheKey } from './cache';

const TAVIDY_API_KEY = import.meta.env.VITE_TAVILY_API_KEY ?? '';
const GOOGLE_FACT_CHECK_API_KEY = import.meta.env.VITE_GOOGLE_FACT_CHECK_API_KEY ?? '';

const REQUEST_TIMEOUT_MS = 8000;
const MAX_RESULTS_PER_PROVIDER = 5;

interface ProviderClient {
  id: ProviderId;
  fetch: (request: ProviderRequest) => Promise<ProviderResponse>;
}

function createTavilyClient(): ProviderClient {
  return {
    id: 'tavily',
    async fetch(request: ProviderRequest) {
      const startTime = Date.now();
      if (!TAVIDY_API_KEY) {
        return {
          provider: 'tavily',
          status: 'unavailable',
          message: 'Tavily API key not configured',
          items: [],
          latencyMs: Date.now() - startTime,
        };
      }

      try {
        const response = await fetch('https://api.tavily.com/search', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${TAVIDY_API_KEY}`,
          },
          body: JSON.stringify({
            query: request.query,
            search_depth: 'basic',
            max_results: request.maxResults ?? MAX_RESULTS_PER_PROVIDER,
            include_answer: false,
            include_raw_content: false,
          }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });

        if (!response.ok) {
          if (response.status === 429) {
            return {
              provider: 'tavily',
              status: 'rate_limited',
              message: 'Tavily rate limit exceeded',
              items: [],
              latencyMs: Date.now() - startTime,
            };
          }
          throw new Error(`Tavily API HTTP ${response.status}`);
        }

        const data = await response.json() as {
          results?: Array<{ title: string; url: string; content: string }>;
        };

        const items: ProviderResultItem[] = (data.results ?? []).map((r, idx) => ({
          id: `tavily-${Date.now()}-${idx}`,
          title: r.title,
          url: r.url,
          summary: r.content.slice(0, 500),
          provider: 'tavily' as ProviderId,
          retrievedAt: new Date().toISOString(),
        }));

        return {
          provider: 'tavily',
          status: items.length > 0 ? 'success' : 'no_results',
          message: items.length > 0 ? `Retrieved ${items.length} results from Tavily` : 'Tavily returned no results',
          items,
          latencyMs: Date.now() - startTime,
        };
      } catch (error) {
        return {
          provider: 'tavily',
          status: 'error',
          message: error instanceof Error ? error.message : 'Unknown Tavily error',
          items: [],
          latencyMs: Date.now() - startTime,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  };
}

function createGoogleFactCheckClient(): ProviderClient {
  return {
    id: 'google_fact_check',
    async fetch(request: ProviderRequest) {
      const startTime = Date.now();
      if (!GOOGLE_FACT_CHECK_API_KEY) {
        return {
          provider: 'google_fact_check',
          status: 'unavailable',
          message: 'Google Fact Check API key not configured',
          items: [],
          latencyMs: Date.now() - startTime,
        };
      }

      try {
        const url = new URL('https://factchecktools.googleapis.com/v1alpha1/claims:search');
        url.searchParams.set('key', GOOGLE_FACT_CHECK_API_KEY);
        url.searchParams.set('query', request.query);
        url.searchParams.set('pageSize', String(request.maxResults ?? MAX_RESULTS_PER_PROVIDER));
        url.searchParams.set('languageCode', 'en');

        const response = await fetch(url.toString(), {
          headers: { 'User-Agent': 'TrustLens/1.0' },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });

        if (!response.ok) {
          if (response.status === 429) {
            return {
              provider: 'google_fact_check',
              status: 'rate_limited',
              message: 'Google Fact Check rate limit exceeded',
              items: [],
              latencyMs: Date.now() - startTime,
            };
          }
          throw new Error(`Google Fact Check API HTTP ${response.status}`);
        }

        const data = await response.json() as {
          claims?: Array<{
            claimId: string;
            text: string;
            claimant?: string;
            claimDate?: string;
            claimReview?: Array<{
              publisher: { name: string; site: string };
              url: string;
              title: string;
              reviewDate: string;
              textualRating: string;
              languageCode: string;
            }>;
          }>;
        };

        const items: ProviderResultItem[] = [];
        for (const claim of data.claims ?? []) {
          for (const review of claim.claimReview ?? []) {
            items.push({
              id: `gfc-${claim.claimId}-${review.publisher.site}`,
              title: review.title || `Fact check: ${claim.text.slice(0, 80)}`,
              url: review.url,
              summary: `${review.publisher.name}: ${review.textualRating}. ${claim.text}`,
              provider: 'google_fact_check' as ProviderId,
              retrievedAt: new Date().toISOString(),
              metadata: {
                claimText: claim.text,
                textualRating: review.textualRating,
                publisher: review.publisher.name,
                reviewDate: review.reviewDate,
              },
            });
          }
        }

        return {
          provider: 'google_fact_check',
          status: items.length > 0 ? 'success' : 'no_results',
          message: items.length > 0 ? `Retrieved ${items.length} fact-check reviews` : 'No fact-check matches found',
          items,
          latencyMs: Date.now() - startTime,
        };
      } catch (error) {
        return {
          provider: 'google_fact_check',
          status: 'error',
          message: error instanceof Error ? error.message : 'Unknown Google Fact Check error',
          items: [],
          latencyMs: Date.now() - startTime,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  };
}

function createWikipediaClient(): ProviderClient {
  return {
    id: 'wikipedia',
    async fetch(request: ProviderRequest) {
      const startTime = Date.now();
      try {
        const searchTerm = request.subclaims?.length
          ? request.subclaims.join(' ')
          : request.query;

        const searchUrl = new URL('https://en.wikipedia.org/w/api.php');
        searchUrl.searchParams.set('action', 'query');
        searchUrl.searchParams.set('list', 'search');
        searchUrl.searchParams.set('srsearch', searchTerm);
        searchUrl.searchParams.set('srlimit', String(request.maxResults ?? MAX_RESULTS_PER_PROVIDER));
        searchUrl.searchParams.set('format', 'json');

        const searchResp = await fetch(searchUrl.toString(), {
          headers: { 'User-Agent': 'TrustLens/1.0 (College Project)' },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });

        if (!searchResp.ok) throw new Error(`Wikipedia search HTTP ${searchResp.status}`);

        const searchData = await searchResp.json() as {
          query?: { search?: Array<{ pageid: number; title: string; snippet: string }> };
        };

        const hits = searchData.query?.search ?? [];
        if (hits.length === 0) {
          return {
            provider: 'wikipedia',
            status: 'no_results',
            message: 'Wikipedia search returned no matches',
            items: [],
            latencyMs: Date.now() - startTime,
          };
        }

        const items = await Promise.all(
          hits.slice(0, request.maxResults ?? MAX_RESULTS_PER_PROVIDER).map(async (hit, idx) => {
            const encodedTitle = encodeURIComponent(hit.title.replace(/ /g, '_'));
            const articleUrl = `https://en.wikipedia.org/wiki/${encodedTitle}`;
            let summary = hit.snippet.replace(/<[^>]+>/g, ' ');

            if (idx < 2) {
              try {
                const sumResp = await fetch(
                  `https://en.wikipedia.org/api/rest_v1/page/summary/${encodedTitle}`,
                  {
                    headers: { 'User-Agent': 'TrustLens/1.0' },
                    signal: AbortSignal.timeout(3000),
                  }
                );
                if (sumResp.ok) {
                  const sumJson = await sumResp.json() as { extract?: string };
                  if (sumJson.extract && sumJson.extract.trim().length > summary.length) {
                    summary = sumJson.extract.trim().slice(0, 500);
                  }
                }
              } catch {
              }
            }

            return {
              id: `wiki-${hit.pageid}`,
              title: hit.title,
              url: articleUrl,
              summary,
              provider: 'wikipedia' as ProviderId,
              retrievedAt: new Date().toISOString(),
            };
          })
        );

        return {
          provider: 'wikipedia',
          status: 'success',
          message: `Retrieved ${items.length} Wikipedia articles`,
          items,
          latencyMs: Date.now() - startTime,
        };
      } catch (error) {
        return {
          provider: 'wikipedia',
          status: 'error',
          message: error instanceof Error ? error.message : 'Unknown Wikipedia error',
          items: [],
          latencyMs: Date.now() - startTime,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  };
}

function createDuckDuckGoClient(): ProviderClient {
  return {
    id: 'duckduckgo',
    async fetch(request: ProviderRequest) {
      const startTime = Date.now();
      try {
        const searchTerm = request.subclaims?.length
          ? request.subclaims.join(' ')
          : request.query;

        const url = new URL('https://api.duckduckgo.com/');
        url.searchParams.set('q', searchTerm);
        url.searchParams.set('format', 'json');
        url.searchParams.set('no_html', '1');
        url.searchParams.set('skip_disambig', '1');

        const response = await fetch(url.toString(), {
          headers: { 'User-Agent': 'TrustLens/1.0' },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });

        if (!response.ok) throw new Error(`DuckDuckGo HTTP ${response.status}`);

        const data = await response.json() as {
          Heading?: string;
          AbstractText?: string;
          AbstractURL?: string;
          AbstractSource?: string;
          RelatedTopics?: Array<{ Text?: string; FirstURL?: string; Result?: string }>;
        };

        const items: ProviderResultItem[] = [];

        if (data.AbstractText && data.AbstractURL && data.Heading) {
          items.push({
            id: `ddg-${Buffer.from(data.AbstractURL).toString('base64').slice(0, 8)}`,
            title: `${data.Heading} (${data.AbstractSource || 'DuckDuckGo Instant Answer'})`,
            url: data.AbstractURL,
            summary: data.AbstractText.length > 500 ? `${data.AbstractText.slice(0, 500)}...` : data.AbstractText,
            provider: 'duckduckgo' as ProviderId,
            retrievedAt: new Date().toISOString(),
          });
        }

        for (const topic of data.RelatedTopics?.slice(0, 3) ?? []) {
          if (topic.FirstURL && topic.Text) {
            items.push({
              id: `ddg-rel-${Buffer.from(topic.FirstURL).toString('base64').slice(0, 8)}`,
              title: topic.Text.slice(0, 120),
              url: topic.FirstURL,
              summary: topic.Text.slice(0, 500),
              provider: 'duckduckgo' as ProviderId,
              retrievedAt: new Date().toISOString(),
            });
          }
        }

        return {
          provider: 'duckduckgo',
          status: items.length > 0 ? 'success' : 'no_results',
          message: items.length > 0 ? `Retrieved ${items.length} DuckDuckGo results` : 'No DuckDuckGo instant answer found',
          items,
          latencyMs: Date.now() - startTime,
        };
      } catch (error) {
        return {
          provider: 'duckduckgo',
          status: 'error',
          message: error instanceof Error ? error.message : 'Unknown DuckDuckGo error',
          items: [],
          latencyMs: Date.now() - startTime,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  };
}

function createDemoClient(): ProviderClient {
  return {
    id: 'demo',
    async fetch(request: ProviderRequest) {
      const startTime = Date.now();
      const { SAMPLE_EVIDENCE_DATASET } = await import('../data/sampleDataset');

      const normalizedQuery = request.query.toLowerCase();
      const items: ProviderResultItem[] = SAMPLE_EVIDENCE_DATASET
        .filter(item =>
          item.keywords.some(k => normalizedQuery.includes(k.toLowerCase())) ||
          item.entityKeywords.some(e => normalizedQuery.includes(e.toLowerCase()))
        )
        .slice(0, request.maxResults ?? MAX_RESULTS_PER_PROVIDER)
        .map((item, idx) => ({
          id: `demo-${item.id}-${idx}`,
          title: item.title,
          url: `https://${item.domainPattern}`,
          summary: item.excerpt,
          provider: 'demo' as ProviderId,
          retrievedAt: new Date().toISOString(),
          metadata: { stance: item.stance, explanation: item.explanation },
        }));

      return {
        provider: 'demo',
        status: items.length > 0 ? 'success' : 'no_results',
        message: items.length > 0 ? `Matched ${items.length} demo dataset records` : 'No matching demo records',
        items,
        latencyMs: Date.now() - startTime,
      };
    },
  };
}

const PROVIDER_CLIENTS: ProviderClient[] = [
  createTavilyClient(),
  createGoogleFactCheckClient(),
  createWikipediaClient(),
  createDuckDuckGoClient(),
  createDemoClient(),
];

function getCacheKey(request: ProviderRequest): CacheKey {
  return {
    type: 'evidence',
    query: request.query,
    subclaims: request.subclaims?.join('|') ?? '',
    providers: 'all',
  };
}

export async function retrieveEvidenceParallel(request: ProviderRequest): Promise<AggregatedEvidence> {
  const traceId = `trace-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const startedAt = new Date().toISOString();
  const overallStart = Date.now();

  const cacheKey = getCacheKey(request);
  const cached = evidenceCache.get(cacheKey);
  if (cached) {
    return {
      ...cached,
      providerOutcomes: cached.providerOutcomes.map(o => ({ ...o, status: 'success' as ProviderStatus })),
    };
  }

  const enabledProviders = PROVIDER_CLIENTS.filter(c =>
    c.id !== 'demo' || import.meta.env.DEV
  );

  const fetchPromises = enabledProviders.map(client =>
    client.fetch(request).catch((error): ProviderResponse => ({
      provider: client.id,
      status: 'error' as ProviderStatus,
      message: error instanceof Error ? error.message : 'Provider fetch failed',
      items: [],
      latencyMs: 0,
      error: error instanceof Error ? error.message : String(error),
    }))
  );

  const settledResults = await Promise.allSettled(fetchPromises);

  const providerOutcomes: ProviderOutcome[] = settledResults.map((result, idx) => {
    if (result.status === 'fulfilled') {
      return {
        provider: result.value.provider,
        status: result.value.status,
        items: result.value.items,
        latencyMs: result.value.latencyMs,
        error: result.value.error,
      };
    }
    return {
      provider: enabledProviders[idx].id,
      status: 'error' as ProviderStatus,
      items: [],
      latencyMs: 0,
      error: result.reason?.message ?? 'Promise rejected',
    };
  });

  const allItems: ProviderResultItem[] = [];
  const seenUrls = new Set<string>();

  for (const outcome of providerOutcomes) {
    if (outcome.status === 'success') {
      for (const item of outcome.items) {
        const normalizedUrl = item.url.toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
        if (!seenUrls.has(normalizedUrl)) {
          seenUrls.add(normalizedUrl);
          allItems.push(item);
        }
      }
    }
  }

  const successfulProviders = providerOutcomes
    .filter(o => o.status === 'success' && o.items.length > 0)
    .map(o => o.provider);
  const failedProviders = providerOutcomes
    .filter(o => o.status !== 'success' || o.items.length === 0)
    .map(o => o.provider);

  const aggregated: AggregatedEvidence = {
    items: allItems.slice(0, 20),
    providerOutcomes,
    totalLatencyMs: Date.now() - overallStart,
    successfulProviders,
    failedProviders,
    deduplicatedCount: allItems.length,
  };

  evidenceCache.set(cacheKey, aggregated);
  return aggregated;
}

export async function retrieveEvidenceForSubclaims(
  query: string,
  subclaims: string[]
): Promise<AggregatedEvidence> {
  return retrieveEvidenceParallel({ query, subclaims, maxResults: 5 });
}

export function getProviderStatusSummary(outcomes: ProviderOutcome[]): Record<ProviderId, ProviderStatus> {
  const summary: Partial<Record<ProviderId, ProviderStatus>> = {};
  for (const outcome of outcomes) {
    summary[outcome.provider] = outcome.status;
  }
  return summary as Record<ProviderId, ProviderStatus>;
}

export function createExecutionTrace(
  traceId: string,
  startedAt: string,
  providerOutcomes: ProviderOutcome[],
  cacheHits: string[] = [],
  cacheMisses: string[] = [],
  fallbackUsed: boolean = false,
  errors: Array<{ stage: string; provider?: ProviderId; message: string }> = []
) {
  const completedAt = new Date().toISOString();
  const totalDurationMs = Date.now() - new Date(startedAt).getTime();

  const providerLatencies: Record<string, number> = {};
  for (const outcome of providerOutcomes) {
    providerLatencies[outcome.provider] = outcome.latencyMs;
  }

  const stages = providerOutcomes.map(o => ({
    name: `fetch_${o.provider}`,
    startedAt: new Date(Date.now() - o.latencyMs).toISOString(),
    completedAt: new Date().toISOString(),
    durationMs: o.latencyMs,
    status: o.status === 'success' ? 'success' as const : o.status === 'no_results' ? 'partial' as const : 'failed' as const,
    details: { itemCount: o.items.length, error: o.error },
  }));

  return {
    traceId,
    startedAt,
    completedAt,
    totalDurationMs,
    stages,
    providerLatencies,
    cacheHits,
    cacheMisses,
    fallbackUsed,
    errors: errors.map(e => ({ ...e, timestamp: new Date().toISOString() })),
  };
}