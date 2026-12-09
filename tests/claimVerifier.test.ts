import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  analyzeClaimWithEvidenceRetrieval,
  decomposeClaims,
} from '../src/engine/claimVerifier';

const validItem = {
  id: 'live-1',
  title: 'TLS encrypts web traffic',
  url: 'https://example.org/tls',
  summary: 'TLS encrypts web traffic with certificates.',
  provider: 'Public source',
  retrievedAt: new Date(0).toISOString(),
};

function mockResponse(
  payload: unknown,
  options: { ok?: boolean; status?: number } = {}
) {
  return {
    ok: options.ok ?? true,
    status: options.status ?? 200,
    json: vi.fn().mockResolvedValue(payload),
  };
}

describe('decomposeClaims', () => {
  it('returns empty array for empty input', () => {
    expect(decomposeClaims('')).toEqual([]);
    expect(decomposeClaims('   ')).toEqual([]);
  });

  it('returns the trimmed input as a single claim when no split points exist', () => {
    expect(decomposeClaims('HTTPS encrypts traffic')).toEqual(['HTTPS encrypts traffic']);
  });

  it('splits sentences on periods without trailing content', () => {
    expect(decomposeClaims('The sky is blue. Grass is green.')).toEqual([
      'The sky is blue',
      'Grass is green',
    ]);
  });

  it('does not split URLs on dots', () => {
    const result = decomposeClaims(
      'See https://example.org/policy.html for details. Then decide.'
    );
    expect(result.some((claim) => claim.includes('https://example.org/policy.html'))).toBe(true);
    expect(result).toHaveLength(2);
  });

  it('does not split bare domains on dots', () => {
    const result = decomposeClaims('Visit example.org today');
    expect(result).toHaveLength(1);
    expect(result[0]).toContain('example.org');
  });

  it('normalizes bullet lists into separate claims', () => {
    const result = decomposeClaims(
      'Requirements:\n- Full name required\n- Email needed'
    );
    expect(result.length).toBeGreaterThanOrEqual(2);
    expect(result.some((claim) => claim.includes('Full name required'))).toBe(true);
    expect(result.some((claim) => claim.includes('Email needed'))).toBe(true);
  });

  it('preserves compound sentences joined by and instead of splitting their meaning', () => {
    const input = 'The service is free and the data is shared widely';
    expect(decomposeClaims(input)).toEqual([input]);
  });

  it('preserves meaningful between X and Y phrases inside a sentence', () => {
    const result = decomposeClaims(
      'The service operates between 9 AM and 5 PM. Data is encrypted.'
    );
    expect(result).toHaveLength(2);
    expect(result[0]).toContain('between 9 AM and 5 PM');
  });

  it('deduplicates case-insensitively', () => {
    expect(decomposeClaims('HTTPS is secure. https is secure.')).toHaveLength(1);
  });

  it('returns the original trimmed input when splitting yields no usable claims', () => {
    expect(decomposeClaims('...')).toEqual(['...']);
  });
});

describe('live claim evidence retrieval', () => {
  it('uses valid Gemini decomposition before the existing evidence pipeline', async () => {
    const originalClaim =
      'The policy retains data for 30 days. Partners may share those records.';
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(
        mockResponse({
          providerId: 'gemini',
          status: 'success',
          completedAt: new Date(0).toISOString(),
          items: [{
            subclaims: [
              'The policy retains data for 30 days.',
              'Partners may share those records.',
            ],
            language: 'en',
          }],
        })
      )
      .mockResolvedValueOnce(
        mockResponse({
          status: 'ok',
          message: 'Retrieved one public source.',
          items: [validItem],
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    const result = await analyzeClaimWithEvidenceRetrieval(originalClaim);
    const retrievalBody = JSON.parse(fetchMock.mock.calls[1][1].body);

    expect(fetchMock.mock.calls[0][0]).toBe('/api/claim/understand');
    expect(fetchMock.mock.calls[0][1].body).toContain(originalClaim);
    expect(retrievalBody.query).toBe(originalClaim);
    expect(retrievalBody.subclaims).toEqual([
      originalClaim,
      'The policy retains data for 30 days.',
      'Partners may share those records.',
    ]);
    expect(result.input).toBe(originalClaim);
    expect(result.claimUnderstanding).toEqual({
      providerStatus: 'success',
      decompositionSource: 'gemini',
    });
    expect(result.verdict).toBe('Inconclusive');
    expect(JSON.stringify(result)).not.toContain('server-only-test-key');
  });

  it('preserves Gemini failure status while falling back to deterministic decomposition', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(
        mockResponse({
          providerId: 'gemini',
          status: 'unavailable',
          completedAt: new Date(0).toISOString(),
          errorCode: 'GEMINI_MISSING_API_KEY',
          items: [],
        })
      )
      .mockResolvedValueOnce(
        mockResponse({
          status: 'ok',
          message: 'Retrieved one public source.',
          items: [validItem],
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    const result = await analyzeClaimWithEvidenceRetrieval(
      'The policy stores records for 30 days. Partners can share the records.'
    );
    const retrievalBody = JSON.parse(fetchMock.mock.calls[1][1].body);

    expect(retrievalBody.subclaims).toEqual([
      'The policy stores records for 30 days. Partners can share the records.',
      'The policy stores records for 30 days',
      'Partners can share the records',
    ]);
    expect(result.claimUnderstanding).toEqual({
      providerStatus: 'unavailable',
      decompositionSource: 'deterministic',
      errorCode: 'GEMINI_MISSING_API_KEY',
    });
    expect(result.verdict).toBe('Inconclusive');
  });

  it('falls back to deterministic decomposition when Gemini changes a number', async () => {
    const originalClaim = 'The policy retains data for 30 days.';
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(
        mockResponse({
          providerId: 'gemini',
          status: 'success',
          completedAt: new Date(0).toISOString(),
          items: [{
            subclaims: ['The policy retains data for 90 days.'],
            language: 'en',
          }],
        })
      )
      .mockResolvedValueOnce(
        mockResponse({
          status: 'ok',
          message: 'Retrieved one public source.',
          items: [validItem],
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    const result = await analyzeClaimWithEvidenceRetrieval(originalClaim);
    const retrievalBody = JSON.parse(fetchMock.mock.calls[1][1].body);

    expect(retrievalBody.query).toBe(originalClaim);
    expect(retrievalBody.subclaims).toEqual([originalClaim]);
    expect(result.claimUnderstanding).toEqual({
      providerStatus: 'error',
      decompositionSource: 'deterministic',
      errorCode: 'GEMINI_SUSPICIOUS_DECOMPOSITION',
    });
  });

  it('falls back when Gemini adds a short unsupported assertion', async () => {
    const originalClaim = 'The product is free.';
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(
        mockResponse({
          providerId: 'gemini',
          status: 'success',
          completedAt: new Date(0).toISOString(),
          items: [{
            subclaims: ['The product is free and tracks users.'],
            language: 'en',
          }],
        })
      )
      .mockResolvedValueOnce(
        mockResponse({
          status: 'ok',
          message: 'Retrieved one public source.',
          items: [validItem],
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    const result = await analyzeClaimWithEvidenceRetrieval(originalClaim);
    const retrievalBody = JSON.parse(fetchMock.mock.calls[1][1].body);

    expect(retrievalBody.query).toBe(originalClaim);
    expect(retrievalBody.subclaims).toEqual([originalClaim]);
    expect(result.claimUnderstanding).toEqual({
      providerStatus: 'error',
      decompositionSource: 'deterministic',
      errorCode: 'GEMINI_SUSPICIOUS_DECOMPOSITION',
    });
  });

  it('returns real retrieved evidence but keeps verdicts inconclusive', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        mockResponse({
          status: 'ok',
          message: 'Retrieved one public source.',
          items: [validItem],
        })
      )
    );

    const result = await analyzeClaimWithEvidenceRetrieval(
      'TLS encrypts web traffic with certificates'
    );

    expect(result.sourceMode).toBe('Live Evidence Retrieval');
    expect(result.provenance).toBe('real_user');
    expect(result.matchedEvidence[0].evidence.id).toBe('live-1');
    expect(result.verdict).toBe('Inconclusive');
    expect(result.matchedEvidence.some((match) => match.relevance === 'Supports')).toBe(false);
    expect(result.matchedEvidence.some((match) => match.relevance === 'Disputes')).toBe(false);
  });

  it('decodes HTML entities in retrieved evidence', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        mockResponse({
          status: 'ok',
          message: 'retrieved',
          items: [{
            ...validItem,
            title: 'Earth&#039;s orbit',
            summary: 'Earth&#039;s orbit is elliptical.',
          }],
        })
      )
    );

    const result = await analyzeClaimWithEvidenceRetrieval("Earth's orbit is elliptical.");
    expect(result.matchedEvidence[0].evidence.title).toBe("Earth's orbit");
    expect(result.matchedEvidence[0].evidence.excerpt).toBe("Earth's orbit is elliptical.");
  });

  it('does not treat topical climate-change overlap as support for a specific causal claim', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        mockResponse({
          status: 'ok',
          message: 'retrieved',
          items: [{
            ...validItem,
            title: 'Climate change causes and effects',
            summary: 'Climate change describes long-term shifts in temperatures. Causes include human activity and natural solar variation; effects include warming.',
          }],
        })
      )
    );

    const result = await analyzeClaimWithEvidenceRetrieval(
      'Climate change is entirely caused by natural solar variations.'
    );
    expect(result.verdict).toBe('Inconclusive');
    expect(result.evidenceMatchStatus).toBe('INFERRED');
    expect(result.matchedEvidence.some((match) => match.relevance === 'Supports')).toBe(false);
    expect(result.matchedEvidence.some((match) => match.relevance === 'Disputes')).toBe(false);
    expect(result.explanation).toMatch(/keyword matching/i);
  });

  it.each([
    ['explicit no_results', { status: 'no_results', message: 'No matches.', items: [] }],
    ['successful empty search', { status: 'ok', message: 'Search completed.', items: [] }],
  ])('returns inconclusive no-results state for %s', async (_label, payload) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse(payload)));

    const result = await analyzeClaimWithEvidenceRetrieval('A meaningful claim statement');
    expect(result.sourceMode).toBe('Live Evidence Retrieval');
    expect(result.retrievalStatus).toMatch(/No matches|Search completed/);
    expect(result.verdict).toBe('Inconclusive');
    expect(result.matchedEvidence).toEqual([]);
    expect(result.explanation).toMatch(/no evidence/i);
  });

  it.each(['unavailable', 'error'] as const)(
    'reports %s responses as unavailable without fabricated evidence',
    async (status) => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          mockResponse({
            status,
            message: 'Search provider unavailable.',
            items: [],
          })
        )
      );

      const result = await analyzeClaimWithEvidenceRetrieval('A meaningful claim statement');
      expect(result.sourceMode).toBe('Live Evidence Retrieval Unavailable');
      expect(result.verdict).toBe('Inconclusive');
      expect(result.evidenceMatchStatus).toBe('UNKNOWN');
      expect(result.matchedEvidence).toEqual([]);
      expect(result.retrievalStatus).toContain('unavailable');
      expect(JSON.stringify(result)).not.toMatch(/fictional|demo dataset/i);
    }
  );

  it('reports HTTP failures as unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        mockResponse({}, { ok: false, status: 503 })
      )
    );

    const result = await analyzeClaimWithEvidenceRetrieval('A meaningful claim statement');
    expect(result.sourceMode).toBe('Live Evidence Retrieval Unavailable');
    expect(result.retrievalStatus).toContain('HTTP 503');
    expect(result.matchedEvidence).toEqual([]);
  });

  it.each([
    ['unknown response status', { status: 'unexpected', message: 'bad', items: [] }],
    ['missing result items', { status: 'ok', message: 'bad' }],
    ['invalid evidence URL', {
      status: 'ok',
      message: 'bad',
      items: [{ ...validItem, url: 'javascript:alert(1)' }],
    }],
  ])('reports %s as unavailable', async (_label, payload) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse(payload)));

    const result = await analyzeClaimWithEvidenceRetrieval('A meaningful claim statement');
    expect(result.sourceMode).toBe('Live Evidence Retrieval Unavailable');
    expect(result.verdict).toBe('Inconclusive');
    expect(result.matchedEvidence).toEqual([]);
    expect(result.retrievalStatus).toMatch(/malformed/i);
  });

  it('reports malformed JSON as unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: vi.fn().mockRejectedValue(new SyntaxError('invalid JSON')),
      })
    );

    const result = await analyzeClaimWithEvidenceRetrieval('A meaningful claim statement');
    expect(result.sourceMode).toBe('Live Evidence Retrieval Unavailable');
    expect(result.retrievalStatus).toMatch(/malformed JSON/i);
    expect(result.matchedEvidence).toEqual([]);
  });

  it('reports network failures as unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    const result = await analyzeClaimWithEvidenceRetrieval('A meaningful claim statement');
    expect(result.sourceMode).toBe('Live Evidence Retrieval Unavailable');
    expect(result.retrievalStatus).toMatch(/network request/i);
    expect(result.verdict).toBe('Inconclusive');
    expect(result.matchedEvidence).toEqual([]);
  });
});

afterEach(() => vi.unstubAllGlobals());
