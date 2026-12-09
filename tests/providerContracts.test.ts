import { describe, expect, it } from 'vitest';
import {
  isClaimUnderstanding,
  isExternalFactCheckRecord,
  isSearchEvidence,
  parseProviderOutcome,
  SearchEvidence,
} from '../src/types/providers';

const evidence: SearchEvidence = {
  id: 'tavily-1',
  providerId: 'tavily',
  providerRecordId: 'source-1',
  title: 'Search result',
  url: 'https://example.org/article',
  excerpt: 'A short source excerpt.',
  retrievedAt: '2026-12-08T10:00:00.000Z',
  publishedAt: '2026-12-07',
  relevanceScore: 0.9,
};

const factCheck = {
  id: 'factcheck-1',
  providerId: 'google_fact_check',
  providerRecordId: 'review-1',
  claimReviewed: 'A previously reviewed statement.',
  textualRating: 'Unsubstantiated',
  publisher: {
    name: 'Example Review Publisher',
    site: 'https://example.org',
  },
  reviewUrl: 'https://example.org/fact-check',
  reviewDate: '2026-11-30',
  retrievedAt: '2026-12-08T10:00:00.000Z',
};

function outcome(status: string, items: unknown[]) {
  return {
    providerId: 'tavily',
    status,
    items,
    completedAt: '2026-12-08T10:00:00.000Z',
  };
}

describe('provider outcome contracts', () => {
  it('accepts each normalized outcome with status-consistent evidence items', () => {
    expect(parseProviderOutcome(outcome('success', [evidence]), isSearchEvidence)?.status)
      .toBe('success');
    expect(parseProviderOutcome(outcome('no_results', []), isSearchEvidence)?.status)
      .toBe('no_results');
    expect(parseProviderOutcome(outcome('unavailable', []), isSearchEvidence)?.status)
      .toBe('unavailable');
    expect(parseProviderOutcome(outcome('rate_limited', []), isSearchEvidence)?.status)
      .toBe('rate_limited');
    expect(parseProviderOutcome(outcome('error', []), isSearchEvidence)?.status)
      .toBe('error');
  });

  it('rejects empty success, non-empty failure outcomes, unknown statuses, and invalid retry delays', () => {
    expect(parseProviderOutcome(outcome('success', []), isSearchEvidence)).toBeNull();
    expect(parseProviderOutcome(outcome('unavailable', [evidence]), isSearchEvidence))
      .toBeNull();
    expect(
      parseProviderOutcome(
        { ...outcome('rate_limited', []), retryAfterMs: -1 },
        isSearchEvidence
      )
    ).toBeNull();
    expect(
      parseProviderOutcome(
        { ...outcome('unexpected', []) },
        isSearchEvidence
      )
    ).toBeNull();
  });

  it('rejects malformed optional messages', () => {
    for (const message of ['', '   ', null, 42, {}, 'x'.repeat(501)]) {
      expect(
        parseProviderOutcome(
          { ...outcome('no_results', []), message },
          isSearchEvidence
        )
      ).toBeNull();
    }
  });

  it('rejects item counts above the configured maximum', () => {
    expect(
      parseProviderOutcome(
        outcome('success', Array(101).fill(evidence)),
        isSearchEvidence
      )
    ).toBeNull();
  });

  it('rejects invalid provider completion dates', () => {
    expect(
      parseProviderOutcome(
        { ...outcome('no_results', []), completedAt: 'not-a-date' },
        isSearchEvidence
      )
    ).toBeNull();
  });

  it('rejects retry delays on statuses other than rate limited', () => {
    expect(
      parseProviderOutcome(
        { ...outcome('no_results', []), retryAfterMs: 1000 },
        isSearchEvidence
      )
    ).toBeNull();
    expect(
      parseProviderOutcome(
        { ...outcome('success', [evidence]), retryAfterMs: 1000 },
        isSearchEvidence
      )
    ).toBeNull();
  });

  it('retains only validated contract fields', () => {
    expect(
      parseProviderOutcome(
        { ...outcome('success', [evidence]), apiKey: 'must-not-pass-through' },
        isSearchEvidence
      )
    ).toBeNull();
    expect(
      parseProviderOutcome(
        outcome('success', [{ ...evidence, apiKey: 'must-not-pass-through' }]),
        isSearchEvidence
      )
    ).toBeNull();
    expect(
      parseProviderOutcome(
        outcome('success', [{ ...evidence, providerId: 'wikipedia' }]),
        isSearchEvidence
      )
    ).toBeNull();
  });
});

describe('search evidence metadata', () => {
  it('accepts provider attribution and valid retrieval metadata', () => {
    expect(isSearchEvidence(evidence)).toBe(true);
    expect(isSearchEvidence({
      ...evidence,
      providerRecordId: undefined,
      relevanceScore: undefined,
    })).toBe(true);
  });

  it('rejects unsupported providers, unsafe URLs, and malformed dates', () => {
    expect(isSearchEvidence({ ...evidence, providerId: 'gemini' })).toBe(false);
    expect(isSearchEvidence({ ...evidence, url: 'javascript:alert(1)' })).toBe(false);
    expect(isSearchEvidence({ ...evidence, url: 'https://user:pass@example.org' }))
      .toBe(false);
    expect(isSearchEvidence({ ...evidence, retrievedAt: 'not-a-date' })).toBe(false);
    expect(isSearchEvidence({ ...evidence, publishedAt: 'not-a-date' })).toBe(false);
  });

  it('accepts optional relevance scores only when finite and between zero and one', () => {
    expect(isSearchEvidence({ ...evidence, relevanceScore: 0 })).toBe(true);
    expect(isSearchEvidence({ ...evidence, relevanceScore: 1 })).toBe(true);
    expect(isSearchEvidence({ ...evidence, relevanceScore: -0.01 })).toBe(false);
    expect(isSearchEvidence({ ...evidence, relevanceScore: 1.01 })).toBe(false);
    expect(isSearchEvidence({ ...evidence, relevanceScore: Number.NaN })).toBe(false);
    expect(isSearchEvidence({ ...evidence, relevanceScore: Number.POSITIVE_INFINITY }))
      .toBe(false);
    expect(isSearchEvidence({ ...evidence, relevanceScore: '0.9' })).toBe(false);
  });
});

describe('external fact-check record metadata', () => {
  it('accepts an attributed external review record', () => {
    expect(isExternalFactCheckRecord(factCheck)).toBe(true);
  });

  it('rejects unsafe review links, incomplete publishers, and non-fact-check providers', () => {
    expect(isExternalFactCheckRecord({ ...factCheck, reviewUrl: 'file:///review' }))
      .toBe(false);
    expect(isExternalFactCheckRecord({
      ...factCheck,
      publisher: { name: '' },
    })).toBe(false);
    expect(isExternalFactCheckRecord({ ...factCheck, providerId: 'tavily' }))
      .toBe(false);
    expect(isExternalFactCheckRecord({
      ...factCheck,
      publisher: { ...factCheck.publisher, apiKey: 'not-allowed' },
    })).toBe(false);
  });
});

describe('claim understanding contract', () => {
  it('accepts bounded non-empty subclaims and rejects malformed model output', () => {
    expect(isClaimUnderstanding({
      subclaims: ['First statement.', 'Second statement.'],
      language: 'en',
    })).toBe(true);
    expect(isClaimUnderstanding({ subclaims: [] })).toBe(false);
    expect(isClaimUnderstanding({ subclaims: [''] })).toBe(false);
    expect(isClaimUnderstanding({ subclaims: Array(21).fill('Claim.') })).toBe(false);
  });
});
