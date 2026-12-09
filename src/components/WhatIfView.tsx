import { useState, useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileText,
  GitBranch,
  Info,
  RefreshCw,
  Shield,
  MinusCircle,
  PlusCircle,
  Zap,
  Eye,
} from 'lucide-react';
import {
  ClaimAnalysisResult,
  DataCategoryId,
  PrivacyAnalysisResult,
  SensitivityLevel,
  WhatIfOptionId,
  WhatIfScenarioOutcome,
} from '../types/trustlens';
import { ReversibilityIndicator, SensitivityIndicator, UncertaintyTag } from './UncertaintyTag';
import { MitigationAction, calculatePrivacyExposureScore, getAvailableMitigations, getRiskVectorDefinitions, PrivacyExposureScore, applyMitigation, removeMitigation, getReversibilityLevel } from '../engine/privacySimulator';

interface WhatIfViewProps {
  selectedCategories: DataCategoryId[];
  activeSensitivity: SensitivityLevel;
  onToggleCategory: (categoryId: DataCategoryId) => void;
  hasDeletionDisclosed: boolean;
  onToggleDeletionDisclosed: (val: boolean) => void;
  onSyncFromPrivacy: () => void;
  privacyResult: PrivacyAnalysisResult | null;
  claimResult: ClaimAnalysisResult | null;
  outcomes: WhatIfScenarioOutcome[];
  onGoToReport: () => void;
}

const ALL_CATEGORIES: Array<{ id: DataCategoryId; label: string; weightLabel: string }> = [
  { id: 'name', label: 'Name', weightLabel: 'Low' },
  { id: 'email', label: 'Email', weightLabel: 'Moderate' },
  { id: 'phone', label: 'Phone number', weightLabel: 'Moderate' },
  { id: 'address', label: 'Address', weightLabel: 'High' },
  { id: 'location', label: 'Location information', weightLabel: 'High' },
  { id: 'government_id', label: 'Government ID', weightLabel: 'Critical' },
  { id: 'financial', label: 'Financial information', weightLabel: 'Critical' },
];

export function WhatIfView({
  selectedCategories,
  activeSensitivity,
  onToggleCategory,
  hasDeletionDisclosed,
  onToggleDeletionDisclosed,
  onSyncFromPrivacy,
  privacyResult,
  claimResult,
  outcomes,
  onGoToReport,
}: WhatIfViewProps) {
  const [activeOption, setActiveOption] = useState<WhatIfOptionId | 'all'>('submit');
  const [showCounterfactual, setShowCounterfactual] = useState(false);
  const [appliedMitigations, setAppliedMitigations] = useState<MitigationAction[]>([]);
  const [exposureScore, setExposureScore] = useState<PrivacyExposureScore | null>(null);

  const detectedFromPrivacy = privacyResult?.detectedCategories.map((c) => c.categoryId) ?? [];
  const isSyncedWithPrivacy =
    privacyResult !== null &&
    detectedFromPrivacy.length === selectedCategories.length &&
    detectedFromPrivacy.every((id) => selectedCategories.includes(id));

  const visibleOutcomes =
    activeOption === 'all' ? outcomes : outcomes.filter((o) => o.optionId === activeOption);

  const initialExposureScore = useMemo(() => {
    return calculatePrivacyExposureScore(selectedCategories, []);
  }, [selectedCategories]);

  const currentExposureScore = exposureScore || initialExposureScore;
  const availableMitigations = getAvailableMitigations().filter(m =>
    m.reducesVectors.some(v => currentExposureScore.vectorScores[v] > 0) &&
    !appliedMitigations.includes(m.id)
  );

  const toggleMitigation = (mitigationId: MitigationAction) => {
    setAppliedMitigations(prev => {
      const newMitigations = prev.includes(mitigationId)
        ? prev.filter(m => m !== mitigationId)
        : [...prev, mitigationId];
      setExposureScore(calculatePrivacyExposureScore(selectedCategories, newMitigations));
      return newMitigations;
    });
  };

  const reversibilityLevel = getReversibilityLevel(selectedCategories, hasDeletionDisclosed, appliedMitigations);

  return (
    <div className="space-y-6">
      {/* Header & Interactive Parameters */}
      <section className="rounded-xl border border-slate-800 bg-[#111A2E] p-6 space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-slate-100">
              <GitBranch className="h-5 w-5 text-blue-400 shrink-0" aria-hidden="true" />
              <h1 className="font-display text-xl font-bold">
                What-If Scenario Simulation
              </h1>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              Explore how submitting, refusing, or later revoking consent changes exposure,
              consequences, and reversibility under transparent decision rules.
            </p>
          </div>

          {privacyResult && (
            <button
              type="button"
              onClick={onSyncFromPrivacy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sync from Privacy Assessment</span>
            </button>
          )}
        </div>

        {/* Rule-Based Scope Disclaimer */}
        <div className="rounded-lg border border-blue-500/25 bg-blue-500/5 px-4 py-3 text-xs leading-relaxed text-slate-300 flex items-start gap-2.5">
          <Info className="h-4 w-4 text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong className="text-blue-200">Transparent Rule-Based Simulation:</strong> This engine
            models privacy lifecycle mechanics from the active data categories and visible policy
            disclosures. It does not predict actual company behavior or guarantee future outcomes.
          </span>
        </div>

        {/* Interactive Parameter Toggles */}
        <div className="space-y-3 border-t border-slate-800/80 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <p className="text-xs font-medium text-slate-300">
                Active Data Categories in Simulation ({selectedCategories.length} of 7 selected):
              </p>
              {privacyResult && (
                <span className="font-mono text-[11px] text-slate-400">
                  {isSyncedWithPrivacy
                    ? '· Synced with Privacy Assessment'
                    : '· Custom toggle override'}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
              <SensitivityIndicator level={activeSensitivity} />
              <span>
                Claim:{' '}
                <span className="font-mono text-slate-200">
                  {claimResult ? claimResult.verdict : 'None'}
                </span>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {ALL_CATEGORIES.map((cat) => {
              const active = selectedCategories.includes(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => onToggleCategory(cat.id)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'border-violet-500/60 bg-violet-500/20 text-violet-100'
                      : 'border-slate-700/80 bg-[#0B1120] text-slate-400 hover:border-slate-600 hover:text-slate-200'
                  }`}
                >
                  <span>{cat.label}</span>
                  <span className="font-mono text-[10px] opacity-75">{cat.weightLabel}</span>
                </button>
              );
            })}
          </div>

           <div className="pt-2 flex flex-wrap items-center justify-between gap-4">
             <label className="inline-flex items-center gap-2.5 cursor-pointer select-none text-xs text-slate-300">
               <input
                 type="checkbox"
                 checked={hasDeletionDisclosed}
                 onChange={(e) => onToggleDeletionDisclosed(e.target.checked)}
                 className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-blue-600 focus:ring-blue-500"
               />
               <span>
                 Assume a deletion / consent-withdrawal process is disclosed in the privacy notice
               </span>
             </label>
           </div>
         </div>

         {/* Counterfactual Simulation Engine */}
         <div className="pt-4 border-t border-slate-800/80">
           <button
             type="button"
             onClick={() => setShowCounterfactual(!showCounterfactual)}
             className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap"
           >
             <Zap className="h-3.5 w-3.5" />
             <span>{showCounterfactual ? 'Hide' : 'Show'} Counterfactual Simulation Engine</span>
             <Eye className={`h-3.5 w-3.5 ${showCounterfactual ? 'rotate-180' : ''}`} />
           </button>

           {showCounterfactual && (
             <div className="mt-4 space-y-4">
               <div className="rounded-lg border border-blue-500/25 bg-blue-500/5 px-4 py-3 text-xs leading-relaxed text-slate-300 flex items-start gap-2.5">
                 <Info className="h-4 w-4 text-blue-400 shrink-0 mt-0.5" />
                 <span>
                   <strong className="text-blue-200">Interactive What-If Engine:</strong> Toggle mitigations below to instantly
                   recalculate your Privacy Exposure Score. Each mitigation reduces specific risk vectors
                   (e.g., using a masked ID reduces biometric correlation and identity theft risk).
                   No additional API calls — all calculations run client-side.
                 </span>
               </div>

               <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                 <div className="md:col-span-2 space-y-3">
                   <h4 className="font-semibold text-slate-100">Available Mitigations</h4>
                   <div className="flex flex-wrap gap-2">
                     {availableMitigations.map(mitigation => (
                       <button
                         key={mitigation.id}
                         type="button"
                         onClick={() => toggleMitigation(mitigation.id)}
                         className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap"
                         style={{
                           borderColor: appliedMitigations.includes(mitigation.id) ? '#8b5cf6' : '#334155',
                           backgroundColor: appliedMitigations.includes(mitigation.id) ? 'rgba(139, 92, 246, 0.2)' : '#0b1120',
                           color: appliedMitigations.includes(mitigation.id) ? '#f3f4f6' : '#94a3b8',
                         }}
                       >
                         {appliedMitigations.includes(mitigation.id) ? (
                           <MinusCircle className="h-3 w-3" />
                         ) : (
                           <PlusCircle className="h-3 w-3" />
                         )}
                         <span>{mitigation.label}</span>
                         <span className="font-mono text-[10px] opacity-75">-{Math.round(mitigation.reductionFactor * 100)}%</span>
                       </button>
                     ))}
                   </div>
                 </div>

                 <div className="space-y-3">
                   <h4 className="font-semibold text-slate-100">Exposure Score</h4>
                   <div className="rounded-lg border border-slate-700/50 bg-slate-900/50 p-4 space-y-3">
                     <div className="text-center">
                       <p className="text-xs font-medium text-slate-400">Overall Score</p>
                       <p className="mt-1 font-display text-3xl font-bold text-slate-100 tabular-nums">
                         {currentExposureScore.overallScore.toFixed(1)}
                       </p>
                       <p className="text-xs text-slate-400">/ {currentExposureScore.maxPossibleScore}</p>
                     </div>
                     <div className="rounded-lg border border-slate-700/50 p-2">
                       <SensitivityIndicator level={currentExposureScore.riskLevel as SensitivityLevel} />
                     </div>
                     <div className="rounded-lg border border-slate-700/50 p-2">
                       <ReversibilityIndicator level={reversibilityLevel} />
                     </div>
                     <div className="grid grid-cols-2 gap-2 text-xs">
                       <div className="text-center p-2 bg-slate-800/50 rounded">
                         <p className="text-slate-400">Risk Vectors</p>
                         <p className="font-mono text-slate-200">{Object.keys(currentExposureScore.vectorScores).filter(v => currentExposureScore.vectorScores[v as keyof typeof currentExposureScore.vectorScores] > 0).length}</p>
                       </div>
                       <div className="text-center p-2 bg-slate-800/50 rounded">
                         <p className="text-slate-400">Applied</p>
                         <p className="font-mono text-slate-200">{appliedMitigations.length}</p>
                       </div>
                     </div>
                   </div>
                 </div>
               </div>

               <div className="border-t border-slate-800/50 pt-4">
                 <h4 className="font-semibold text-slate-100 mb-3">Risk Vector Breakdown</h4>
                 <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                   {getRiskVectorDefinitions().map(vector => {
                     const score = currentExposureScore.vectorScores[vector.id];
                     if (score === 0) return null;
                     const mitigated = appliedMitigations.some(m =>
                       getAvailableMitigations().find(def => def.id === m)?.reducesVectors.includes(vector.id)
                     );
                     return (
                       <div
                         key={vector.id}
                         className={`p-3 rounded-lg border text-center ${
                           mitigated ? 'border-green-500/30 bg-green-500/10' : 'border-slate-700/50 bg-slate-800/50'
                         }`}
                       >
                         <p className="text-xs text-slate-400 truncate">{vector.label}</p>
                         <p className="mt-1 font-display text-xl font-bold text-slate-100 tabular-nums">
                           {score.toFixed(1)}
                         </p>
                         <p className="text-[10px] text-slate-500">/ {vector.baseSeverity}</p>
                         {mitigated && <span className="inline-block mt-1 text-[10px] text-green-400">Mitigated</span>}
                       </div>
                     );
                   })}
                 </div>
               </div>

               <div className="border-t border-slate-800/50 pt-4">
                 <h4 className="font-semibold text-slate-100 mb-3">Applied Mitigations</h4>
                 {appliedMitigations.length === 0 ? (
                   <p className="text-slate-500 text-sm">No mitigations applied yet. Click a mitigation above to apply it.</p>
                 ) : (
                   <div className="flex flex-wrap gap-2">
                     {appliedMitigations.map(id => {
                       const mitigation = getAvailableMitigations().find(m => m.id === id);
                       return mitigation ? (
                         <button
                           key={id}
                           type="button"
                           onClick={() => toggleMitigation(id)}
                           className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/60 bg-violet-500/20 px-3 py-1.5 text-xs font-medium text-violet-100 hover:bg-violet-500/30 transition-colors"
                         >
                           <Shield className="h-3 w-3" />
                           <span>{mitigation.label}</span>
                           <MinusCircle className="h-3 w-3" onClick={e => { e.stopPropagation(); toggleMitigation(id); }} />
                         </button>
                       ) : null;
                     })}
                   </div>
                 )}
               </div>
             </div>
           )}
         </div>
       </section>

       {/* Scenario Selector Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="What-If Scenario Options"
          className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-800 bg-[#111A2E] p-1"
        >
          {[
            { id: 'submit' as const, label: 'A. Submit Data' },
            { id: 'refuse' as const, label: 'B. Refuse Data' },
            { id: 'revoke' as const, label: 'C. Revoke Consent Later' },
            { id: 'all' as const, label: 'Compare All 3' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeOption === tab.id}
              onClick={() => setActiveOption(tab.id)}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeOption === tab.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onGoToReport}
          className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500 transition-colors whitespace-nowrap shrink-0"
        >
          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
          <span>View Unified Report</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Scenario Outcome Cards */}
      <div
        className={`grid grid-cols-1 gap-5 ${
          activeOption === 'all' ? 'xl:grid-cols-3' : 'grid-cols-1'
        }`}
      >
        {visibleOutcomes.map((scenario) => (
          <section
            key={scenario.optionId}
            className="rounded-xl border border-slate-800 bg-[#111A2E] p-6 flex flex-col justify-between space-y-5"
          >
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
                <div>
                  <p className="font-mono text-xs text-blue-300">{scenario.title}</p>
                  <h2 className="mt-1 font-display text-lg font-semibold text-slate-100">
                    {scenario.promptQuestion}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <ReversibilityIndicator level={scenario.reversibility} />
                  <UncertaintyTag label={scenario.uncertainty} />
                </div>
              </div>

              {/* Possible Benefits */}
              <div className="space-y-1.5">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Possible Benefits</span>
                </h3>
                <ul className="space-y-1.5 text-xs leading-relaxed text-slate-300 list-disc pl-5">
                  {scenario.possibleBenefits.map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
              </div>

              {/* Possible Risks */}
              <div className="space-y-1.5">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold text-rose-300">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Possible Risks</span>
                </h3>
                <ul className="space-y-1.5 text-xs leading-relaxed text-slate-300 list-disc pl-5">
                  {scenario.possibleRisks.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>

              {/* Potential Consequences */}
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold text-slate-200">Potential Consequences</h3>
                <ul className="space-y-1.5 text-xs leading-relaxed text-slate-300 list-disc pl-5">
                  {scenario.potentialConsequences.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </div>

              {/* Reversibility Rationale */}
              <div className="rounded-lg border border-slate-800/90 bg-[#0B1120] p-3.5 space-y-1">
                <p className="text-xs font-semibold text-slate-200">
                  Reversibility Assessment ({scenario.reversibility})
                </p>
                <p className="text-xs leading-relaxed text-slate-400">
                  {scenario.reversibilityRationale}
                </p>
              </div>
            </div>

            <div className="border-t border-slate-800/80 pt-3 text-[11px] font-mono text-slate-400">
              Rule Basis: {scenario.ruleBasis}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
