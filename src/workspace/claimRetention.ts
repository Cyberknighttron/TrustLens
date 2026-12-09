import type { ClaimAnalysisResult, SubclaimEvidenceMatch } from '../types/trustlens';

const CLAIM_TEXT_FIELDS = new Set([
  'input',
  'text',
  'explanation',
  'retrievalStatus',
  'verificationBoundary',
  'title',
  'sourceLabel',
  'excerpt',
  'url',
  'matchReason',
]);

function removeClaimText(value: unknown, sensitiveText: string[], fieldName = ''): unknown {
  if (typeof value === 'string') {
    if (!CLAIM_TEXT_FIELDS.has(fieldName)) return value;
    return sensitiveText.reduce((text, sensitive) => {
      if (!sensitive) return text;
      const escaped = sensitive.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return text.replace(new RegExp(escaped, 'gi'), '[claim text omitted]');
    }, value);
  }
  if (Array.isArray(value)) return value.map((item) => removeClaimText(item, sensitiveText, fieldName));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, removeClaimText(item, sensitiveText, key)])
    );
  }
  return value;
}

function sanitizeEvidenceMatches<T extends SubclaimEvidenceMatch>(matches: T[]): T[] {
  return matches.map((match) => ({
    ...match,
    matchReason: 'Evidence relevance was assessed using derived topic overlap.',
  }));
}

export function withoutRawClaimText(result: ClaimAnalysisResult): ClaimAnalysisResult {
  const sensitiveText = [result.input, ...result.subclaims.map((subclaim) => subclaim.text)]
    .filter(Boolean);
  const sanitized = removeClaimText(result, sensitiveText) as ClaimAnalysisResult;
  return {
    ...sanitized,
    input: '',
    subclaims: sanitized.subclaims.map((subclaim) => ({
      ...subclaim,
      text: `${subclaim.id} (original text not retained)`,
      evidenceMatches: sanitizeEvidenceMatches(subclaim.evidenceMatches),
    })),
    matchedEvidence: sanitizeEvidenceMatches(sanitized.matchedEvidence),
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
