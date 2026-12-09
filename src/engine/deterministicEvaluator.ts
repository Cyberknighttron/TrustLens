import {
  ProviderResultItem,
  ProviderId,
  SourceTier,
  StanceLabel,
  StanceAnalysis,
  SourceCredibility,
  SubclaimVerdict,
  EvidenceProvenanceNode,
  ClaimVerdictResult,
  ExecutionTrace,
  getProviderWeight,
  getProviderTier,
  isHighTierProvider,
  inferSourceCredibility,
  PROVIDER_CONFIGS,
} from '../types/providers';
import { ClaimAnalysisResult, SubclaimEvaluation, EvidenceRelevance, UncertaintyLabel } from '../types/trustlens';

const STANCE_CONTRADICTION_MARKERS = [
  'disproven', 'pseudoscientific', 'pseudoscience', 'scientifically false',
  'debunked', 'conspiracy theory', 'misconception', 'unfounded',
  'false claim', 'no evidence', 'does not cure', 'do not cure',
  'not effective', 'cannot cure', 'myth', 'hoax', 'incorrect',
  'refuted', 'contradicted', 'fake', 'misinformation', 'disinformation',
];

const STANCE_SUPPORT_MARKERS = [
  'confirmed', 'verified', 'proven', 'established', 'supported by',
  'evidence shows', 'research shows', 'studies show', 'according to',
  'official', 'authoritative', 'peer-reviewed', 'published in',
];

function normalizeText(text: string): string {
  return text.toLowerCase().replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractKeywords(text: string): string[] {
  const stopwords = new Set([
    'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for',
    'of', 'with', 'by', 'from', 'about', 'into', 'through', 'during',
    'before', 'after', 'above', 'below', 'between', 'among', 'is', 'are',
    'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do',
    'does', 'did', 'will', 'would', 'could', 'should', 'may', 'might',
    'must', 'can', 'this', 'that', 'these', 'those', 'it', 'its', 'as',
  ]);
  return normalizeText(text)
    .split(/\s+/)
    .filter(w => w.length >= 3 && !stopwords.has(w));
}

function calculateKeywordOverlap(keywords1: string[], keywords2: string[]): number {
  if (keywords1.length === 0 || keywords2.length === 0) return 0;
  const set1 = new Set(keywords1);
  const set2 = new Set(keywords2);
  const intersection = [...set1].filter(x => set2.has(x)).length;
  return intersection / Math.max(set1.size, set2.size);
}

function detectStance(
  subclaimText: string,
  evidenceText: string,
  evidenceCredibility: SourceCredibility
): { stance: StanceLabel; confidence: number; reasoning: string } {
  const subNorm = normalizeText(subclaimText);
  const evNorm = normalizeText(evidenceText);

  const subHasNegation = /\b(not|never|no|none|cannot|can't|doesn't|don't|isn't|aren't|without)\b/.test(subNorm);
  const evHasNegation = /\b(not|never|no|none|cannot|does not|do not|neither|without)\b/.test(evNorm);

  const contradictionHit = STANCE_CONTRADICTION_MARKERS.find(m => evNorm.includes(m));
  const supportHit = STANCE_SUPPORT_MARKERS.find(m => evNorm.includes(m));

  const subKeywords = extractKeywords(subclaimText);
  const evKeywords = extractKeywords(evidenceText);
  const overlap = calculateKeywordOverlap(subKeywords, evKeywords);

  let stance: StanceLabel = 'NEUTRAL';
  let confidence = 0.3;
  let reasoning = '';

  if (contradictionHit && !subHasNegation) {
    stance = 'REFUTES';
    confidence = 0.75 + (evidenceCredibility.isIFCNSignatory ? 0.15 : 0) + (evidenceCredibility.isGovernment ? 0.1 : 0);
    reasoning = `Evidence contains contradiction marker "${contradictionHit}" with ${Math.round(confidence * 100)}% confidence`;
  } else if (supportHit && overlap > 0.3) {
    stance = 'SUPPORTS';
    confidence = 0.65 + (evidenceCredibility.isIFCNSignatory ? 0.2 : 0) + (evidenceCredibility.isGovernment ? 0.15 : 0);
    reasoning = `Evidence contains support marker "${supportHit}" with ${Math.round(overlap * 100)}% keyword overlap`;
  } else if (overlap > 0.5) {
    stance = 'SUPPORTS';
    confidence = 0.55 + overlap * 0.3;
    reasoning = `High keyword overlap (${Math.round(overlap * 100)}%) suggests contextual alignment`;
  } else if (overlap > 0.25) {
    stance = 'NEUTRAL';
    confidence = 0.4;
    reasoning = `Moderate keyword overlap (${Math.round(overlap * 100)}%) but no explicit stance markers`;
  } else {
    stance = 'UNKNOWN';
    confidence = 0.2;
    reasoning = `Low keyword overlap (${Math.round(overlap * 100)}%); evidence appears unrelated`;
  }

  if (evidenceCredibility.isIFCNSignatory) confidence = Math.min(confidence + 0.1, 0.95);
  if (evidenceCredibility.isGovernment) confidence = Math.min(confidence + 0.1, 0.95);
  if (evidenceCredibility.isEducational) confidence = Math.min(confidence + 0.05, 0.9);
  if (evidenceCredibility.isPeerReviewed) confidence = Math.min(confidence + 0.1, 0.9);

  return { stance, confidence: Math.min(confidence, 0.95), reasoning };
}

function analyzeStanceForSubclaim(
  subclaimId: string,
  subclaimText: string,
  evidenceItems: ProviderResultItem[]
): StanceAnalysis[] {
  const analyses: StanceAnalysis[] = [];

  for (const item of evidenceItems) {
    const credibility = inferSourceCredibility(item.provider, item.url);
    const evidenceText = `${item.title} ${item.summary}`;
    const { stance, confidence, reasoning } = detectStance(subclaimText, evidenceText, credibility);

    analyses.push({
      subclaimId,
      subclaimText,
      evidenceId: item.id,
      evidenceTitle: item.title,
      evidenceUrl: item.url,
      evidenceProvider: item.provider,
      stance,
      confidence,
      reasoning,
    });
  }

  return analyses;
}

function calculateSubclaimVerdict(
  subclaimId: string,
  subclaimText: string,
  stanceAnalyses: StanceAnalysis[]
): SubclaimVerdict {
  const supportingAnalyses = stanceAnalyses.filter(a => a.stance === 'SUPPORTS');
  const refutingAnalyses = stanceAnalyses.filter(a => a.stance === 'REFUTES');
  const neutralAnalyses = stanceAnalyses.filter(a => a.stance === 'NEUTRAL');

  let supportingWeight = 0;
  let refutingWeight = 0;
  let neutralWeight = 0;

  for (const analysis of supportingAnalyses) {
    const credibility = inferSourceCredibility(analysis.evidenceProvider, analysis.evidenceUrl);
    supportingWeight += analysis.confidence * credibility.weight;
  }

  for (const analysis of refutingAnalyses) {
    const credibility = inferSourceCredibility(analysis.evidenceProvider, analysis.evidenceUrl);
    refutingWeight += analysis.confidence * credibility.weight;
  }

  for (const analysis of neutralAnalyses) {
    const credibility = inferSourceCredibility(analysis.evidenceProvider, analysis.evidenceUrl);
    neutralWeight += analysis.confidence * credibility.weight * 0.5;
  }

  const totalWeight = supportingWeight + refutingWeight + neutralWeight;
  const weightDiff = Math.abs(supportingWeight - refutingWeight);
  const contestedThreshold = totalWeight * 0.15;

  let verdict: SubclaimVerdict['verdict'];
  let confidence = 0;

  if (supportingWeight > 0 && refutingWeight === 0) {
    verdict = 'SUPPORTED';
    confidence = Math.min(supportingWeight / (supportingWeight + 1), 0.9);
  } else if (refutingWeight > 0 && supportingWeight === 0) {
    verdict = 'REFUTED';
    confidence = Math.min(refutingWeight / (refutingWeight + 1), 0.9);
  } else if (supportingWeight > 0 && refutingWeight > 0) {
    if (weightDiff <= contestedThreshold) {
      verdict = 'CONTESTED';
      confidence = 0.4;
    } else if (supportingWeight > refutingWeight) {
      verdict = 'SUPPORTED';
      confidence = Math.min(0.6 + (weightDiff / totalWeight) * 0.3, 0.85);
    } else {
      verdict = 'REFUTED';
      confidence = Math.min(0.6 + (weightDiff / totalWeight) * 0.3, 0.85);
    }
  } else {
    verdict = 'INSUFFICIENT_EVIDENCE';
    confidence = 0.1;
  }

  const provenance: EvidenceProvenanceNode[] = stanceAnalyses.map(a => {
    const credibility = inferSourceCredibility(a.evidenceProvider, a.evidenceUrl);
    return {
      subclaimId,
      evidenceId: a.evidenceId,
      evidenceTitle: a.evidenceTitle,
      evidenceUrl: a.evidenceUrl,
      provider: a.evidenceProvider,
      stance: a.stance,
      weight: a.confidence * credibility.weight,
      excerpt: a.reasoning,
    };
  });

  return {
    subclaimId,
    subclaimText,
    verdict,
    supportingWeight,
    refutingWeight,
    neutralWeight,
    totalWeight,
    confidence,
    stanceAnalyses,
    provenance,
  };
}

export function evaluateClaimDeterministically(
  claimInput: string,
  subclaims: SubclaimEvaluation[],
  evidenceItems: ProviderResultItem[],
  trace: ExecutionTrace
): ClaimVerdictResult {
  const claimId = `CLM-${Date.now().toString(36).toUpperCase()}`;
  const subclaimVerdicts: SubclaimVerdict[] = [];

  for (const subclaim of subclaims) {
    const stanceAnalyses = analyzeStanceForSubclaim(subclaim.id, subclaim.text, evidenceItems);
    const verdict = calculateSubclaimVerdict(subclaim.id, subclaim.text, stanceAnalyses);
    subclaimVerdicts.push(verdict);
  }

  const supportedCount = subclaimVerdicts.filter(v => v.verdict === 'SUPPORTED').length;
  const refutedCount = subclaimVerdicts.filter(v => v.verdict === 'REFUTED').length;
  const contestedCount = subclaimVerdicts.filter(v => v.verdict === 'CONTESTED').length;
  const insufficientCount = subclaimVerdicts.filter(v => v.verdict === 'INSUFFICIENT_EVIDENCE').length;

  let overallVerdict: ClaimVerdictResult['overallVerdict'];
  let aggregateConfidence = 0;

  if (refutedCount > 0 && supportedCount === 0 && contestedCount === 0) {
    overallVerdict = 'REFUTED';
    aggregateConfidence = Math.max(...subclaimVerdicts.filter(v => v.verdict === 'REFUTED').map(v => v.confidence));
  } else if (supportedCount > 0 && refutedCount === 0 && contestedCount === 0) {
    overallVerdict = 'SUPPORTED';
    aggregateConfidence = Math.max(...subclaimVerdicts.filter(v => v.verdict === 'SUPPORTED').map(v => v.confidence));
  } else if (contestedCount > 0 || (supportedCount > 0 && refutedCount > 0)) {
    overallVerdict = 'CONTESTED';
    aggregateConfidence = 0.4;
  } else {
    overallVerdict = 'INSUFFICIENT_EVIDENCE';
    aggregateConfidence = 0.1;
  }

  const allProvenance: EvidenceProvenanceNode[] = [];
  for (const sv of subclaimVerdicts) {
    allProvenance.push(...sv.provenance);
  }

  const providerBreakdown: Record<string, { weight: number; count: number }> = {};
  for (const item of evidenceItems) {
    const credibility = inferSourceCredibility(item.provider, item.url);
    if (!providerBreakdown[item.provider]) {
      providerBreakdown[item.provider] = { weight: 0, count: 0 };
    }
    providerBreakdown[item.provider].weight += credibility.weight;
    providerBreakdown[item.provider].count += 1;
  }

  return {
    claimId,
    input: claimInput,
    overallVerdict,
    subclaimVerdicts,
    aggregateConfidence,
    evidenceProvenanceGraph: allProvenance,
    providerBreakdown: providerBreakdown as Record<ProviderId, { weight: number; count: number }>,
    executionTrace: trace,
  };
}

export function mapToLegacyVerdict(
  deterministicResult: ClaimVerdictResult
): { verdict: ClaimAnalysisResult['verdict']; evidenceMatchStatus: UncertaintyLabel; explanation: string } {
  const { overallVerdict, aggregateConfidence, subclaimVerdicts } = deterministicResult;

  switch (overallVerdict) {
    case 'SUPPORTED':
      return {
        verdict: 'Supported',
        evidenceMatchStatus: aggregateConfidence > 0.7 ? 'CONFIRMED' : 'INFERRED',
        explanation: `Deterministic evaluation found supporting evidence across ${subclaimVerdicts.filter(v => v.verdict === 'SUPPORTED').length} subclaim(s) with ${Math.round(aggregateConfidence * 100)}% confidence.`,
      };
    case 'REFUTED':
      return {
        verdict: 'Disputed',
        evidenceMatchStatus: aggregateConfidence > 0.7 ? 'CONFIRMED' : 'INFERRED',
        explanation: `Deterministic evaluation found refuting evidence across ${subclaimVerdicts.filter(v => v.verdict === 'REFUTED').length} subclaim(s) with ${Math.round(aggregateConfidence * 100)}% confidence.`,
      };
    case 'CONTESTED':
      return {
        verdict: 'Inconclusive',
        evidenceMatchStatus: 'INFERRED',
        explanation: `Deterministic evaluation found conflicting evidence: ${subclaimVerdicts.filter(v => v.verdict === 'SUPPORTED').length} supported, ${subclaimVerdicts.filter(v => v.verdict === 'REFUTED').length} refuted, ${subclaimVerdicts.filter(v => v.verdict === 'CONTESTED').length} contested. Verdict is Contested.`,
      };
    default:
      return {
        verdict: 'Inconclusive',
        evidenceMatchStatus: 'UNKNOWN',
        explanation: `Deterministic evaluation found insufficient reliable evidence across ${subclaimVerdicts.length} subclaim(s).`,
      };
  }
}