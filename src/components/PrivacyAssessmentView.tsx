import { FormEvent, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckSquare,
  FileUp,
  Lock,
  RotateCcw,
  ShieldCheck,
  ChevronDown,
} from 'lucide-react';
import { PRIVACY_FORM_PRESETS } from '../data/sampleDataset';
import { PrivacyAnalysisResult, DataCategoryId } from '../types/trustlens';
import { SensitivityIndicator, UncertaintyTag } from './UncertaintyTag';
import { extractTextFromPDF, validatePDFFile } from '../utils/pdfExtractor';

interface PrivacyAssessmentViewProps {
  inputValue: string;
  onChangeInput: (val: string) => void;
  result: PrivacyAnalysisResult | null;
  onAnalyzePrivacy: (text: string) => Promise<void> | void;
  onClearPrivacy: () => void;
  onGoToWhatIf: () => void;
}

// High-sensitivity categories that should trigger redaction checklist
const REDACTION_CATEGORIES: DataCategoryId[] = ['government_id', 'financial', 'address', 'location'];

export function PrivacyAssessmentView({
  inputValue,
  onChangeInput,
  result,
  onAnalyzePrivacy,
  onClearPrivacy,
  onGoToWhatIf,
}: PrivacyAssessmentViewProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isModified, setIsModified] = useState(false);
  const [showPresets, setShowPresets] = useState(false);
  const [pdfInfo, setPdfInfo] = useState<{ fileName: string; pageCount: number; charCount: number } | null>(null);
  const [redactionChecks, setRedactionChecks] = useState<Record<DataCategoryId, boolean>>({} as Record<DataCategoryId, boolean>);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setIsModified(false);
  }, [result?.id]);

  useEffect(() => {
    if (result) {
      const initialChecks: Record<DataCategoryId, boolean> = {} as Record<DataCategoryId, boolean>;
      result.detectedCategories.forEach((cat) => {
        if (REDACTION_CATEGORIES.includes(cat.categoryId)) {
          initialChecks[cat.categoryId] = false;
        }
      });
      setRedactionChecks(initialChecks);
    }
  }, [result?.id]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = inputValue.trim();

    if (!trimmed) {
      setValidationError('Please paste text from a form, webpage, or privacy notice to analyze.');
      return;
    }

    if (trimmed.length < 10 || !/[a-zA-Z]{3,}/.test(trimmed)) {
      setValidationError('Please enter descriptive form fields or notice text (at least 10 characters with words).');
      return;
    }

    setValidationError(null);
    setIsLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 360));
    await onAnalyzePrivacy(trimmed);
    setIsModified(false);
    setIsLoading(false);
  };

  const handlePreset = async (text: string) => {
    setValidationError(null);
    setPdfInfo(null);
    onChangeInput(text);
    setShowPresets(false);
    setIsLoading(true);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await onAnalyzePrivacy(text);
    setIsModified(false);
    setIsLoading(false);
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
      onClearPrivacy();
    }
  };

  const handleRedactionToggle = (categoryId: DataCategoryId) => {
    setRedactionChecks((prev) => ({ ...prev, [categoryId]: !prev[categoryId] }));
  };

  const allRedactionComplete = result
    ? result.detectedCategories
        .filter((cat) => REDACTION_CATEGORIES.includes(cat.categoryId))
        .every((cat) => redactionChecks[cat.categoryId])
    : false;

  return (
    <div className="space-y-6">
      {/* Input Card */}
      <section className="rounded-xl border border-subtle bg-surface p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-xl font-bold text-ink">
              Privacy Risk Assessment
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Paste form field labels, webpage text, or a privacy notice to detect requested personal
              data categories and evaluate exposure using transparent scoring rules.
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-emerald-300 font-medium shrink-0">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>No personal values stored</span>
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
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Load Sample Form</span>
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showPresets ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>

            {showPresets && (
              <div className="absolute top-full left-0 right-0 mt-1.5 z-10 rounded-lg border border-strong bg-surface p-2 shadow-lg">
                <p className="px-2 py-1.5 text-xs font-medium text-muted">Sample Forms &amp; Notices</p>
                {PRIVACY_FORM_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={isLoading}
                    onClick={() => handlePreset(preset.text)}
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
            id="pdf-upload-privacy"
          />
          <label
            htmlFor="pdf-upload-privacy"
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
                    <FileUp className="h-4 w-4 text-violet-400" aria-hidden="true" />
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
            <label htmlFor="privacy-input" className="block text-xs font-medium text-muted mb-1.5">
              Form Fields, Website Text, or Privacy Notice Excerpt
            </label>
            <textarea
              id="privacy-input"
              rows={5}
              value={inputValue}
              onChange={(e) => {
                onChangeInput(e.target.value);
                if (result) setIsModified(true);
                if (validationError) setValidationError(null);
              }}
              placeholder="Paste field labels or notice text here (e.g., Full Name, Email Address, Phone Number, Home Address, Government ID). Do not enter real ID numbers, passwords, OTPs, or bank numbers."
              className="w-full rounded-lg border border-strong bg-recessed px-3.5 py-2.5 text-sm text-ink placeholder:text-dim focus:border-violet-500 focus:outline-none focus:ring-1 focus:ring-violet-500"
            />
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

          {result && isModified && inputValue.trim() !== '' && !isLoading && (
            <p className="text-xs text-amber-300">
              Form text modified since last run. Click Assess Privacy Risk to update detected categories, What-If scenarios, and the Unified Report.
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {isLoading
                    ? 'Assessing...'
                    : result && isModified
                      ? 'Re-Assess Privacy Risk'
                      : 'Assess Privacy Risk'}
                </span>
              </button>

              <button
                type="button"
                disabled={isLoading}
                onClick={() => {
                  setValidationError(null);
                  setPdfInfo(null);
                  setIsModified(false);
                  onClearPrivacy();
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

      {/* Loading State */}
      {isLoading && (
        <section
          aria-busy="true"
          aria-label="Assessing privacy risks"
          className="rounded-xl border border-subtle bg-surface p-6 space-y-4"
        >
          <div className="h-5 w-52 rounded bg-elevated animate-pulse" />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="h-20 rounded-lg bg-recessed animate-pulse" />
            <div className="h-20 rounded-lg bg-recessed animate-pulse" />
            <div className="h-20 rounded-lg bg-recessed animate-pulse" />
          </div>
          <div className="h-32 w-full rounded-lg bg-recessed animate-pulse" />
        </section>
      )}

      {/* Empty State */}
      {!isLoading && !result && (
        <section className="rounded-xl border border-dashed border-strong bg-recessed px-6 py-12 text-center">
          <ShieldCheck className="mx-auto h-8 w-8 text-dim" aria-hidden="true" />
          <h2 className="mt-3 font-display text-sm font-semibold text-secondary">
            No Privacy Text Analyzed Yet
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted">
            Paste any form description or privacy notice above, upload a PDF, or load a sample form to detect requested personal data
            categories (Name, Email, Phone, Address, Government ID, Financial, Location) and review
            actionable precautions.
          </p>
        </section>
      )}

      {/* Analysis Result */}
      {!isLoading && result && (
        <div className="space-y-6">
          {result.redactionTriggered && result.redactionNotice && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs leading-relaxed text-amber-200"
            >
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{result.redactionNotice}</span>
            </div>
          )}

          {/* Summary Strip */}
          <section className="rounded-xl border border-subtle bg-surface p-6">
            <div className="flex flex-col gap-4 border-b border-subtle pb-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2 text-xs text-muted font-mono">
                  <span>{result.id}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{result.rawCharCount} chars analyzed</span>
                  {pdfInfo && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-blue-300">{pdfInfo.fileName} ({pdfInfo.pageCount} pg)</span>
                    </>
                  )}
                </div>
                <h2 className="mt-1 font-display text-lg font-semibold text-ink">
                  Privacy Risk Summary
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <div className="text-right">
                  <p className="text-[11px] text-muted">Categories Detected</p>
                  <p className="font-mono text-sm font-semibold text-ink tabular-nums">
                    {result.detectedCategories.length} / 7
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] text-muted">Weighted Risk Score</p>
                  <p className="font-mono text-sm font-semibold text-ink tabular-nums">
                    {result.riskScore} / {result.maxPossibleScore}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] text-muted mb-0.5">Aggregate Privacy Risk</p>
                  <SensitivityIndicator level={result.overallSensitivity} />
                </div>
              </div>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-secondary">{result.summary}</p>

            {/* 7-Category Overview Matrix */}
            <div className="mt-5">
              <h3 className="text-xs font-medium text-muted mb-3">
                7-Category Detection Checklist
              </h3>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {[...result.detectedCategories, ...result.undetectedCategories].map((cat) => (
                  <div
                    key={cat.categoryId}
                    className={`rounded-lg border px-3.5 py-2.5 flex items-center justify-between gap-2 ${
                      cat.detected
                        ? 'border-violet-500/35 bg-violet-500/10'
                        : 'border-strong bg-recessed opacity-70'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-ink truncate">{cat.label}</p>
                      <p className="font-mono text-[11px] text-muted">
                        {cat.detected ? `Weight ${cat.weight} · ${cat.sensitivity}` : 'Not detected'}
                      </p>
                    </div>
                    <span
                      className={`font-mono text-[11px] font-medium shrink-0 ${
                        cat.detected ? 'text-violet-300' : 'text-dim'
                      }`}
                    >
                      {cat.detected ? 'FLAGGED' : 'CLEAR'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Redaction Checklist for High-Sensitivity Data */}
          {result.detectedCategories.some((cat) => REDACTION_CATEGORIES.includes(cat.categoryId)) && (
            <section className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-6 space-y-4" aria-label="Before You Share Redaction Checklist">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0" aria-hidden="true" />
                <h2 className="font-display text-base font-semibold text-amber-300">
                  Before You Share — Redaction Checklist
                </h2>
              </div>
              <p className="text-xs text-muted">
                High-sensitivity personal data was detected. Review each item below and confirm you have redacted or withheld these fields before submitting.
              </p>
              <div className="space-y-2">
                {result.detectedCategories
                  .filter((cat) => REDACTION_CATEGORIES.includes(cat.categoryId))
                  .map((cat) => (
                    <label
                      key={cat.categoryId}
                      className="flex items-center gap-3 rounded-lg border border-strong bg-recessed px-3 py-2.5 cursor-pointer hover:bg-elevated/50 transition-colors"
                    >
                      <input
                        type="checkbox"
                        checked={redactionChecks[cat.categoryId] || false}
                        onChange={() => handleRedactionToggle(cat.categoryId)}
                        className="h-4 w-4 rounded border-strong bg-recessed text-violet-500 focus:ring-violet-500"
                        aria-label={`Redacted ${cat.label}`}
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-ink">{cat.label}</p>
                        <p className="text-[11px] text-muted truncate">{cat.whyRisky}</p>
                      </div>
                      <span className="font-mono text-[11px] text-amber-300">{cat.sensitivity}</span>
                    </label>
                  ))}
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-strong">
                <p className="text-xs text-muted">
                  {Object.values(redactionChecks).filter(Boolean).length} of {Object.keys(redactionChecks).length} high-sensitivity fields confirmed redacted
                </p>
                {allRedactionComplete && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300">
                    <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
                    All high-sensitivity items reviewed
                  </span>
                )}
              </div>
            </section>
          )}

          {/* Detailed Breakdown for Detected Categories */}
          <section className="rounded-xl border border-subtle bg-surface p-6 space-y-4">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="font-display text-base font-semibold text-ink">
                Detected Data Categories &amp; Precautions
              </h2>
              <span className="font-mono text-xs text-muted tabular-nums">
                {result.detectedCategories.length} categories flagged
              </span>
            </div>

            {result.detectedCategories.length === 0 ? (
              <p className="text-xs text-muted">
                None of the 7 tracked personal data categories were matched in this text.
              </p>
            ) : (
              <div className="divide-y divide-strong">
                {result.detectedCategories.map((cat) => (
                  <div key={cat.categoryId} className="py-5 first:pt-2 last:pb-1 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h3 className="font-display text-sm font-semibold text-ink">
                          {cat.label}
                        </h3>
                        <SensitivityIndicator level={cat.sensitivity} />
                        <UncertaintyTag label={cat.uncertainty} />
                      </div>
                      <span className="font-mono text-xs text-muted">
                        Matched: {cat.matchedIndicators.slice(0, 3).join(', ')}
                      </span>
                    </div>

                    <p className="text-xs leading-relaxed text-secondary">
                      <span className="font-semibold text-ink">Why it may be risky: </span>
                      {cat.whyRisky}
                    </p>

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="rounded-lg border border-strong bg-recessed p-3.5">
                        <p className="text-xs font-semibold text-rose-300 mb-1.5">
                          Potential Privacy Risks
                        </p>
                        <ul className="space-y-1 text-xs text-secondary list-disc pl-4">
                          {cat.potentialRisks.map((risk, idx) => (
                            <li key={idx}>{risk}</li>
                          ))}
                        </ul>
                      </div>

                      <div className="rounded-lg border border-strong bg-recessed p-3.5">
                        <p className="text-xs font-semibold text-emerald-300 mb-1.5">
                          Suggested Precautions
                        </p>
                        <ul className="space-y-1 text-xs text-secondary list-disc pl-4">
                          {cat.precautions.map((precaution, idx) => (
                            <li key={idx}>{precaution}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Uncertainty Classification Findings */}
          <section className="rounded-xl border border-subtle bg-surface p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-ink">
              Transparent Rule &amp; Uncertainty Breakdown
            </h2>
            <div className="space-y-3">
              {result.findings.map((finding) => (
                <div
                  key={finding.id}
                  className="rounded-lg border border-strong bg-recessed p-4 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="space-y-1">
                    <p className="text-sm text-secondary">{finding.statement}</p>
                    <p className="text-xs text-muted">{finding.rationale}</p>
                  </div>
                  <UncertaintyTag label={finding.uncertainty} />
                </div>
              ))}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={onGoToWhatIf}
                className="inline-flex items-center gap-2 rounded-lg bg-cobalt px-4 py-2 text-xs font-semibold text-cobalt-text hover:bg-cobalt-hover transition-colors whitespace-nowrap"
              >
                <span>Simulate What-If Scenarios</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
