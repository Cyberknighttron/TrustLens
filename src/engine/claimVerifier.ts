import { decodeHtmlEntities } from './htmlEntities';
import {
  ClaimAnalysisResult,
  ClaimVerdict,
  EvidenceRecord,
  EvidenceRelevance,
  SubclaimEvaluation,
  SubclaimEvidenceMatch,
  UncertaintyLabel,
} from '../types/trustlens';
import type {
  ClaimUnderstanding,
  ExternalFactCheckRecord,
  ProviderOutcome,
  ProviderOutcomeStatus,
} from '../types/providers';
import {
  isClaimUnderstanding,
  isExternalFactCheckRecord,
  parseProviderOutcome,
} from '../types/providers';
import { isClaimDecompositionPlausible } from './claimDecompositionGuard';

let claimSequence = 0;

interface LiveApiItem {
  id: string;
  title: string;
  url: string;
  summary: string;
  provider: string;
  retrievedAt: string;
}

interface LiveApiResponse {
  status: 'ok' | 'no_results' | 'unavailable' | 'error';
  message: string;
  items: LiveApiItem[];
  factCheckOutcomes?: ProviderOutcome<ExternalFactCheckRecord>[];
}

function isLiveApiStatus(
  status: unknown
): status is LiveApiResponse['status'] {
  return (
    status === 'ok' ||
    status === 'no_results' ||
    status === 'unavailable' ||
    status === 'error'
  );
}

const LIVE_STOPWORDS = new Set([
  'about',
  'after',
  'all',
  'also',
  'always',
  'and',
  'any',
  'are',
  'because',
  'been',
  'between',
  'both',
  'but',
  'can',
  'claim',
  'claims',
  'could',
  'does',
  'each',
  'every',
  'for',
  'from',
  'has',
  'have',
  'how',
  'into',
  'its',
  'may',
  'more',
  'most',
  'only',
  'our',
  'over',
  'some',
  'such',
  'than',
  'that',
  'the',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'this',
  'those',
  'through',
  'under',
  'use',
  'used',
  'uses',
  'using',
  'very',
  'was',
  'way',
  'were',
  'what',
  'when',
  'where',
  'which',
  'while',
  'who',
  'will',
  'with',
  'would',
  'you',
  'your',
  'not',
  'out',
  'off',
  'one',
  'two',
  'did',
  'had',
  'her',
  'him',
  'his',
  'she',
  'now',
  'why',
  'yes',
]);

function createClaimId(): string {
  return `CLM-${Date.now().toString(36).toUpperCase()}-${(
    ++claimSequence
  ).toString(36).toUpperCase()}`;
}

function isUrlInput(raw: string): boolean {
  const trimmed = raw.trim();

  return (
    (
      /^https?:\/\/\S+$/i.test(trimmed) ||
      /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(trimmed)
    ) &&
    !/\s/.test(trimmed)
  );
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9.%\s/-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractContentKeywords(text: string): string[] {
  const words = normalizeText(text)
    .split(/\s+/)
    .filter((word) => word.length >= 3 && !LIVE_STOPWORDS.has(word));

  return Array.from(new Set(words));
}

interface ClaimDecomposition {
  subclaims: string[];
  providerStatus: ProviderOutcomeStatus;
  decompositionSource: 'gemini' | 'deterministic';
  errorCode?: string;
}

function includeOriginalClaim(
  original: string,
  supplementarySubclaims: string[]
): string[] {
  const originalKey = normalizeText(original).replace(/[.,;:!?]+$/g, '').trim();
  return [
    original,
    ...supplementarySubclaims.filter(
      (subclaim) =>
        normalizeText(subclaim).replace(/[.,;:!?]+$/g, '').trim() !==
        originalKey
    ),
  ];
}

async function understandClaim(
  input: string,
  inputType: 'claim' | 'url'
): Promise<ClaimDecomposition> {
  const deterministicSubclaims = includeOriginalClaim(input, decomposeClaims(input));

  if (inputType === 'url') {
    return {
      subclaims: deterministicSubclaims,
      providerStatus: 'unavailable',
      decompositionSource: 'deterministic',
      errorCode: 'GEMINI_URL_INPUT_SKIPPED',
    };
  }

  let response: Response;
  try {
    response = await fetch('/api/claim/understand', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ claim: input }),
      signal: AbortSignal.timeout(11_000),
    });
  } catch (error) {
    const timedOut =
      error instanceof Error &&
      (error.name === 'TimeoutError' || error.name === 'AbortError');
    return {
      subclaims: deterministicSubclaims,
      providerStatus: timedOut ? 'error' : 'unavailable',
      decompositionSource: 'deterministic',
      errorCode: timedOut ? 'GEMINI_TIMEOUT' : 'GEMINI_REQUEST_FAILED',
    };
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return {
      subclaims: deterministicSubclaims,
      providerStatus: 'error',
      decompositionSource: 'deterministic',
      errorCode: 'GEMINI_INVALID_RESPONSE',
    };
  }

  const outcome = parseProviderOutcome(payload, isClaimUnderstanding);
  if (!outcome || (outcome.status === 'success' && outcome.items.length !== 1)) {
    return {
      subclaims: deterministicSubclaims,
      providerStatus: response.status === 429 ? 'rate_limited' : 'error',
      decompositionSource: 'deterministic',
      errorCode:
        response.status === 429
          ? 'GEMINI_RATE_LIMITED'
          : 'GEMINI_INVALID_RESPONSE',
    };
  }

  if (!response.ok && outcome.status === 'success') {
    return {
      subclaims: deterministicSubclaims,
      providerStatus: response.status === 429 ? 'rate_limited' : 'error',
      decompositionSource: 'deterministic',
      errorCode:
        response.status === 429
          ? 'GEMINI_RATE_LIMITED'
          : 'GEMINI_HTTP_ERROR',
    };
  }

  if (outcome.status !== 'success') {
    return {
      subclaims: deterministicSubclaims,
      providerStatus: outcome.status,
      decompositionSource: 'deterministic',
      ...(outcome.errorCode ? { errorCode: outcome.errorCode } : {}),
    };
  }

  if (!isClaimDecompositionPlausible(input, outcome.items[0])) {
    return {
      subclaims: deterministicSubclaims,
      providerStatus: 'error',
      decompositionSource: 'deterministic',
      errorCode: 'GEMINI_SUSPICIOUS_DECOMPOSITION',
    };
  }

  return {
    subclaims: includeOriginalClaim(input, outcome.items[0].subclaims),
    providerStatus: 'success',
    decompositionSource: 'gemini',
  };
}

function withClaimUnderstanding(
  result: ClaimAnalysisResult,
  decomposition: ClaimDecomposition
): ClaimAnalysisResult {
  return {
    ...result,
    claimUnderstanding: {
      providerStatus: decomposition.providerStatus,
      decompositionSource: decomposition.decompositionSource,
      ...(decomposition.errorCode
        ? { errorCode: decomposition.errorCode }
        : {}),
    },
  };
}

/**
 * Decomposes multi-statement input into individual subclaims.
 *
 * URLs and domains are temporarily protected so their dots do not
 * accidentally split the input into separate statements.
 *
 * Conjunctions such as "and" and "while" are deliberately preserved.
 * Splitting on conjunctions can change the meaning of a statement.
 */
export function decomposeClaims(rawInput: string): string[] {
  const trimmed = rawInput.trim();

  if (!trimmed) {
    return [];
  }

  if (isUrlInput(trimmed)) {
    return [trimmed];
  }

  const protectedTokens: string[] = [];

  let working = trimmed.replace(
    /(?:https?:\/\/[^\s)]+|[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s)]*)?)/gi,
    (match) => {
      const token = `__URL_TOKEN_${protectedTokens.length}__`;
      protectedTokens.push(match);
      return token;
    }
  );

  // Remove a short introductory header such as "Requirements: ..."
  const colonIdx = working.indexOf(':');

  if (colonIdx > 0 && colonIdx < 95) {
    const beforeColon = working.slice(0, colonIdx).trim();
    const afterColon = working.slice(colonIdx + 1).trim();

    if (afterColon.length >= 10 && beforeColon.split(/\s+/).length <= 12) {
      working = afterColon;
    }
  }

  working = working
    .replace(/\r\n/g, '\n')
    .replace(/\n+\s*(?:[-*•]|\d+[.)])\s+/g, '. ')
    .replace(/\n+/g, '. ');

  const sentenceParts = working
    .split(/(?:[;!?]+|\.(?=\s|$))/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 3);

  const restored = sentenceParts
    .map((part) => {
      let output = part;

      protectedTokens.forEach((original, index) => {
        output = output.replace(
          new RegExp(`__URL_TOKEN_${index}__`, 'g'),
          original
        );
      });

      return output
        .replace(/^[-•*\s]+/, '')
        .replace(/[.,;:\s]+$/, '')
        .trim();
    })
    .filter((part) => part.length >= 4);

  const unique: string[] = [];

  for (const item of restored) {
    if (
      !unique.some(
        (existing) => existing.toLowerCase() === item.toLowerCase()
      )
    ) {
      unique.push(item);
    }
  }

  return unique.length > 0 ? unique : [trimmed];
}

/**
 * Live search snippets are used only to identify topical relevance.
 *
 * Keyword overlap, contradiction words, and snippet wording are not
 * sufficient to establish semantic entailment or contradiction.
 * Therefore, live evidence never automatically produces Supported
 * or Disputed verdicts.
 */
function evaluateSubclaimAgainstLiveItems(
  subclaimText: string,
  index: number,
  liveItems: LiveApiItem[]
): SubclaimEvaluation {
  const subKeywords = extractContentKeywords(subclaimText);

  const evidenceMatches: SubclaimEvidenceMatch[] = liveItems.map((item) => {
    const title = decodeHtmlEntities(item.title);
    const summary = decodeHtmlEntities(item.summary);
    const provider = decodeHtmlEntities(item.provider);

    const combinedText = `${title} ${summary}`;
    const evidenceKeywords = new Set(
      extractContentKeywords(combinedText)
    );

    const matchedWords = subKeywords.filter((keyword) =>
      evidenceKeywords.has(keyword)
    );

    const overlapRatio =
      subKeywords.length > 0
        ? matchedWords.length / subKeywords.length
        : 0;

    const record: EvidenceRecord = {
      id: item.id,
      title,
      sourceLabel: provider,
      excerpt: summary,
      recordedDate: item.retrievedAt.slice(0, 10),
      isDemoData: false,
      provenance: 'real_user',
      url: item.url,
    };

    if (matchedWords.length < 2 || overlapRatio < 0.25) {
      return {
        evidence: record,
        relevance: 'Unrelated',
        matchReason:
          matchedWords.length === 0
            ? 'Retrieved article does not share key topic terms with this subclaim.'
            : `Low keyword overlap (${matchedWords.length}/${subKeywords.length} terms); treated as unrelated.`,
      };
    }

    return {
      evidence: record,
      relevance: 'Partially Relevant',
      matchReason: `Topical keyword overlap [${matchedWords
        .slice(0, 4)
        .join(', ')}]. This indicates possible relevance only; it does not establish that the source supports or disputes the claim.`,
    };
  });

  const partial = evidenceMatches.filter(
    (match) => match.relevance === 'Partially Relevant'
  );

  const verdict: ClaimVerdict = 'Inconclusive';
  const evidenceMatch: UncertaintyLabel =
    partial.length > 0 ? 'INFERRED' : 'UNKNOWN';

  const explanation =
    partial.length > 0
      ? 'Retrieved public summaries share some topic terms with this subclaim. Keyword overlap cannot establish whether the sources semantically support or contradict the assertion, so the verdict remains Inconclusive.'
      : 'Retrieved public sources did not contain sufficient topical overlap with this subclaim. No reliable conclusion can be drawn from the available results.';

  return {
    id: `SC-${index + 1}`,
    text: subclaimText,
    verdict,
    evidenceMatch,
    explanation,
    evidenceMatches,
  };
}

function createUnavailableResult(
  input: string,
  inputType: 'claim' | 'url',
  extractedTexts: string[],
  retrievalStatus: string
): ClaimAnalysisResult {
  return {
    id: createClaimId(),
    input,
    inputType,
    verdict: 'Inconclusive',
    uncertainty: 'UNKNOWN',
    evidenceMatchStatus: 'UNKNOWN',
    provenance: 'real_user',
    sourceMode: 'Live Evidence Retrieval Unavailable',
    retrievalStatus,
    explanation:
      'Evidence retrieval was unavailable, so no claim conclusion could be reached.',
    verificationBoundary:
      'No evidence was available because the retrieval request failed or returned an invalid response. This result is not a verification.',
    subclaims: extractedTexts.map((text, index) => ({
      id: `SC-${index + 1}`,
      text,
      verdict: 'Inconclusive',
      evidenceMatch: 'UNKNOWN',
      explanation: 'Evidence retrieval was unavailable for this subclaim.',
      evidenceMatches: [],
    })),
    matchedEvidence: [],
    analyzedAt: new Date().toISOString(),
    isDemoMatch: false,
  };
}

function createNoResultsResult(
  input: string,
  inputType: 'claim' | 'url',
  extractedTexts: string[],
  retrievalStatus: string
): ClaimAnalysisResult {
  return {
    ...createUnavailableResult(
      input,
      inputType,
      extractedTexts,
      retrievalStatus
    ),
    sourceMode: 'Live Evidence Retrieval',
    explanation:
      'The search completed successfully but returned no results. No evidence is available to support or dispute the claim.',
    verificationBoundary:
      'Public evidence retrieval completed with zero results. TrustLens does not fabricate sources or verdicts.',
    subclaims: extractedTexts.map((text, index) => ({
      id: `SC-${index + 1}`,
      text,
      verdict: 'Inconclusive',
      evidenceMatch: 'UNKNOWN',
      explanation: 'No public evidence results were returned for this subclaim.',
      evidenceMatches: [],
    })),
  };
}

function invalidFactCheckOutcome(): ProviderOutcome<ExternalFactCheckRecord> {
  return {
    providerId: 'google_fact_check',
    status: 'error',
    items: [],
    completedAt: new Date().toISOString(),
    errorCode: 'GOOGLE_FACT_CHECK_INVALID_OUTCOME',
  };
}

function parseFactCheckOutcomes(
  value: unknown
): ProviderOutcome<ExternalFactCheckRecord>[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 5) {
    return [invalidFactCheckOutcome()];
  }

  const outcomes: ProviderOutcome<ExternalFactCheckRecord>[] = [];
  for (const item of value) {
    const outcome = parseProviderOutcome(item, isExternalFactCheckRecord);
    if (!outcome || outcome.providerId !== 'google_fact_check') {
      return [invalidFactCheckOutcome()];
    }
    outcomes.push(outcome);
  }
  return outcomes;
}

function withFactCheckOutcomes(
  result: ClaimAnalysisResult,
  outcomes?: ProviderOutcome<ExternalFactCheckRecord>[]
): ClaimAnalysisResult {
  return outcomes ? { ...result, factCheckOutcomes: outcomes } : result;
}

function isLiveApiItem(value: unknown): value is LiveApiItem {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  if (
    typeof item.id !== 'string' ||
    !item.id.trim() ||
    typeof item.title !== 'string' ||
    !item.title.trim() ||
    typeof item.url !== 'string' ||
    typeof item.summary !== 'string' ||
    typeof item.provider !== 'string' ||
    !item.provider.trim() ||
    typeof item.retrievedAt !== 'string' ||
    !Number.isFinite(Date.parse(item.retrievedAt))
  ) {
    return false;
  }

  try {
    const url = new URL(item.url);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function parseLiveApiResponse(value: unknown): LiveApiResponse | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const response = value as Record<string, unknown>;
  if (
    !isLiveApiStatus(response.status) ||
    typeof response.message !== 'string' ||
    !Array.isArray(response.items)
  ) {
    return null;
  }

  const items = response.items.filter(isLiveApiItem);
  if (items.length !== response.items.length) return null;
  if (
    response.status !== 'ok' &&
    items.length > 0
  ) {
    return null;
  }

  return {
    status: response.status,
    message: response.message,
    items,
    ...(response.factCheckOutcomes !== undefined
      ? { factCheckOutcomes: parseFactCheckOutcomes(response.factCheckOutcomes) }
      : {}),
  };
}

export async function analyzeClaimWithEvidenceRetrieval(
  rawInput: string
): Promise<ClaimAnalysisResult> {
  const trimmed = rawInput.trim();
  const inputType: 'claim' | 'url' = isUrlInput(trimmed) ? 'url' : 'claim';
  const decomposition = await understandClaim(trimmed, inputType);
  const extractedTexts = decomposition.subclaims;

  let response: Response;
  try {
    response = await fetch('/api/evidence/retrieve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: trimmed,
        subclaims: extractedTexts,
      }),
      signal: AbortSignal.timeout(7000),
    });
  } catch {
    return withClaimUnderstanding(
      createUnavailableResult(
        trimmed,
        inputType,
        extractedTexts,
        'Live evidence retrieval failed because the network request was unavailable.'
      ),
      decomposition
    );
  }

  if (!response.ok) {
    return withClaimUnderstanding(
      createUnavailableResult(
        trimmed,
        inputType,
        extractedTexts,
        `Live evidence retrieval failed with HTTP ${response.status}.`
      ),
      decomposition
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return withClaimUnderstanding(
      createUnavailableResult(
        trimmed,
        inputType,
        extractedTexts,
        'Live evidence retrieval returned malformed JSON.'
      ),
      decomposition
    );
  }

  const data = parseLiveApiResponse(payload);
  if (!data) {
    return withClaimUnderstanding(
      createUnavailableResult(
        trimmed,
        inputType,
        extractedTexts,
        'Live evidence retrieval returned a malformed response.'
      ),
      decomposition
    );
  }

  if (data.status === 'unavailable' || data.status === 'error') {
    return withClaimUnderstanding(
      withFactCheckOutcomes(
        createUnavailableResult(
          trimmed,
          inputType,
          extractedTexts,
          data.message || 'Live evidence retrieval is unavailable.'
        ),
        data.factCheckOutcomes
      ),
      decomposition
    );
  }

  if (
    data.status === 'no_results' ||
    (data.status === 'ok' && data.items.length === 0)
  ) {
    return withClaimUnderstanding(
      withFactCheckOutcomes(
        createNoResultsResult(
          trimmed,
          inputType,
          extractedTexts,
          data.message || 'No public evidence results were found.'
        ),
        data.factCheckOutcomes
      ),
      decomposition
    );
  }

  const subclaims = extractedTexts.map((text, index) =>
    evaluateSubclaimAgainstLiveItems(text, index, data.items)
  );

  const priority: Record<EvidenceRelevance, number> = {
    Disputes: 4,
    Supports: 3,
    'Partially Relevant': 2,
    Unrelated: 1,
  };

  const evidenceMap = new Map<
    string,
    {
      evidence: EvidenceRecord;
      relevance: EvidenceRelevance;
      matchReason: string;
    }
  >();

  for (const subclaim of subclaims) {
    for (const match of subclaim.evidenceMatches) {
      const existing = evidenceMap.get(match.evidence.id);

      if (
        !existing ||
        priority[match.relevance] > priority[existing.relevance]
      ) {
        evidenceMap.set(match.evidence.id, match);
      }
    }
  }

  const matchedEvidence = Array.from(evidenceMap.values());
  const hasRelevantEvidence = matchedEvidence.some(
    (match) => match.relevance === 'Partially Relevant'
  );
  const evidenceMatchStatus: UncertaintyLabel =
    hasRelevantEvidence ? 'INFERRED' : 'UNKNOWN';

  return withClaimUnderstanding(
    withFactCheckOutcomes(
      {
        id: createClaimId(),
        input: trimmed,
        inputType,
        verdict: 'Inconclusive',
        uncertainty: evidenceMatchStatus,
        evidenceMatchStatus,
        provenance: 'real_user',
        sourceMode: 'Live Evidence Retrieval',
        retrievalStatus:
          data.message || `Retrieved ${data.items.length} public source(s)`,
        explanation: hasRelevantEvidence
          ? 'Live retrieval found sources with topical overlap, but keyword matching and search snippets cannot establish whether those sources semantically support or contradict the claim. The verdict therefore remains Inconclusive.'
          : 'Live retrieval returned sources, but they did not have sufficient topical overlap with the specific assertions. No reliable conclusion can be drawn from these results.',
        verificationBoundary:
          inputType === 'url'
            ? 'Live Evidence Retrieval Notice: Public summaries were retrieved via Wikipedia & DuckDuckGo using domain/topic keywords. TrustLens does not crawl arbitrary live web pages. Search snippets and topical overlap do not prove a claim.'
            : 'Live Evidence Retrieval Notice: Public summaries were retrieved via Wikipedia & DuckDuckGo (free, no-key APIs). Keyword overlap indicates topical relevance only; it does not independently prove or refute a claim.',
        subclaims,
        matchedEvidence,
        analyzedAt: new Date().toISOString(),
        isDemoMatch: false,
      },
      data.factCheckOutcomes
    ),
    decomposition
  );
}