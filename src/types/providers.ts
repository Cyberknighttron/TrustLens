export type ProviderId =
  | 'tavily'
  | 'google_fact_check'
  | 'wikipedia'
  | 'duckduckgo'
  | 'demo';

export type ProviderStatus =
  | 'success'
  | 'rate_limited'
  | 'unavailable'
  | 'error'
  | 'no_results'
  | 'timeout';

export interface ProviderConfig {
  id: ProviderId;
  name: string;
  baseUrl: string;
  requiresApiKey: boolean;
  rateLimit: {
    requestsPerMinute: number;
    requestsPerDay: number;
  };
  tier: SourceTier;
  weight: number;
}

export type SourceTier =
  | 'authoritative'
  | 'fact_checker'
  | 'encyclopedia'
  | 'general_web'
  | 'demo';

export interface ProviderRequest {
  query: string;
  subclaims?: string[];
  maxResults?: number;
}

export interface ProviderResultItem {
  id: string;
  title: string;
  url: string;
  summary: string;
  provider: ProviderId;
  retrievedAt: string;
  metadata?: Record<string, unknown>;
}

export interface ProviderResponse {
  provider: ProviderId;
  status: ProviderStatus;
  message: string;
  items: ProviderResultItem[];
  latencyMs: number;
  error?: string;
}

export interface ProviderOutcome {
  provider: ProviderId;
  status: ProviderStatus;
  items: ProviderResultItem[];
  latencyMs: number;
  error?: string;
}

export interface AggregatedEvidence {
  items: ProviderResultItem[];
  providerOutcomes: ProviderOutcome[];
  totalLatencyMs: number;
  successfulProviders: ProviderId[];
  failedProviders: ProviderId[];
  deduplicatedCount: number;
}

export type StanceLabel = 'SUPPORTS' | 'REFUTES' | 'NEUTRAL' | 'UNKNOWN';

export interface StanceAnalysis {
  subclaimId: string;
  subclaimText: string;
  evidenceId: string;
  evidenceTitle: string;
  evidenceUrl: string;
  evidenceProvider: ProviderId;
  stance: StanceLabel;
  confidence: number;
  reasoning: string;
}

export interface SourceCredibility {
  provider: ProviderId;
  domain: string;
  tier: SourceTier;
  weight: number;
  isIFCNSignatory: boolean;
  isGovernment: boolean;
  isEducational: boolean;
  isPeerReviewed: boolean;
}

export interface SubclaimVerdict {
  subclaimId: string;
  subclaimText: string;
  verdict: 'SUPPORTED' | 'REFUTED' | 'CONTESTED' | 'INSUFFICIENT_EVIDENCE';
  supportingWeight: number;
  refutingWeight: number;
  neutralWeight: number;
  totalWeight: number;
  confidence: number;
  stanceAnalyses: StanceAnalysis[];
  provenance: EvidenceProvenanceNode[];
}

export interface EvidenceProvenanceNode {
  subclaimId: string;
  evidenceId: string;
  evidenceTitle: string;
  evidenceUrl: string;
  provider: ProviderId;
  stance: StanceLabel;
  weight: number;
  excerpt: string;
}

export interface ClaimVerdictResult {
  claimId: string;
  input: string;
  overallVerdict: 'SUPPORTED' | 'REFUTED' | 'CONTESTED' | 'INSUFFICIENT_EVIDENCE';
  subclaimVerdicts: SubclaimVerdict[];
  aggregateConfidence: number;
  evidenceProvenanceGraph: EvidenceProvenanceNode[];
  providerBreakdown: Record<ProviderId, { weight: number; count: number }>;
  executionTrace: ExecutionTrace;
}

export interface ExecutionTrace {
  traceId: string;
  startedAt: string;
  completedAt: string;
  totalDurationMs: number;
  stages: TraceStage[];
  providerLatencies: Record<ProviderId, number>;
  cacheHits: string[];
  cacheMisses: string[];
  fallbackUsed: boolean;
  errors: TraceError[];
}

export interface TraceStage {
  name: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  status: 'success' | 'partial' | 'failed';
  details: Record<string, unknown>;
}

export interface TraceError {
  stage: string;
  provider?: ProviderId;
  message: string;
  timestamp: string;
}

export const PROVIDER_CONFIGS: Record<ProviderId, ProviderConfig> = {
  tavily: {
    id: 'tavily',
    name: 'Tavily Search API',
    baseUrl: 'https://api.tavily.com',
    requiresApiKey: true,
    rateLimit: { requestsPerMinute: 20, requestsPerDay: 1000 },
    tier: 'general_web',
    weight: 1.0,
  },
  google_fact_check: {
    id: 'google_fact_check',
    name: 'Google Fact Check Tools API',
    baseUrl: 'https://factchecktools.googleapis.com',
    requiresApiKey: true,
    rateLimit: { requestsPerMinute: 30, requestsPerDay: 10000 },
    tier: 'fact_checker',
    weight: 2.5,
  },
  wikipedia: {
    id: 'wikipedia',
    name: 'Wikipedia Public API',
    baseUrl: 'https://en.wikipedia.org/w/api.php',
    requiresApiKey: false,
    rateLimit: { requestsPerMinute: 100, requestsPerDay: 10000 },
    tier: 'encyclopedia',
    weight: 1.5,
  },
  duckduckgo: {
    id: 'duckduckgo',
    name: 'DuckDuckGo Instant Answer API',
    baseUrl: 'https://api.duckduckgo.com',
    requiresApiKey: false,
    rateLimit: { requestsPerMinute: 50, requestsPerDay: 5000 },
    tier: 'general_web',
    weight: 1.0,
  },
  demo: {
    id: 'demo',
    name: 'Built-in Demo Dataset',
    baseUrl: 'local',
    requiresApiKey: false,
    rateLimit: { requestsPerMinute: 1000, requestsPerDay: 100000 },
    tier: 'demo',
    weight: 0.5,
  },
};

export function getProviderConfig(provider: ProviderId): ProviderConfig {
  return PROVIDER_CONFIGS[provider];
}

export function getProviderWeight(provider: ProviderId): number {
  return PROVIDER_CONFIGS[provider].weight;
}

export function getProviderTier(provider: ProviderId): SourceTier {
  return PROVIDER_CONFIGS[provider].tier;
}

export function isHighTierProvider(provider: ProviderId): boolean {
  const tier = getProviderTier(provider);
  return tier === 'authoritative' || tier === 'fact_checker';
}

export function getDomainFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return 'unknown';
  }
}

export function inferSourceCredibility(provider: ProviderId, url: string): SourceCredibility {
  const domain = getDomainFromUrl(url);
  const config = getProviderConfig(provider);
  const isGov = domain.endsWith('.gov') || domain.endsWith('.gov.');
  const isEdu = domain.endsWith('.edu') || domain.endsWith('.edu.');
  const ifcnDomains = [
    'snopes.com',
    'factcheck.org',
    'politifact.com',
    'reuters.com/fact-check',
    'apnews.com/fact-check',
    'fullfact.org',
    'africacheck.org',
    'boomlive.in',
    'factcrescendo.com',
    'thelogicalindian.com/fact-check',
  ];
  const isIFCN = ifcnDomains.some(d => domain.includes(d));

  return {
    provider,
    domain,
    tier: config.tier,
    weight: config.weight,
    isIFCNSignatory: isIFCN,
    isGovernment: isGov,
    isEducational: isEdu,
    isPeerReviewed: domain.includes('pubmed') || domain.includes('arxiv') || domain.includes('doi.org'),
  };
}