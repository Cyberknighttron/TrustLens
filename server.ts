import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  InMemoryClaimRequestLimiter,
  registerClaimUnderstandingRoute,
} from './server/providers/claimUnderstandingRoute';
import { loadServerProviderConfiguration } from './server/providers/config';
import {
  EvidenceRetrievalProviderError,
  parseRetryAfterMs,
  providerHttpError,
  registerEvidenceRetrievalRoute,
  withProviderTimeout,
} from './server/providers/evidenceRetrieval';
import type {
  LegacyEvidenceProvider,
  RetrievedEvidenceItem,
} from './server/providers/evidenceRetrieval';
import { GeminiClaimUnderstandingProvider } from './server/providers/geminiClaimUnderstanding';
import { GoogleFactCheckProvider } from './server/providers/googleFactCheck';
import { TavilySearchProvider } from './server/providers/tavilySearch';
import type { ProviderExecutionContext } from './src/types/providers';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const EVIDENCE_REQUEST_TIMEOUT_MS = 6000;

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

async function fetchWikipediaResults(
  searchTerm: string,
  context: ProviderExecutionContext
): Promise<RetrievedEvidenceItem[]> {
  if (!searchTerm.trim()) return [];
  const url = new URL('https://en.wikipedia.org/w/api.php');
  url.searchParams.set('action', 'query');
  url.searchParams.set('list', 'search');
  url.searchParams.set('srsearch', searchTerm);
  url.searchParams.set('srlimit', '3');
  url.searchParams.set('format', 'json');

  const hits = await withProviderTimeout(
    'wikipedia',
    context,
    4500,
    async (signal) => {
      const response = await fetch(url.toString(), {
        headers: { 'User-Agent': 'TrustLensPrototype/1.0 (College Project)' },
        signal,
      });
      if (!response.ok) {
        throw providerHttpError(
          'wikipedia',
          response.status,
          parseRetryAfterMs(response.headers.get('Retry-After'))
        );
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new EvidenceRetrievalProviderError(
          'error',
          'WIKIPEDIA_INVALID_RESPONSE'
        );
      }
      if (!isRecord(payload) || !isRecord(payload.query) ||
        !Array.isArray(payload.query.search)) {
        throw new EvidenceRetrievalProviderError(
          'error',
          'WIKIPEDIA_INVALID_RESPONSE'
        );
      }

      const results: Array<{ pageid: number; title: string; snippet: string }> = [];
      for (const hit of payload.query.search) {
        if (
          !isRecord(hit) ||
          typeof hit.pageid !== 'number' ||
          !Number.isSafeInteger(hit.pageid) ||
          typeof hit.title !== 'string' ||
          !hit.title.trim() ||
          hit.title.length > 1000 ||
          typeof hit.snippet !== 'string' ||
          hit.snippet.length > 8000
        ) {
          throw new EvidenceRetrievalProviderError(
            'error',
            'WIKIPEDIA_INVALID_RESPONSE'
          );
        }
        results.push({
          pageid: hit.pageid,
          title: hit.title,
          snippet: hit.snippet,
        });
      }
      return results;
    }
  );
  const retrievedAt = new Date().toISOString();

  // Fetch fuller summary for top 2 hits via REST summary API when available
  const results = await Promise.all(
    hits.map(async (hit, idx) => {
      const encodedTitle = encodeURIComponent(hit.title.replace(/ /g, '_'));
      const articleUrl = `https://en.wikipedia.org/wiki/${encodedTitle}`;
      let summary = stripHtml(hit.snippet);

      if (idx < 2) {
        try {
          const sumJson = await withProviderTimeout(
            'wikipedia',
            context,
            3000,
            async (signal) => {
              const summaryResponse = await fetch(
                `https://en.wikipedia.org/api/rest_v1/page/summary/${encodedTitle}`,
                {
                  headers: {
                    'User-Agent': 'TrustLensPrototype/1.0 (College Project)',
                  },
                  signal,
                }
              );
              if (!summaryResponse.ok) return null;
              return await summaryResponse.json() as unknown;
            }
          );
          if (
            isRecord(sumJson) &&
            typeof sumJson.extract === 'string' &&
            sumJson.extract.trim().length > summary.length
          ) {
            summary = sumJson.extract.trim().slice(0, 360);
            if (sumJson.extract.trim().length > 360) summary += '...';
          }
        } catch (error) {
          if (context.signal.aborted) throw error;
          // Retain search snippet if summary call fails.
        }
      }

      return {
        id: `LIVE-WIKI-${hit.pageid}`,
        title: hit.title,
        url: articleUrl,
        summary,
        provider: 'Wikipedia Public Encyclopedia',
        retrievedAt,
      };
    })
  );

  return results;
}

async function fetchDuckDuckGoResult(
  searchTerm: string,
  context: ProviderExecutionContext
): Promise<RetrievedEvidenceItem[]> {
  if (!searchTerm.trim()) return [];
  const url = new URL('https://api.duckduckgo.com/');
  url.searchParams.set('q', searchTerm);
  url.searchParams.set('format', 'json');
  url.searchParams.set('no_html', '1');
  url.searchParams.set('skip_disambig', '1');

  const data = await withProviderTimeout(
    'duckduckgo',
    context,
    4000,
    async (signal) => {
      const response = await fetch(url.toString(), {
        headers: { 'User-Agent': 'TrustLensPrototype/1.0 (College Project)' },
        signal,
      });
      if (!response.ok) {
        throw providerHttpError(
          'duckduckgo',
          response.status,
          parseRetryAfterMs(response.headers.get('Retry-After'))
        );
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new EvidenceRetrievalProviderError(
          'error',
          'DUCKDUCKGO_INVALID_RESPONSE'
        );
      }
      if (!isRecord(payload)) {
        throw new EvidenceRetrievalProviderError(
          'error',
          'DUCKDUCKGO_INVALID_RESPONSE'
        );
      }
      for (const key of ['Heading', 'AbstractText', 'AbstractURL', 'AbstractSource']) {
        if (payload[key] !== undefined && typeof payload[key] !== 'string') {
          throw new EvidenceRetrievalProviderError(
            'error',
            'DUCKDUCKGO_INVALID_RESPONSE'
          );
        }
      }
      return payload;
    }
  );

  if (
    typeof data.AbstractText === 'string' &&
    data.AbstractText &&
    typeof data.AbstractURL === 'string' &&
    data.AbstractURL &&
    typeof data.Heading === 'string' &&
    data.Heading
  ) {
    const trimmedSummary =
      data.AbstractText.length > 360
        ? `${data.AbstractText.slice(0, 360)}...`
        : data.AbstractText;

    return [
      {
        id: `LIVE-DDG-${Buffer.from(data.AbstractURL).toString('base64').slice(0, 8)}`,
        title: `${data.Heading} (${
          typeof data.AbstractSource === 'string' && data.AbstractSource
            ? data.AbstractSource
            : 'DuckDuckGo Instant Answer'
        })`,
        url: data.AbstractURL,
        summary: trimmedSummary,
        provider: 'DuckDuckGo Instant Answer',
        retrievedAt: new Date().toISOString(),
      },
    ];
  }

  return [];
}

async function startServer() {
  const app = express();
  const providerConfiguration = loadServerProviderConfiguration();
  const geminiProvider = new GeminiClaimUnderstandingProvider(
    providerConfiguration.gemini
  );
  const tavilyProvider = new TavilySearchProvider(providerConfiguration.tavily);
  const googleFactCheckProvider = new GoogleFactCheckProvider(
    providerConfiguration.googleFactCheck
  );
  const legacyEvidenceProviders: LegacyEvidenceProvider[] = [
    { id: 'wikipedia', search: fetchWikipediaResults },
    { id: 'duckduckgo', search: fetchDuckDuckGoResult },
  ];
  const claimRequestLimiter = new InMemoryClaimRequestLimiter();
  // Per process: 10 requests per IP per minute and at most 4 concurrent retrievals.
  const evidenceRetrievalLimiter = new InMemoryClaimRequestLimiter({
    requestsPerWindow: 10,
    windowMs: 60_000,
    maxConcurrent: 4,
  });
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'trustlens-evidence-proxy' });
  });

  registerClaimUnderstandingRoute(app, geminiProvider, claimRequestLimiter);
  registerEvidenceRetrievalRoute(
    app,
    {
      tavily: tavilyProvider,
      legacy: legacyEvidenceProviders,
      factCheck: googleFactCheckProvider,
    },
    evidenceRetrievalLimiter,
    EVIDENCE_REQUEST_TIMEOUT_MS
  );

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
  });
}

startServer();
