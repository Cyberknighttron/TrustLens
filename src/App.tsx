import { useEffect, useMemo, useState } from 'react';
import { FlaskConical, Menu, Moon, RotateCcw, Sun } from 'lucide-react';
import { ClaimVerificationView } from './components/ClaimVerificationView';
import { DashboardView } from './components/DashboardView';
import { MethodologyView } from './components/MethodologyView';
import { PrivacyAssessmentView } from './components/PrivacyAssessmentView';
import { NavSection, Sidebar } from './components/Sidebar';
import { UnifiedReportView } from './components/UnifiedReportView';
import { WhatIfView } from './components/WhatIfView';
import {
  CLAIM_PRESETS,
  PRIVACY_FORM_PRESETS,
  SCHOLARSHIP_DEMO_SCENARIO,
} from './data/sampleDataset';
import {
  analyzeClaimAgainstDemoDataset,
  analyzeClaimWithLiveFallback,
} from './engine/claimVerifier';
import { analyzePrivacyText } from './engine/privacyAnalyzer';
import { buildUnifiedReport } from './engine/reportBuilder';
import { runWhatIfScenarios } from './engine/whatIfEngine';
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
  // 1. Primary Fictional Scholarship Demo
  const scholarshipClaim = analyzeClaimAgainstDemoDataset(
    SCHOLARSHIP_DEMO_SCENARIO.claimText
  );
  const scholarshipPrivacy = analyzePrivacyText(
    SCHOLARSHIP_DEMO_SCENARIO.formAndNoticeText,
    'demo'
  );

  const scholarshipWhatIf = runWhatIfScenarios({
    detectedCategoryIds: scholarshipPrivacy.detectedCategories.map(
      (category) => category.categoryId
    ),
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
    detectedCategoryIds: grantPrivacy.detectedCategories.map(
      (category) => category.categoryId
    ),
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
  const fellowshipPrivacy = analyzePrivacyText(
    PRIVACY_FORM_PRESETS[1].text,
    'demo'
  );

  const fellowshipWhatIf = runWhatIfScenarios({
    detectedCategoryIds: fellowshipPrivacy.detectedCategories.map(
      (category) => category.categoryId
    ),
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
      privacyLevel: fellowshipPrivacy.overallSensitivity,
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
    selectedCategories: scholarshipPrivacy.detectedCategories.map(
      (category) => category.categoryId
    ),
    hasDeletionDisclosed: false,
    history: initialHistory,
  };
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

function getAnalysisProvenance(
  targetMode: AppMode,
  claim: ClaimAnalysisResult | null,
  privacy: PrivacyAnalysisResult | null,
  isDemoFlag = false
): DataProvenance {
  if (
    targetMode === 'demo' ||
    isDemoFlag ||
    claim?.provenance === 'demo' ||
    privacy?.provenance === 'demo'
  ) {
    return 'demo';
  }

  if (
    claim?.provenance === 'benchmark' ||
    privacy?.provenance === 'benchmark'
  ) {
    return 'benchmark';
  }

  return 'real_user';
}

export default function App() {
  const [legacyMigration] = useState(() => migrateLegacyInputs());

  const [realWorkspace, setRealWorkspace] = useState<WorkspaceState>(() => {
    if (!legacyMigration.failed) {
      migrateLegacyWorkspace();
    }

    return loadWorkspace(REAL_WORKSPACE_KEY);
  });

  // The application always starts in Real Analysis.
  const [mode, setMode] = useState<AppMode>('real');

  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
  );

  const [demoWorkspace, setDemoWorkspace] = useState<WorkspaceState | null>(
    () =>
      hasStoredWorkspace(DEMO_WORKSPACE_KEY)
        ? loadWorkspace(DEMO_WORKSPACE_KEY)
        : null
  );

  const [sessionInputs, setSessionInputs] = useState(
    () => legacyMigration.sessionInputs
  );

  const [activeSection, setActiveSection] =
    useState<NavSection>('dashboard');

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [archivedReport, setArchivedReport] =
    useState<UnifiedTrustLensReport | null>(null);

  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const [legacyNotice] = useState<string | null>(() =>
    legacyMigration.failed
      ? legacyMigration.recovered
        ? 'Legacy inputs are available in this session, but cleanup could not be completed safely. Original storage was retained and workspace autosave is paused.'
        : 'Workspace migration could not be completed safely. Stored data was retained and workspace autosave is paused.'
      : legacyMigration.recovered
        ? 'Legacy inputs were recovered into this session. They will disappear after a refresh unless saved elsewhere.'
        : null
  );

  const [confirmingReset, setConfirmingReset] = useState(false);

  const isDemoMode = mode === 'demo';

  // Restore the appropriate workspace without mixing real and demo data.
  const workspace: WorkspaceState = useMemo(() => {
    if (!isDemoMode) return realWorkspace;

    return demoWorkspace ?? createInitialDemoBundle();
  }, [isDemoMode, realWorkspace, demoWorkspace]);

  const updateWorkspace = (
    patch: Partial<WorkspaceState>,
    targetMode: AppMode = mode
  ) => {
    if (targetMode === 'demo') {
      setDemoWorkspace((previous) => ({
        ...(previous ?? createInitialDemoBundle()),
        ...patch,
      }));
    } else {
      setRealWorkspace((previous) => ({
        ...previous,
        ...patch,
      }));
    }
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

  // Persist workspaces independently.
  useEffect(() => {
    if (!legacyMigration.failed && !isDemoMode) {
      saveWorkspace(REAL_WORKSPACE_KEY, realWorkspace);
    }
  }, [isDemoMode, realWorkspace, legacyMigration.failed]);

  useEffect(() => {
    if (!legacyMigration.failed && isDemoMode && demoWorkspace) {
      saveWorkspace(DEMO_WORKSPACE_KEY, demoWorkspace);
    }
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
    setSessionInputs((previous) =>
      updateSessionInput(previous, mode, field, value)
    );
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
        : isDemoMode
          ? 'TrustLens Demo Report'
          : 'TrustLens Workspace Report';

    const provenance = getAnalysisProvenance(
      mode,
      claimResult,
      privacyResult
    );

    return buildUnifiedReport({
      provenance,
      title:
        provenance === 'demo' &&
        claimResult?.input === SCHOLARSHIP_DEMO_SCENARIO.claimText
          ? SCHOLARSHIP_DEMO_SCENARIO.title
          : customTitle,
      isDemoScenario: provenance === 'demo',
      claimAnalysis: claimResult,
      privacyAnalysis: privacyResult,
      whatIfOutcomes,
    });
  }, [
    mode,
    claimResult,
    privacyResult,
    whatIfOutcomes,
    isDemoMode,
  ]);

  const appendReportToHistory = (
    nextClaim: ClaimAnalysisResult | null,
    nextPrivacy: PrivacyAnalysisResult | null,
    nextCats: DataCategoryId[],
    deletionDisclosed: boolean,
    customTitle?: string,
    isDemoFlag = false,
    includeOriginalClaimText = false,
    targetMode: AppMode = mode
  ) => {
    const outcomes = runWhatIfScenarios({
      detectedCategoryIds: nextCats,
      overallSensitivity:
        nextPrivacy?.overallSensitivity ??
        computeSensitivityForCategories(nextCats),
      hasDeletionPolicyDisclosed: deletionDisclosed,
      claimAnalysis: nextClaim,
    });

    const provenance = getAnalysisProvenance(
      targetMode,
      nextClaim,
      nextPrivacy,
      isDemoFlag
    );

    const title =
      customTitle ??
      (nextClaim ? 'Claim Assessment Report' : 'Privacy Notice Assessment');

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

    // Use functional updates to avoid overwriting history created while
    // an asynchronous analysis was running.
    if (targetMode === 'demo') {
      setDemoWorkspace((previous) => {
        const base = previous ?? createInitialDemoBundle();

        return {
          ...base,
          history: [record, ...base.history],
        };
      });
    } else {
      setRealWorkspace((previous) => ({
        ...previous,
        history: [record, ...previous.history],
      }));
    }
  };

  const handleAnalyzeClaim = async (
    input: string,
    analysisMode: ClaimVerificationMode = 'auto'
  ) => {
    // Capture the workspace before awaiting evidence retrieval.
    const targetMode = mode;
    const targetWorkspace =
      targetMode === 'demo'
        ? demoWorkspace ?? createInitialDemoBundle()
        : realWorkspace;

    const analyzed = await analyzeClaimWithLiveFallback(input, analysisMode);

    const result =
      targetMode === 'demo'
        ? { ...analyzed, provenance: 'demo' as const }
        : analyzed;

    updateWorkspace({ claimResult: result }, targetMode);
    setArchivedReport(null);

    appendReportToHistory(
      result,
      targetWorkspace.privacyResult,
      targetWorkspace.selectedCategories,
      targetWorkspace.hasDeletionDisclosed,
      undefined,
      result.provenance === 'demo',
      false,
      targetMode
    );

    setStatusNotice(
      `Claim evaluated (${result.sourceMode}): ${result.verdict} · Evidence Match: ${result.evidenceMatchStatus}`
    );
  };

  const handleClearClaim = () => {
    setSessionInput('claim', '');
    updateWorkspace({ claimResult: null });
    setArchivedReport(null);
  };

  const handleAnalyzePrivacy = (text: string) => {
    // Capture the workspace mode before processing the submitted text.
    const targetMode = mode;

    // Provenance is determined by the selected workspace, not text similarity.
    const provenance: DataProvenance =
      targetMode === 'demo' ? 'demo' : 'real_user';

    const result = analyzePrivacyText(text, provenance);

    const detectedIds = result.detectedCategories.map(
      (category) => category.categoryId
    );

    const hasDeletion = !result.missingDisclosures.some((disclosure) =>
      disclosure.toLowerCase().includes('consent withdrawal')
    );

    updateWorkspace(
      {
        privacyResult: result,
        selectedCategories: detectedIds,
        hasDeletionDisclosed: hasDeletion,
      },
      targetMode
    );

    setArchivedReport(null);

    appendReportToHistory(
      claimResult,
      result,
      detectedIds,
      hasDeletion,
      undefined,
      provenance === 'demo',
      false,
      targetMode
    );

    setStatusNotice(
      `Privacy assessed: ${result.overallSensitivity} (${result.detectedCategories.length} categories detected)`
    );
  };

  const handleClearPrivacy = () => {
    setSessionInput('privacy', '');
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

  const handleRunScholarshipDemo = () => {
    const claimRes = analyzeClaimAgainstDemoDataset(
      SCHOLARSHIP_DEMO_SCENARIO.claimText
    );

    const privacyRes = analyzePrivacyText(
      SCHOLARSHIP_DEMO_SCENARIO.formAndNoticeText,
      'demo'
    );

    const detectedIds = privacyRes.detectedCategories.map(
      (category) => category.categoryId
    );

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

    setSessionInputs((previous) => ({
      ...previous,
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
      history: [record, ...demoBase.history],
    });

    setMode('demo');
    setArchivedReport(null);
    setActiveSection('report');

    setStatusNotice(
      'Loaded Fictional Scholarship Demo (DEMO DATA) across all modules.'
    );
  };

  const handleResetDemo = () => {
    const fresh = createInitialDemoBundle();

    // Only the demo workspace is reset.
    setDemoWorkspace(fresh);

    setSessionInputs((previous) => ({
      ...previous,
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

      setSessionInputs((previous) => ({
        ...previous,
        demo: {
          claim: SCHOLARSHIP_DEMO_SCENARIO.claimText,
          privacy: SCHOLARSHIP_DEMO_SCENARIO.formAndNoticeText,
        },
      }));
    }

    setMode('demo');
    setArchivedReport(null);
    setActiveSection('dashboard');

    setStatusNotice(
      'Demo Mode active — sample data only. Your real analyses are saved separately.'
    );
  };

  const handleExitDemoMode = () => {
    setMode('real');
    setArchivedReport(null);
    setActiveSection('dashboard');

    setStatusNotice(
      'Returned to Real Analysis. Your workspace is exactly as you left it.'
    );
  };

  const handleSaveCurrentReport = (
    includeOriginalClaimText: boolean
  ) => {
    const provenance = getAnalysisProvenance(
      mode,
      claimResult,
      privacyResult
    );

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

            {isDemoMode && (
              <span
                role="status"
                className="ml-1 inline-flex shrink-0 items-center gap-1.5 rounded-full border border-violet-500/50 bg-violet-500/15 px-2.5 py-1 font-mono text-[11px] font-semibold text-violet-200"
              >
                <FlaskConical
                  className="h-3.5 w-3.5"
                  aria-hidden="true"
                />
                DEMO MODE
              </span>
            )}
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

            {isDemoMode ? (
              <>
                {confirmingReset ? (
                  <>
                    <button
                      type="button"
                      onClick={handleResetDemo}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25 transition-colors whitespace-nowrap"
                    >
                      <RotateCcw
                        className="h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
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
                    <RotateCcw
                      className="h-3.5 w-3.5 shrink-0"
                      aria-hidden="true"
                    />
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
                <FlaskConical
                  className="h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                />

                <span className="hidden sm:inline">Explore Demo</span>
                <span className="sm:hidden">Demo</span>
              </button>
            )}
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
                onRunScholarshipDemo={handleRunScholarshipDemo}
              />
            )}

            {activeSection === 'methodology' && (
              <MethodologyView
                onRunScholarshipDemo={handleRunScholarshipDemo}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}