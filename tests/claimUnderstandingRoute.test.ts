import { createServer, type Server } from 'node:http';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  AiLanguageModelProvider,
  ClaimUnderstanding,
  ProviderExecutionContext,
  ProviderOutcome,
} from '../src/types/providers';
import {
  InMemoryClaimRequestLimiter,
  registerClaimUnderstandingRoute,
} from '../server/providers/claimUnderstandingRoute';

const successOutcome: ProviderOutcome<ClaimUnderstanding> = {
  providerId: 'gemini',
  status: 'success',
  items: [{ subclaims: ['The policy retains data for 30 days.'], language: 'en' }],
  completedAt: new Date(0).toISOString(),
};

interface RunningServer {
  server: Server;
  limiter: InMemoryClaimRequestLimiter;
  url: string;
}

const runningServers: RunningServer[] = [];

async function startTestServer(
  provider: AiLanguageModelProvider,
  options: {
    requestsPerWindow?: number;
    windowMs?: number;
    maxConcurrent?: number;
    requestTimeoutMs?: number;
  } = {}
): Promise<RunningServer> {
  const app = express();
  app.use(express.json({ limit: '64kb' }));
  const limiter = new InMemoryClaimRequestLimiter(options);
  registerClaimUnderstandingRoute(app, provider, limiter, {
    requestTimeoutMs: options.requestTimeoutMs,
  });
  const server = createServer(app);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Test server did not bind to a TCP port.');
  }

  const running = {
    server,
    limiter,
    url: `http://127.0.0.1:${address.port}/api/claim/understand`,
  };
  runningServers.push(running);
  return running;
}

async function postClaim(url: string, signal?: AbortSignal): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ claim: 'The policy retains data for 30 days.' }),
    signal,
  });
}

function provider(
  implementation: (
    claim: string,
    context: ProviderExecutionContext
  ) => Promise<ProviderOutcome<ClaimUnderstanding>>
): AiLanguageModelProvider {
  return {
    id: 'gemini',
    understandClaim: vi.fn(({ claim }, context) =>
      implementation(claim, context)
    ),
  };
}

afterEach(async () => {
  await Promise.all(
    runningServers.splice(0).map(
      ({ server, limiter }) =>
        new Promise<void>((resolve) => {
          server.close(() => {
            limiter.dispose();
            resolve();
          });
        })
    )
  );
});

describe('claim understanding request protection', () => {
  it('keeps rate-limit buckets separate for different clients', () => {
    const limiter = new InMemoryClaimRequestLimiter({
      requestsPerWindow: 1,
      maxConcurrent: 2,
    });

    try {
      const firstClient = limiter.acquire('client-a');
      expect(firstClient.allowed).toBe(true);
      if (firstClient.allowed) firstClient.release();
      expect(limiter.acquire('client-a')).toMatchObject({
        allowed: false,
        reason: 'rate_limit',
      });

      const secondClient = limiter.acquire('client-b');
      expect(secondClient.allowed).toBe(true);
      if (secondClient.allowed) secondClient.release();
    } finally {
      limiter.dispose();
    }
  });

  it('returns HTTP 429 with Retry-After when a client exceeds its rate limit', async () => {
    const understandClaim = provider(async () => successOutcome);
    const { url } = await startTestServer(understandClaim, {
      requestsPerWindow: 2,
      windowMs: 60_000,
      maxConcurrent: 2,
    });

    expect((await postClaim(url)).status).toBe(200);
    expect((await postClaim(url)).status).toBe(200);
    const limited = await postClaim(url);

    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('60');
    expect(await limited.json()).toMatchObject({
      providerId: 'gemini',
      status: 'rate_limited',
      errorCode: 'GEMINI_RATE_LIMITED',
      items: [],
    });
    expect(understandClaim.understandClaim).toHaveBeenCalledTimes(2);
  });

  it('maps a provider rate limit to HTTP 429', async () => {
    const understandClaim = provider(async () => ({
      providerId: 'gemini',
      status: 'rate_limited',
      items: [],
      completedAt: new Date(0).toISOString(),
      errorCode: 'GEMINI_RATE_LIMITED',
      retryAfterMs: 2500,
    }));
    const { url } = await startTestServer(understandClaim);

    const response = await postClaim(url);
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('3');
    expect(await response.json()).toMatchObject({
      status: 'rate_limited',
      retryAfterMs: 2500,
    });
  });

  it('limits concurrent requests and releases the slot after success', async () => {
    let finishFirst: (() => void) | undefined;
    let signalStarted: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      signalStarted = resolve;
    });
    let calls = 0;
    const understandClaim = provider(async () => {
      calls += 1;
      if (calls === 1) {
        signalStarted?.();
        await new Promise<void>((resolve) => {
          finishFirst = resolve;
        });
      }
      return successOutcome;
    });
    const { url } = await startTestServer(understandClaim, {
      maxConcurrent: 1,
    });

    const firstRequest = postClaim(url);
    await started;
    const limited = await postClaim(url);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('1');

    finishFirst?.();
    expect((await (await firstRequest).json()).status).toBe('success');
    expect((await postClaim(url)).status).toBe(200);
    expect(calls).toBe(2);
  });

  it('releases the concurrency slot when the provider throws', async () => {
    let calls = 0;
    const understandClaim = provider(async () => {
      calls += 1;
      if (calls === 1) throw new Error('private provider error');
      return successOutcome;
    });
    const { url } = await startTestServer(understandClaim, {
      maxConcurrent: 1,
    });

    const failed = await postClaim(url);
    expect(failed.status).toBe(500);
    expect(await failed.json()).toMatchObject({
      status: 'error',
      errorCode: 'GEMINI_REQUEST_FAILED',
    });
    expect((await postClaim(url)).status).toBe(200);
    expect(calls).toBe(2);
  });

  it('releases the concurrency slot when the request times out', async () => {
    let calls = 0;
    const understandClaim = provider(async () => {
      calls += 1;
      if (calls === 1) return new Promise(() => undefined);
      return successOutcome;
    });
    const { url } = await startTestServer(understandClaim, {
      maxConcurrent: 1,
      requestTimeoutMs: 10,
    });

    const timedOut = await postClaim(url);
    expect(timedOut.status).toBe(200);
    expect(await timedOut.json()).toMatchObject({
      status: 'error',
      errorCode: 'GEMINI_TIMEOUT',
    });
    expect((await postClaim(url)).status).toBe(200);
    expect(calls).toBe(2);
  });

  it('aborts provider work and releases the slot when the client cancels', async () => {
    let signalStarted: (() => void) | undefined;
    let signalAborted: (() => void) | undefined;
    let calls = 0;
    const started = new Promise<void>((resolve) => {
      signalStarted = resolve;
    });
    const aborted = new Promise<void>((resolve) => {
      signalAborted = resolve;
    });
    const understandClaim = provider((_claim, context) => {
      calls += 1;
      if (calls > 1) return Promise.resolve(successOutcome);
      signalStarted?.();
      context.signal.addEventListener('abort', () => signalAborted?.(), {
        once: true,
      });
      return new Promise(() => undefined);
    });
    const { url } = await startTestServer(understandClaim, {
      maxConcurrent: 1,
    });
    const controller = new AbortController();
    const cancelledRequest = postClaim(url, controller.signal).catch(() => undefined);
    await started;
    controller.abort();
    await cancelledRequest;
    await aborted;
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect((await postClaim(url)).status).toBe(200);
    expect(calls).toBe(2);
  });
});
