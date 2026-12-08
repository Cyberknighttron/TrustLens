import type { ClaimAnalysisResult } from '../types/trustlens';

function sanitizeEvidenceMatches<T extends { matchReason: string }>(matches: T[]): T[] {
  return matches.map((match) => ({
    ...match,
    matchReason: 'Evidence relevance was assessed using derived topic overlap.',
  }));
}

export function withoutRawClaimText(result: ClaimAnalysisResult): ClaimAnalysisResult {
  return {
    ...result,
    input: '',
    subclaims: result.subclaims.map((subclaim) => ({
      ...subclaim,
      text: `${subclaim.id} (original text not retained)`,
      evidenceMatches: sanitizeEvidenceMatches(subclaim.evidenceMatches),
    })),
    matchedEvidence: sanitizeEvidenceMatches(result.matchedEvidence),
  };
}

export function claimAnalysisForReport(
  result: ClaimAnalysisResult,
  includeOriginalClaimText: boolean
): ClaimAnalysisResult {
  return includeOriginalClaimText ? result : withoutRawClaimText(result);
}

export function safeClaimReportTitle(title: string, result: ClaimAnalysisResult | null, includeOriginalClaimText: boolean): string {
  if (!result || includeOriginalClaimText) return title;
  return result.provenance === 'demo' ? 'TrustLens Demo Claim Assessment' : 'TrustLens Claim Assessment';
}

export function persistedClaimResult(result: ClaimAnalysisResult | null): ClaimAnalysisResult | null {
  return result ? withoutRawClaimText(result) : null;
}
