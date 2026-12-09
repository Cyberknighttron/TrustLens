import { randomUUID } from 'node:crypto';
import type { Application, Request, Response } from 'express';
import type {
  AiLanguageModelProvider,
  ClaimUnderstanding,
  ProviderExecutionContext,
  ProviderOutcome,
} from '../../src/types/providers';

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

interface ClaimRequestLimiterOptions {
  requestsPerWindow?: number;
  windowMs?: number;
  maxConcurrent?: number;
}

interface ClaimUnderstandingRouteOptions {
  requestTimeoutMs?: number;
}

type ClaimRequestLease =
  | { allowed: true; release: () => void }
  | {
      allowed: false;
      reason: 'rate_limit' | 'concurrency_limit';
      retryAfterSeconds: number;
    };

// This in-memory limiter applies to one server process, not a distributed deployment.
export class InMemoryClaimRequestLimiter {
  private readonly buckets = new Map<string, RateLimitBucket>();
  private readonly requestsPerWindow: number;
  private readonly windowMs: number;
  private readonly maxConcurrent: number;
  private activeRequests = 0;
  private readonly cleanupTimer: NodeJS.Timeout;

  constructor(options: ClaimRequestLimiterOptions = {}) {
    this.requestsPerWindow = options.requestsPerWindow ?? 10;
    this.windowMs = options.windowMs ?? 60_000;
    this.maxConcurrent = options.maxConcurrent ?? 4;
    this.cleanupTimer = setInterval(
      () => this.removeExpiredBuckets(),
      this.windowMs
    );
    this.cleanupTimer.unref();
  }

  acquire(clientId: string): ClaimRequestLease {
    const now = Date.now();
    this.removeExpiredBuckets(now);

    if (this.activeRequests >= this.maxConcurrent) {
      return {
        allowed: false,
        reason: 'concurrency_limit',
        retryAfterSeconds: 1,
      };
    }

    let bucket = this.buckets.get(clientId);
    if (!bucket) {
      bucket = { count: 0, resetAt: now + this.windowMs };
      this.buckets.set(clientId, bucket);
    }

    if (bucket.count >= this.requestsPerWindow) {
      return {
        allowed: false,
        reason: 'rate_limit',
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((bucket.resetAt - now) / 1000)
        ),
      };
    }

    bucket.count += 1;
    this.activeRequests += 1;
    let released = false;

    return {
      allowed: true,
      release: () => {
        if (released) return;
        released = true;
        this.activeRequests = Math.max(0, this.activeRequests - 1);
      },
    };
  }

  dispose(): void {
    clearInterval(this.cleanupTimer);
    this.buckets.clear();
  }

  private removeExpiredBuckets(now = Date.now()): void {
    for (const [clientId, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(clientId);
    }
  }
}

function rateLimitedOutcome(
  retryAfterSeconds: number
): ProviderOutcome<ClaimUnderstanding> {
  return {
    providerId: 'gemini',
    status: 'rate_limited',
    items: [],
    completedAt: new Date().toISOString(),
    errorCode: 'GEMINI_RATE_LIMITED',
    retryAfterMs: retryAfterSeconds * 1000,
  };
}

function failedOutcome(): ProviderOutcome<ClaimUnderstanding> {
  return {
    providerId: 'gemini',
    status: 'error',
    items: [],
    completedAt: new Date().toISOString(),
    errorCode: 'GEMINI_REQUEST_FAILED',
  };
}

export function registerClaimUnderstandingRoute(
  app: Application,
  provider: AiLanguageModelProvider,
  limiter: InMemoryClaimRequestLimiter,
  options: ClaimUnderstandingRouteOptions = {}
): void {
  const requestTimeoutMs = options.requestTimeoutMs ?? 10_000;

  app.post('/api/claim/understand', async (req: Request, res: Response) => {
    const claim =
      typeof req.body?.claim === 'string' ? req.body.claim.trim() : '';

    if (!claim || claim.length > 4000) {
      const invalidRequest: ProviderOutcome<ClaimUnderstanding> = {
        providerId: 'gemini',
        status: 'error',
        items: [],
        completedAt: new Date().toISOString(),
        errorCode: 'GEMINI_INVALID_CLAIM',
      };
      res.status(claim ? 413 : 400).json(invalidRequest);
      return;
    }

    const clientId = req.ip || req.socket.remoteAddress || 'unknown';
    const lease = limiter.acquire(clientId);
    if (!lease.allowed) {
      res
        .set('Retry-After', String(lease.retryAfterSeconds))
        .status(429)
        .json(rateLimitedOutcome(lease.retryAfterSeconds));
      return;
    }

    const controller = new AbortController();
    let timedOut = false;
    const requestTimeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, requestTimeoutMs);
    let abortReject: (error: Error) => void = () => undefined;
    const aborted = new Promise<never>((_resolve, reject) => {
      abortReject = reject;
    });
    const rejectOnAbort = () => abortReject(new Error('Request aborted.'));
    const abortOnRequest = () => controller.abort();
    const abortOnResponseClose = () => {
      if (!res.writableEnded) controller.abort();
    };
    controller.signal.addEventListener('abort', rejectOnAbort, { once: true });
    req.on('aborted', abortOnRequest);
    res.on('close', abortOnResponseClose);

    try {
      const context: ProviderExecutionContext = {
        requestId: randomUUID(),
        signal: controller.signal,
        deadlineAt: Date.now() + requestTimeoutMs,
      };
      const result = await Promise.race([
        provider.understandClaim({ claim }, context),
        aborted,
      ]);
      if (!res.headersSent && !res.destroyed) {
        if (result.status === 'rate_limited') {
          const retryAfterSeconds = Math.max(
            1,
            Math.ceil((result.retryAfterMs ?? 1000) / 1000)
          );
          res
            .set('Retry-After', String(retryAfterSeconds))
            .status(429)
            .json(result);
        } else {
          res.json(result);
        }
      }
    } catch {
      if (timedOut && !res.headersSent && !res.destroyed) {
        res.json({
          providerId: 'gemini',
          status: 'error',
          items: [],
          completedAt: new Date().toISOString(),
          errorCode: 'GEMINI_TIMEOUT',
        } satisfies ProviderOutcome<ClaimUnderstanding>);
      } else if (!res.headersSent && !res.destroyed) {
        res.status(500).json(failedOutcome());
      }
    } finally {
      clearTimeout(requestTimeout);
      controller.signal.removeEventListener('abort', rejectOnAbort);
      req.off('aborted', abortOnRequest);
      res.off('close', abortOnResponseClose);
      lease.release();
    }
  });
}
