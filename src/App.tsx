import { useEffect, useMemo, useState } from 'react';
import { Menu, Moon, Sun } from 'lucide-react';
import { ClaimVerificationView } from './components/ClaimVerificationView';
import { DashboardView } from './components/DashboardView';
import { MethodologyView } from './components/MethodologyView';
import { PrivacyAssessmentView } from './components/PrivacyAssessmentView';
import { NavSection, Sidebar } from './components/Sidebar';
import { UnifiedReportView } from './components/UnifiedReportView';
import { WhatIfView } from './components/WhatIfView';
import { analyzeClaimWithEvidenceRetrieval } from './engine/claimVerifier';
import { analyzePrivacyText } from './engine/privacyAnalyzer';
import { buildUnifiedReport } from './engine/reportBuilder';
import { runWhatIfScenarios } from './engine/whatIfEngine';
import {
  REAL_WORKSPACE_KEY,
  WorkspaceState,
  loadWorkspaceIncludingLegacyHistory,
  metricRecords,
  saveWorkspace,
} from './workspace/store';
import {
  AnalysisHistoryRecord,
  ClaimAnalysisResult,
  DataCategoryId,
  DataProvenance,
  PrivacyAnalysisResult,
  SensitivityLevel,
  UnifiedTrustLensReport,
} from './types/trustlens';

const SECTION_TITLES: Record<NavSection, string> = {
  dashboard: 'Dashboard Overview',
  claim: 'Claim Verification',
  privacy: 'Privacy Risk Assessment',
  whatif: 'What-If Analysis',
  report: 'Unified TrustLens Report',
  methodology: 'Methodology',
};

function getAnalysisProvenance(
  claim: ClaimAnalysisResult | null,
  privacy: PrivacyAnalysisResult | null
): DataProvenance {
  if (claim?.provenance === 'demo' || privacy?.provenance === 'demo') {
    return 'demo';
  }
  if (claim?.provenance === 'benchmark' || privacy?.provenance === 'benchmark') {
    return 'benchmark';
  }
  return 'real_user';
}

function computeSensitivityForCategories(
  ids: DataCategoryId[]
): SensitivityLevel {
  const weights: Record<DataCategoryId, number> = {
    name: 1,
    email: 2,
    phone: 2,
    address: 3,
    location: 3,
    government_id: 5,
    financial: 5,
  };

  const score = ids.reduce((sum, id) => sum + weights[id], 0);
  const hasCritical =
    ids.includes('government_id') || ids.includes('financial');
  const hasHigh = ids.includes('address') || ids.includes('location');
  const hasModerate = ids.includes('email') || ids.includes('phone');

  if (
    (hasCritical && ids.length >= 3) ||
    (ids.includes('government_id') && ids.includes('financial'))
  ) {
    return 'Critical';
  }

  if (hasCritical || hasHigh || score >= 7) return 'High';
  if (hasModerate || score >= 3) return 'Moderate';

  return 'Low';
}

export default function App() {
  const [workspace, setWorkspace] = useState<WorkspaceState>(
    () => loadWorkspaceIncludingLegacyHistory()
  );

  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
  );

  const [claimInput, setClaimInput] = useState(workspace.claimInput);
  const [privacyInput, setPrivacyInput] = useState(workspace.privacyInput);
  const [workspaceChanged, setWorkspaceChanged] = useState(false);

  const [activeSection, setActiveSection] =
    useState<NavSection>('dashboard');

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [archivedReport, setArchivedReport] =
    useState<UnifiedTrustLensReport | null>(null);

  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const updateWorkspace = (patch: Partial<WorkspaceState>) => {
    setWorkspaceChanged(true);
    setWorkspace((previous) => ({
      ...previous,
      ...patch,
    }));
  };

  // Apply and persist the selected theme.
  useEffect(() => {
    document.documentElement.dataset.theme = theme;

    try {
      localStorage.setItem('trustlens_theme', theme);
    } catch {
      // Theme remains active for the current session.
    }
  }, [theme]);

  // Persist the single active workspace; legacy demo storage is read-only.
  useEffect(() => {
    if (!workspaceChanged) return;
    if (!saveWorkspace(REAL_WORKSPACE_KEY, workspace)) {
      setStatusNotice(
        'Workspace changes could not be saved. Existing browser data was left unchanged.'
      );
    }
  }, [workspace, workspaceChanged]);

  useEffect(() => {
    if (!statusNotice) return;

    const timer = setTimeout(() => setStatusNotice(null), 3200);

    return () => clearTimeout(timer);
  }, [statusNotice]);

  const setSessionInput = (field: 'claim' | 'privacy', value: string) => {
    if (field === 'claim') setClaimInput(value);
    else setPrivacyInput(value);
  };

  const {
    claimResult,
    privacyResult,
    selectedCategories,
    hasDeletionDisclosed,
    history,
  } = workspace;

  const activeWhatIfSensitivity = useMemo(
    () => computeSensitivityForCategories(selectedCategories),
    [selectedCategories]
  );

  const whatIfOutcomes = useMemo(
    () =>
      runWhatIfScenarios({
        detectedCategoryIds: selectedCategories,
        overallSensitivity: activeWhatIfSensitivity,
        hasDeletionPolicyDisclosed: hasDeletionDisclosed,
        claimAnalysis: claimResult,
      }),
    [
      selectedCategories,
      activeWhatIfSensitivity,
      hasDeletionDisclosed,
      claimResult,
    ]
  );

  const liveReport = useMemo(() => {
    const customTitle = claimResult
      ? 'TrustLens Claim Assessment Report'
      : privacyResult
        ? 'TrustLens Privacy Risk Assessment Report'
        : 'TrustLens Workspace Report';
    const provenance = getAnalysisProvenance(claimResult, privacyResult);

    return buildUnifiedReport({
      provenance,
      title: customTitle,
      isDemoScenario: provenance === 'demo',
      claimAnalysis: claimResult,
      privacyAnalysis: privacyResult,
      whatIfOutcomes,
    });
  }, [
    claimResult,
    privacyResult,
    whatIfOutcomes,
  ]);

  const appendReportToHistory = (
    nextClaim: ClaimAnalysisResult | null,
    nextPrivacy: PrivacyAnalysisResult | null,
    nextCats: DataCategoryId[],
    deletionDisclosed: boolean,
    customTitle?: string,
    includeOriginalClaimText = false
  ) => {
    const outcomes = runWhatIfScenarios({
      detectedCategoryIds: nextCats,
      overallSensitivity:
        nextPrivacy?.overallSensitivity ??
        computeSensitivityForCategories(nextCats),
      hasDeletionPolicyDisclosed: deletionDisclosed,
      claimAnalysis: nextClaim,
    });

    const title =
      customTitle ??
      (nextClaim ? 'Claim Assessment Report' : 'Privacy Notice Assessment');
    const provenance = getAnalysisProvenance(nextClaim, nextPrivacy);

    const report = buildUnifiedReport({
      title,
      provenance,
      isDemoScenario: provenance === 'demo',
      claimAnalysis: nextClaim,
      privacyAnalysis: nextPrivacy,
      whatIfOutcomes: outcomes,
      includeOriginalClaimText,
    });

    const record: AnalysisHistoryRecord = {
      id: report.id,
      title: report.title,
      createdAt: report.generatedAt,
      claimVerdict: nextClaim ? nextClaim.verdict : 'Not Run',
      privacyLevel: nextPrivacy
        ? nextPrivacy.overallSensitivity
        : 'Not Run',
      detectedCategoryCount: nextPrivacy
        ? nextPrivacy.detectedCategories.length
        : nextCats.length,
      provenance,
      isDemo: provenance === 'demo',
      report,
    };

    setWorkspaceChanged(true);
    setWorkspace((previous) => ({
      ...previous,
      history: [record, ...previous.history],
    }));
  };

  const handleAnalyzeClaim = async (input: string) => {
    const result = await analyzeClaimWithEvidenceRetrieval(input);
    updateWorkspace({ claimResult: result });
    setArchivedReport(null);

    appendReportToHistory(
      result,
      workspace.privacyResult,
      workspace.selectedCategories,
      workspace.hasDeletionDisclosed
    );

    setStatusNotice(
      result.sourceMode === 'Live Evidence Retrieval Unavailable'
        ? `Claim analysis unavailable: ${result.retrievalStatus}`
        : `Claim evaluated (${result.sourceMode}): ${result.verdict} · Evidence Match: ${result.evidenceMatchStatus}`
    );
  };

  const handleClearClaim = () => {
    setClaimInput('');
    updateWorkspace({ claimResult: null });
    setArchivedReport(null);
  };

  const handleAnalyzePrivacy = (text: string) => {
    const result = analyzePrivacyText(text);

    const detectedIds = result.detectedCategories.map(
      (category) => category.categoryId
    );

    const hasDeletion = !result.missingDisclosures.some((disclosure) =>
      disclosure.toLowerCase().includes('consent withdrawal')
    );

    updateWorkspace({
      privacyResult: result,
      selectedCategories: detectedIds,
      hasDeletionDisclosed: hasDeletion,
    });

    setArchivedReport(null);

    appendReportToHistory(
      claimResult,
      result,
      detectedIds,
      hasDeletion
    );

    setStatusNotice(
      `Privacy assessed: ${result.overallSensitivity} (${result.detectedCategories.length} categories detected)`
    );
  };

  const handleClearPrivacy = () => {
    setPrivacyInput('');
    updateWorkspace({
      privacyResult: null,
      selectedCategories: [],
    });
    setArchivedReport(null);
  };

  const handleToggleCategory = (categoryId: DataCategoryId) => {
    const next = selectedCategories.includes(categoryId)
      ? selectedCategories.filter((id) => id !== categoryId)
      : [...selectedCategories, categoryId];

    updateWorkspace({ selectedCategories: next });
    setArchivedReport(null);
  };

  const handleSyncFromPrivacy = () => {
    if (!privacyResult) return;

    updateWorkspace({
      selectedCategories: privacyResult.detectedCategories.map(
        (category) => category.categoryId
      ),
      hasDeletionDisclosed: !privacyResult.missingDisclosures.some(
        (disclosure) =>
          disclosure.toLowerCase().includes('consent withdrawal')
      ),
    });

    setStatusNotice(
      'What-If simulator synced with active Privacy Assessment.'
    );
  };

  const handleSaveCurrentReport = (
    includeOriginalClaimText: boolean
  ) => {
    const provenance = getAnalysisProvenance(claimResult, privacyResult);
    const report = buildUnifiedReport({
      title: liveReport.title,
      provenance,
      isDemoScenario: provenance === 'demo',
      claimAnalysis: claimResult,
      privacyAnalysis: privacyResult,
      whatIfOutcomes,
      includeOriginalClaimText,
    });

    const record: AnalysisHistoryRecord = {
      id: report.id,
      title: report.title,
      createdAt: report.generatedAt,
      provenance,
      claimVerdict: claimResult?.verdict ?? 'Not Run',
      privacyLevel: privacyResult?.overallSensitivity ?? 'Not Run',
      detectedCategoryCount:
        privacyResult?.detectedCategories.length ??
        selectedCategories.length,
      isDemo: provenance === 'demo',
      report,
    };

    updateWorkspace({
      history: [record, ...workspace.history],
    });

    setStatusNotice(
      'Unified TrustLens Report saved to Recent Analysis Reports.'
    );
  };

  const handleOpenReportFromHistory = (
    record: AnalysisHistoryRecord
  ) => {
    setArchivedReport(record.report);
    setActiveSection('report');
  };

  return (
    <div className="min-h-screen flex bg-[#0B1120] text-slate-100">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={(section) => {
          setActiveSection(section);

          if (section !== 'report') {
            setArchivedReport(null);
          }
        }}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        hasClaimResult={claimResult !== null}
        hasPrivacyResult={privacyResult !== null}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <header className="no-print sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-800/90 bg-[#0B1120]/95 backdrop-blur-xs px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden rounded-lg border border-slate-800 bg-slate-900 p-2 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
              <span className="font-medium text-slate-400 hidden sm:inline">
                TrustLens
              </span>

              <span
                className="text-slate-600 hidden sm:inline"
                aria-hidden="true"
              >
                /
              </span>

              <span className="font-display font-semibold text-slate-100 truncate">
                {SECTION_TITLES[activeSection]}
              </span>
            </div>

          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                setTheme((current) =>
                  current === 'light' ? 'dark' : 'light'
                )
              }
              aria-label={`Switch to ${
                theme === 'light' ? 'dark' : 'light'
              } mode`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              {theme === 'light' ? (
                <Moon
                  className="h-3.5 w-3.5"
                  aria-hidden="true"
                />
              ) : (
                <Sun
                  className="h-3.5 w-3.5"
                  aria-hidden="true"
                />
              )}

              <span className="hidden sm:inline">
                {theme === 'light' ? 'Dark mode' : 'Light mode'}
              </span>
            </button>

          </div>
        </header>

        {statusNotice && (
          <div className="no-print px-4 pt-4 sm:px-6 lg:px-8">
            <div
              role="status"
              className="mx-auto max-w-6xl rounded-lg border border-blue-500/30 bg-blue-500/10 px-4 py-2.5 text-xs font-medium text-blue-200"
            >
              {statusNotice}
            </div>
          </div>
        )}

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-6xl space-y-6">
            {activeSection !== 'dashboard' &&
              activeSection !== 'methodology' && (
                <nav
                  aria-label="Connected Analysis Workflow"
                  className="no-print grid grid-cols-2 gap-2 sm:grid-cols-4 rounded-xl border border-slate-800 bg-[#111A2E] p-2"
                >
                  {[
                    {
                      id: 'claim' as const,
                      step: '1. Claim Verification',
                      status: claimResult
                        ? claimResult.verdict
                        : 'Pending',
                    },
                    {
                      id: 'privacy' as const,
                      step: '2. Privacy Assessment',
                      status: privacyResult
                        ? `${privacyResult.detectedCategories.length} fields · ${privacyResult.overallSensitivity}`
                        : 'Pending',
                    },
                    {
                      id: 'whatif' as const,
                      step: '3. What-If Analysis',
                      status: `${selectedCategories.length} active · ${activeWhatIfSensitivity}`,
                    },
                    {
                      id: 'report' as const,
                      step: '4. Unified Report',
                      status: archivedReport
                        ? 'Archived View'
                        : claimResult || privacyResult
                          ? 'Live Synced'
                          : 'Waiting',
                    },
                  ].map((stage) => {
                    const isCurrent = activeSection === stage.id;

                    return (
                      <button
                        key={stage.id}
                        type="button"
                        onClick={() => {
                          setActiveSection(stage.id);

                          if (stage.id !== 'report') {
                            setArchivedReport(null);
                          }
                        }}
                        className={`rounded-lg px-3 py-2 text-left transition-colors ${
                          isCurrent
                            ? 'bg-blue-600/20 border border-blue-500/40'
                            : 'border border-transparent hover:bg-slate-800/60'
                        }`}
                      >
                        <p
                          className={`text-xs font-semibold truncate ${
                            isCurrent
                              ? 'text-blue-200'
                              : 'text-slate-200'
                          }`}
                        >
                          {stage.step}
                        </p>

                        <p className="mt-0.5 font-mono text-[11px] text-slate-400 truncate tabular-nums">
                          {stage.status}
                        </p>
                      </button>
                    );
                  })}
                </nav>
              )}

            {activeSection === 'dashboard' && (
              <DashboardView
                history={history}
                metricHistory={metricRecords(history)}
                activeClaim={claimResult}
                activePrivacy={privacyResult}
                activeWhatIf={whatIfOutcomes}
                onNavigate={setActiveSection}
                onOpenReportFromHistory={handleOpenReportFromHistory}
              />
            )}

            {activeSection === 'claim' && (
              <ClaimVerificationView
                inputValue={claimInput}
                onChangeInput={(value) =>
                  setSessionInput('claim', value)
                }
                result={claimResult}
                onAnalyzeClaim={handleAnalyzeClaim}
                onClearClaim={handleClearClaim}
                onGoToPrivacy={() => setActiveSection('privacy')}
                onGoToReport={() => {
                  setArchivedReport(null);
                  setActiveSection('report');
                }}
              />
            )}

            {activeSection === 'privacy' && (
              <PrivacyAssessmentView
                inputValue={privacyInput}
                onChangeInput={(value) =>
                  setSessionInput('privacy', value)
                }
                result={privacyResult}
                onAnalyzePrivacy={handleAnalyzePrivacy}
                onClearPrivacy={handleClearPrivacy}
                onGoToWhatIf={() => setActiveSection('whatif')}
              />
            )}

            {activeSection === 'whatif' && (
              <WhatIfView
                selectedCategories={selectedCategories}
                activeSensitivity={activeWhatIfSensitivity}
                onToggleCategory={handleToggleCategory}
                hasDeletionDisclosed={hasDeletionDisclosed}
                onToggleDeletionDisclosed={(value) => {
                  updateWorkspace({
                    hasDeletionDisclosed: value,
                  });
                  setArchivedReport(null);
                }}
                onSyncFromPrivacy={handleSyncFromPrivacy}
                privacyResult={privacyResult}
                claimResult={claimResult}
                outcomes={whatIfOutcomes}
                onGoToReport={() => {
                  setArchivedReport(null);
                  setActiveSection('report');
                }}
              />
            )}

            {activeSection === 'report' && (
              <UnifiedReportView
                report={archivedReport ?? liveReport}
                isViewingArchived={archivedReport !== null}
                hasOriginalClaimText={Boolean(claimResult?.input)}
                onSaveToHistory={handleSaveCurrentReport}
                onReturnToLiveWorkspace={() =>
                  setArchivedReport(null)
                }
              />
            )}

            {activeSection === 'methodology' && (
              <MethodologyView />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}