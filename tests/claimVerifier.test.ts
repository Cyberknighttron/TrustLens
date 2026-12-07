import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  analyzeClaimAgainstDemoDataset,
  analyzeClaimWithLiveFallback,
  decomposeClaims,
} from '../src/engine/claimVerifier';

describe('decomposeClaims', () => {
  it('returns empty array for empty input', () => {
    expect(decomposeClaims('')).toEqual([]);
    expect(decomposeClaims('   ')).toEqual([]);
  });

  it('returns the trimmed input as a single claim when no split points exist', () => {
    expect(decomposeClaims('HTTPS encrypts traffic')).toEqual(['HTTPS encrypts traffic']);
  });

  it('splits sentences on periods without trailing content', () => {
    const result = decomposeClaims('The sky is blue. Grass is green.');
    expect(result).toEqual(['The sky is blue', 'Grass is green']);
  });

  it('does not split URLs on dots', () => {
    const result = decomposeClaims(
      'See https://example.org/policy.html for details. Then decide.'
    );
    expect(result.some((c) => c.includes('https://example.org/policy.html'))).toBe(true);
    expect(result).toHaveLength(2);
  });

  it('does not split bare domains on dots', () => {
    const result = decomposeClaims('Visit demo-brightfuture.example today');
    expect(result).toHaveLength(1);
    expect(result[0]).toContain('demo-brightfuture.example');
  });

  it('normalizes bullet lists into separate claims', () => {
    const result = decomposeClaims('Requirements:\n- Full name required\n- Email needed');
    expect(result.length).toBeGreaterThanOrEqual(2);
    expect(result.some((c) => c.toLowerCase().includes('full name required'))).toBe(true);
  });

  it('splits compound sentences joined by and', () => {
    const result = decomposeClaims('The service is free and the data is shared widely');
    expect(result.length).toBe(2);
  });

  it('preserves "between X and Y" pairs from compound splitting', () => {
    const result = decomposeClaims('Data flows between the server and the browser');
    expect(result).toHaveLength(1);
  });

  it('deduplicates case-insensitively', () => {
    const result = decomposeClaims('HTTPS is secure. https is secure.');
    expect(result).toHaveLength(1);
  });

  it('returns the original trimmed input when splitting yields nothing usable', () => {
    expect(decomposeClaims('...')).toEqual(['...']);
  });
});

describe('analyzeClaimAgainstDemoDataset', () => {
  it('returns Supported with INFERRED evidence match for a matching demo entity (never CONFIRMED)', () => {
    const result = analyzeClaimAgainstDemoDataset(
      'BrightFuture Community Grant (demo-brightfuture.example) is a fee-free program for enrolled first-year engineering students.'
    );
    expect(result.verdict).toBe('Supported');
    expect(result.evidenceMatchStatus).toBe('INFERRED');
    expect(result.uncertainty).toBe('INFERRED');
    expect(result.isDemoMatch).toBe(true);
    expect(result.sourceMode).toBe('Built-in Demo Dataset');
  });

  it('returns Disputed with INFERRED evidence match when demo records conflict', () => {
    const result = analyzeClaimAgainstDemoDataset(
      'MeritBridge STEM Scholarship Portal (demo-meritbridge-scholarship.example): All applicants receive guaranteed grant disbursement.'
    );
    expect(result.verdict).toBe('Disputed');
    expect(result.evidenceMatchStatus).toBe('INFERRED');
    expect(result.isDemoMatch).toBe(true);
  });

  it('never assigns CONFIRMED to any demo-dataset result', () => {
    const inputs = [
      'MeritBridge (demo-meritbridge-scholarship.example) has no fee and is fee-free for stem undergraduate enrollment.',
      'QuickLoan (demo-quickloan-relief.example) requires a processing deposit via wire transfer.',
      'MeritBridge portal promises data is never shared with third parties and deleted immediately.',
    ];
    for (const input of inputs) {
      const result = analyzeClaimAgainstDemoDataset(input);
      expect(result.evidenceMatchStatus).not.toBe('CONFIRMED');
      expect(result.evidenceMatchStatus === 'INFERRED' || result.evidenceMatchStatus === 'UNKNOWN').toBe(true);
    }
  });

  it('explains that demo matches are not real-world fact verification', () => {
    const result = analyzeClaimAgainstDemoDataset(
      'BrightFuture (demo-brightfuture.example) is fee-free and a community grant for first-year engineering.'
    );
    expect(result.explanation.toLowerCase()).toContain('demo data');
    expect(result.explanation).toContain('not');
    expect(result.verificationBoundary).toMatch(/never confirm/i);
  });

  it('returns Inconclusive with UNKNOWN for unknown entities', () => {
    const result = analyzeClaimAgainstDemoDataset(
      'NovaTech Global Fellowship 2027 covers 100% of overseas housing.'
    );
    expect(result.verdict).toBe('Inconclusive');
    expect(result.evidenceMatchStatus).toBe('UNKNOWN');
    expect(result.isDemoMatch).toBe(false);
  });

  it('treats matching demo domains as URL input without a verifiable statement', () => {
    const result = analyzeClaimAgainstDemoDataset('https://demo-meritbridge-scholarship.example/apply');
    expect(result.inputType).toBe('url');
    expect(result.verdict).toBe('Inconclusive');
    expect(['INFERRED', 'UNKNOWN']).toContain(result.evidenceMatchStatus);
  });

  it('propagates a custom retrieval status override', () => {
    const result = analyzeClaimAgainstDemoDataset(
      'BrightFuture (demo-brightfuture.example) is fee-free.',
      'Custom fallback status'
    );
    expect(result.retrievalStatus).toBe('Custom fallback status');
  });
});

describe('analyzeClaimWithLiveFallback', () => {
  it('routes fictional demo entities to the demo dataset without network calls', async () => {
    const result = await analyzeClaimWithLiveFallback(
      'BrightFuture (demo-brightfuture.example) is a fee-free community grant.'
    );
    expect(result.sourceMode).toBe('Built-in Demo Dataset');
    expect(result.provenance).toBe('demo');
    expect(result.matchedEvidence.every((item) => item.evidence.provenance === 'demo')).toBe(true);
    expect(result.evidenceMatchStatus).not.toBe('CONFIRMED');
  });

  it('routes demo_only mode to the demo dataset regardless of content', async () => {
    const result = await analyzeClaimWithLiveFallback('Anything at all', 'demo_only');
    expect(result.sourceMode).toBe('Built-in Demo Dataset');
    expect(result.provenance).toBe('demo');
    expect(result.retrievalStatus).toMatch(/Demo Dataset Only/i);
  });

  it('marks an ordinary user claim as real_user when live retrieval succeeds', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ status: 'ok', message: 'retrieved', items: [{
        id: 'live-1', title: 'TLS', url: 'https://example.org', summary: 'TLS encrypts web traffic with certificates', provider: 'Public source', retrievedAt: new Date(0).toISOString(),
      }] }),
    }));
    const result = await analyzeClaimWithLiveFallback('TLS encrypts web traffic with certificates');
    expect(result.provenance).toBe('real_user');
    expect(result.sourceMode).toBe('Live Evidence Retrieval');
    expect(result.matchedEvidence[0].evidence.provenance).toBe('real_user');
  });

  it('marks a live retrieval failure fallback as demo-derived', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const result = await analyzeClaimWithLiveFallback('Ordinary user-submitted statement for testing');
    expect(result.provenance).toBe('demo');
    expect(result.sourceMode).toBe('Demo Fallback Dataset');
    expect(result.verificationBoundary).toMatch(/fictional DEMO DATA/i);
  });
});

afterEach(() => vi.unstubAllGlobals());
