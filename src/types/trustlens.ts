import type {
  ExternalFactCheckRecord,
  ProviderOutcome,
  ProviderOutcomeStatus,
} from './providers';

export type UncertaintyLabel = 'CONFIRMED' | 'INFERRED' | 'UNKNOWN';

export type ClaimVerdict = 'Supported' | 'Disputed' | 'Inconclusive';

export type EvidenceRelevance = 'Supports' | 'Disputes' | 'Partially Relevant' | 'Unrelated';

export type DataProvenance = 'real_user' | 'demo' | 'benchmark';

export type EvidenceSourceMode =
  | 'Live Evidence Retrieval'
  | 'Live Evidence Retrieval Unavailable'
  | 'Built-in Demo Dataset'
  | 'Demo Fallback Dataset';

export type DataCategoryId =
  | 'name'
  | 'email'
  | 'phone'
  | 'address'
  | 'government_id'
  | 'financial'
  | 'location';

export type SensitivityLevel = 'Low' | 'Moderate' | 'High' | 'Critical';

export type WhatIfOptionId = 'submit' | 'refuse' | 'revoke';

export type ReversibilityLevel = 'High' | 'Moderate' | 'Low' | 'Very Low';

export interface EvidenceRecord {
  id: string;
  title: string;
  sourceLabel: string;
  excerpt: string;
  recordedDate: string;
  isDemoData: boolean;
  provenance: DataProvenance;
  url?: string;
}

export interface SubclaimEvidenceMatch {
  evidence: EvidenceRecord;
  relevance: EvidenceRelevance;
  matchReason: string;
}

export interface SubclaimEvaluation {
  id: string;
  text: string;
  verdict: ClaimVerdict;
  evidenceMatch: UncertaintyLabel;
  explanation: string;
  evidenceMatches: SubclaimEvidenceMatch[];
}

export interface ClaimUnderstandingMetadata {
  providerStatus: ProviderOutcomeStatus;
  decompositionSource: 'gemini' | 'deterministic';
  errorCode?: string;
}

export interface ClaimAnalysisResult {
  id: string;
  input: string;
  inputType: 'claim' | 'url';
  verdict: ClaimVerdict;
  uncertainty: UncertaintyLabel;
  evidenceMatchStatus: UncertaintyLabel;
  provenance: DataProvenance;
  sourceMode: EvidenceSourceMode;
  retrievalStatus: string;
  factCheckOutcomes?: ProviderOutcome<ExternalFactCheckRecord>[];
  explanation: string;
  verificationBoundary: string;
  subclaims: SubclaimEvaluation[];
  matchedEvidence: Array<{
    evidence: EvidenceRecord;
    relevance: EvidenceRelevance;
    matchReason: string;
  }>;
  analyzedAt: string;
  isDemoMatch: boolean;
  claimUnderstanding?: ClaimUnderstandingMetadata;
}

export interface DetectedCategoryItem {
  categoryId: DataCategoryId;
  label: string;
  detected: boolean;
  sensitivity: SensitivityLevel;
  weight: number;
  uncertainty: UncertaintyLabel;
  matchedIndicators: string[];
  potentialRisks: string[];
  whyRisky: string;
  precautions: string[];
}

export interface PrivacyFinding {
  id: string;
  statement: string;
  uncertainty: UncertaintyLabel;
  rationale: string;
}

export interface PrivacyAnalysisResult {
  id: string;
  provenance: DataProvenance;
  rawCharCount: number;
  redactionTriggered: boolean;
  redactionNotice: string | null;
  overallSensitivity: SensitivityLevel;
  riskScore: number;
  maxPossibleScore: number;
  detectedCategories: DetectedCategoryItem[];
  undetectedCategories: DetectedCategoryItem[];
  findings: PrivacyFinding[];
  missingDisclosures: string[];
  summary: string;
  analyzedAt: string;
}

export interface WhatIfScenarioOutcome {
  optionId: WhatIfOptionId;
  title: string;
  promptQuestion: string;
  uncertainty: UncertaintyLabel;
  reversibility: ReversibilityLevel;
  reversibilityRationale: string;
  possibleBenefits: string[];
  possibleRisks: string[];
  potentialConsequences: string[];
  ruleBasis: string;
}

export interface ReportFindingItem {
  category: 'Claim' | 'Privacy' | 'Scenario';
  statement: string;
  uncertainty: UncertaintyLabel;
}

export interface UnifiedTrustLensReport {
  id: string;
  title: string;
  generatedAt: string;
  provenance: DataProvenance;
  isDemoScenario: boolean;
  claimAnalysis: ClaimAnalysisResult | null;
  privacyAnalysis: PrivacyAnalysisResult | null;
  whatIfOutcomes: WhatIfScenarioOutcome[];
  confirmedFindings: ReportFindingItem[];
  inferredFindings: ReportFindingItem[];
  unknownFindings: ReportFindingItem[];
  recommendations: string[];
}

export interface AnalysisHistoryRecord {
  id: string;
  title: string;
  createdAt: string;
  provenance: DataProvenance;
  claimVerdict: ClaimVerdict | 'Not Run';
  privacyLevel: SensitivityLevel | 'Not Run';
  detectedCategoryCount: number;
  isDemo: boolean;
  report: UnifiedTrustLensReport;
}

export function inferLegacyProvenance(record: Partial<AnalysisHistoryRecord>): DataProvenance {
  if (record.provenance) return record.provenance;
  if (record.isDemo === true || record.report?.isDemoScenario) return 'demo';
  if (record.report?.provenance === 'demo') return 'demo';
  if (record.report?.provenance === 'benchmark') return 'benchmark';
  const claim = record.report?.claimAnalysis;
  if (claim?.provenance) return claim.provenance;
  const privacy = record.report?.privacyAnalysis;
  if (privacy?.provenance) return privacy.provenance;
  if (claim?.sourceMode === 'Built-in Demo Dataset' || claim?.sourceMode === 'Demo Fallback Dataset') return 'demo';
  const legacyText = `${record.title ?? ''} ${claim?.input ?? ''}`;
  if (legacyText.includes('DEMO DATA') || /demo-[a-z0-9-]+\.example/i.test(legacyText)) return 'demo';
  return 'real_user';
}

export function provenanceForClaimSource(sourceMode: EvidenceSourceMode): DataProvenance {
  return sourceMode === 'Built-in Demo Dataset' || sourceMode === 'Demo Fallback Dataset' ? 'demo' : 'real_user';
}

export function withEvidenceProvenance<T extends EvidenceRecord>(evidence: T): T {
  return {
    ...evidence,
    provenance: evidence.provenance ?? (evidence.isDemoData ? 'demo' : 'real_user'),
  };
}

export function withClaimProvenance<T extends ClaimAnalysisResult>(result: T): T {
  return {
    ...result,
    provenance: result.provenance ?? provenanceForClaimSource(result.sourceMode),
    matchedEvidence: result.matchedEvidence.map((match) => ({
      ...match,
      evidence: withEvidenceProvenance(match.evidence),
    })),
    subclaims: result.subclaims.map((subclaim) => ({
      ...subclaim,
      evidenceMatches: subclaim.evidenceMatches.map((match) => ({
        ...match,
        evidence: withEvidenceProvenance(match.evidence),
      })),
    })),
  };
}

export function withRecordProvenance<T extends AnalysisHistoryRecord>(record: T): T {
  const provenance = inferLegacyProvenance(record);
  return {
    ...record,
    provenance,
    isDemo: provenance === 'demo',
    report: {
      ...record.report,
      provenance: record.report.provenance ?? provenance,
      isDemoScenario: provenance === 'demo' || record.report.isDemoScenario,
      claimAnalysis: record.report.claimAnalysis
        ? withClaimProvenance(record.report.claimAnalysis)
        : null,
    },
  };
}
