import { useEffect, useMemo, useState } from 'react';
import { Menu, RotateCcw, Sun, Moon } from 'lucide-react';
import { ClaimVerificationView } from './components/ClaimVerificationView';
import { DashboardView } from './components/DashboardView';
import { MethodologyView } from './components/MethodologyView';
import { PrivacyAssessmentView } from './components/PrivacyAssessmentView';
import { NavSection, Sidebar } from './components/Sidebar';
import { UnifiedReportView } from './components/UnifiedReportView';
import { WhatIfView } from './components/WhatIfView';
import { CLAIM_PRESETS, PRIVACY_FORM_PRESETS } from './data/sampleDataset';
import { analyzeClaimWithLiveFallback } from './engine/claimVerifier';
import { analyzePrivacyText } from './engine/privacyAnalyzer';
import { buildUnifiedReport } from './engine/reportBuilder';
import { runWhatIfScenarios } from './engine/whatIfEngine';
import { isDemoContentText } from './workspace/store';
import {
  REAL_WORKSPACE_KEY,
  WorkspaceState,
  hasStoredWorkspace,
  loadWorkspace,
  metricRecords,
  migrateLegacyWorkspace,
  saveWorkspace,
} from './workspace/store';
import {
  AnalysisHistoryRecord,
  ClaimAnalysisResult,
  DataProvenance,
  ClaimVerificationMode,
  DataCategoryId,
  PrivacyAnalysisResult,
  SensitivityLevel,
  UnifiedTrustLensReport,
} from './types/trustlens';
import { useTheme } from './context/ThemeContext';

const SECTION_TITLES: Record<NavSection, string> = {
  dashboard: 'Dashboard Overview',
  claim: 'Claim Verification',
  privacy: 'Privacy Risk Assessment',
  whatif: 'What-If Analysis',
  report: 'Unified TrustLens Report',
  methodology: 'Methodology',
};
    isDemoScenario: true,
    claimAnalysis: scholarshipClaim,
    privacyAnalysis: scholarshipPrivacy,
    whatIfOutcomes: scholarshipWhatIf,
  });

  // 2. Supported Community Grant Demo
  const grantClaim = analyzeClaimAgainstDemoDataset(CLAIM_PRESETS[1].input);
  const grantPrivacy = analyzePrivacyText(PRIVACY_FORM_PRESETS[2].text, 'demo');
  const grantWhatIf = runWhatIfScenarios({
    detectedCategoryIds: grantPrivacy.detectedCategories.map((c) => c.categoryId),
    overallSensitivity: grantPrivacy.overallSensitivity,
    hasDeletionPolicyDisclosed: true,
    claimAnalysis: grantClaim,
  });
  const grantReport = buildUnifiedReport({
    title: 'BrightFuture Community Grant Check (DEMO DATA)',
    isDemoScenario: true,
    claimAnalysis: grantClaim,
    privacyAnalysis: grantPrivacy,
    whatIfOutcomes: grantWhatIf,
  });

  // 3. Inconclusive Fellowship Demo
  const fellowshipClaim = analyzeClaimAgainstDemoDataset(CLAIM_PRESETS[2].input);
  const fellowshipPrivacy = analyzePrivacyText(PRIVACY_FORM_PRESETS[1].text, 'demo');
  const fellowshipWhatIf = runWhatIfScenarios({
    detectedCategoryIds: fellowshipPrivacy.detectedCategories.map((c) => c.categoryId),
    overallSensitivity: fellowshipPrivacy.overallSensitivity,
    hasDeletionPolicyDisclosed: false,
    claimAnalysis: fellowshipClaim,
  });
  const fellowshipReport = buildUnifiedReport({
    title: 'NovaTech Fellowship & Wallet Check (DEMO DATA)',
    isDemoScenario: true,
    claimAnalysis: fellowshipClaim,
    privacyAnalysis: fellowshipPrivacy,
    whatIfOutcomes: fellowshipWhatIf,
  });

  const initialHistory: AnalysisHistoryRecord[] = [
    {
      id: scholarshipReport.id,
      title: scholarshipReport.title,
      createdAt: scholarshipReport.generatedAt,
      claimVerdict: scholarshipClaim.verdict,
      privacyLevel: scholarshipPrivacy.overallSensitivity,
      detectedCategoryCount: scholarshipPrivacy.detectedCategories.length,
      provenance: 'demo',
      isDemo: true,
      report: scholarshipReport,
    },
    {
      id: grantReport.id,
      title: grantReport.title,
      createdAt: grantReport.generatedAt,
      claimVerdict: grantClaim.verdict,
      privacyLevel: grantPrivacy.overallSensitivity,
      detectedCategoryCount: grantPrivacy.detectedCategories.length,
      provenance: 'demo',
      isDemo: true,
      report: grantReport,
    },
    {
      id: fellowshipReport.id,
      title: fellowshipReport.title,
      createdAt: fellowshipReport.generatedAt,
      claimVerdict: fellowshipClaim.verdict,
      privacyLevel: grantPrivacy.overallSensitivity,
      detectedCategoryCount: fellowshipPrivacy.detectedCategories.length,
      provenance: 'demo',
      isDemo: true,
      report: fellowshipReport,
    },
  ];

  return {
    claimInput: SCHOLARSHIP_DEMO_SCENARIO.claimText,
    privacyInput: SCHOLARSHIP_DEMO_SCENARIO.formAndNoticeText,
    claimResult: scholarshipClaim,
    privacyResult: scholarshipPrivacy,
    selectedCategories: scholarshipPrivacy.detectedCategories.map((c) => c.categoryId),
    hasDeletionDisclosed: false,
    history: initialHistory,
  };
}

function computeSensitivityForCategories(ids: DataCategoryId[]): SensitivityLevel {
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
  const hasCritical = ids.includes('government_id') || ids.includes('financial');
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
  // Load workspace from localStorage
  const [workspace, setWorkspace] = useState<WorkspaceState>(() => {
    migrateLegacyWorkspace();
    return loadWorkspace(REAL_WORKSPACE_KEY);
  });

  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [archivedReport, setArchivedReport] = useState<UnifiedTrustLensReport | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const { theme, toggleTheme } = useTheme();

  const updateWorkspace = (patch: Partial<WorkspaceState>) => {
    setWorkspace((prev) => ({ ...prev, ...patch }));
  };

  // Persist workspace to localStorage
  useEffect(() => {
    saveWorkspace(REAL_WORKSPACE_KEY, workspace);
  }, [workspace]);

  useEffect(() => {
    if (!statusNotice) return;
    const timer = setTimeout(() => setStatusNotice(null), 3200);
    return () => clearTimeout(timer);
  }, [statusNotice]);

  const {
    claimInput,
    privacyInput,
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

  const whatIfOutcomes = useMemo(() => {
    return runWhatIfScenarios({
      detectedCategoryIds: selectedCategories,
      overallSensitivity: activeWhatIfSensitivity,
      hasDeletionPolicyDisclosed: hasDeletionDisclosed,
      claimAnalysis: claimResult,
    });
  }, [selectedCategories, activeWhatIfSensitivity, hasDeletionDisclosed, claimResult]);

  const liveReport = useMemo(() => {
    const customTitle = claimResult
      ? `TrustLens Analysis — ${claimResult.input.slice(0, 48)}${
          claimResult.input.length > 48 ? '...' : ''
        }`
      : privacyResult
        ? 'TrustLens Privacy Risk Assessment Report'
        : 'TrustLens Workspace Report';

    const isDemo = claimResult?.provenance === 'demo' || privacyResult?.provenance === 'demo' || isDemoContentText(claimResult?.input) || isDemoContentText(privacyInput);

    return buildUnifiedReport({
      provenance: isDemo ? 'demo' : 'real_user',
      title: customTitle,
      isDemoScenario: isDemo,
      claimAnalysis: claimResult,
      privacyAnalysis: privacyResult,
      whatIfOutcomes,
    });
  }, [claimResult, privacyResult, whatIfOutcomes, claimInput, privacyInput]);

  const appendReportToHistory = (
    nextClaim: ClaimAnalysisResult | null,
    nextPrivacy: PrivacyAnalysisResult | null,
    nextCats: DataCategoryId[],
    deletionDisclosed: boolean,
    customTitle?: string,
    isDemoFlag = false
  ) => {
    const outcomes = runWhatIfScenarios({
      detectedCategoryIds: nextCats,
      overallSensitivity: nextPrivacy?.overallSensitivity ?? computeSensitivityForCategories(nextCats),
      hasDeletionPolicyDisclosed: deletionDisclosed,
      claimAnalysis: nextClaim,
    });

    const title =
      customTitle ??
      (nextClaim
        ? `Analysis: ${nextClaim.input.slice(0, 46)}${nextClaim.input.length > 46 ? '...' : ''}`
        : 'Privacy Notice Assessment');

    const provenance: DataProvenance = isDemoFlag || nextClaim?.provenance === 'demo' || nextPrivacy?.provenance === 'demo'
      ? 'demo'
      : 'real_user';
    const report = buildUnifiedReport({
      title,
      provenance,
      isDemoScenario: provenance === 'demo',
      claimAnalysis: nextClaim,
      privacyAnalysis: nextPrivacy,
      whatIfOutcomes: outcomes,
    });

    const record: AnalysisHistoryRecord = {
      id: report.id,
      title: report.title,
      createdAt: report.generatedAt,
      claimVerdict: nextClaim ? nextClaim.verdict : 'Not Run',
      privacyLevel: nextPrivacy ? nextPrivacy.overallSensitivity : 'Not Run',
      detectedCategoryCount: nextPrivacy ? nextPrivacy.detectedCategories.length : nextCats.length,
      provenance,
      isDemo: provenance === 'demo',
      report,
    };

    updateWorkspace({
      history: [record, ...workspace.history].slice(0, 12),
    });
  };

  const handleAnalyzeClaim = async (input: string, analysisMode: ClaimVerificationMode = 'auto') => {
    const analyzed = await analyzeClaimWithLiveFallback(input, analysisMode);
    const res = analyzed;
    updateWorkspace({ claimResult: res });
    setArchivedReport(null);
    appendReportToHistory(
      res,
      privacyResult,
      selectedCategories,
      hasDeletionDisclosed,
      undefined,
      res.provenance === 'demo'
    );
    setStatusNotice(
      `Claim evaluated (${res.sourceMode}): ${res.verdict} · Evidence Match: ${res.evidenceMatchStatus}`
    );
  };

  const handleClearClaim = () => {
    updateWorkspace({ claimInput: '', claimResult: null });
    setArchivedReport(null);
  };

  const handleAnalyzePrivacy = (text: string) => {
    const provenance: DataProvenance = isDemoContentText(text) ? 'demo' : 'real_user';
    const res = analyzePrivacyText(text, provenance);
    const detectedIds = res.detectedCategories.map((c) => c.categoryId);
    const hasDeletion = !res.missingDisclosures.some((d) =>
      d.toLowerCase().includes('consent withdrawal')
    );

    updateWorkspace({
      privacyResult: res,
      selectedCategories: detectedIds,
      hasDeletionDisclosed: hasDeletion,
    });
    setArchivedReport(null);

    appendReportToHistory(
      claimResult,
      res,
      detectedIds,
      hasDeletion,
      undefined,
      isDemoContentText(text)
    );
    setStatusNotice(
      `Privacy assessed: ${res.overallSensitivity} (${res.detectedCategories.length} categories detected)`
    );
  };

  const handleClearPrivacy = () => {
    updateWorkspace({ privacyInput: '', privacyResult: null, selectedCategories: [] });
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
      selectedCategories: privacyResult.detectedCategories.map((c) => c.categoryId),
      hasDeletionDisclosed: !privacyResult.missingDisclosures.some((d) =>
        d.toLowerCase().includes('consent withdrawal')
      ),
    });
    setStatusNotice('What-If simulator synced with active Privacy Assessment.');
  };

  const handleRunScholarshipDemo = () => {
    const claimRes = analyzeClaimAgainstDemoDataset(SCHOLARSHIP_DEMO_SCENARIO.claimText);
    const privacyRes = analyzePrivacyText(SCHOLARSHIP_DEMO_SCENARIO.formAndNoticeText, 'demo');
  const handleSaveCurrentReport = () => {
    appendReportToHistory(
      claimResult,
      privacyResult,
      selectedCategories,
      hasDeletionDisclosed,
      liveReport.title,
      liveReport.isDemoScenario
    );
    setStatusNotice('Unified TrustLens Report saved to Recent Analysis Reports.');
  };

  const handleOpenReportFromHistory = (record: AnalysisHistoryRecord) => {
    setArchivedReport(record.report);
    setActiveSection('report');
  };

  return (
    <div className="min-h-screen flex bg-canvas text-ink">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={(sec) => {
          setActiveSection(sec);
          if (sec !== 'report') setArchivedReport(null);
        }}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        hasClaimResult={claimResult !== null}
        hasPrivacyResult={privacyResult !== null}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Contextual Top Bar (Hidden when printing) */}
        <header className="no-print sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-strong bg-elevated/95 backdrop-blur-xs px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden rounded-lg border border-subtle bg-recessed p-2 text-muted hover:bg-elevated hover:text-ink transition-colors"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
              <span className="font-medium text-muted hidden sm:inline">TrustLens</span>
              <span className="text-dim hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-display font-semibold text-ink truncate">
                {SECTION_TITLES[activeSection]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex items-center justify-center rounded-lg border border-subtle bg-recessed p-2 text-muted hover:bg-elevated hover:text-ink transition-colors"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {/* Subtle Non-blocking Status Notification */}
        {statusNotice && (
          <div className="no-print px-4 pt-4 sm:px-6 lg:px-8">
            <div
              role="status"
              className="mx-auto max-w-6xl rounded-lg border border-cobalt-border bg-accent-tint px-4 py-2.5 text-xs font-medium text-cobalt-text"
            >
              {statusNotice}
            </div>
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-6xl space-y-6">
            {activeSection !== 'dashboard' && activeSection !== 'methodology' && (
              <nav
                aria-label="Connected Analysis Workflow"
                className="no-print grid grid-cols-2 gap-2 sm:grid-cols-4 rounded-xl border border-subtle bg-surface p-2"
              >
                {[
                  {
                    id: 'claim' as const,
                    step: '1. Claim Verification',
                    status: claimResult ? claimResult.verdict : 'Pending',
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
                        if (stage.id !== 'report') setArchivedReport(null);
                      }}
                      className={`rounded-lg px-3 py-2 text-left transition-colors ${
                        isCurrent
                          ? 'bg-blue-500/15 border border-blue-500/40'
                          : 'border border-transparent hover:bg-elevated/60'
                      }`}
                    >
                      <p
                        className={`text-xs font-semibold truncate ${
                          isCurrent ? 'text-blue-200' : 'text-secondary'
                        }`}
                      >
                        {stage.step}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-muted truncate tabular-nums">
                        {stage.status}
                      </p>
                    </button>
                  );
                })}
              </nav>
            )}

            {activeSection === 'dashboard' && (
              <DashboardView
                history={metricRecords(history, 'real')}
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
                onChangeInput={(v) => updateWorkspace({ claimInput: v })}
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
                onChangeInput={(v) => updateWorkspace({ privacyInput: v })}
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
                onToggleDeletionDisclosed={(val) => {
                  updateWorkspace({ hasDeletionDisclosed: val });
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
                onSaveToHistory={handleSaveCurrentReport}
                onReturnToLiveWorkspace={() => setArchivedReport(null)}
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
