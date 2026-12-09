import { describe, expect, it } from 'vitest';
import { runWhatIfScenarios } from '../src/engine/whatIfEngine';
import type { ClaimAnalysisResult } from '../src/types/trustlens';

function makeClaim(verdict: ClaimAnalysisResult['verdict']): ClaimAnalysisResult {
  return {
    id: 'CLM-TEST',
    input: 'test claim',
    inputType: 'claim',
    verdict,
    uncertainty: 'INFERRED',
    evidenceMatchStatus: 'INFERRED',
    provenance: 'real_user',
    sourceMode: 'Live Evidence Retrieval',
    retrievalStatus: 'test',
    explanation: 'test',
    verificationBoundary: 'test',
    subclaims: [],
    matchedEvidence: [],
    analyzedAt: new Date(0).toISOString(),
    isDemoMatch: false,
  };
}

const baseInput = {
  detectedCategoryIds: [],
  overallSensitivity: 'Low' as const,
  hasDeletionPolicyDisclosed: false,
  claimAnalysis: null,
};

describe('what-if scenario generation', () => {
  it('always returns exactly three scenarios: submit, refuse, revoke', () => {
    const outcomes = runWhatIfScenarios(baseInput);
    expect(outcomes).toHaveLength(3);
    expect(outcomes.map((o) => o.optionId)).toEqual(['submit', 'refuse', 'revoke']);
  });

  it('lists no exposure risk when no categories are selected', () => {
    const submit = runWhatIfScenarios(baseInput).find((o) => o.optionId === 'submit')!;
    expect(submit.possibleRisks[0]).toMatch(/minimal personal exposure/i);
  });

  it('counts exposed categories in the submit scenario', () => {
    const submit = runWhatIfScenarios({
      ...baseInput,
      detectedCategoryIds: ['email', 'phone'],
      overallSensitivity: 'Moderate',
    }).find((o) => o.optionId === 'submit')!;
    expect(submit.possibleRisks.some((r) => r.includes('2 personal data categories'))).toBe(true);
    expect(submit.possibleRisks.some((r) => r.includes('Email, Phone number'))).toBe(true);
  });

  it('escalates submit risk language when the claim is Disputed', () => {
    const submit = runWhatIfScenarios({
      ...baseInput,
      claimAnalysis: makeClaim('Disputed'),
    }).find((o) => o.optionId === 'submit')!;
    expect(submit.possibleRisks.some((r) => r.toLowerCase().includes('disputed'))).toBe(true);
  });

  it('flags UNKNOWN operator trustworthiness when the claim is Inconclusive', () => {
    const submit = runWhatIfScenarios({
      ...baseInput,
      claimAnalysis: makeClaim('Inconclusive'),
    }).find((o) => o.optionId === 'submit')!;
    expect(submit.possibleRisks.some((r) => r.includes('UNKNOWN'))).toBe(true);
  });
});

describe('reversibility classification', () => {
  it('classifies submit as Very Low reversibility with critical categories', () => {
    const submit = runWhatIfScenarios({
      ...baseInput,
      detectedCategoryIds: ['government_id'],
      overallSensitivity: 'High',
    }).find((o) => o.optionId === 'submit')!;
    expect(submit.reversibility).toBe('Very Low');
  });

  it('classifies submit as Low with address or location only', () => {
    for (const ids of [['address'], ['location'], ['address', 'location']] as const) {
      const submit = runWhatIfScenarios({
        ...baseInput,
        detectedCategoryIds: [...ids],
        overallSensitivity: 'High',
      }).find((o) => o.optionId === 'submit')!;
      expect(submit.reversibility).toBe('Low');
    }
  });

  it('classifies submit as Moderate with only low-sensitivity categories', () => {
    const submit = runWhatIfScenarios({
      ...baseInput,
      detectedCategoryIds: ['name', 'email'],
      overallSensitivity: 'Moderate',
    }).find((o) => o.optionId === 'submit')!;
    expect(submit.reversibility).toBe('Moderate');
  });

  it('always classifies refuse as High reversibility', () => {
    const refuse = runWhatIfScenarios({
      ...baseInput,
      detectedCategoryIds: ['government_id', 'financial'],
      overallSensitivity: 'Critical',
    }).find((o) => o.optionId === 'refuse')!;
    expect(refuse.reversibility).toBe('High');
  });

  it('classifies revoke as Low when no deletion policy is disclosed, even without critical data', () => {
    const revoke = runWhatIfScenarios({
      ...baseInput,
      detectedCategoryIds: ['name'],
      hasDeletionPolicyDisclosed: false,
    }).find((o) => o.optionId === 'revoke')!;
    expect(revoke.reversibility).toBe('Low');
    expect(revoke.uncertainty).toBe('UNKNOWN');
  });

  it('classifies revoke as Moderate when deletion is disclosed and data is non-critical', () => {
    const revoke = runWhatIfScenarios({
      ...baseInput,
      detectedCategoryIds: ['email'],
      hasDeletionPolicyDisclosed: true,
    }).find((o) => o.optionId === 'revoke')!;
    expect(revoke.reversibility).toBe('Moderate');
  });

  it('classifies revoke as Low when deletion is disclosed but critical data is involved', () => {
    const revoke = runWhatIfScenarios({
      ...baseInput,
      detectedCategoryIds: ['financial'],
      overallSensitivity: 'Critical',
      hasDeletionPolicyDisclosed: true,
    }).find((o) => o.optionId === 'revoke')!;
    expect(revoke.reversibility).toBe('Low');
  });

  it('warns that revocation cannot invalidate already-copied critical records', () => {
    const revoke = runWhatIfScenarios({
      ...baseInput,
      detectedCategoryIds: ['government_id'],
      hasDeletionPolicyDisclosed: true,
    }).find((o) => o.optionId === 'revoke')!;
    expect(revoke.possibleRisks.some((r) => r.includes('does NOT invalidate'))).toBe(true);
  });
});
