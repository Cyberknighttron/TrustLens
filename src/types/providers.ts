export const PROVIDER_IDS = [
  'gemini',
  'tavily',
  'google_fact_check',
  'wikipedia',
  'duckduckgo',
] as const;

export type ProviderId = (typeof PROVIDER_IDS)[number];
export type AiProviderId = 'gemini';
export type WebSearchProviderId = 'tavily' | 'wikipedia' | 'duckduckgo';
export type FactCheckProviderId = 'google_fact_check';

export const PROVIDER_OUTCOME_STATUSES = [
  'success',
  'no_results',
  'unavailable',
  'rate_limited',
  'error',
] as const;

const MAX_PROVIDER_OUTCOME_ITEMS = 100;

export type ProviderOutcomeStatus =
  (typeof PROVIDER_OUTCOME_STATUSES)[number];

export interface ProviderExecutionContext {
  requestId: string;
  signal: AbortSignal;
  deadlineAt: number;
}

export interface ProviderOutcome<T> {
  providerId: ProviderId;
  status: ProviderOutcomeStatus;
  items: T[];
  completedAt: string;
  message?: string;
  errorCode?: string;
  retryAfterMs?: number;
}

export interface SearchEvidence {
  id: string;
  providerId: WebSearchProviderId;
  providerRecordId?: string;
  title: string;
  url: string;
  excerpt: string;
  retrievedAt: string;
  publishedAt?: string;
  relevanceScore?: number;
}

export interface ExternalFactCheckRecord {
  id: string;
  providerId: FactCheckProviderId;
  providerRecordId?: string;
  claimReviewed: string;
  claimant?: string;
  claimDate?: string;
  textualRating: string;
  publisher: {
    name: string;
    site?: string;
  };
  reviewTitle?: string;
  languageCode?: string;
  reviewUrl: string;
  reviewDate?: string;
  retrievedAt: string;
}

export interface ClaimUnderstanding {
  subclaims: string[];
  language?: string;
}

export interface AnalysisOrchestrationResponse {
  requestId: string;
  claimUnderstanding: ProviderOutcome<ClaimUnderstanding> | null;
  searchOutcomes: ProviderOutcome<SearchEvidence>[];
  factCheckOutcomes: ProviderOutcome<ExternalFactCheckRecord>[];
}

export interface AiLanguageModelProvider {
  readonly id: AiProviderId;
  understandClaim(
    input: { claim: string },
    context: ProviderExecutionContext
  ): Promise<ProviderOutcome<ClaimUnderstanding>>;
}

export interface WebSearchProvider {
  readonly id: WebSearchProviderId;
  search(
    input: { query: string; maxResults: number },
    context: ProviderExecutionContext
  ): Promise<ProviderOutcome<SearchEvidence>>;
}

export interface FactCheckProvider {
  readonly id: FactCheckProviderId;
  search(
    input: { claim: string; language?: string },
    context: ProviderExecutionContext
  ): Promise<ProviderOutcome<ExternalFactCheckRecord>>;
}

export function isProviderId(value: unknown): value is ProviderId {
  return PROVIDER_IDS.some((providerId) => providerId === value);
}

export function isProviderOutcomeStatus(
  value: unknown
): value is ProviderOutcomeStatus {
  return PROVIDER_OUTCOME_STATUSES.some((status) => status === value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  allowedKeys: readonly string[]
): boolean {
  return Object.keys(value).every((key) => allowedKeys.includes(key));
}

function isNonEmptyString(value: unknown, maxLength: number): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= maxLength
  );
}

function isValidDate(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function isHttpUrl(value: unknown): value is string {
  if (!isNonEmptyString(value, 2048)) return false;

  try {
    const url = new URL(value);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.username === '' &&
      url.password === ''
    );
  } catch {
    return false;
  }
}

function isPublisherSite(value: unknown): value is string {
  if (!isNonEmptyString(value, 2048)) return false;
  if (isHttpUrl(value)) return true;

  if (/\s|[/\\:@?#]/.test(value)) return false;
  try {
    const url = new URL(`https://${value}`);
    return (
      url.username === '' &&
      url.password === '' &&
      url.pathname === '/' &&
      url.search === '' &&
      url.hash === '' &&
      url.hostname.toLowerCase() === value.toLowerCase()
    );
  } catch {
    return false;
  }
}

export function isSearchEvidence(value: unknown): value is SearchEvidence {
  if (!isRecord(value)) return false;
  if (
    !hasOnlyKeys(value, [
      'id',
      'providerId',
      'providerRecordId',
      'title',
      'url',
      'excerpt',
      'retrievedAt',
      'publishedAt',
      'relevanceScore',
    ])
  ) {
    return false;
  }

  if (
    !isNonEmptyString(value.id, 256) ||
    (value.providerId !== 'tavily' &&
      value.providerId !== 'wikipedia' &&
      value.providerId !== 'duckduckgo') ||
    (value.providerRecordId !== undefined &&
      !isNonEmptyString(value.providerRecordId, 512)) ||
    !isNonEmptyString(value.title, 1000) ||
    !isHttpUrl(value.url) ||
    typeof value.excerpt !== 'string' ||
    value.excerpt.length > 8000 ||
    !isValidDate(value.retrievedAt)
  ) {
    return false;
  }

  return (
    (value.publishedAt === undefined || isValidDate(value.publishedAt)) &&
    (value.relevanceScore === undefined ||
      (typeof value.relevanceScore === 'number' &&
        Number.isFinite(value.relevanceScore) &&
        value.relevanceScore >= 0 &&
        value.relevanceScore <= 1))
  );
}

export function isExternalFactCheckRecord(
  value: unknown
): value is ExternalFactCheckRecord {
  if (!isRecord(value) || !isRecord(value.publisher)) return false;
  if (
    !hasOnlyKeys(value, [
      'id',
      'providerId',
      'providerRecordId',
      'claimReviewed',
      'claimant',
      'claimDate',
      'textualRating',
      'publisher',
      'reviewTitle',
      'languageCode',
      'reviewUrl',
      'reviewDate',
      'retrievedAt',
    ]) ||
    !hasOnlyKeys(value.publisher, ['name', 'site'])
  ) {
    return false;
  }

  if (
    !isNonEmptyString(value.id, 256) ||
    value.providerId !== 'google_fact_check' ||
    (value.providerRecordId !== undefined &&
      !isNonEmptyString(value.providerRecordId, 512)) ||
    !isNonEmptyString(value.claimReviewed, 4000) ||
    (value.claimant !== undefined &&
      !isNonEmptyString(value.claimant, 1000)) ||
    (value.claimDate !== undefined && !isValidDate(value.claimDate)) ||
    !isNonEmptyString(value.textualRating, 1000) ||
    !isNonEmptyString(value.publisher.name, 1000) ||
    !isHttpUrl(value.reviewUrl) ||
    !isValidDate(value.retrievedAt)
  ) {
    return false;
  }

  if (
    (value.reviewTitle !== undefined &&
      !isNonEmptyString(value.reviewTitle, 1000)) ||
    (value.languageCode !== undefined &&
      (!isNonEmptyString(value.languageCode, 35) ||
        !/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(value.languageCode)))
  ) {
    return false;
  }

  if (
    value.publisher.site !== undefined &&
    !isPublisherSite(value.publisher.site)
  ) {
    return false;
  }

  return value.reviewDate === undefined || isValidDate(value.reviewDate);
}

export function isClaimUnderstanding(
  value: unknown
): value is ClaimUnderstanding {
  if (!isRecord(value) || !Array.isArray(value.subclaims)) return false;
  if (!hasOnlyKeys(value, ['subclaims', 'language'])) return false;

  if (
    value.subclaims.length === 0 ||
    value.subclaims.length > 20 ||
    !value.subclaims.every((claim) => isNonEmptyString(claim, 2000))
  ) {
    return false;
  }

  return (
    value.language === undefined ||
    isNonEmptyString(value.language, 35)
  );
}

export function parseProviderOutcome<T>(
  value: unknown,
  isItem: (item: unknown) => item is T
): ProviderOutcome<T> | null {
  if (!isRecord(value) || !Array.isArray(value.items)) return null;
  if (value.items.length > MAX_PROVIDER_OUTCOME_ITEMS) return null;
  if (
    !hasOnlyKeys(value, [
      'providerId',
      'status',
      'items',
      'completedAt',
      'message',
      'errorCode',
      'retryAfterMs',
    ])
  ) {
    return null;
  }
  if (
    !isProviderId(value.providerId) ||
    !isProviderOutcomeStatus(value.status) ||
    !isValidDate(value.completedAt) ||
    !value.items.every(isItem)
  ) {
    return null;
  }
  if (
    value.items.some(
      (item) => isRecord(item) && item.providerId !== undefined &&
        item.providerId !== value.providerId
    )
  ) {
    return null;
  }

  if (
    (value.status === 'success' && value.items.length === 0) ||
    (value.status !== 'success' && value.items.length > 0)
  ) {
    return null;
  }

  if (
    value.message !== undefined &&
    !isNonEmptyString(value.message, 500)
  ) {
    return null;
  }

  if (
    value.errorCode !== undefined &&
    (typeof value.errorCode !== 'string' ||
      !/^[A-Z0-9_:-]{1,100}$/.test(value.errorCode))
  ) {
    return null;
  }

  if (
    value.retryAfterMs !== undefined &&
    (value.status !== 'rate_limited' ||
      typeof value.retryAfterMs !== 'number' ||
      !Number.isFinite(value.retryAfterMs) ||
      value.retryAfterMs < 0 ||
      value.retryAfterMs > 604_800_000)
  ) {
    return null;
  }

  return {
    providerId: value.providerId,
    status: value.status,
    items: value.items,
    completedAt: value.completedAt,
    ...(value.message !== undefined ? { message: value.message } : {}),
    ...(value.errorCode !== undefined ? { errorCode: value.errorCode } : {}),
    ...(value.retryAfterMs !== undefined
      ? { retryAfterMs: value.retryAfterMs }
      : {}),
  };
}
