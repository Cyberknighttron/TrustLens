import { FormEvent, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Database,
  ExternalLink,
  FileCheck2,
  FileText,
  Globe,
  RotateCcw,
  Search,
  FileUp,
  ChevronDown,
} from 'lucide-react';
import { CLAIM_PRESETS } from '../data/sampleDataset';
import {
  ClaimAnalysisResult,
  ClaimVerificationMode,
  EvidenceRelevance,
} from '../types/trustlens';
import { UncertaintyTag, VerdictIndicator } from './UncertaintyTag';
import { extractTextFromPDF, validatePDFFile } from '../utils/pdfExtractor';

interface ClaimVerificationViewProps {
  inputValue: string;
  onChangeInput: (val: string) => void;
  result: ClaimAnalysisResult | null;
  onAnalyzeClaim: (input: string, mode: ClaimVerificationMode) => Promise<void> | void;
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
  const [verificationMode, setVerificationMode] = useState<ClaimVerificationMode>('auto');
  const [showPresets, setShowPresets] = useState(false);
  const [pdfInfo, setPdfInfo] = useState<{ fileName: string; pageCount: number; charCount: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = inputValue.trim();

    if (!trimmed) {
      setValidationError('Please enter a claim statement, paste a URL, or upload a PDF before clicking Analyze.');
      return;
    }

    if (trimmed.length < 8 || !/[a-zA-Z0-9]{2,}/.test(trimmed)) {
      setValidationError('Please provide a meaningful claim or URL (at least 8 characters with words).');
      return;
    }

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
      await onAnalyzeClaim(trimmed, verificationMode);
    } finally {
      setIsLoading(false);
    }
  };

  const handlePresetClick = async (presetText: string, forceMode?: ClaimVerificationMode) => {
    const modeToUse = forceMode ?? verificationMode;
    setValidationError(null);
    setPdfInfo(null);
    onChangeInput(presetText);
    setShowPresets(false);
    setIsLoading(true);
    try {
      await onAnalyzeClaim(presetText, modeToUse);
    } finally {
      setIsLoading(false);
    }
  };

  const handleFileUpload = async (file: File) => {
    const validation = validatePDFFile(file);
    if (!validation.valid) {
      setValidationError(validation.error!);
      return;
    }

    setValidationError(null);
    setIsLoading(true);
    try {
      const extracted = await extractTextFromPDF(file);
      setPdfInfo({
        fileName: extracted.fileName,
        pageCount: extracted.pageCount,
        charCount: extracted.charCount,
      });
      onChangeInput(extracted.text);
      setShowPresets(false);
    } catch (error) {
      setValidationError('Failed to extract text from PDF. Please try a different file.');
      console.error('PDF extraction error:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFileUpload(file);
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const file = e.dataTransfer.files[0];
    if (file) {
      handleFileUpload(file);
    }
  };

  const clearPdfInfo = () => {
    setPdfInfo(null);
    if (!result) {
      onClearClaim();
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Input Form */}
      <section className="rounded-xl border border-subtle bg-surface p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-xl font-bold text-ink">
              Claim &amp; URL Verification
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Queries free public evidence (Wikipedia &amp; DuckDuckGo summaries) with automatic fallback
              to TrustLens&apos;s sample dataset.
              Unmatched claims return <span className="font-medium text-amber-300">Inconclusive</span>.
            </p>
          </div>

          <div
            role="group"
            aria-label="Evidence Source Mode"
            className="inline-flex items-center gap-1 rounded-lg border border-strong bg-recessed p-1 shrink-0 self-start sm:self-auto"
          >
            <button
              type="button"
              disabled={isLoading}
              onClick={() => setVerificationMode('auto')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                verificationMode === 'auto'
                  ? 'bg-cobalt text-cobalt-text'
                  : 'text-muted hover:text-ink'
              }`}
            >
              Live + Sample Fallback
            </button>
            <button
              type="button"
              disabled={isLoading}
              onClick={() => setVerificationMode('demo_only')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                verificationMode === 'demo_only'
                  ? 'bg-violet-600 text-white'
                  : 'text-muted hover:text-ink'
              }`}
            >
              Sample Dataset Only
            </button>
          </div>
        </div>

        {/* Sample Presets Dropdown */}
        <div className="mt-5">
          <div className="relative">
            <button
              type="button"
              disabled={isLoading}
              onClick={() => setShowPresets(!showPresets)}
              className="inline-flex items-center gap-2 w-full sm:w-auto rounded-lg border border-strong bg-recessed px-3 py-1.5 text-xs font-medium text-muted hover:bg-elevated transition-colors whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Load Sample Case</span>
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showPresets ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>

            {showPresets && (
              <div className="absolute top-full left-0 right-0 mt-1.5 z-10 rounded-lg border border-strong bg-surface p-2 shadow-lg">
                <p className="px-2 py-1.5 text-xs font-medium text-muted">Sample Scenarios</p>
                {CLAIM_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={isLoading}
                    onClick={() =>
                      handlePresetClick(
                        preset.input,
                        preset.badge === 'LIVE RETRIEVAL' ? 'auto' : verificationMode
                      )
                    }
                    className="w-full inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-secondary hover:bg-elevated disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    <span className="truncate">{preset.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* PDF Upload Zone */}
        <div
          className="mt-5 rounded-lg border-2 border-dashed border-strong bg-recessed/50 p-4 transition-colors"
          onDragOver={handleDragOver}
          onDrop={handleDrop}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf"
            onChange={handleFileSelect}
            className="hidden"
            id="pdf-upload-claim"
          />
          <label
            htmlFor="pdf-upload-claim"
            className="flex flex-col items-center gap-2 cursor-pointer"
          >
            <div className="flex items-center gap-2 text-muted">
              <FileUp className="h-5 w-5" aria-hidden="true" />
              <span className="text-sm font-medium">Drag &amp; drop a PDF</span>
            </div>
            <span className="text-xs text-dim">or click to browse (max 10MB)</span>
            {pdfInfo && (
              <div className="w-full mt-2 rounded border border-strong bg-surface px-3 py-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-blue-400" aria-hidden="true" />
                    <span className="text-xs font-medium text-ink truncate">{pdfInfo.fileName}</span>
                  </div>
                  <button
                    type="button"
                    onClick={clearPdfInfo}
                    className="text-xs text-muted hover:text-rose-400 transition-colors"
                  >
                    Remove
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-muted">
                  {pdfInfo.pageCount} page{pdfInfo.pageCount !== 1 ? 's' : ''} · {pdfInfo.charCount} characters extracted
                </p>
              </div>
            )}
          </label>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="claim-input" className="block text-xs font-medium text-muted mb-1.5">
              Claim Statement, Website URL, or Extracted PDF Text
            </label>
            <textarea
              id="claim-input"
              rows={3}
              value={inputValue}
              onChange={(e) => {
                onChangeInput(e.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder="Enter a factual claim to retrieve public evidence (e.g. HTTPS encrypts browser traffic using TLS) or paste extracted PDF text..."
              className="w-full rounded-lg border border-strong bg-recessed px-3.5 py-2.5 text-sm text-ink placeholder:text-dim focus:border-cobalt focus:outline-none focus:ring-1 focus:ring-cobalt"
            />
            <p className="mt-1.5 text-[11px] text-muted">
              Live mode retrieves public Wikipedia &amp; DuckDuckGo summaries for claim keywords (it does not crawl arbitrary live web pages). Search snippets provide contextual evidence only and do not independently prove a claim.
            </p>
          </div>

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
                className="inline-flex items-center gap-2 rounded-lg bg-cobalt px-4 py-2 text-sm font-semibold text-cobalt-text hover:bg-cobalt-hover disabled:opacity-60 transition-colors whitespace-nowrap"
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
                  setPdfInfo(null);
                  onClearClaim();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-strong bg-recessed px-3.5 py-2 text-xs font-medium text-muted hover:bg-elevated hover:text-ink disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Clear</span>
              </button>
            </div>

            <span className="font-mono text-xs text-dim tabular-nums">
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
          className="rounded-xl border border-subtle bg-surface p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="h-5 w-48 rounded bg-elevated animate-pulse" />
            <div className="h-6 w-28 rounded bg-elevated animate-pulse" />
          </div>
          <div className="h-4 w-full rounded bg-elevated animate-pulse" />
          <div className="h-4 w-3/4 rounded bg-elevated animate-pulse" />
          <div className="h-24 w-full rounded-lg bg-recessed animate-pulse" />
        </section>
      )}

      {/* Empty State */}
      {!isLoading && !result && (
        <section className="rounded-xl border border-dashed border-strong bg-recessed px-6 py-12 text-center">
          <FileCheck2 className="mx-auto h-8 w-8 text-dim" aria-hidden="true" />
          <h2 className="mt-3 font-display text-sm font-semibold text-secondary">
            No Claim Analyzed Yet
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted">
            Enter a claim or URL above, upload a PDF, or choose a sample case to inspect how TrustLens retrieves
            public evidence or falls back to the built-in sample dataset.
          </p>
        </section>
      )}

      {/* Verification Output */}
      {!isLoading && result && (
        <section className="rounded-xl border border-subtle bg-surface p-6 space-y-6">
          <div className="flex flex-col gap-4 border-b border-subtle pb-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted font-mono">
                <span>{result.id}</span>
                <span aria-hidden="true">·</span>
                <span>Input Type: {result.inputType.toUpperCase()}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    result.sourceMode === 'Live Evidence Retrieval'
                      ? 'text-blue-300'
                      : 'text-violet-300'
                  }
                >
                  {result.sourceMode}
                </span>
              </div>
              <h2 className="font-display text-lg font-semibold text-ink">
                Overall Claim Verification Result
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {result.provenance === 'demo' && (
                <span className="tl-badge tl-badge-inferred font-medium">
                  {result.sourceMode === 'Demo Fallback Dataset'
                    ? 'Live retrieval unavailable · fictional demo evidence used'
                    : 'Demo dataset match — not real-world fact verification'}
                </span>
              )}
              <VerdictIndicator verdict={result.verdict} prefix="Claim Verdict" />
              <UncertaintyTag label={result.evidenceMatchStatus} prefix="Evidence Match" />
            </div>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-strong bg-recessed px-3.5 py-2.5">
                <p className="text-[11px] font-medium text-muted">Evidence Source Mode</p>
                <p
                  className={`mt-0.5 text-xs font-semibold ${
                    result.sourceMode === 'Live Evidence Retrieval'
                      ? 'text-blue-300'
                      : 'text-violet-300'
                  }`}
                >
                  {result.sourceMode}
                </p>
              </div>
              <div className="rounded-lg border border-strong bg-recessed px-3.5 py-2.5">
                <p className="text-[11px] font-medium text-muted">Retrieval Status</p>
                <p className="mt-0.5 text-xs text-secondary">{result.retrievalStatus}</p>
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-muted">Original Claim / URL</p>
              <p className="mt-1 rounded-lg border border-strong bg-recessed px-3.5 py-2.5 text-sm text-secondary">
                {result.input}
              </p>
            </div>

            <div>
              <p className="text-xs font-medium text-muted">Overall Explanation</p>
              <p className="mt-1 text-sm leading-relaxed text-secondary">{result.explanation}</p>
            </div>

            <div className="rounded-lg border border-cobalt-border bg-accent-tint px-4 py-3 text-xs leading-relaxed text-muted">
              <span className="font-semibold text-cobalt-text">Verification Boundary: </span>
              {result.verificationBoundary}
            </div>
          </div>

          {/* Decomposed Subclaims Section */}
          <div className="space-y-3 pt-2">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-ink">
                Extracted Subclaims &amp; Individual Evaluation
              </h3>
              <span className="font-mono text-xs text-muted tabular-nums">
                {result.subclaims.length} {result.subclaims.length === 1 ? 'subclaim' : 'subclaims'}
              </span>
            </div>

            <div className="space-y-3">
              {result.subclaims.map((sc) => (
                <div
                  key={sc.id}
                  className="rounded-lg border border-strong bg-recessed p-4 space-y-3"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1">
                      <span className="font-mono text-[11px] text-blue-300">{sc.id}</span>
                      <p className="text-sm font-medium text-ink">{sc.text}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <VerdictIndicator verdict={sc.verdict} />
                      <UncertaintyTag label={sc.evidenceMatch} prefix="Evidence" />
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-secondary">{sc.explanation}</p>

                  {sc.evidenceMatches.length > 0 && (
                    <div className="border-t border-strong pt-2.5 space-y-2">
                      <p className="text-[11px] font-medium text-muted">
                        Evaluated Evidence for {sc.id}:
                      </p>
                      {sc.evidenceMatches.map((match) => (
                        <div
                          key={`${sc.id}-${match.evidence.id}`}
                          className="rounded border border-strong bg-surface/70 px-3 py-2 text-xs space-y-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-ink">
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
                          <p className="text-[11px] text-muted">{match.matchReason}</p>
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
                {result.sourceMode === 'Live Evidence Retrieval' ? (
                  <Globe className="h-4 w-4 text-blue-400" aria-hidden="true" />
                ) : (
                  <Database className="h-4 w-4 text-violet-400" aria-hidden="true" />
                )}
                <h3 className="font-display text-sm font-semibold text-ink">
                  {result.sourceMode === 'Live Evidence Retrieval'
                    ? 'Retrieved Public Evidence Records'
                    : 'Sample Evidence Records'}
                </h3>
              </div>
              <span
                className={`font-mono text-xs tabular-nums ${
                  result.sourceMode === 'Live Evidence Retrieval'
                    ? 'text-blue-300'
                    : 'text-violet-300'
                }`}
              >
                {result.matchedEvidence.length}{' '}
                {result.sourceMode === 'Live Evidence Retrieval' ? 'retrieved · LIVE' : 'matched · SAMPLE DATA'}
              </span>
            </div>

            {result.matchedEvidence.length === 0 ? (
              <div className="rounded-lg border border-strong bg-recessed p-4 text-xs text-muted">
                {result.sourceMode === 'Live Evidence Retrieval' ? (
                  <>
                    Live public retrieval returned no sufficient sources for this query. Under
                    TrustLens rules, unavailable evidence always returns{' '}
                    <span className="text-amber-300 font-medium">Inconclusive</span> with{' '}
                    <span className="font-mono text-amber-300">Evidence Match: UNKNOWN</span> rather
                    than fabricating citations.
                  </>
                ) : (
                  <>
                    No entries in the sample evidence dataset matched this query. Under TrustLens
                    rules, unmatched claims always return{' '}
                    <span className="text-amber-300 font-medium">Inconclusive</span> with{' '}
                    <span className="font-mono text-amber-300">Evidence Match: UNKNOWN</span> rather
                    than fabricating external citations.
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {result.matchedEvidence.map((item) => (
                  <div
                    key={item.evidence.id}
                    className="rounded-lg border border-strong bg-recessed p-4 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-ink">
                        {item.evidence.title}
                      </span>
                      <span
                        className={`font-mono text-xs font-medium ${getRelevanceBadgeClass(
                          item.relevance
                        )}`}
                      >
                        {getRelevanceLabel(item.relevance)} ·{' '}
                        {item.evidence.isDemoData ? 'SAMPLE DATA' : 'LIVE RETRIEVAL'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted font-mono">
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
                    <p className="text-xs leading-relaxed text-secondary">{item.evidence.excerpt}</p>
                    <p className="text-[11px] text-muted">{item.matchReason}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Workflow Continuation Actions */}
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-subtle pt-4">
            <button
              type="button"
              onClick={onGoToReport}
              className="inline-flex items-center gap-2 rounded-lg border border-strong bg-recessed px-3.5 py-2 text-xs font-medium text-secondary hover:bg-elevated transition-colors whitespace-nowrap"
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

