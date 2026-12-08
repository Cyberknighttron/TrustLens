import { SAMPLE_EVIDENCE_DATASET } from '../data/sampleDataset';
import { decodeHtmlEntities } from './htmlEntities';
import {
  ClaimAnalysisResult,
  ClaimVerdict,
  ClaimVerificationMode,
  EvidenceRecord,
  EvidenceRelevance,
  SubclaimEvaluation,
  SubclaimEvidenceMatch,
  UncertaintyLabel,
} from '../types/trustlens';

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

/**
 * Matches a complete normalized phrase instead of an arbitrary substring.
 *
 * This prevents matches such as "tin" inside "marketing".
 */
function containsNormalizedPhrase(text: string, phrase: string): boolean {
  const normalizedText = normalizeText(text);
  const normalizedPhrase = normalizeText(phrase);

  if (!normalizedText || !normalizedPhrase) {
    return false;
  }

  return ` ${normalizedText} `.includes(` ${normalizedPhrase} `);
}

function extractContentKeywords(text: string): string[] {
  const words = normalizeText(text)
    .split(/\s+/)
    .filter((word) => word.length >= 3 && !LIVE_STOPWORDS.has(word));

  return Array.from(new Set(words));
}

function hasDemoEntityReference(normalized: string): boolean {
  return SAMPLE_EVIDENCE_DATASET.some((item) =>
    item.entityKeywords.some((keyword) =>
      containsNormalizedPhrase(normalized, keyword)
    )
  );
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

function evaluateSubclaimAgainstDemo(
  subclaimText: string,
  index: number,
  parentNormalized: string,
  isUrlOnly: boolean
): SubclaimEvaluation {
  const subNorm = normalizeText(subclaimText);
  const evidenceMatches: SubclaimEvidenceMatch[] = [];

  for (const item of SAMPLE_EVIDENCE_DATASET) {
    const entityMatchedInSubclaim = item.entityKeywords.some((keyword) =>
      containsNormalizedPhrase(subNorm, keyword)
    );

    const entityMatchedInParent = item.entityKeywords.some((keyword) =>
      containsNormalizedPhrase(parentNormalized, keyword)
    );

    const hasEntityMatch =
      entityMatchedInSubclaim || entityMatchedInParent;

    const matchedTopics = item.topicRules.filter((rule) =>
      rule.phrases.some((phrase) =>
        containsNormalizedPhrase(subNorm, phrase)
      )
    );

    if (hasEntityMatch && matchedTopics.length > 0) {
      const primaryTopic = matchedTopics[0];

      evidenceMatches.push({
        evidence: item,
        relevance: primaryTopic.stance,
        matchReason: `Matches entity and subclaim topic (${primaryTopic.topicLabel}).`,
      });
    } else if (!hasEntityMatch && matchedTopics.length > 0) {
      evidenceMatches.push({
        evidence: item,
        relevance: 'Partially Relevant',
        matchReason: `Topic overlap (${matchedTopics[0].topicLabel}), but the claim does not specify an entity/domain matching this DEMO DATA record.`,
      });
    } else if (hasEntityMatch && isUrlOnly) {
      evidenceMatches.push({
        evidence: item,
        relevance: 'Partially Relevant',
        matchReason:
          'URL domain matches this DEMO DATA record, but no specific statement was provided to verify.',
      });
    }
  }

  if (evidenceMatches.length === 0) {
    for (const item of SAMPLE_EVIDENCE_DATASET) {
      const hasEntityMatch = item.entityKeywords.some((keyword) =>
        containsNormalizedPhrase(parentNormalized, keyword)
      );

      if (hasEntityMatch) {
        evidenceMatches.push({
          evidence: item,
          relevance: 'Partially Relevant',
          matchReason:
            'Shares the referenced entity/domain in DEMO DATA, but this record does not address this specific subclaim assertion.',
        });
      }
    }
  }

  const disputing = evidenceMatches.filter(
    (match) => match.relevance === 'Disputes'
  );

  const supporting = evidenceMatches.filter(
    (match) => match.relevance === 'Supports'
  );

  const partial = evidenceMatches.filter(
    (match) => match.relevance === 'Partially Relevant'
  );

  let verdict: ClaimVerdict = 'Inconclusive';
  let evidenceMatch: UncertaintyLabel = 'UNKNOWN';
  let explanation = '';

  if (disputing.length > 0) {
    verdict = 'Disputed';
    evidenceMatch = 'INFERRED';

    const firstDispute = SAMPLE_EVIDENCE_DATASET.find(
      (item) => item.id === disputing[0].evidence.id
    );

    explanation = `Disputed by ${disputing
      .map((match) => match.evidence.id)
      .join(', ')} (DEMO DATA): ${
      firstDispute?.explanation ?? disputing[0].evidence.excerpt
    } This is a match against fictional demo records only — it does not verify any real-world fact.`;
  } else if (supporting.length > 0) {
    verdict = 'Supported';
    evidenceMatch = 'INFERRED';

    const firstSupport = SAMPLE_EVIDENCE_DATASET.find(
      (item) => item.id === supporting[0].evidence.id
    );

    explanation = `Supported by ${supporting
      .map((match) => match.evidence.id)
      .join(', ')} (DEMO DATA): ${
      firstSupport?.explanation ?? supporting[0].evidence.excerpt
    } This is a match against fictional demo records only — it does not verify any real-world fact.`;
  } else if (partial.length > 0) {
    verdict = 'Inconclusive';
    evidenceMatch = 'INFERRED';

    explanation = isUrlOnly
      ? 'The URL domain matches DEMO DATA records, but no specific claim statement was supplied to support or dispute.'
      : 'Only partially relevant DEMO DATA records were found (entity or topic overlap without direct confirmation/refutation of this subclaim). Verdict remains Inconclusive.';
  } else {
    verdict = 'Inconclusive';
    evidenceMatch = 'UNKNOWN';

    explanation =
      'No relevant records were found in the local DEMO DATA sample evidence dataset for this subclaim.';
  }

  return {
    id: `SC-${index + 1}`,
    text: subclaimText,
    verdict,
    evidenceMatch,
    explanation,
    evidenceMatches,
  };
}

export function analyzeClaimAgainstDemoDataset(
  rawInput: string,
  overrideRetrievalStatus?: string
): ClaimAnalysisResult {
  const trimmed = rawInput.trim();
  const parentNormalized = normalizeText(trimmed);
  const inputType: 'claim' | 'url' = isUrlInput(trimmed) ? 'url' : 'claim';
  const isUrlOnly = inputType === 'url';

  const extractedTexts = decomposeClaims(trimmed);

  const subclaims = extractedTexts.map((text, index) =>
    evaluateSubclaimAgainstDemo(
      text,
      index,
      parentNormalized,
      isUrlOnly
    )
  );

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

      if (!existing) {
        evidenceMap.set(match.evidence.id, match);
      } else if (
        existing.relevance === 'Partially Relevant' &&
        (match.relevance === 'Supports' ||
          match.relevance === 'Disputes')
      ) {
        evidenceMap.set(match.evidence.id, match);
      }
    }
  }

  const matchedEvidence = Array.from(evidenceMap.values());

  const disputedSubs = subclaims.filter(
    (subclaim) => subclaim.verdict === 'Disputed'
  );

  const supportedSubs = subclaims.filter(
    (subclaim) => subclaim.verdict === 'Supported'
  );

  const inconclusiveSubs = subclaims.filter(
    (subclaim) => subclaim.verdict === 'Inconclusive'
  );

  let verdict: ClaimVerdict = 'Inconclusive';
  let evidenceMatchStatus: UncertaintyLabel = 'UNKNOWN';
  let explanation = '';

  if (disputedSubs.length > 0) {
    verdict = 'Disputed';
    evidenceMatchStatus = 'INFERRED';

    explanation = `Overall verdict is Disputed: ${
      disputedSubs.length
    } of ${subclaims.length} subclaim(s) conflict with DEMO DATA sample evidence (${disputedSubs
      .map((subclaim) => subclaim.id)
      .join(', ')})${
      supportedSubs.length > 0
        ? `, while ${supportedSubs.length} subclaim(s) (${supportedSubs
            .map((subclaim) => subclaim.id)
            .join(', ')}) are supported`
        : ''
    }${
      inconclusiveSubs.length > 0
        ? ` and ${inconclusiveSubs.length} subclaim(s) remain Inconclusive`
        : ''
    }. These verdicts come from rule-based matches against fictional demo records and do not confirm or refute any real-world fact.`;
  } else if (
    subclaims.length > 0 &&
    supportedSubs.length === subclaims.length
  ) {
    verdict = 'Supported';
    evidenceMatchStatus = 'INFERRED';

    explanation =
      subclaims.length === 1
        ? supportedSubs[0].explanation
        : `All ${subclaims.length} extracted subclaims matched supporting DEMO DATA sample evidence via rule-based topic matching. This is a dataset match against fictional records, not real-world fact verification.`;
  } else if (
    supportedSubs.length > 0 &&
    inconclusiveSubs.length > 0
  ) {
    verdict = 'Inconclusive';
    evidenceMatchStatus = 'INFERRED';

    explanation = `${supportedSubs.length} subclaim(s) matched supporting DEMO DATA evidence (${supportedSubs
      .map((subclaim) => subclaim.id)
      .join(', ')}), but ${inconclusiveSubs.length} subclaim(s) (${inconclusiveSubs
      .map((subclaim) => subclaim.id)
      .join(', ')}) lack sufficient evidence. Overall claim verdict is Inconclusive.`;
  } else if (
    matchedEvidence.some(
      (match) => match.relevance === 'Partially Relevant'
    )
  ) {
    verdict = 'Inconclusive';
    evidenceMatchStatus = 'INFERRED';

    explanation =
      inputType === 'url'
        ? 'The entered URL matches a domain in the local DEMO DATA dataset, but TrustLens does not fetch or inspect live external websites, and no specific verifiable claim statement was provided.'
        : 'Only partially relevant DEMO DATA records were found; insufficient direct evidence exists to support or dispute the claim.';
  } else {
    verdict = 'Inconclusive';
    evidenceMatchStatus = 'UNKNOWN';

    explanation =
      inputType === 'url'
        ? 'No matching domain or entry was found in the local DEMO DATA sample evidence dataset. TrustLens does not crawl arbitrary URLs, so verification returns Inconclusive.'
        : 'No matching record was found in the local DEMO DATA sample evidence dataset. Because TrustLens does not invent sources, this claim returns Inconclusive.';
  }

  return {
    id: createClaimId(),
    input: trimmed,
    inputType,
    verdict,
    uncertainty: evidenceMatchStatus,
    evidenceMatchStatus,
    provenance: 'demo',
    sourceMode: 'Built-in Demo Dataset',
    retrievalStatus:
      overrideRetrievalStatus ??
      (matchedEvidence.length > 0
        ? `Matched ${matchedEvidence.length} record(s) in Built-in Demo Dataset`
        : 'No matching records in Built-in Demo Dataset'),
    explanation,
    verificationBoundary:
      inputType === 'url'
        ? 'Demo Dataset Mode: Checked entered URL against the built-in DEMO DATA sample evidence dataset. TrustLens does not crawl live website pages. Dataset matches are rule-based and never confirm real-world facts.'
        : 'Built-in Demo Dataset Mode: Statements are decomposed and checked against built-in DEMO DATA records rather than live web search. Dataset matches are rule-based and never confirm real-world facts.',
    subclaims,
    matchedEvidence,
    analyzedAt: new Date().toISOString(),
    isDemoMatch: matchedEvidence.length > 0,
  };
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

function analyzeWithDemoFallback(
  input: string,
  status: string
): ClaimAnalysisResult {
  const result = analyzeClaimAgainstDemoDataset(input, status);

  return {
    ...result,
    provenance: 'demo',
    sourceMode: 'Demo Fallback Dataset',
    verificationBoundary:
      'Live evidence retrieval was unavailable. This result uses only fictional DEMO DATA records and is not a real-world verification.',
  };
}

export async function analyzeClaimWithLiveFallback(
  rawInput: string,
  mode: ClaimVerificationMode = 'auto'
): Promise<ClaimAnalysisResult> {
  const trimmed = rawInput.trim();
  const parentNormalized = normalizeText(trimmed);
  const inputType: 'claim' | 'url' = isUrlInput(trimmed) ? 'url' : 'claim';

  if (mode === 'demo_only' || hasDemoEntityReference(parentNormalized)) {
    return analyzeClaimAgainstDemoDataset(
      trimmed,
      mode === 'demo_only'
        ? 'Demo Dataset Only mode selected — evaluated locally against DEMO DATA'
        : 'Matched fictional DEMO DATA entity — evaluated locally against Built-in Demo Dataset'
    );
  }

  const extractedTexts = decomposeClaims(trimmed);

  try {
    const response = await fetch('/api/evidence/retrieve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: trimmed,
        subclaims: extractedTexts,
      }),
      signal: AbortSignal.timeout(7000),
    });

    if (!response.ok) {
      return analyzeWithDemoFallback(
        trimmed,
        `Live retrieval service returned HTTP ${response.status} — evaluated against fictional DEMO DATA`
      );
    }

    const data = (await response.json()) as LiveApiResponse;

    if (data.status === 'unavailable' || data.status === 'error') {
      return analyzeWithDemoFallback(
        trimmed,
        `${data.message} (Evaluated against fictional DEMO DATA)`
      );
    }

    if (
      data.status === 'no_results' ||
      !Array.isArray(data.items) ||
      data.items.length === 0
    ) {
      return {
        id: createClaimId(),
        input: trimmed,
        inputType,
        verdict: 'Inconclusive',
        uncertainty: 'UNKNOWN',
        evidenceMatchStatus: 'UNKNOWN',
        provenance: 'real_user',
        sourceMode: 'Live Evidence Retrieval',
        retrievalStatus:
          data.message || 'No matching public evidence found',
        explanation:
          'Live public retrieval (Wikipedia & DuckDuckGo) found no relevant sources for this query. Because reliable evidence is unavailable, the verdict is Inconclusive.',
        verificationBoundary:
          'Live Evidence Retrieval Notice: Queries public Wikipedia and DuckDuckGo summaries without paid APIs. TrustLens never fabricates sources or citations when retrieval returns no matches.',
        subclaims: extractedTexts.map(
          (text, index): SubclaimEvaluation => ({
            id: `SC-${index + 1}`,
            text,
            verdict: 'Inconclusive',
            evidenceMatch: 'UNKNOWN',
            explanation:
              'No relevant public sources retrieved for this subclaim.',
            evidenceMatches: [],
          })
        ),
        matchedEvidence: [],
        analyzedAt: new Date().toISOString(),
        isDemoMatch: false,
      };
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

    return {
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
    };
  } catch {
    return analyzeWithDemoFallback(
      trimmed,
      'Live retrieval unavailable (offline or proxy unreachable) — evaluated against fictional DEMO DATA'
    );
  }
}