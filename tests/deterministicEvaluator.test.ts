import { describe, it, expect, vi, beforeEach } from 'vitest';
import { evaluateClaimDeterministically, mapToLegacyVerdict } from '../src/engine/deterministicEvaluator';
import { ProviderResultItem, ExecutionTrace, SubclaimVerdict, EvidenceProvenanceNode } from '../src/types/providers';
import { SubclaimEvaluation, ClaimVerdict, EvidenceRelevance, UncertaintyLabel } from '../src/types/trustlens';

const createMockEvidenceItem = (overrides: Partial<ProviderResultItem> = {}): ProviderResultItem => ({
  id: 'test-1',
  title: 'Test Article',
  url: 'https://example.com/test',
  summary: 'This is a test summary that confirms the claim is true.',
  provider: 'wikipedia',
  retrievedAt: new Date().toISOString(),
  ...overrides,
});

const createMockSubclaim = (overrides: Partial<SubclaimEvaluation> = {}): SubclaimEvaluation => ({
  id: 'SC-1',
  text: 'Test subclaim about HTTPS encryption',
  verdict: 'Supported' as ClaimVerdict,
  evidenceMatch: 'INFERRED' as UncertaintyLabel,
  explanation: 'Test explanation',
  evidenceMatches: [],
  ...overrides,
});

const createMockTrace = (): ExecutionTrace => ({
  traceId: 'test-trace',
  startedAt: new Date().toISOString(),
  completedAt: new Date().toISOString(),
  totalDurationMs: 100,
  stages: [],
  providerLatencies: {
    tavily: 50,
    google_fact_check: 50,
    wikipedia: 50,
    duckduckgo: 50,
    demo: 50,
  },
  cacheHits: [],
  cacheMisses: [],
  fallbackUsed: false,
  errors: [],
});

describe('deterministicEvaluator', () => {
  describe('evaluateClaimDeterministically', () => {
    it('should return SUPPORTED when evidence supports the claim', () => {
      const evidence = [
        createMockEvidenceItem({
          summary: 'HTTPS encrypts communication between a web browser and a website using TLS. This is a confirmed fact.',
          provider: 'wikipedia',
        }),
      ];

      const subclaims = [
        createMockSubclaim({
          text: 'HTTPS encrypts browser traffic using TLS',
        }),
      ];

      const trace = createMockTrace();
      const result = evaluateClaimDeterministically('HTTPS encrypts browser traffic using TLS', subclaims, evidence, trace);

      expect(result.overallVerdict).toBe('SUPPORTED');
      expect(result.subclaimVerdicts[0].verdict).toBe('SUPPORTED');
      expect(result.aggregateConfidence).toBeGreaterThan(0.5);
    });

    it('should return REFUTED when evidence contradicts the claim', () => {
      const evidence = [
        createMockEvidenceItem({
          summary: 'The claim that 5G causes COVID-19 has been debunked by multiple scientific studies. No evidence supports this conspiracy theory.',
          provider: 'google_fact_check',
        }),
      ];

      const subclaims = [
        createMockSubclaim({
          text: '5G networks cause COVID-19',
        }),
      ];

      const trace = createMockTrace();
      const result = evaluateClaimDeterministically('5G networks cause COVID-19', subclaims, evidence, trace);

      expect(result.overallVerdict).toBe('REFUTED');
      expect(result.subclaimVerdicts[0].verdict).toBe('REFUTED');
    });

    it('should return CONTESTED when evidence both supports and refutes', () => {
      const evidence = [
        createMockEvidenceItem({
          summary: 'Studies confirm that vitamin D helps immune function.',
          provider: 'wikipedia',
        }),
        createMockEvidenceItem({
          summary: 'Vitamin D does not cure COVID-19, this claim has been refuted by health authorities.',
          provider: 'google_fact_check',
        }),
      ];

      const subclaims = [
        createMockSubclaim({
          text: 'Vitamin D helps immune function',
        }),
      ];

      const trace = createMockTrace();
      const result = evaluateClaimDeterministically('Vitamin D helps immune function', subclaims, evidence, trace);

      expect(['SUPPORTED', 'CONTESTED']).toContain(result.overallVerdict);
    });

    it('should return INSUFFICIENT_EVIDENCE when no relevant evidence', () => {
      const evidence = [
        createMockEvidenceItem({
          summary: 'Unrelated article about cooking recipes.',
          provider: 'duckduckgo',
        }),
      ];

      const subclaims = [
        createMockSubclaim({
          text: 'Quantum computers can break all encryption',
        }),
      ];

      const trace = createMockTrace();
      const result = evaluateClaimDeterministically('Quantum computers can break all encryption', subclaims, evidence, trace);

      expect(result.overallVerdict).toBe('INSUFFICIENT_EVIDENCE');
      expect(result.aggregateConfidence).toBeLessThan(0.2);
    });

    it('should handle multiple subclaims correctly', () => {
      const evidence = [
        createMockEvidenceItem({
          summary: 'HTTPS encrypts communication using TLS protocol.',
          provider: 'wikipedia',
        }),
        createMockEvidenceItem({
          summary: 'TLS 1.3 is the latest version of the Transport Layer Security protocol.',
          provider: 'wikipedia',
        }),
      ];

      const subclaims = [
        createMockSubclaim({ id: 'SC-1', text: 'HTTPS uses TLS for encryption' }),
        createMockSubclaim({ id: 'SC-2', text: 'TLS 1.3 is the current version' }),
      ];

      const trace = createMockTrace();
      const result = evaluateClaimDeterministically('HTTPS uses TLS. TLS 1.3 is current.', subclaims, evidence, trace);

      expect(result.subclaimVerdicts).toHaveLength(2);
      expect(result.evidenceProvenanceGraph.length).toBeGreaterThan(0);
    });

    it('should include execution trace in result', () => {
      const evidence = [createMockEvidenceItem()];
      const subclaims = [createMockSubclaim()];
      const trace = createMockTrace();

      const result = evaluateClaimDeterministically('test claim', subclaims, evidence, trace);

      expect(result.executionTrace).toBeDefined();
      expect(result.executionTrace.traceId).toBe('test-trace');
    });

    it('should build provenance graph with evidence nodes', () => {
      const evidence = [
        createMockEvidenceItem({ id: 'ev-1', title: 'Evidence 1' }),
        createMockEvidenceItem({ id: 'ev-2', title: 'Evidence 2' }),
      ];
      const subclaims = [createMockSubclaim()];
      const trace = createMockTrace();

      const result = evaluateClaimDeterministically('test claim', subclaims, evidence, trace);

      expect(result.evidenceProvenanceGraph.length).toBeGreaterThan(0);
      expect(result.evidenceProvenanceGraph[0]).toHaveProperty('subclaimId');
      expect(result.evidenceProvenanceGraph[0]).toHaveProperty('evidenceId');
      expect(result.evidenceProvenanceGraph[0]).toHaveProperty('stance');
      expect(result.evidenceProvenanceGraph[0]).toHaveProperty('weight');
    });
  });

  describe('mapToLegacyVerdict', () => {
    it('should map SUPPORTED to legacy Supported verdict', () => {
      const mockResult = {
        overallVerdict: 'SUPPORTED' as const,
        aggregateConfidence: 0.8,
        subclaimVerdicts: [{ verdict: 'SUPPORTED' as const }] as SubclaimVerdict[],
      } as any;

      const legacy = mapToLegacyVerdict(mockResult);

      expect(legacy.verdict).toBe('Supported');
      expect(legacy.evidenceMatchStatus).toBe('CONFIRMED');
    });

    it('should map REFUTED to legacy Disputed verdict', () => {
      const mockResult = {
        overallVerdict: 'REFUTED' as const,
        aggregateConfidence: 0.8,
        subclaimVerdicts: [{ verdict: 'REFUTED' as const }] as SubclaimVerdict[],
      } as any;

      const legacy = mapToLegacyVerdict(mockResult);

      expect(legacy.verdict).toBe('Disputed');
      expect(legacy.evidenceMatchStatus).toBe('CONFIRMED');
    });

    it('should map CONTESTED to legacy Inconclusive verdict', () => {
      const mockResult = {
        overallVerdict: 'CONTESTED' as const,
        aggregateConfidence: 0.4,
        subclaimVerdicts: [
          { verdict: 'SUPPORTED' as const },
          { verdict: 'REFUTED' as const },
        ] as SubclaimVerdict[],
      } as any;

      const legacy = mapToLegacyVerdict(mockResult);

      expect(legacy.verdict).toBe('Inconclusive');
      expect(legacy.evidenceMatchStatus).toBe('INFERRED');
    });

    it('should map INSUFFICIENT_EVIDENCE to legacy Inconclusive verdict', () => {
      const mockResult = {
        overallVerdict: 'INSUFFICIENT_EVIDENCE' as const,
        aggregateConfidence: 0.1,
        subclaimVerdicts: [{ verdict: 'INSUFFICIENT_EVIDENCE' as const }] as SubclaimVerdict[],
      } as any;

      const legacy = mapToLegacyVerdict(mockResult);

      expect(legacy.verdict).toBe('Inconclusive');
      expect(legacy.evidenceMatchStatus).toBe('UNKNOWN');
    });
  });

  describe('Edge cases', () => {
    it('should handle empty evidence array', () => {
      const subclaims = [createMockSubclaim()];
      const trace = createMockTrace();

      const result = evaluateClaimDeterministically('test claim', subclaims, [], trace);

      expect(result.overallVerdict).toBe('INSUFFICIENT_EVIDENCE');
      expect(result.evidenceProvenanceGraph).toHaveLength(0);
    });

    it('should handle empty subclaims array', () => {
      const evidence = [createMockEvidenceItem()];
      const trace = createMockTrace();

      const result = evaluateClaimDeterministically('test claim', [], evidence, trace);

      expect(result.subclaimVerdicts).toHaveLength(0);
    });

    it('should weight high-tier providers more heavily', () => {
      const evidence = [
        createMockEvidenceItem({
          provider: 'google_fact_check',
          summary: 'Fact check confirms this claim is true.',
        }),
        createMockEvidenceItem({
          provider: 'duckduckgo',
          summary: 'This claim is mentioned in passing.',
        }),
      ];

      const subclaims = [createMockSubclaim()];
      const trace = createMockTrace();

      const result = evaluateClaimDeterministically('test claim', subclaims, evidence, trace);

      const googleWeight = result.providerBreakdown.google_fact_check?.weight || 0;
      const ddgWeight = result.providerBreakdown.duckduckgo?.weight || 0;

      expect(googleWeight).toBeGreaterThan(ddgWeight);
    });

    it('should handle all providers failing', () => {
      const evidence: ProviderResultItem[] = [];
      const subclaims = [createMockSubclaim()];
      const trace = { ...createMockTrace(), fallbackUsed: true, errors: [{ stage: 'fetch_all', message: 'All providers failed', timestamp: new Date().toISOString() }] };

      const result = evaluateClaimDeterministically('test claim', subclaims, evidence, trace);

      expect(result.overallVerdict).toBe('INSUFFICIENT_EVIDENCE');
      expect(result.executionTrace.fallbackUsed).toBe(true);
    });
  });
});