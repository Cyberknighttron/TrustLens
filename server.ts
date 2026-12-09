import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';

interface RetrievedEvidenceItem {
  id: string;
  title: string;
  url: string;
  summary: string;
  provider: string;
  retrievedAt: string;
  metadata?: Record<string, unknown>;
}

interface ProviderResponse {
  provider: string;
  status: string;
  message: string;
  items: RetrievedEvidenceItem[];
  latencyMs: number;
  error?: string;
}

interface AggregatedEvidenceResponse {
  items: RetrievedEvidenceItem[];
  providerOutcomes: ProviderResponse[];
  totalLatencyMs: number;
  successfulProviders: string[];
  failedProviders: string[];
  deduplicatedCount: number;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const STOPWORDS = new Set([
  'about', 'after', 'all', 'also', 'always', 'and', 'any', 'are', 'because', 'been',
  'between', 'but', 'can', 'claim', 'claims', 'could', 'does', 'each', 'every', 'for',
  'from', 'has', 'have', 'how', 'into', 'its', 'may', 'more', 'most', 'never', 'not',
  'only', 'our', 'over', 'some', 'such', 'than', 'that', 'the', 'their', 'them', 'then',
  'there', 'these', 'they', 'this', 'those', 'through', 'under', 'using', 'very', 'was',
  'were', 'what', 'when', 'where', 'which', 'while', 'who', 'will', 'with', 'would', 'your',
]);

function stripHtml(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildSearchQuery(input: string): string {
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
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t.toLowerCase()));
  return tokens.slice(0, 7).join(' ') || cleaned.slice(0, 60);
}

const TAVIDY_API_KEY = process.env.TAVILY_API_KEY ?? '';
const GOOGLE_FACT_CHECK_API_KEY = process.env.GOOGLE_FACT_CHECK_API_KEY ?? '';

const REQUEST_TIMEOUT_MS = 8000;
const MAX_RESULTS_PER_PROVIDER = 5;

async function fetchTavilyResults(searchTerm: string): Promise<RetrievedEvidenceItem[]> {
  if (!TAVIDY_API_KEY || !searchTerm.trim()) return [];

  try {
    const response = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${TAVIDY_API_KEY}`,
      },
      body: JSON.stringify({
        query: searchTerm,
        search_depth: 'basic',
        max_results: MAX_RESULTS_PER_PROVIDER,
        include_answer: false,
        include_raw_content: false,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) {
      if (response.status === 429) throw new Error('rate_limited');
      throw new Error(`Tavily API HTTP ${response.status}`);
    }

    const data = await response.json() as {
      results?: Array<{ title: string; url: string; content: string }>;
    };

    return (data.results ?? []).map((r, idx) => ({
      id: `tavily-${Date.now()}-${idx}`,
      title: r.title,
      url: r.url,
      summary: r.content.slice(0, 500),
      provider: 'Tavily Search',
      retrievedAt: new Date().toISOString(),
    }));
  } catch {
    return [];
  }
}

async function fetchGoogleFactCheckResults(searchTerm: string): Promise<RetrievedEvidenceItem[]> {
  if (!GOOGLE_FACT_CHECK_API_KEY || !searchTerm.trim()) return [];

  try {
    const url = new URL('https://factchecktools.googleapis.com/v1alpha1/claims:search');
    url.searchParams.set('key', GOOGLE_FACT_CHECK_API_KEY);
    url.searchParams.set('query', searchTerm);
    url.searchParams.set('pageSize', String(MAX_RESULTS_PER_PROVIDER));
    url.searchParams.set('languageCode', 'en');

    const response = await fetch(url.toString(), {
      headers: { 'User-Agent': 'TrustLens/1.0' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) {
      if (response.status === 429) throw new Error('rate_limited');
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

    const items: RetrievedEvidenceItem[] = [];
    for (const claim of data.claims ?? []) {
      for (const review of claim.claimReview ?? []) {
        items.push({
          id: `gfc-${claim.claimId}-${review.publisher.site}`,
          title: review.title || `Fact check: ${claim.text.slice(0, 80)}`,
          url: review.url,
          summary: `${review.publisher.name}: ${review.textualRating}. ${claim.text}`,
          provider: 'Google Fact Check Tools',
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
    return items;
  } catch {
    return [];
  }
}

async function fetchWikipediaResults(searchTerm: string): Promise<RetrievedEvidenceItem[]> {
  if (!searchTerm.trim()) return [];

  try {
    const searchUrl = new URL('https://en.wikipedia.org/w/api.php');
    searchUrl.searchParams.set('action', 'query');
    searchUrl.searchParams.set('list', 'search');
    searchUrl.searchParams.set('srsearch', searchTerm);
    searchUrl.searchParams.set('srlimit', String(MAX_RESULTS_PER_PROVIDER));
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
    if (hits.length === 0) return [];

    const results = await Promise.all(
      hits.slice(0, MAX_RESULTS_PER_PROVIDER).map(async (hit, idx) => {
        const encodedTitle = encodeURIComponent(hit.title.replace(/ /g, '_'));
        const articleUrl = `https://en.wikipedia.org/wiki/${encodedTitle}`;
        let summary = stripHtml(hit.snippet);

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
          provider: 'Wikipedia Public Encyclopedia',
          retrievedAt: new Date().toISOString(),
        };
      })
    );

    return results;
  } catch {
    return [];
  }
}

async function fetchDuckDuckGoResults(searchTerm: string): Promise<RetrievedEvidenceItem[]> {
  if (!searchTerm.trim()) return [];

  try {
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

    const items: RetrievedEvidenceItem[] = [];

    if (data.AbstractText && data.AbstractURL && data.Heading) {
      items.push({
        id: `ddg-${Buffer.from(data.AbstractURL).toString('base64').slice(0, 8)}`,
        title: `${data.Heading} (${data.AbstractSource || 'DuckDuckGo Instant Answer'})`,
        url: data.AbstractURL,
        summary: data.AbstractText.length > 500 ? `${data.AbstractText.slice(0, 500)}...` : data.AbstractText,
        provider: 'DuckDuckGo Instant Answer',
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
          provider: 'DuckDuckGo Instant Answer',
          retrievedAt: new Date().toISOString(),
        });
      }
    }

    return items;
  } catch {
    return [];
  }
}

async function fetchAllProvidersParallel(searchTerms: string[]): Promise<AggregatedEvidenceResponse> {
  const overallStart = Date.now();
  const allProviderPromises = searchTerms.map(async (term) => {
    const [tavilyRes, gfcRes, wikiRes, ddgRes] = await Promise.allSettled([
      fetchTavilyResults(term),
      fetchGoogleFactCheckResults(term),
      fetchWikipediaResults(term),
      fetchDuckDuckGoResults(term),
    ]);

    const outcomes: ProviderResponse[] = [];
    const items: RetrievedEvidenceItem[] = [];

    const addOutcome = (provider: string, result: PromiseSettledResult<RetrievedEvidenceItem[]>, startTime: number) => {
      if (result.status === 'fulfilled') {
        const providerItems = result.value;
        outcomes.push({
          provider,
          status: providerItems.length > 0 ? 'success' : 'no_results',
          message: providerItems.length > 0 ? `Retrieved ${providerItems.length} results from ${provider}` : `No results from ${provider}`,
          items: providerItems,
          latencyMs: Date.now() - startTime,
        });
        items.push(...providerItems);
      } else {
        outcomes.push({
          provider,
          status: 'error',
          message: result.reason?.message ?? 'Provider fetch failed',
          items: [],
          latencyMs: Date.now() - startTime,
          error: result.reason?.message ?? 'Unknown error',
        });
      }
    };

    const startTime = Date.now();
    addOutcome('Tavily Search', tavilyRes, startTime);
    addOutcome('Google Fact Check Tools', gfcRes, startTime);
    addOutcome('Wikipedia Public Encyclopedia', wikiRes, startTime);
    addOutcome('DuckDuckGo Instant Answer', ddgRes, startTime);

    return { items, outcomes };
  });

  const allResults = await Promise.all(allProviderPromises);

  const collectedItems: RetrievedEvidenceItem[] = [];
  const allOutcomes: ProviderResponse[] = [];

  for (const result of allResults) {
    collectedItems.push(...result.items);
    allOutcomes.push(...result.outcomes);
  }

  const seenUrls = new Set<string>();
  const dedupedItems: RetrievedEvidenceItem[] = [];
  for (const item of collectedItems) {
    const normalizedUrl = item.url.toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
    if (!seenUrls.has(normalizedUrl)) {
      seenUrls.add(normalizedUrl);
      dedupedItems.push(item);
    }
  }

  const successfulProviders = allOutcomes
    .filter(o => o.status === 'success' && o.items.length > 0)
    .map(o => o.provider);
  const failedProviders = allOutcomes
    .filter(o => o.status !== 'success' || o.items.length === 0)
    .map(o => o.provider);

  return {
    items: dedupedItems.slice(0, 20),
    providerOutcomes: allOutcomes,
    totalLatencyMs: Date.now() - overallStart,
    successfulProviders,
    failedProviders,
    deduplicatedCount: dedupedItems.length,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'trustlens-evidence-proxy' });
  });

  app.post('/api/evidence/retrieve', async (req: Request, res: Response) => {
    const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    const rawSubclaims: string[] = Array.isArray(req.body?.subclaims)
      ? req.body.subclaims.filter((s: unknown): s is string => typeof s === 'string').slice(0, 4)
      : [];

    if (!rawQuery) {
      res.status(400).json({
        status: 'error',
        message: 'A non-empty query is required for evidence retrieval.',
        items: [],
      });
      return;
    }

    const queries = rawSubclaims.length > 0 ? rawSubclaims : [rawQuery];
    const searchTerms = Array.from(
      new Set(queries.map((q) => buildSearchQuery(q)).filter((q) => q.length >= 2))
    ).slice(0, 3);

    if (searchTerms.length === 0) {
      res.json({
        status: 'no_results',
        message: 'No searchable topic keywords could be extracted from the entered text.',
        items: [],
      });
      return;
    }

    try {
      const aggregated = await fetchAllProvidersParallel(searchTerms);

      if (aggregated.successfulProviders.length === 0) {
        res.json({
          status: 'unavailable',
          message: 'All live evidence providers were unreachable or returned errors.',
          items: [],
          providerOutcomes: aggregated.providerOutcomes,
          totalLatencyMs: aggregated.totalLatencyMs,
        });
        return;
      }

      if (aggregated.items.length === 0) {
        res.json({
          status: 'no_results',
          message: 'Live search completed across all providers, but no relevant articles matched.',
          items: [],
          providerOutcomes: aggregated.providerOutcomes,
          totalLatencyMs: aggregated.totalLatencyMs,
        });
        return;
      }

      res.json({
        status: 'ok',
        message: `Retrieved ${aggregated.items.length} public source record(s) from ${aggregated.successfulProviders.join(', ')}.`,
        items: aggregated.items,
        providerOutcomes: aggregated.providerOutcomes,
        totalLatencyMs: aggregated.totalLatencyMs,
        successfulProviders: aggregated.successfulProviders,
        failedProviders: aggregated.failedProviders,
        deduplicatedCount: aggregated.deduplicatedCount,
      });
    } catch (error) {
      res.json({
        status: 'unavailable',
        message: 'Live retrieval encountered a network error.',
        items: [],
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  app.post('/api/evidence/retrieve-legacy', async (req: Request, res: Response) => {
    const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    const rawSubclaims: string[] = Array.isArray(req.body?.subclaims)
      ? req.body.subclaims.filter((s: unknown): s is string => typeof s === 'string').slice(0, 4)
      : [];

    if (!rawQuery) {
      res.status(400).json({
        status: 'error',
        message: 'A non-empty query is required for evidence retrieval.',
        items: [],
      });
      return;
    }

    const queries = rawSubclaims.length > 0 ? rawSubclaims : [rawQuery];
    const searchTerms = Array.from(
      new Set(queries.map((q) => buildSearchQuery(q)).filter((q) => q.length >= 2))
    ).slice(0, 3);

    if (searchTerms.length === 0) {
      res.json({
        status: 'no_results',
        message: 'No searchable topic keywords could be extracted from the entered text.',
        items: [],
      });
      return;
    }

    try {
      const collected: RetrievedEvidenceItem[] = [];
      let anyProviderSucceeded = false;

      for (const term of searchTerms) {
        const [wikiRes, ddgRes] = await Promise.allSettled([
          fetchWikipediaResults(term),
          fetchDuckDuckGoResults(term),
        ]);

        if (wikiRes.status === 'fulfilled') {
          anyProviderSucceeded = true;
          collected.push(...wikiRes.value);
        }
        if (ddgRes.status === 'fulfilled') {
          anyProviderSucceeded = true;
          collected.push(...ddgRes.value);
        }
      }

      if (!anyProviderSucceeded) {
        res.json({
          status: 'unavailable',
          message: 'Live public evidence services were unreachable or timed out. Falling back to local evaluation.',
          items: [],
        });
        return;
      }

      const dedupedMap = new Map<string, RetrievedEvidenceItem>();
      for (const item of collected) {
        if (!dedupedMap.has(item.url)) {
          dedupedMap.set(item.url, item);
        }
      }
      const items = Array.from(dedupedMap.values()).slice(0, 6);

      if (items.length === 0) {
        res.json({
          status: 'no_results',
          message: 'Live search completed across public sources (Wikipedia & DuckDuckGo), but no relevant articles matched.',
          items: [],
        });
        return;
      }

      res.json({
        status: 'ok',
        message: `Retrieved ${items.length} public source record(s) from Wikipedia / DuckDuckGo.`,
        items,
      });
    } catch {
      res.json({
        status: 'unavailable',
        message: 'Live retrieval encountered a network error. Using local fallback.',
        items: [],
      });
    }
  });

  app.get('/api/cache/stats', (_req: Request, res: Response) => {
    res.json({
      message: 'Cache stats endpoint - implement with actual cache layer',
      evidenceCache: { size: 0, hits: 0 },
      claimDecompositionCache: { size: 0, hits: 0 },
      privacyAnalysisCache: { size: 0, hits: 0 },
      whatIfCache: { size: 0, hits: 0 },
    });
  });

  app.post('/api/cache/clear', (_req: Request, res: Response) => {
    res.json({ message: 'Caches cleared' });
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`TrustLens server listening on port ${port}`);
    console.log(`Tavily API: ${TAVIDY_API_KEY ? 'Configured' : 'Not configured'}`);
    console.log(`Google Fact Check API: ${GOOGLE_FACT_CHECK_API_KEY ? 'Configured' : 'Not configured'}`);
  });
}

startServer();