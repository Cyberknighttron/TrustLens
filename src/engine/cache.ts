export interface CacheKey {
  type: 'evidence' | 'claim_decomposition' | 'privacy_analysis' | 'what_if';
  query: string;
  subclaims?: string;
  providers?: string;
  [key: string]: string | undefined;
}

export interface CacheEntry<T> {
  key: CacheKey;
  value: T;
  createdAt: number;
  expiresAt: number;
  hits: number;
}

const DEFAULT_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_SIZE = 500;

class LRUCache<T> {
  private cache = new Map<string, CacheEntry<T>>();
  private accessOrder: string[] = [];

  private generateKey(key: CacheKey): string {
    return `${key.type}:${key.query}:${key.subclaims ?? ''}:${key.providers ?? ''}`;
  }

  private evictIfNeeded(): void {
    while (this.cache.size >= MAX_CACHE_SIZE) {
      const oldestKey = this.accessOrder.shift();
      if (oldestKey) {
        this.cache.delete(oldestKey);
      } else {
        break;
      }
    }
  }

  private isExpired(entry: CacheEntry<T>): boolean {
    return Date.now() > entry.expiresAt;
  }

  get(key: CacheKey): T | null {
    const cacheKey = this.generateKey(key);
    const entry = this.cache.get(cacheKey);

    if (!entry) return null;
    if (this.isExpired(entry)) {
      this.cache.delete(cacheKey);
      this.accessOrder = this.accessOrder.filter(k => k !== cacheKey);
      return null;
    }

    entry.hits++;
    this.accessOrder = this.accessOrder.filter(k => k !== cacheKey);
    this.accessOrder.push(cacheKey);

    return entry.value;
  }

  set(key: CacheKey, value: T, ttlMs: number = DEFAULT_TTL_MS): void {
    const cacheKey = this.generateKey(key);
    const now = Date.now();

    if (this.cache.has(cacheKey)) {
      this.accessOrder = this.accessOrder.filter(k => k !== cacheKey);
    } else {
      this.evictIfNeeded();
    }

    this.cache.set(cacheKey, {
      key,
      value,
      createdAt: now,
      expiresAt: now + ttlMs,
      hits: 0,
    });
    this.accessOrder.push(cacheKey);
  }

  delete(key: CacheKey): boolean {
    const cacheKey = this.generateKey(key);
    const deleted = this.cache.delete(cacheKey);
    if (deleted) {
      this.accessOrder = this.accessOrder.filter(k => k !== cacheKey);
    }
    return deleted;
  }

  clear(): void {
    this.cache.clear();
    this.accessOrder = [];
  }

  size(): number {
    return this.cache.size;
  }

  stats(): { size: number; keys: string[]; totalHits: number } {
    let totalHits = 0;
    for (const entry of this.cache.values()) {
      totalHits += entry.hits;
    }
    return {
      size: this.cache.size,
      keys: Array.from(this.cache.keys()),
      totalHits,
    };
  }

  cleanup(): number {
    let removed = 0;
    const now = Date.now();
    for (const [key, entry] of this.cache.entries()) {
      if (now > entry.expiresAt) {
        this.cache.delete(key);
        this.accessOrder = this.accessOrder.filter(k => k !== key);
        removed++;
      }
    }
    return removed;
  }
}

export const queryCache = new LRUCache<unknown>();

export const evidenceCache = new LRUCache<import('../types/providers').AggregatedEvidence>();

export const claimDecompositionCache = new LRUCache<string[]>();
export const privacyAnalysisCache = new LRUCache<unknown>();
export const whatIfCache = new LRUCache<unknown>();

export function createCacheKey(type: CacheKey['type'], parts: Record<string, string>): CacheKey {
  return {
    type,
    query: parts.query ?? '',
    subclaims: parts.subclaims,
    providers: parts.providers,
  };
}

export function normalizeQuery(query: string): string {
  return query
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 200);
}

export function getCacheStats() {
  return {
    evidence: queryCache.stats(),
    claimDecomposition: claimDecompositionCache.stats(),
    privacyAnalysis: privacyAnalysisCache.stats(),
    whatIf: whatIfCache.stats(),
  };
}

export function clearAllCaches(): void {
  queryCache.clear();
  claimDecompositionCache.clear();
  privacyAnalysisCache.clear();
  whatIfCache.clear();
}

setInterval(() => {
  queryCache.cleanup();
  claimDecompositionCache.cleanup();
  privacyAnalysisCache.cleanup();
  whatIfCache.cleanup();
}, 5 * 60 * 1000);