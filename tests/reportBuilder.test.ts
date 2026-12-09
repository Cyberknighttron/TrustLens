import { describe, expect, it } from 'vitest';
import { buildUnifiedReport } from '../src/engine/reportBuilder';
import type {
  ClaimAnalysisResult,
  PrivacyAnalysisResult,
  WhatIfScenarioOutcome,
} from '../src/types/trustlens';

function makeClaim(overrides: Partial<ClaimAnalysisResult> = {}): ClaimAnalysisResult {
  return {
    id: 'CLM-TEST',
    input: 'test claim',
    inputType: 'claim',
    verdict: 'Inconclusive',
    uncertainty: 'UNKNOWN',
    evidenceMatchStatus: 'UNKNOWN',
    provenance: 'real_user',
    sourceMode: 'Live Evidence Retrieval',
    retrievalStatus: 'test',
    explanation: 'test explanation',
    verificationBoundary: 'test boundary',
    subclaims: [],
    matchedEvidence: [],
    analyzedAt: new Date(0).toISOString(),
    isDemoMatch: false,
    ...overrides,
  };
}

function makePrivacy(overrides: Partial<PrivacyAnalysisResult> = {}): PrivacyAnalysisResult {
  return {
    id: 'PRV-TEST',
    provenance: 'real_user',
    rawCharCount: 100,
    redactionTriggered: false,
    redactionNotice: null,
    overallSensitivity: 'Moderate',
    riskScore: 4,
    maxPossibleScore: 21,
    detectedCategories: [
      {
        categoryId: 'email',
        label: 'Email',
        detected: true,
        sensitivity: 'Moderate',
        weight: 2,
        uncertainty: 'CONFIRMED',
        matchedIndicators: ['email'],
        potentialRisks: ['spam'],
        whyRisky: 'identifier',
        precautions: ['use alias'],
      },
    ],
    undetectedCategories: [],
    findings: [],
    missingDisclosures: ['Data retention duration and deletion schedule'],
    summary: 'test summary',
    analyzedAt: new Date(0).toISOString(),
    ...overrides,
  };
}

function makeScenario(overrides: Partial<WhatIfScenarioOutcome>): WhatIfScenarioOutcome {
  return {
    optionId: 'submit',
    title: 'Option A · Submit Requested Data',
    promptQuestion: 'What if I submit my data?',
    uncertainty: 'INFERRED',
    reversibility: 'Moderate',
    reversibilityRationale: 'test rationale',
    possibleBenefits: [],
    possibleRisks: [],
    potentialConsequences: [],
    ruleBasis: 'test',
    ...overrides,
  };
}

const baseParams = {
  title: 'Test Report',
  isDemoScenario: false,
  claimAnalysis: null,
  privacyAnalysis: null,
  whatIfOutcomes: [] as WhatIfScenarioOutcome[],
};

describe('unified report generation', () => {
  it('produces an empty report with UNKNOWN placeholders when nothing has been analyzed', () => {
    const report = buildUnifiedReport(baseParams);
    expect(report.confirmedFindings).toHaveLength(0);
    expect(report.inferredFindings).toHaveLength(0);
    expect(report.unknownFindings.length).toBe(2);
    expect(report.unknownFindings.map((f) => f.category)).toEqual(['Claim', 'Privacy']);
    expect(report.isDemoScenario).toBe(false);
  });

  it('buckets subclaim findings by evidence match status', () => {
    const report = buildUnifiedReport({
      ...baseParams,
      claimAnalysis: makeClaim({
        subclaims: [
          {
            id: 'SC-1',
            text: 'a',
            verdict: 'Supported',
            evidenceMatch: 'CONFIRMED',
            explanation: '',
            evidenceMatches: [],
          },
          {
            id: 'SC-2',
            text: 'b',
            verdict: 'Inconclusive',
            evidenceMatch: 'INFERRED',
            explanation: '',
            evidenceMatches: [],
          },
          {
            id: 'SC-3',
            text: 'c',
            verdict: 'Inconclusive',
            evidenceMatch: 'UNKNOWN',
            explanation: '',
            evidenceMatches: [],
          },
        ],
      }),
    });
    expect(report.confirmedFindings).toHaveLength(1);
    expect(report.inferredFindings).toHaveLength(1);
    expect(report.unknownFindings).toHaveLength(2);
    expect(report.unknownFindings.filter((f) => f.category === 'Claim')).toHaveLength(1);
    expect(report.unknownFindings.filter((f) => f.category === 'Privacy')).toHaveLength(1);
  });

  it('tags demo-mode subclaim statements with the DEMO DATA source tag', () => {
    const report = buildUnifiedReport({
      ...baseParams,
      claimAnalysis: makeClaim({
        sourceMode: 'Built-in Demo Dataset',
        subclaims: [
          {
            id: 'SC-1',
            text: 'demo claim',
            verdict: 'Supported',
            evidenceMatch: 'INFERRED',
            explanation: '',
            evidenceMatches: [],
          },
        ],
      }),
    });
    expect(report.inferredFindings[0].statement).toContain('DEMO DATA');
  });

  it('labels failed retrieval as unavailable rather than demo evidence', () => {
    const report = buildUnifiedReport({
      ...baseParams,
      claimAnalysis: makeClaim({
        sourceMode: 'Live Evidence Retrieval Unavailable',
        subclaims: [
          {
            id: 'SC-1',
            text: 'claim',
            verdict: 'Inconclusive',
            evidenceMatch: 'UNKNOWN',
            explanation: 'Retrieval unavailable.',
            evidenceMatches: [],
          },
        ],
      }),
    });

    expect(report.unknownFindings[0].statement).toContain('Retrieval Unavailable');
    expect(report.unknownFindings[0].statement).not.toContain('DEMO DATA');
  });

  it('falls back to the overall claim verdict when no subclaims exist', () => {
    const report = buildUnifiedReport({
      ...baseParams,
      claimAnalysis: makeClaim({ verdict: 'Disputed', evidenceMatchStatus: 'INFERRED' }),
    });
    expect(report.inferredFindings[0].statement).toContain('Disputed');
  });

  it('excludes raw claim and URL text from default reports and keeps derived assessment', () => {
    const rawUrl = 'https://private.example/account?id=secret';
    const report = buildUnifiedReport({
      ...baseParams,
      title: `Report for ${rawUrl}`,
      claimAnalysis: makeClaim({
        input: rawUrl,
        inputType: 'url',
        verdict: 'Inconclusive',
        subclaims: [{
          id: 'SC-1', text: rawUrl, verdict: 'Inconclusive', evidenceMatch: 'UNKNOWN',
          explanation: `Retrieved context echoed ${rawUrl}`, evidenceMatches: [],
        }],
        matchedEvidence: [{
          evidence: {
            id: 'LIVE-1', title: 'Public evidence', sourceLabel: 'Example provider',
            excerpt: `Third-party excerpt echoed ${rawUrl}`, recordedDate: '2024-01-01',
            isDemoData: false, provenance: 'real_user', url: 'https://public.example/evidence',
          },
          relevance: 'Partially Relevant', matchReason: 'Keyword overlap private account secret',
        }],
      }),
    });

    expect(JSON.stringify(report)).not.toContain(rawUrl);
    expect(report.title).toBe('TrustLens Claim Assessment');
    expect(report.claimAnalysis?.input).toBe('');
    expect(report.claimAnalysis?.verdict).toBe('Inconclusive');
    expect(report.claimAnalysis?.subclaims[0].text).toContain('original text not retained');
    expect(report.claimAnalysis?.matchedEvidence[0].evidence.url).toBe('https://public.example/evidence');
    expect(report.claimAnalysis?.matchedEvidence[0].matchReason).not.toContain('private account secret');
  });

  it('retains original claim text only when explicit report consent is passed', () => {
    const claim = makeClaim({ input: 'This is my original claim text' });
    const defaultReport = buildUnifiedReport({ ...baseParams, claimAnalysis: claim });
    const retainedReport = buildUnifiedReport({
      ...baseParams,
      claimAnalysis: claim,
      includeOriginalClaimText: true,
    });

    expect(defaultReport.claimAnalysis?.input).toBe('');
    expect(retainedReport.claimAnalysis?.input).toBe(claim.input);
  });

  it('buckets detected privacy categories and adds the aggregate-risk finding', () => {
    const report = buildUnifiedReport({
      ...baseParams,
      privacyAnalysis: makePrivacy(),
    });
    const confirmedPrivacy = report.confirmedFindings.filter((f) => f.category === 'Privacy');
    expect(confirmedPrivacy.some((f) => f.statement.includes('Email'))).toBe(true);
    expect(report.inferredFindings.some((f) => f.statement.includes('Aggregate privacy risk'))).toBe(true);
    expect(report.unknownFindings.some((f) => f.statement.includes('retention'))).toBe(true);
  });

  it('includes explicit retention-risk analysis in the report without a legal conclusion', () => {
    const privacy = makePrivacy({
      findings: [{
        id: 'PF-INF-RET',
        statement: 'The text states that information is retained indefinitely; this is not a legal compliance determination.',
        uncertainty: 'INFERRED',
        rationale: 'Explicit retention language limits practical reversibility.',
      }],
    });
    const report = buildUnifiedReport({ ...baseParams, privacyAnalysis: privacy });
    expect(report.inferredFindings.some((finding) => finding.statement.includes('retained indefinitely'))).toBe(true);
  });

  it('buckets scenario findings by their uncertainty label', () => {
    const report = buildUnifiedReport({
      ...baseParams,
      whatIfOutcomes: [
        makeScenario({ optionId: 'submit', uncertainty: 'INFERRED' }),
        makeScenario({ optionId: 'refuse', uncertainty: 'CONFIRMED' }),
        makeScenario({ optionId: 'revoke', uncertainty: 'UNKNOWN' }),
      ],
    });
    expect(report.confirmedFindings.some((f) => f.category === 'Scenario')).toBe(true);
    expect(report.inferredFindings.some((f) => f.category === 'Scenario')).toBe(true);
    expect(report.unknownFindings.some((f) => f.category === 'Scenario')).toBe(true);
  });

  it('recommends pausing when the claim is Disputed', () => {
    const report = buildUnifiedReport({
      ...baseParams,
      claimAnalysis: makeClaim({ verdict: 'Disputed' }),
    });
    expect(report.recommendations.some((r) => r.startsWith('Pause before trusting'))).toBe(true);
  });

  it('recommends withholding government id and financial data when detected', () => {
    const report = buildUnifiedReport({
      ...baseParams,
      privacyAnalysis: makePrivacy({
        detectedCategories: [
          {
            categoryId: 'government_id',
            label: 'Government ID',
            detected: true,
            sensitivity: 'Critical',
            weight: 5,
            uncertainty: 'CONFIRMED',
            matchedIndicators: ['passport'],
            potentialRisks: ['identity theft'],
            whyRisky: 'permanent',
            precautions: ['verify first'],
          },
          {
            categoryId: 'financial',
            label: 'Financial information',
            detected: true,
            sensitivity: 'Critical',
            weight: 5,
            uncertainty: 'CONFIRMED',
            matchedIndicators: ['bank account'],
            potentialRisks: ['fraud'],
            whyRisky: 'money',
            precautions: ['withhold'],
          },
        ],
      }),
    });
    expect(report.recommendations.some((r) => r.includes('Government ID'))).toBe(true);
    expect(report.recommendations.some((r) => r.includes('bank account'))).toBe(true);
  });

  it('recommends independent verification when no claim was analyzed', () => {
    const report = buildUnifiedReport(baseParams);
    expect(report.recommendations).toHaveLength(1);
    expect(report.recommendations[0]).toMatch(/Independently verify the organization/i);
  });

  it('suggests completing both modules when no recommendation-specific conditions exist', () => {
    const report = buildUnifiedReport({
      ...baseParams,
      claimAnalysis: makeClaim({ verdict: 'Supported', evidenceMatchStatus: 'CONFIRMED' }),
      privacyAnalysis: makePrivacy({ missingDisclosures: [] }),
    });
    expect(report.recommendations[0]).toMatch(/Use a dedicated secondary or alias email/i);
  });

  it('carries through the demo flag and produces unique sequential ids', () => {
    const demo = buildUnifiedReport({ ...baseParams, isDemoScenario: true });
    expect(demo.isDemoScenario).toBe(true);
    const a = buildUnifiedReport(baseParams);
    const b = buildUnifiedReport(baseParams);
    expect(a.id).not.toBe(b.id);
  });
});
