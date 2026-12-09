import { FormEvent, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ExternalLink,
  FileCheck2,
  FileText,
  Globe,
  RotateCcw,
  Search,
} from 'lucide-react';
import { DocumentTextInput } from './DocumentTextInput';
import {
  ClaimAnalysisResult,
  EvidenceRelevance,
} from '../types/trustlens';
import { UncertaintyTag, VerdictIndicator } from './UncertaintyTag';

interface ClaimVerificationViewProps {
  inputValue: string;
  onChangeInput: (val: string) => void;
  result: ClaimAnalysisResult | null;
  onAnalyzeClaim: (input: string) => Promise<void> | void;
  onClearClaim: () => void;
  onGoToPrivacy: () => void;
  onGoToReport: () => void;
}

function getRelevanceBadgeClass(relevance: EvidenceRelevance): string {
  switch (relevance) {
    case 'Supports':
      return 'text-emerald-300';
    case 'Disputes':
      return 'text-rose-300';
    case 'Partially Relevant':
      return 'text-amber-300';
    case 'Unrelated':
      return 'text-slate-400';
  }
}

function getRelevanceLabel(relevance: EvidenceRelevance): string {
  switch (relevance) {
    case 'Supports':
      return 'Supporting';
    case 'Disputes':
      return 'Contradicting';
    case 'Partially Relevant':
      return 'Partially Relevant';
    case 'Unrelated':
      return 'Unrelated';
  }
}

export function ClaimVerificationView({
  inputValue,
  onChangeInput,
  result,
  onAnalyzeClaim,
  onClearClaim,
  onGoToPrivacy,
  onGoToReport,
}: ClaimVerificationViewProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = inputValue.trim();

    if (!trimmed) {
      setValidationError('Please enter a claim statement or paste a URL before clicking Analyze.');
      return;
    }

    if (trimmed.length < 8 || !/[a-zA-Z0-9]{2,}/.test(trimmed)) {
      setValidationError('Please provide a meaningful claim or URL (at least 8 characters with words).');
      return;
    }

    // If user typed something starting with http/https, verify basic URL structure
    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const parsed = new URL(trimmed);
        if (!parsed.hostname.includes('.') && parsed.hostname !== 'localhost') {
          setValidationError('The pasted URL appears incomplete. Include a valid domain (e.g., https://example.com).');
          return;
        }
      } catch {
        setValidationError('The pasted URL appears malformed. Check the address format (e.g., https://example.com).');
        return;
      }
    }

    setValidationError(null);
    setIsLoading(true);
    try {
      await onAnalyzeClaim(trimmed);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Input Form */}
      <section className="rounded-xl border border-slate-800 bg-[#111A2E] p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-100">
              Claim &amp; URL Verification
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              Searches public evidence (Wikipedia &amp; DuckDuckGo summaries). Search snippets provide
              context only; unavailable retrieval and searches with no results remain Inconclusive.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="claim-input" className="block text-xs font-medium text-slate-300 mb-1.5">
              Claim Statement or Website URL
            </label>
            <textarea
              id="claim-input"
              rows={3}
              value={inputValue}
              onChange={(e) => {
                onChangeInput(e.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder="Enter a factual claim to search for public evidence, or paste a website URL..."
              className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            <p className="mt-1.5 rounded-lg border border-blue-500/25 bg-blue-500/5 px-3 py-2.5 text-[11px] leading-relaxed text-slate-300">
              Claim text and decomposed subclaims stay in app memory until you start verification, then are sent to the TrustLens backend. For claim statements, the backend may send the text to Google Gemini only to decompose it; Gemini does not judge truth or generate evidence. Submitted URLs use deterministic decomposition instead. The backend derives search terms sent to Wikipedia and DuckDuckGo; it does not crawl the submitted page. Search summaries provide context, not proof. New saved analysis results and reports exclude original claim text by default. You can opt in for an individual report to keep the original claim text in browser localStorage. That choice is separate from external provider processing. LocalStorage is not encrypted, and older historical reports may still contain claim text.
            </p>
          </div>

          <DocumentTextInput purpose="claim" onExtractedText={onChangeInput} />

          {validationError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
            >
              <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{validationError}</span>
            </div>
          )}

          {result && inputValue.trim() !== '' && inputValue.trim() !== result.input && !isLoading && (
            <p className="text-xs text-amber-300">
              Input modified since last run. Click Analyze to update the verdict, What-If context, and Unified Report.
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {isLoading
                    ? 'Retrieving & Analyzing...'
                    : result && inputValue.trim() !== result.input
                      ? 'Re-Analyze'
                      : 'Analyze'}
                </span>
              </button>

              <button
                type="button"
                disabled={isLoading}
                onClick={() => {
                  setValidationError(null);
                  onClearClaim();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/60 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Clear</span>
              </button>
            </div>

            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {inputValue.trim().length} chars
            </span>
          </div>
        </form>
      </section>

      {/* Loading Skeleton State */}
      {isLoading && (
        <section
          aria-busy="true"
          aria-label="Analyzing claim"
          className="rounded-xl border border-slate-800 bg-[#111A2E] p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="h-5 w-48 rounded bg-slate-800 animate-pulse" />
            <div className="h-6 w-28 rounded bg-slate-800 animate-pulse" />
          </div>
          <div className="h-4 w-full rounded bg-slate-800 animate-pulse" />
          <div className="h-4 w-3/4 rounded bg-slate-800 animate-pulse" />
          <div className="h-24 w-full rounded-lg bg-slate-900/80 animate-pulse" />
        </section>
      )}

      {/* Empty State */}
      {!isLoading && !result && (
        <section className="rounded-xl border border-dashed border-slate-800 bg-[#0E1629] px-6 py-12 text-center">
          <FileCheck2 className="mx-auto h-8 w-8 text-slate-500" aria-hidden="true" />
          <h2 className="mt-3 font-display text-sm font-semibold text-slate-200">
            No Claim Analyzed Yet
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-400">
            Enter a claim or URL above to search public evidence. Search results provide context and do not independently prove or refute a claim.
          </p>
        </section>
      )}

      {/* Verification Output */}
      {!isLoading && result && (
        <section className="rounded-xl border border-slate-800 bg-[#111A2E] p-6 space-y-6">
          <div className="flex flex-col gap-4 border-b border-slate-800 pb-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono">
                <span>{result.id}</span>
                <span aria-hidden="true">·</span>
                <span>Input Type: {result.inputType.toUpperCase()}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    result.sourceMode === 'Live Evidence Retrieval'
                      ? 'text-blue-300'
                      : result.sourceMode === 'Live Evidence Retrieval Unavailable'
                        ? 'text-rose-300'
                        : 'text-violet-300'
                  }
                >
                  {result.sourceMode}
                </span>
              </div>
              <h2 className="font-display text-lg font-semibold text-slate-100">
                Overall Claim Verification Result
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <VerdictIndicator verdict={result.verdict} prefix="Claim Verdict" />
              <UncertaintyTag label={result.evidenceMatchStatus} prefix="Evidence Match" />
            </div>
          </div>

          {result.sourceMode === 'Live Evidence Retrieval Unavailable' && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs leading-relaxed text-rose-200"
            >
              Evidence retrieval is unavailable. No evidence was used, and this result is not a verification.
            </div>
          )}

          {result.sourceMode === 'Live Evidence Retrieval' &&
            result.matchedEvidence.length === 0 && (
              <div
                role="status"
                className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs leading-relaxed text-amber-200"
              >
                Search completed with no results. The claim is Inconclusive because no evidence was returned.
              </div>
            )}

          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-800/90 bg-[#0B1120] px-3.5 py-2.5">
                <p className="text-[11px] font-medium text-slate-400">Evidence Source Mode</p>
                <p
                  className={`mt-0.5 text-xs font-semibold ${
                    result.sourceMode === 'Live Evidence Retrieval'
                      ? 'text-blue-300'
                      : result.sourceMode === 'Live Evidence Retrieval Unavailable'
                        ? 'text-rose-300'
                        : 'text-violet-300'
                  }`}
                >
                  {result.sourceMode}
                </p>
              </div>
              <div className="rounded-lg border border-slate-800/90 bg-[#0B1120] px-3.5 py-2.5">
                <p className="text-[11px] font-medium text-slate-400">Retrieval Status</p>
                <p className="mt-0.5 text-xs text-slate-200">{result.retrievalStatus}</p>
              </div>
            </div>

            {result.claimUnderstanding && (
              <p
                role="status"
                className="rounded-lg border border-slate-800/90 bg-[#0B1120] px-3.5 py-2.5 text-xs text-slate-300"
              >
                {result.claimUnderstanding.decompositionSource === 'gemini'
                  ? 'Gemini structured claim decomposition succeeded. Final verdicts remain determined by the evidence evaluation pipeline.'
                  : result.claimUnderstanding.errorCode ===
                      'GEMINI_URL_INPUT_SKIPPED'
                    ? 'Gemini was not used for this URL input; deterministic decomposition was used.'
                    : `Gemini claim understanding ${result.claimUnderstanding.providerStatus}; deterministic decomposition fallback was used.`}
              </p>
            )}

            <div>
              <p className="text-xs font-medium text-slate-400">Original Claim / URL</p>
              <p className="mt-1 rounded-lg border border-slate-800/90 bg-[#0B1120] px-3.5 py-2.5 text-sm text-slate-200">
                {result.input || 'Original claim text was not retained.'}
              </p>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-400">Overall Explanation</p>
              <p className="mt-1 text-sm leading-relaxed text-slate-200">{result.explanation}</p>
            </div>

            <div className="rounded-lg border border-blue-500/20 bg-blue-500/5 px-4 py-3 text-xs leading-relaxed text-slate-300">
              <span className="font-semibold text-blue-300">Verification Boundary: </span>
              {result.verificationBoundary}
            </div>
          </div>

          {/* Decomposed Subclaims Section */}
          <div className="space-y-3 pt-2">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Extracted Subclaims &amp; Individual Evaluation
              </h3>
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                {result.subclaims.length} {result.subclaims.length === 1 ? 'subclaim' : 'subclaims'}
              </span>
            </div>

            <div className="space-y-3">
              {result.subclaims.map((sc) => (
                <div
                  key={sc.id}
                  className="rounded-lg border border-slate-800 bg-[#0B1120] p-4 space-y-3"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1">
                      <span className="font-mono text-[11px] text-blue-300">{sc.id}</span>
                      <p className="text-sm font-medium text-slate-100">{sc.text}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <VerdictIndicator verdict={sc.verdict} />
                      <UncertaintyTag label={sc.evidenceMatch} prefix="Evidence" />
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-slate-300">{sc.explanation}</p>

                  {sc.evidenceMatches.length > 0 && (
                    <div className="border-t border-slate-800/80 pt-2.5 space-y-2">
                      <p className="text-[11px] font-medium text-slate-400">
                        Evaluated Evidence for {sc.id}:
                      </p>
                      {sc.evidenceMatches.map((match) => (
                        <div
                          key={`${sc.id}-${match.evidence.id}`}
                          className="rounded border border-slate-800/90 bg-[#111A2E]/70 px-3 py-2 text-xs space-y-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-200">
                              {match.evidence.id} — {match.evidence.title}
                            </span>
                            <span
                              className={`font-mono text-[11px] font-medium ${getRelevanceBadgeClass(
                                match.relevance
                              )}`}
                            >
                              {getRelevanceLabel(match.relevance)} ·{' '}
                              {match.evidence.isDemoData ? 'DEMO DATA' : 'LIVE RETRIEVAL'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400">{match.matchReason}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Evidence Section */}
          <div className="space-y-3 pt-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-blue-400" aria-hidden="true" />
                <h3 className="font-display text-sm font-semibold text-slate-100">
                  Retrieved Public Evidence Records
                </h3>
              </div>
              <span className="font-mono text-xs tabular-nums text-blue-300">
                {result.matchedEvidence.length} retrieved
              </span>
            </div>

            {result.matchedEvidence.length === 0 ? (
              <div className="rounded-lg border border-slate-800 bg-[#0B1120] p-4 text-xs text-slate-400">
                No retrieved evidence is available. The result remains Inconclusive rather than fabricating citations or a verdict.
              </div>
            ) : (
              <div className="space-y-3">
                {result.matchedEvidence.map((item) => (
                  <div
                    key={item.evidence.id}
                    className="rounded-lg border border-slate-800 bg-[#0B1120] p-4 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-100">
                        {item.evidence.title}
                      </span>
                      <span
                        className={`font-mono text-xs font-medium ${getRelevanceBadgeClass(
                          item.relevance
                        )}`}
                      >
                        {getRelevanceLabel(item.relevance)} ·{' '}
                        {item.evidence.isDemoData ? 'DEMO DATA' : 'LIVE RETRIEVAL'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono">
                      <span>{item.evidence.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.evidence.sourceLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {item.evidence.isDemoData ? 'Recorded' : 'Retrieved'} {item.evidence.recordedDate}
                      </span>
                    </div>
                    {item.evidence.url && (
                      <div className="text-xs">
                        <a
                          href={item.evidence.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 font-mono text-blue-400 hover:text-blue-300 underline break-all"
                        >
                          <span>{item.evidence.url}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                        </a>
                      </div>
                    )}
                    <p className="text-xs leading-relaxed text-slate-300">{item.evidence.excerpt}</p>
                    <p className="text-[11px] text-slate-400">{item.matchReason}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Workflow Continuation Actions */}
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onGoToReport}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/70 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>View in Unified Report</span>
            </button>
            <button
              type="button"
              onClick={onGoToPrivacy}
              className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500 transition-colors whitespace-nowrap"
            >
              <span>Continue to Privacy Assessment</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

