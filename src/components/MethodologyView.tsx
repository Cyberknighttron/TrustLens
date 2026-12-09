import { BookOpen, Database, Shield } from 'lucide-react';
import {
  SAMPLE_EVIDENCE_DATASET,
  SCHOLARSHIP_DEMO_SCENARIO,
  UNCERTAINTY_DEFINITIONS,
} from '../data/sampleDataset';
import { UncertaintyTag } from './UncertaintyTag';

export function MethodologyView() {
  return (
    <div className="space-y-6">
      {/* Uncertainty Classification Guide */}
      <section className="rounded-xl border border-subtle bg-surface p-6 space-y-4">
        <div className="flex items-center gap-2 text-ink">
          <BookOpen className="h-5 w-5 text-blue-400 shrink-0" aria-hidden="true" />
          <h1 className="font-display text-xl font-bold">
            Uncertainty Labels &amp; Transparent Rule Methodology
          </h1>
        </div>
        <p className="text-xs leading-relaxed text-secondary">
          Every finding across TrustLens carries an explicit epistemic label so evaluators and
          non-technical users can distinguish verified evidence from rule-based inference and missing
          disclosures.
        </p>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3 pt-2">
          {(['CONFIRMED', 'INFERRED', 'UNKNOWN'] as const).map((key) => {
            const def = UNCERTAINTY_DEFINITIONS[key];
            return (
              <div
                key={key}
                className="rounded-lg border border-subtle bg-recessed p-4 space-y-2.5"
              >
                <UncertaintyTag label={key} />
                <p className="text-xs font-semibold text-ink">{def.shortDesc}</p>
                <p className="text-xs leading-relaxed text-muted">{def.detail}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Sample Dataset Reference */}
      <section className="rounded-xl border border-subtle bg-surface p-6 space-y-4">
        <div className="flex items-center gap-2 text-ink">
          <Shield className="h-4 w-4 text-violet-400" aria-hidden="true" />
          <h2 className="font-display text-base font-semibold">
            Sample Dataset Reference
          </h2>
        </div>
        <p className="text-xs text-muted">
          Reference claim and form text used by the built-in demo dataset for rule-based evaluation.
        </p>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-lg border border-subtle bg-recessed p-4 space-y-2">
            <p className="font-mono text-xs text-violet-300">Sample Claim</p>
            <p className="text-xs leading-relaxed text-secondary">
              {SCHOLARSHIP_DEMO_SCENARIO.claimText}
            </p>
          </div>
          <div className="rounded-lg border border-subtle bg-recessed p-4 space-y-2">
            <p className="font-mono text-xs text-violet-300">Sample Form Fields</p>
            <p className="text-xs leading-relaxed text-secondary whitespace-pre-line">
              {SCHOLARSHIP_DEMO_SCENARIO.formAndNoticeText}
            </p>
          </div>
        </div>
      </section>

      {/* Built-In Sample Evidence Dataset Table */}
      <section className="rounded-xl border border-subtle bg-surface overflow-hidden">
        <div className="border-b border-subtle px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-blue-400" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-ink">
              Built-In Sample Evidence Dataset
            </h2>
          </div>
          <span className="font-mono text-xs text-muted tabular-nums">
            {SAMPLE_EVIDENCE_DATASET.length} synthetic records
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-subtle text-xs font-medium text-muted">
                <th className="py-3 px-6">Evidence ID</th>
                <th className="py-3 px-4">Title &amp; Source</th>
                <th className="py-3 px-4">Stance</th>
                <th className="py-3 px-6">Excerpt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle text-xs">
              {SAMPLE_EVIDENCE_DATASET.map((item) => (
                <tr key={item.id} className="align-top">
                  <td className="py-3.5 px-6 font-mono text-ink whitespace-nowrap">
                    {item.id}
                  </td>
                  <td className="py-3.5 px-4">
                    <p className="font-semibold text-ink">{item.title}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-muted">
                      {item.sourceLabel}
                    </p>
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <span
                      className={`font-mono font-medium ${
                        item.stance === 'Supports' ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {item.stance}
                    </span>
                  </td>
                  <td className="py-3.5 px-6 text-secondary leading-relaxed max-w-md">
                    {item.excerpt}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
