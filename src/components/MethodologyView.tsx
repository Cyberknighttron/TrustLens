import { BookOpen } from 'lucide-react';
import { UNCERTAINTY_DEFINITIONS } from '../data/uncertaintyDefinitions';
import { UncertaintyTag } from './UncertaintyTag';

export function MethodologyView() {
  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-800 bg-[#111A2E] p-6 space-y-4">
        <div className="flex items-center gap-2 text-slate-100">
          <BookOpen className="h-5 w-5 text-blue-400 shrink-0" aria-hidden="true" />
          <h1 className="font-display text-xl font-bold">
            Uncertainty Labels &amp; Transparent Rule Methodology
          </h1>
        </div>
        <p className="text-xs leading-relaxed text-slate-300">
          Every finding carries an explicit epistemic label so users can distinguish directly stated
          information from rule-based inference and unavailable information.
        </p>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3 pt-2">
          {(['CONFIRMED', 'INFERRED', 'UNKNOWN'] as const).map((key) => {
            const definition = UNCERTAINTY_DEFINITIONS[key];
            return (
              <div
                key={key}
                className="rounded-lg border border-slate-800 bg-[#0B1120] p-4 space-y-2.5"
              >
                <UncertaintyTag label={key} />
                <p className="text-xs font-semibold text-slate-200">
                  {definition.shortDesc}
                </p>
                <p className="text-xs leading-relaxed text-slate-400">
                  {definition.detail}
                </p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
