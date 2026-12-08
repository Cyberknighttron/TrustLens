import { useEffect, useMemo, useState } from 'react';
import { FlaskConical, Menu, Moon, RotateCcw, Sun } from 'lucide-react';
import { ClaimVerificationView } from './components/ClaimVerificationView';
import { DashboardView } from './components/DashboardView';
import { MethodologyView } from './components/MethodologyView';
import { PrivacyAssessmentView } from './components/PrivacyAssessmentView';
import { NavSection, Sidebar } from './components/Sidebar';
import { UnifiedReportView } from './components/UnifiedReportView';
import { WhatIfView } from './components/WhatIfView';
import { CLAIM_PRESETS, PRIVACY_FORM_PRESETS, SCHOLARSHIP_DEMO_SCENARIO } from './data/sampleDataset';
import { analyzeClaimAgainstDemoDataset, analyzeClaimWithLiveFallback } from './engine/claimVerifier';
import { analyzePrivacyText } from './engine/privacyAnalyzer';
import { buildUnifiedReport } from './engine/reportBuilder';
import { runWhatIfScenarios } from './engine/whatIfEngine';
import { isDemoContentText } from './workspace/store';
import { updateSessionInput } from './workspace/sessionInputs';
import type { SessionInputField } from './workspace/sessionInputs';
import {
  AppMode,
  DEMO_WORKSPACE_KEY,
  REAL_WORKSPACE_KEY,
  WorkspaceState,
  emptyWorkspace,
  hasStoredWorkspace,
  loadWorkspace,
  metricRecords,
  migrateLegacyInputs,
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

const SECTION_TITLES: Record<NavSection, string> = {
  dashboard: 'Dashboard Overview',
  claim: 'Claim Verification',
  privacy: 'Privacy Risk Assessment',
  whatif: 'What-If Analysis',
  report: 'Unified TrustLens Report',
  methodology: 'Methodology & Sample Dataset',
};

function createInitialDemoBundle(): WorkspaceState {
  // 1. Primary Fictional Scholarship Demo (Disputed + 5 PII categories)
  const scholarshipClaim = analyzeClaimAgainstDemoDataset(SCHOLARSHIP_DEMO_SCENARIO.claimText);
  const scholarshipPrivacy = analyzePrivacyText(SCHOLARSHIP_DEMO_SCENARIO.formAndNoticeText, 'demo');
  const scholarshipWhatIf = runWhatIfScenarios({
    detectedCategoryIds: scholarshipPrivacy.detectedCategories.map((c) => c.categoryId),
    overallSensitivity: scholarshipPrivacy.overallSensitivity,
    hasDeletionPolicyDisclosed: false,
    claimAnalysis: scholarshipClaim,
  });
  const scholarshipReport = buildUnifiedReport({
    title: SCHOLARSHIP_DEMO_SCENARIO.title,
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
    ...emptyWorkspace(),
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
  const [legacyMigration] = useState(() => migrateLegacyInputs());
  const [realWorkspace, setRealWorkspace] = useState<WorkspaceState>(() => {
    if (!legacyMigration.failed) migrateLegacyWorkspace();
    return loadWorkspace(REAL_WORKSPACE_KEY);
  });

  // Mode always starts in Real Analysis; Demo Mode is explicitly entered.
  // On reload the user returns to the Real workspace, which persists separately.
  const [mode, setMode] = useState<AppMode>('real');
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
  );
  const [demoWorkspace, setDemoWorkspace] = useState<WorkspaceState | null>(() =>
    hasStoredWorkspace(DEMO_WORKSPACE_KEY) ? loadWorkspace(DEMO_WORKSPACE_KEY) : null
  );

  const [sessionInputs, setSessionInputs] = useState(() => legacyMigration.sessionInputs);
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [archivedReport, setArchivedReport] = useState<UnifiedTrustLensReport | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [legacyNotice] = useState<string | null>(() =>
    legacyMigration.failed
      ? 'Workspace migration could not be completed safely. Stored data was retained and workspace autosave is paused.'
      : legacyMigration.recovered
        ? 'Legacy inputs were recovered into this session. They will disappear after a refresh unless saved elsewhere.'
        : null
  );
  const [confirmingReset, setConfirmingReset] = useState(false);

  const isDemoMode = mode === 'demo';

  // Entering demo mode restores the persisted demo workspace, or seeds it once.
  // Leaving demo mode returns to the real workspace exactly as it was left.
  const workspace: WorkspaceState = useMemo(() => {
    if (!isDemoMode) return realWorkspace;
    return demoWorkspace ?? createInitialDemoBundle();
  }, [isDemoMode, realWorkspace, demoWorkspace]);

  const updateWorkspace = (patch: Partial<WorkspaceState>) => {
    if (isDemoMode) {
      setDemoWorkspace((prev) => ({ ...(prev ?? createInitialDemoBundle()), ...patch }));
    } else {
      setRealWorkspace((prev) => ({ ...prev, ...patch }));
    }
  };

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('trustlens_theme', theme);
    } catch {
      // Theme still applies for the current session when storage is unavailable.
    }
  }, [theme]);

  // Persist each workspace under its own key.
  useEffect(() => {
    if (!legacyMigration.failed && !isDemoMode) saveWorkspace(REAL_WORKSPACE_KEY, realWorkspace);
  }, [isDemoMode, realWorkspace, legacyMigration.failed]);

  useEffect(() => {
    if (!legacyMigration.failed && isDemoMode && demoWorkspace) saveWorkspace(DEMO_WORKSPACE_KEY, demoWorkspace);
  }, [isDemoMode, demoWorkspace, legacyMigration.failed]);

  useEffect(() => {
    if (!statusNotice) return;
    const timer = setTimeout(() => setStatusNotice(null), 3200);
    return () => clearTimeout(timer);
  }, [statusNotice]);

  useEffect(() => {
    if (!confirmingReset) return;
    const timer = setTimeout(() => setConfirmingReset(false), 4000);
    return () => clearTimeout(timer);
  }, [confirmingReset]);

  const claimInput = sessionInputs[mode].claim;
  const privacyInput = sessionInputs[mode].privacy;
  const setSessionInput = (field: SessionInputField, value: string) => {
    setSessionInputs((prev) => updateSessionInput(prev, mode, field, value));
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
      ? 'TrustLens Claim Assessment Report'
      : privacyResult
        ? 'TrustLens Privacy Risk Assessment Report'
        : isDemoMode
          ? 'TrustLens Demo Report'
          : 'TrustLens Workspace Report';

    const isDemo = isDemoMode || claimResult?.provenance === 'demo' || privacyResult?.provenance === 'demo' || isDemoContentText(claimResult?.input) || isDemoContentText(privacyInput);

    return buildUnifiedReport({
      provenance: isDemo ? 'demo' : 'real_user',
      title: isDemo && claimInput === SCHOLARSHIP_DEMO_SCENARIO.claimText
        ? SCHOLARSHIP_DEMO_SCENARIO.title
        : customTitle,
      isDemoScenario: isDemo,
      claimAnalysis: claimResult,
      privacyAnalysis: privacyResult,
      whatIfOutcomes,
    });
  }, [claimResult, privacyResult, whatIfOutcomes, claimInput, privacyInput, isDemoMode]);

  const appendReportToHistory = (
    nextClaim: ClaimAnalysisResult | null,
    nextPrivacy: PrivacyAnalysisResult | null,
    nextCats: DataCategoryId[],
    deletionDisclosed: boolean,
    customTitle?: string,
    isDemoFlag = false,
    includeOriginalClaimText = false
  ) => {
    const outcomes = runWhatIfScenarios({
      detectedCategoryIds: nextCats,
      overallSensitivity: nextPrivacy?.overallSensitivity ?? computeSensitivityForCategories(nextCats),
      hasDeletionPolicyDisclosed: deletionDisclosed,
      claimAnalysis: nextClaim,
    });

    const title = customTitle ?? (nextClaim ? 'Claim Assessment Report' : 'Privacy Notice Assessment');

    const provenance: DataProvenance = isDemoFlag || isDemoMode || nextClaim?.provenance === 'demo' || nextPrivacy?.provenance === 'demo'
      ? 'demo'
      : 'real_user';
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
    const res = isDemoMode ? { ...analyzed, provenance: 'demo' as const } : analyzed;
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
    setSessionInput('claim', '');
    updateWorkspace({ claimResult: null });
    setArchivedReport(null);
  };

  const handleAnalyzePrivacy = (text: string) => {
    const provenance: DataProvenance = isDemoMode || isDemoContentText(text) ? 'demo' : 'real_user';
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
    setSessionInput('privacy', '');
    updateWorkspace({ privacyResult: null, selectedCategories: [] });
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
    const detectedIds = privacyRes.detectedCategories.map((c) => c.categoryId);
    const outcomes = runWhatIfScenarios({
      detectedCategoryIds: detectedIds,
      overallSensitivity: privacyRes.overallSensitivity,
      hasDeletionPolicyDisclosed: false,
      claimAnalysis: claimRes,
    });
    const report = buildUnifiedReport({
      title: SCHOLARSHIP_DEMO_SCENARIO.title,
      provenance: 'demo',
      isDemoScenario: true,
      claimAnalysis: claimRes,
      privacyAnalysis: privacyRes,
      whatIfOutcomes: outcomes,
    });
    const record: AnalysisHistoryRecord = {
      id: report.id,
      title: report.title,
      createdAt: report.generatedAt,
      provenance: 'demo',
      claimVerdict: claimRes.verdict,
      privacyLevel: privacyRes.overallSensitivity,
      detectedCategoryCount: detectedIds.length,
      isDemo: true,
      report,
    };
    const demoBase = demoWorkspace ?? createInitialDemoBundle();
    setSessionInputs((prev) => ({
      ...prev,
      demo: {
        claim: SCHOLARSHIP_DEMO_SCENARIO.claimText,
        privacy: SCHOLARSHIP_DEMO_SCENARIO.formAndNoticeText,
      },
    }));
    setDemoWorkspace({
      ...demoBase,
      claimResult: claimRes,
      privacyResult: privacyRes,
      selectedCategories: detectedIds,
      hasDeletionDisclosed: false,
      history: [record, ...demoBase.history].slice(0, 12),
    });
    setMode('demo');
    setArchivedReport(null);
    setActiveSection('report');
    setStatusNotice('Loaded Fictional Scholarship Demo (DEMO DATA) across all modules.');
  };

  const handleResetDemo = () => {
    const fresh = createInitialDemoBundle();
    // Reset regenerates only the demo workspace; the real workspace is untouched.
    setDemoWorkspace(fresh);
    setSessionInputs((prev) => ({
      ...prev,
      demo: {
        claim: SCHOLARSHIP_DEMO_SCENARIO.claimText,
        privacy: SCHOLARSHIP_DEMO_SCENARIO.formAndNoticeText,
      },
    }));
    setArchivedReport(null);
    setConfirmingReset(false);
    setActiveSection('dashboard');
    setStatusNotice('Demo workspace reset to the initial sample state.');
  };

  const handleEnterDemoMode = () => {
    if (!demoWorkspace) {
      setDemoWorkspace(createInitialDemoBundle());
      setSessionInputs((prev) => ({
        ...prev,
        demo: {
          claim: SCHOLARSHIP_DEMO_SCENARIO.claimText,
          privacy: SCHOLARSHIP_DEMO_SCENARIO.formAndNoticeText,
        },
      }));
    }
    setMode('demo');
    setArchivedReport(null);
    setActiveSection('dashboard');
    setStatusNotice('Demo Mode active — sample data only. Your real analyses are saved separately.');
  };

  const handleExitDemoMode = () => {
    setMode('real');
    setArchivedReport(null);
    setActiveSection('dashboard');
    setStatusNotice('Returned to Real Analysis. Your workspace is exactly as you left it.');
  };

  const handleSaveCurrentReport = (includeOriginalClaimText: boolean) => {
    const provenance: DataProvenance = isDemoMode || claimResult?.provenance === 'demo' || privacyResult?.provenance === 'demo'
      ? 'demo'
      : 'real_user';
    const report = buildUnifiedReport({
      title: liveReport.title,
      provenance,
      isDemoScenario: provenance === 'demo',
      claimAnalysis: claimResult,
      privacyAnalysis: privacyResult,
      whatIfOutcomes,
      includeOriginalClaimText,
    });
    const matchingIndex = workspace.history.findIndex((record) =>
      record.report.claimAnalysis?.id === claimResult?.id &&
      record.report.privacyAnalysis?.id === privacyResult?.id
    );

    if (matchingIndex >= 0) {
      const existing = workspace.history[matchingIndex];
      report.id = existing.report.id;
      report.generatedAt = existing.report.generatedAt;
      const history = [...workspace.history];
      history[matchingIndex] = {
        ...existing,
        title: report.title,
        report,
      };
      updateWorkspace({ history });
    } else {
      const record: AnalysisHistoryRecord = {
        id: report.id,
        title: report.title,
        createdAt: report.generatedAt,
        provenance,
        claimVerdict: claimResult?.verdict ?? 'Not Run',
        privacyLevel: privacyResult?.overallSensitivity ?? 'Not Run',
        detectedCategoryCount: privacyResult?.detectedCategories.length ?? selectedCategories.length,
        isDemo: provenance === 'demo',
        report,
      };
      updateWorkspace({ history: [record, ...workspace.history].slice(0, 12) });
    }
    setStatusNotice('Unified TrustLens Report saved to Recent Analysis Reports.');
  };

  const handleOpenReportFromHistory = (record: AnalysisHistoryRecord) => {
    setArchivedReport(record.report);
    setActiveSection('report');
  };

  return (
    <div className="min-h-screen flex bg-[#0B1120] text-slate-100">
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
              <span className="font-medium text-slate-400 hidden sm:inline">TrustLens</span>
              <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-display font-semibold text-slate-100 truncate">
                {SECTION_TITLES[activeSection]}
              </span>
            </div>

            {isDemoMode && (
              <span
                role="status"
                className="ml-1 inline-flex shrink-0 items-center gap-1.5 rounded-full border border-violet-500/50 bg-violet-500/15 px-2.5 py-1 font-mono text-[11px] font-semibold text-violet-200"
              >
                <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                DEMO MODE
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setTheme((current) => current === 'light' ? 'dark' : 'light')}
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              {theme === 'light' ? <Moon className="h-3.5 w-3.5" aria-hidden="true" /> : <Sun className="h-3.5 w-3.5" aria-hidden="true" />}
              <span className="hidden sm:inline">{theme === 'light' ? 'Dark mode' : 'Light mode'}</span>
            </button>
            {isDemoMode ? (
              <>
                {confirmingReset ? (
                  <>
                    <button
                      type="button"
                      onClick={handleResetDemo}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25 transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Confirm Reset</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingReset(false)}
                      className="rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 transition-colors"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmingReset(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 hover:text-white transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Reset Demo</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleExitDemoMode}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap"
                >
                  <span>Return to Real Analysis</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleEnterDemoMode}
                className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-500/15 px-3 py-1.5 text-xs font-medium text-violet-200 hover:bg-violet-500/25 transition-colors whitespace-nowrap"
              >
                <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Explore Demo</span>
                <span className="sm:hidden">Demo</span>
              </button>
            )}
          </div>
        </header>

        {/* Subtle Non-blocking Status Notification */}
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
        {legacyNotice && (
          <div className="no-print px-4 pt-4 sm:px-6 lg:px-8">
            <div
              role="status"
              className="mx-auto max-w-6xl rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs font-medium text-amber-100"
            >
              {legacyNotice}
            </div>
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-6xl space-y-6">
            {activeSection !== 'dashboard' && activeSection !== 'methodology' && (
              <nav
                aria-label="Connected Analysis Workflow"
                className="no-print grid grid-cols-2 gap-2 sm:grid-cols-4 rounded-xl border border-slate-800 bg-[#111A2E] p-2"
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
                          ? 'bg-blue-600/20 border border-blue-500/40'
                          : 'border border-transparent hover:bg-slate-800/60'
                      }`}
                    >
                      <p
                        className={`text-xs font-semibold truncate ${
                          isCurrent ? 'text-blue-200' : 'text-slate-200'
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
                history={metricRecords(history, mode)}
                activeClaim={claimResult}
                activePrivacy={privacyResult}
                activeWhatIf={whatIfOutcomes}
                onNavigate={setActiveSection}
                onRunScholarshipDemo={handleRunScholarshipDemo}
                onOpenReportFromHistory={handleOpenReportFromHistory}
              />
            )}

            {activeSection === 'claim' && (
              <ClaimVerificationView
                inputValue={claimInput}
                onChangeInput={(v) => setSessionInput('claim', v)}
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
                onChangeInput={(v) => setSessionInput('privacy', v)}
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
                hasOriginalClaimText={Boolean(claimResult?.input)}
                onSaveToHistory={handleSaveCurrentReport}
                onReturnToLiveWorkspace={() => setArchivedReport(null)}
                onRunScholarshipDemo={handleRunScholarshipDemo}
              />
            )}

            {activeSection === 'methodology' && (
              <MethodologyView onRunScholarshipDemo={handleRunScholarshipDemo} />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
