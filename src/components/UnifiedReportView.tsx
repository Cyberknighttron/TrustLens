import { CheckCircle2, Download, ExternalLink, FileText, Printer, Save } from 'lucide-react';
import { UNCERTAINTY_DEFINITIONS } from '../data/sampleDataset';
import { EvidenceRelevance, UnifiedTrustLensReport, PrivacyAnalysisResult, DetectedCategoryItem } from '../types/trustlens';
import {
  ReversibilityIndicator,
  SensitivityIndicator,
  UncertaintyTag,
  VerdictIndicator,
} from './UncertaintyTag';

function formatRelevance(relevance: EvidenceRelevance): string {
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

function generateMarkdownReport(report: UnifiedTrustLensReport): string {
  const lines: string[] = [];
  
  lines.push(`# ${report.title}`);
  lines.push('');
  lines.push(`**Report ID:** ${report.id}`);
  lines.push(`**Generated:** ${new Date(report.generatedAt).toLocaleString()}`);
  lines.push(`**Provenance:** ${report.provenance}`);
  if (report.isDemoScenario) lines.push(`**Note:** DEMO DATA SCENARIO`);
  lines.push('');
  lines.push('---');
  lines.push('');

  // 1. Claim Verification
  lines.push('## 1. Claim Verification & Evidence Summary');
  lines.push('');
  if (report.claimAnalysis) {
    lines.push(`**Claim Verdict:** ${report.claimAnalysis.verdict}`);
    lines.push(`**Evidence Match:** ${report.claimAnalysis.evidenceMatchStatus}`);
    lines.push(`**Source Mode:** ${report.claimAnalysis.sourceMode}`);
    lines.push(`**Retrieval Status:** ${report.claimAnalysis.retrievalStatus}`);
    lines.push('');
    lines.push(`**Original Statement:** ${report.claimAnalysis.input}`);
    lines.push('');
    lines.push(`**Explanation:** ${report.claimAnalysis.explanation}`);
    lines.push('');
    lines.push(`**Verification Boundary:** ${report.claimAnalysis.verificationBoundary}`);
    lines.push('');

    if (report.claimAnalysis.subclaims.length > 0) {
      lines.push(`### Subclaims (${report.claimAnalysis.subclaims.length})`);
      lines.push('');
      report.claimAnalysis.subclaims.forEach((sc) => {
        lines.push(`#### ${sc.id}: ${sc.text}`);
        lines.push(`- **Verdict:** ${sc.verdict}`);
        lines.push(`- **Evidence Match:** ${sc.evidenceMatch}`);
        lines.push(`- **Explanation:** ${sc.explanation}`);
        lines.push('');
      });
    }

    if (report.claimAnalysis.matchedEvidence.length > 0) {
      lines.push(`### Evidence Summary (${report.claimAnalysis.matchedEvidence.length})`);
      lines.push('');
      report.claimAnalysis.matchedEvidence.forEach((item) => {
        lines.push(`#### ${item.evidence.id} — ${item.evidence.title}`);
        lines.push(`- **Relevance:** ${formatRelevance(item.relevance)} · ${item.evidence.isDemoData ? 'SAMPLE DATA' : 'LIVE RETRIEVAL'}`);
        if (item.evidence.url) lines.push(`- **URL:** ${item.evidence.url}`);
        lines.push(`- **Excerpt:** ${item.evidence.excerpt}`);
        lines.push(`- **Source:** ${item.evidence.sourceLabel} · ${item.matchReason}`);
        lines.push('');
      });
    } else {
      lines.push('No evidence matched.');
      lines.push('');
    }
  } else {
    lines.push('Claim verification was not executed for this report.');
    lines.push('');
  }

  // 2. Privacy Analysis
  lines.push('## 2. Detected Personal Data & Aggregate Privacy Risk');
  lines.push('');
  if (report.privacyAnalysis) {
    lines.push(`**Categories Detected:** ${report.privacyAnalysis.detectedCategories.length}/7`);
    lines.push(`**Risk Score:** ${report.privacyAnalysis.riskScore}/${report.privacyAnalysis.maxPossibleScore}`);
    lines.push(`**Overall Sensitivity:** ${report.privacyAnalysis.overallSensitivity}`);
    lines.push('');
    lines.push(report.privacyAnalysis.summary);
    lines.push('');

    if (report.privacyAnalysis.detectedCategories.length > 0) {
      lines.push('### Detected Categories');
      lines.push('');
      report.privacyAnalysis.detectedCategories.forEach((cat) => {
        lines.push(`#### ${cat.label}`);
        lines.push(`- **Sensitivity:** ${cat.sensitivity} (Weight: ${cat.weight})`);
        lines.push(`- **Uncertainty:** ${cat.uncertainty}`);
        lines.push(`- **Matched Indicators:** ${cat.matchedIndicators.slice(0, 3).join(', ')}`);
        lines.push(`- **Why Risky:** ${cat.whyRisky}`);
        lines.push(`- **Potential Risks:** ${cat.potentialRisks.join('; ')}`);
        lines.push(`- **Precautions:** ${cat.precautions.join('; ')}`);
        lines.push('');
      });
    }

    // Redaction checklist
    const highSensitivityCats = report.privacyAnalysis.detectedCategories.filter(
      (c) => ['government_id', 'financial', 'address', 'location'].includes(c.categoryId)
    );
    if (highSensitivityCats.length > 0) {
      lines.push('### Before You Share — Redaction Checklist');
      lines.push('');
      lines.push('High-sensitivity personal data was detected. Review each item below and confirm you have redacted or withheld these fields before submitting.');
      lines.push('');
      highSensitivityCats.forEach((cat) => {
        lines.push(`- [ ] **${cat.label}** (${cat.sensitivity}) — ${cat.whyRisky}`);
      });
      lines.push('');
    }
  } else {
    lines.push('Privacy risk assessment was not executed for this report.');
    lines.push('');
  }

  // 3. What-If Scenarios
  lines.push('## 3. What-If Scenario Outcomes & Reversibility Assessment');
  lines.push('');
  report.whatIfOutcomes.forEach((scenario) => {
    lines.push(`### ${scenario.title}`);
    lines.push(`- **Reversibility:** ${scenario.reversibility}`);
    lines.push(`- **Uncertainty:** ${scenario.uncertainty}`);
    lines.push(`- **Rationale:** ${scenario.reversibilityRationale}`);
    lines.push(`- **Key Risk:** ${scenario.possibleRisks[0]}`);
    lines.push(`- **Key Consequence:** ${scenario.potentialConsequences[0]}`);
    lines.push('');
  });

  // 4. Findings by Uncertainty
  lines.push('## 4. Findings by Uncertainty Classification');
  lines.push('');
  lines.push(`**CONFIRMED:** ${UNCERTAINTY_DEFINITIONS.CONFIRMED.shortDesc}`);
  lines.push(`**INFERRED:** ${UNCERTAINTY_DEFINITIONS.INFERRED.shortDesc}`);
  lines.push(`**UNKNOWN:** ${UNCERTAINTY_DEFINITIONS.UNKNOWN.shortDesc}`);
  lines.push('');

  if (report.confirmedFindings.length > 0) {
    lines.push('### CONFIRMED');
    lines.push('');
    report.confirmedFindings.forEach((item) => {
      lines.push(`- ${item.statement}`);
    });
    lines.push('');
  }

  if (report.inferredFindings.length > 0) {
    lines.push('### INFERRED');
    lines.push('');
    report.inferredFindings.forEach((item) => {
      lines.push(`- ${item.statement}`);
    });
    lines.push('');
  }

  if (report.unknownFindings.length > 0) {
    lines.push('### UNKNOWN');
    lines.push('');
    report.unknownFindings.forEach((item) => {
      lines.push(`- ${item.statement}`);
    });
    lines.push('');
  }

  // 5. Recommendations
  lines.push('## 5. Recommended Next Actions');
  lines.push('');
  report.recommendations.forEach((rec) => {
    lines.push(`- ${rec}`);
  });
  lines.push('');

  lines.push('---');
  lines.push('');
  lines.push('*Generated by TrustLens — Transparent Claim Verification & Privacy Risk Assessment*');

  return lines.join('\n');
}

interface UnifiedReportViewProps {
  report: UnifiedTrustLensReport;
  isViewingArchived: boolean;
  onSaveToHistory: () => void;
  onReturnToLiveWorkspace: () => void;
}

export function UnifiedReportView({
  report,
  isViewingArchived,
  onSaveToHistory,
  onReturnToLiveWorkspace,
}: UnifiedReportViewProps) {
  const handlePrint = () => {
    window.print();
  };

  const handleDownloadMarkdown = () => {
    const markdown = generateMarkdownReport(report);
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `TrustLens-Audit-Report-${report.id}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const hasAnyAnalysis = report.claimAnalysis !== null || report.privacyAnalysis !== null;

  return (
    <div className="space-y-6 print-container">
      {/* Top Action Bar (Hidden in Print) */}
      <div className="no-print flex flex-col gap-3 rounded-xl border border-subtle bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-medium text-muted">
            {isViewingArchived ? 'Viewing Saved History Report' : 'Live Workspace Report'}
          </p>
          <p className="font-mono text-xs text-muted tabular-nums">
            {report.id} · Generated {new Date(report.generatedAt).toLocaleString()}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isViewingArchived ? (
            <button
              type="button"
              onClick={onReturnToLiveWorkspace}
              className="inline-flex items-center gap-1.5 rounded-lg border border-strong bg-recessed px-3.5 py-2 text-xs font-medium text-secondary hover:bg-elevated transition-colors whitespace-nowrap"
            >
              <span>Return to Live Workspace</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSaveToHistory}
              disabled={!hasAnyAnalysis}
              className="inline-flex items-center gap-1.5 rounded-lg border border-strong bg-recessed px-3.5 py-2 text-xs font-medium text-secondary hover:bg-elevated disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save to Recent Reports</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleDownloadMarkdown}
            className="inline-flex items-center gap-2 rounded-lg border border-strong bg-recessed px-4 py-2 text-xs font-medium text-secondary hover:bg-elevated transition-colors whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download Audit Report (.md)</span>
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-2 rounded-lg bg-cobalt px-4 py-2 text-xs font-semibold text-cobalt-text hover:bg-cobalt-hover transition-colors whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Print / Save as PDF</span>
          </button>
        </div>
      </div>

      {/* Empty Prompt when neither Claim nor Privacy has been run */}
      {!hasAnyAnalysis && (
        <section className="no-print rounded-xl border border-dashed border-strong bg-recessed px-6 py-10 text-center">
          <FileText className="mx-auto h-8 w-8 text-dim" aria-hidden="true" />
          <h2 className="mt-3 font-display text-sm font-semibold text-secondary">
            Workspace Report Is Empty
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted">
            Run a Claim Verification or Privacy Risk Assessment first to generate a report.
          </p>
        </section>
      )}

      {/* Printable Report Document */}
      <article className="space-y-6">
        {/* Document Header */}
        <section className="rounded-xl border border-subtle bg-surface p-6 print-card">
          <div className="flex flex-col gap-3 border-b border-subtle pb-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="font-mono text-xs text-blue-400 print-muted">
                TRUSTLENS UNIFIED ASSESSMENT REPORT
              </p>
              <h1 className="mt-1 font-display text-2xl font-bold text-ink print-heading">
                {report.title}
              </h1>
            </div>
            <div className="text-left sm:text-right font-mono text-xs text-muted print-muted tabular-nums">
              <p>{report.id}</p>
              <p>{new Date(report.generatedAt).toLocaleString()}</p>
              {report.isDemoScenario && (
                <p className="mt-1 font-semibold text-violet-300">DEMO DATA SCENARIO</p>
              )}
            </div>
          </div>

          <p className="mt-4 text-xs leading-relaxed text-muted print-muted">
            Disclaimer: This report reflects transparent, rule-based evaluation inside the TrustLens
            prototype. Evidence comes either from Live Evidence Retrieval (public Wikipedia &amp;
            DuckDuckGo summaries, which provide context and do not independently prove claims) or
            from built-in sample records. What-If simulations do not guarantee external
            organizational behavior.
          </p>
        </section>

        {/* 1. Claim Verification & Evidence Summary */}
        <section className="rounded-xl border border-subtle bg-surface p-6 print-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle pb-3">
            <h2 className="font-display text-base font-semibold text-ink print-heading">
              1. Claim Verification &amp; Evidence Summary
            </h2>
            {report.claimAnalysis ? (
              <div className="flex flex-wrap items-center gap-2">
                {report.claimAnalysis.sourceMode !== 'Live Evidence Retrieval' && (
                  <span className="tl-badge tl-badge-inferred font-medium">
                    Sample dataset match — not real-world fact verification
                  </span>
                )}
                <VerdictIndicator verdict={report.claimAnalysis.verdict} prefix="Claim Verdict" />
                <UncertaintyTag
                  label={report.claimAnalysis.evidenceMatchStatus}
                  prefix="Evidence Match"
                />
              </div>
            ) : (
              <UncertaintyTag label="UNKNOWN" prefix="Status" />
            )}
          </div>

          {report.claimAnalysis ? (
            <div className="space-y-4 text-xs leading-relaxed">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <p className="font-medium text-slate-400 print-muted">Evidence Source</p>
                  <p className="mt-0.5 font-semibold text-slate-200 print-heading">
                    {report.claimAnalysis.sourceMode}
                  </p>
                </div>
                <div>
                  <p className="font-medium text-slate-400 print-muted">Retrieval Status</p>
                  <p className="mt-0.5 text-slate-300 print-muted">
                    {report.claimAnalysis.retrievalStatus}
                  </p>
                </div>
              </div>

              <div>
                <p className="font-medium text-slate-400 print-muted">Original Statement / URL</p>
                <p className="mt-1 text-sm text-slate-200 print-heading">
                  {report.claimAnalysis.input}
                </p>
              </div>
              <div>
                <p className="font-medium text-slate-400 print-muted">Overall Explanation</p>
                <p className="mt-1 text-slate-300 print-muted">{report.claimAnalysis.explanation}</p>
                <p className="mt-1 text-[11px] text-slate-400 print-muted">
                  {report.claimAnalysis.verificationBoundary}
                </p>
              </div>

              {/* Subclaim Evaluation Breakdown */}
              {report.claimAnalysis.subclaims.length > 0 && (
                <div>
                  <p className="font-medium text-slate-400 print-muted mb-2">
                    Extracted Subclaims ({report.claimAnalysis.subclaims.length})
                  </p>
                  <div className="space-y-2">
                    {report.claimAnalysis.subclaims.map((sc) => (
                      <div
                        key={sc.id}
                        className="rounded-lg border border-slate-800 bg-[#0B1120] p-3 print-card space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-semibold text-slate-200 print-heading">
                            {sc.id}: {sc.text}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <VerdictIndicator verdict={sc.verdict} />
                            <UncertaintyTag label={sc.evidenceMatch} prefix="Evidence" />
                          </div>
                        </div>
                        <p className="text-slate-400 print-muted">{sc.explanation}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <p className="font-medium text-slate-400 print-muted">
                  Evidence Summary ({report.claimAnalysis.matchedEvidence.length}{' '}
                  {report.claimAnalysis.sourceMode === 'Live Evidence Retrieval'
                    ? 'retrieved · Live Evidence Retrieval'
                    : 'matched · DEMO DATA'}
                  )
                </p>
                {report.claimAnalysis.matchedEvidence.length === 0 ? (
                  <p className="mt-1 text-slate-400 print-muted">
                    {report.claimAnalysis.sourceMode === 'Live Evidence Retrieval'
                      ? 'No sufficient public evidence was retrieved for this query; verdict set to Inconclusive.'
                      : 'No matching entries found in the sample evidence dataset; verdict set to Inconclusive.'}
                  </p>
                ) : (
                  <ul className="mt-1.5 space-y-2">
                    {report.claimAnalysis.matchedEvidence.map((item) => (
                      <li
                        key={item.evidence.id}
                        className="rounded-lg border border-slate-800 bg-[#0B1120] p-3 print-card space-y-1"
                      >
                        <p className="font-semibold text-slate-200 print-heading">
                          {item.evidence.id} — {item.evidence.title} ({formatRelevance(item.relevance)} ·{' '}
                          {item.evidence.isDemoData ? 'DEMO DATA' : 'LIVE RETRIEVAL'})
                        </p>
                        {item.evidence.url && (
                          <p className="font-mono text-[11px]">
                            <a
                              href={item.evidence.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-blue-400 hover:text-blue-300 underline break-all"
                            >
                              <span>{item.evidence.url}</span>
                              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                            </a>
                          </p>
                        )}
                        <p className="text-slate-400 print-muted">{item.evidence.excerpt}</p>
                        <p className="text-[11px] text-slate-500 print-muted">
                          {item.evidence.sourceLabel} · {item.matchReason}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted print-muted">
              Claim verification was not executed for this report.
            </p>
          )}
        </section>

        {/* 2. Detected Personal Data & Privacy Risk Level */}
        <section className="rounded-xl border border-subtle bg-surface p-6 print-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle pb-3">
            <h2 className="font-display text-base font-semibold text-ink print-heading">
              2. Detected Personal Data &amp; Aggregate Privacy Risk
            </h2>
            {report.privacyAnalysis ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-xs text-muted print-muted tabular-nums">
                  {report.privacyAnalysis.detectedCategories.length}/7 Categories · Score{' '}
                  {report.privacyAnalysis.riskScore}/{report.privacyAnalysis.maxPossibleScore}
                </span>
                <SensitivityIndicator level={report.privacyAnalysis.overallSensitivity} />
              </div>
            ) : (
              <UncertaintyTag label="UNKNOWN" prefix="Status" />
            )}
          </div>

          {report.privacyAnalysis ? (
            <div className="space-y-4 text-xs">
              <p className="leading-relaxed text-secondary print-muted">
                {report.privacyAnalysis.summary}
              </p>

              {report.privacyAnalysis.detectedCategories.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-subtle text-muted print-muted">
                        <th className="py-2 pr-4">Category</th>
                        <th className="py-2 px-3">Individual Sensitivity</th>
                        <th className="py-2 px-3">Uncertainty</th>
                        <th className="py-2 pl-3">Primary Risk</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-subtle">
                      {report.privacyAnalysis.detectedCategories.map((cat) => (
                        <tr key={cat.categoryId}>
                          <td className="py-2.5 pr-4 font-semibold text-ink print-heading">
                            {cat.label}
                          </td>
                          <td className="py-2.5 px-3">
                            <SensitivityIndicator level={cat.sensitivity} />
                          </td>
                          <td className="py-2.5 px-3">
                            <UncertaintyTag label={cat.uncertainty} />
                          </td>
                          <td className="py-2.5 pl-3 text-secondary print-muted">
                            {cat.potentialRisks[0]}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-muted print-muted">
              Privacy risk assessment was not executed for this report.
            </p>
          )}
        </section>

        {/* 3. What-If Scenario Outcomes & Reversibility Assessment */}
        <section className="rounded-xl border border-subtle bg-surface p-6 print-card space-y-4">
          <div className="border-b border-subtle pb-3">
            <h2 className="font-display text-base font-semibold text-ink print-heading">
              3. What-If Scenario Outcomes &amp; Reversibility Assessment
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {report.whatIfOutcomes.map((scenario) => (
              <div
                key={scenario.optionId}
                className="rounded-lg border border-subtle bg-recessed p-4 print-card space-y-3"
              >
                <div className="space-y-2">
                  <p className="font-mono text-[11px] text-blue-300 print-muted">{scenario.title}</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <ReversibilityIndicator level={scenario.reversibility} />
                    <UncertaintyTag label={scenario.uncertainty} />
                  </div>
                </div>
                <p className="text-xs leading-relaxed text-secondary print-muted">
                  <strong className="text-ink print-heading">Reversibility: </strong>
                  {scenario.reversibilityRationale}
                </p>
                <div className="text-xs space-y-1">
                  <p className="font-semibold text-ink print-heading">Key Risk:</p>
                  <p className="text-muted print-muted">{scenario.possibleRisks[0]}</p>
                </div>
                <div className="text-xs space-y-1">
                  <p className="font-semibold text-ink print-heading">Key Consequence:</p>
                  <p className="text-muted print-muted">{scenario.potentialConsequences[0]}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 4. Confirmed, Inferred, and Unknown Findings */}
        <section className="rounded-xl border border-subtle bg-surface p-6 print-card space-y-5">
          <div className="border-b border-subtle pb-3">
            <h2 className="font-display text-base font-semibold text-ink print-heading">
              4. Findings by Uncertainty Classification
            </h2>
            <p className="mt-1 text-xs text-muted print-muted">
              CONFIRMED: {UNCERTAINTY_DEFINITIONS.CONFIRMED.shortDesc} · INFERRED:{' '}
              {UNCERTAINTY_DEFINITIONS.INFERRED.shortDesc} · UNKNOWN:{' '}
              {UNCERTAINTY_DEFINITIONS.UNKNOWN.shortDesc}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-lg border border-emerald-500/25 bg-recessed p-4 print-card space-y-2.5">
              <UncertaintyTag label="CONFIRMED" />
              {report.confirmedFindings.length === 0 ? (
                <p className="text-xs text-muted print-muted">No confirmed findings yet.</p>
              ) : (
                <ul className="space-y-2 text-xs text-secondary print-muted list-disc pl-4">
                  {report.confirmedFindings.map((item, idx) => (
                    <li key={idx}>{item.statement}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-lg border border-blue-500/25 bg-recessed p-4 print-card space-y-2.5">
              <UncertaintyTag label="INFERRED" />
              {report.inferredFindings.length === 0 ? (
                <p className="text-xs text-muted print-muted">No inferred findings yet.</p>
              ) : (
                <ul className="space-y-2 text-xs text-secondary print-muted list-disc pl-4">
                  {report.inferredFindings.map((item, idx) => (
                    <li key={idx}>{item.statement}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-lg border border-amber-500/25 bg-recessed p-4 print-card space-y-2.5">
              <UncertaintyTag label="UNKNOWN" />
              {report.unknownFindings.length === 0 ? (
                <p className="text-xs text-muted print-muted">No unknown gaps recorded.</p>
              ) : (
                <ul className="space-y-2 text-xs text-secondary print-muted list-disc pl-4">
                  {report.unknownFindings.map((item, idx) => (
                    <li key={idx}>{item.statement}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>

        {/* 5. Actionable Recommendations */}
        <section className="rounded-xl border border-subtle bg-surface p-6 print-card space-y-3">
          <h2 className="font-display text-base font-semibold text-ink print-heading">
            5. Recommended Next Actions
          </h2>
          <ul className="space-y-2 text-sm text-secondary print-heading">
            {report.recommendations.map((rec, idx) => (
              <li key={idx} className="flex items-start gap-2.5">
                <CheckCircle2
                  className="h-4 w-4 text-blue-400 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span className="text-xs leading-relaxed text-muted print-muted">{rec}</span>
              </li>
            ))}
          </ul>
        </section>
      </article>
    </div>
  );
}
