import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEMO_WORKSPACE_KEY,
  REAL_WORKSPACE_KEY,
  emptyWorkspace,
  hasStoredWorkspace,
  loadWorkspace,
  loadWorkspaceIncludingLegacyHistory,
  metricRecords,
  parseWorkspace,
  saveWorkspace,
} from '../src/workspace/store';
import { inferLegacyProvenance } from '../src/types/trustlens';
import type { AnalysisHistoryRecord } from '../src/types/trustlens';

class MemStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  get length(): number {
    return this.map.size;
  }
  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }
}

function makeRecord(
  id: string,
  provenance: 'real_user' | 'demo' | 'benchmark',
  claimInput = 'user claim'
): AnalysisHistoryRecord {
  const isDemo = provenance === 'demo';
  return {
    id,
    title: isDemo ? `${id} (DEMO DATA)` : id,
    createdAt: new Date(0).toISOString(),
    claimVerdict: 'Inconclusive',
    privacyLevel: 'Low',
    detectedCategoryCount: 0,
    provenance,
    isDemo,
    report: {
      id,
      title: id,
      generatedAt: new Date(0).toISOString(),
      provenance,
      isDemoScenario: isDemo,
      claimAnalysis: {
        id,
        input: claimInput,
        inputType: 'claim',
        verdict: 'Inconclusive',
        uncertainty: 'UNKNOWN',
        evidenceMatchStatus: 'UNKNOWN',
        provenance,
        sourceMode: isDemo ? 'Built-in Demo Dataset' : 'Live Evidence Retrieval',
        retrievalStatus: '',
        explanation: '',
        verificationBoundary: '',
        subclaims: [],
        matchedEvidence: [],
        analyzedAt: new Date(0).toISOString(),
        isDemoMatch: isDemo,
      },
      privacyAnalysis: null,
      whatIfOutcomes: [],
      confirmedFindings: [],
      inferredFindings: [],
      unknownFindings: [],
      recommendations: [],
    },
  };
}

let store: MemStorage;

beforeEach(() => {
  store = new MemStorage();
});

describe('historical provenance', () => {
  it('normalizes missing historical provenance without changing its demo origin', () => {
    const historical = makeRecord('legacy-demo', 'demo');
    delete (historical as Partial<AnalysisHistoryRecord>).provenance;
    delete (historical as Partial<AnalysisHistoryRecord>).isDemo;
    delete (historical.report as Partial<AnalysisHistoryRecord['report']>).provenance;
    delete (
      historical.report as Partial<AnalysisHistoryRecord['report']>
    ).isDemoScenario;
    delete (
      historical.report.claimAnalysis as Partial<
        NonNullable<AnalysisHistoryRecord['report']['claimAnalysis']>
      >
    ).provenance;

    expect(inferLegacyProvenance(historical)).toBe('demo');
    const loaded = parseWorkspace(
      JSON.stringify({ history: [historical] })
    );
    expect(loaded?.history[0].provenance).toBe('demo');
    expect(loaded?.history[0].isDemo).toBe(true);
    expect(loaded?.history[0].report.provenance).toBe('demo');
  });
});

describe('workspace persistence', () => {
  it('loads legacy demo reports into the single workspace without writing either key', () => {
    const userRecord = makeRecord('user-report', 'real_user');
    const demoRecord = makeRecord('demo-report', 'demo', 'Historical fictional claim text');
    const realRaw = JSON.stringify({ ...emptyWorkspace(), history: [userRecord] });
    const demoRaw = JSON.stringify({ ...emptyWorkspace(), history: [demoRecord] });
    store.setItem(REAL_WORKSPACE_KEY, realRaw);
    store.setItem(DEMO_WORKSPACE_KEY, demoRaw);

    const combined = loadWorkspaceIncludingLegacyHistory(store);

    expect(combined.history.map((record) => record.id)).toEqual([
      'user-report',
      'demo-report',
    ]);
    expect(combined.history[1].provenance).toBe('demo');
    expect(combined.history[1].report.claimAnalysis?.input).toBe(
      'Historical fictional claim text'
    );
    expect(store.getItem(REAL_WORKSPACE_KEY)).toBe(realRaw);
    expect(store.getItem(DEMO_WORKSPACE_KEY)).toBe(demoRaw);
  });

  it('does not duplicate identical reports stored in both legacy workspaces', () => {
    const duplicate = makeRecord('same-report', 'demo');
    store.setItem(
      REAL_WORKSPACE_KEY,
      JSON.stringify({ ...emptyWorkspace(), history: [duplicate] })
    );
    store.setItem(
      DEMO_WORKSPACE_KEY,
      JSON.stringify({ ...emptyWorkspace(), history: [duplicate] })
    );

    expect(loadWorkspaceIncludingLegacyHistory(store).history).toHaveLength(1);
  });

  it('keeps old active demo results tagged as demo instead of converting them', () => {
    const demoResult = makeRecord('active-demo', 'demo').report.claimAnalysis;
    store.setItem(
      REAL_WORKSPACE_KEY,
      JSON.stringify({ ...emptyWorkspace(), claimResult: demoResult })
    );

    const loaded = loadWorkspaceIncludingLegacyHistory(store);
    expect(loaded.claimResult?.provenance).toBe('demo');
    expect(loaded.claimResult?.sourceMode).toBe('Built-in Demo Dataset');
  });

  it('persists results without raw input buffers and leaves the legacy demo key untouched', () => {
    const demoRaw = JSON.stringify({
      ...emptyWorkspace(),
      history: [makeRecord('old-demo', 'demo')],
    });
    store.setItem(DEMO_WORKSPACE_KEY, demoRaw);
    const state = {
      ...emptyWorkspace(),
      claimInput: 'https://private.example/user',
      privacyInput: 'Private policy text',
      claimResult: makeRecord('active', 'real_user', 'https://private.example/user').report.claimAnalysis,
      selectedCategories: ['email' as const],
    };

    saveWorkspace(REAL_WORKSPACE_KEY, state, store);
    const saved = JSON.parse(store.getItem(REAL_WORKSPACE_KEY)!);
    const loaded = loadWorkspace(REAL_WORKSPACE_KEY, store);

    expect(saved).not.toHaveProperty('claimInput');
    expect(saved).not.toHaveProperty('privacyInput');
    expect(saved.claimResult.input).toBe('');
    expect(JSON.stringify(saved)).not.toContain('https://private.example/user');
    expect(loaded.claimResult?.verdict).toBe('Inconclusive');
    expect(loaded.selectedCategories).toEqual(['email']);
    expect(store.getItem(DEMO_WORKSPACE_KEY)).toBe(demoRaw);
  });

  it('preserves malformed history entries and unknown fields through a save', () => {
    const malformed = { id: 'legacy-fragment', title: 'Preserve' };
    const extension = { futureSetting: 'keep this value' };
    store.setItem(
      REAL_WORKSPACE_KEY,
      JSON.stringify({ ...emptyWorkspace(), ...extension, history: [malformed] })
    );
    const loaded = loadWorkspace(REAL_WORKSPACE_KEY, store);
    saveWorkspace(REAL_WORKSPACE_KEY, loaded, store);
    const saved = JSON.parse(store.getItem(REAL_WORKSPACE_KEY)!);
    expect(saved.history).toEqual([malformed]);
    expect(saved.futureSetting).toBe(extension.futureSetting);
  });

  it('counts only real-user reports in dashboard metrics', () => {
    const records = [
      makeRecord('real', 'real_user'),
      makeRecord('demo', 'demo'),
      makeRecord('benchmark', 'benchmark'),
    ];
    expect(metricRecords(records).map((record) => record.provenance)).toEqual([
      'real_user',
    ]);
  });

  it('excludes legacy benchmark records identified by report provenance', () => {
    const benchmark = makeRecord('legacy-benchmark', 'benchmark');
    delete (benchmark as Partial<AnalysisHistoryRecord>).provenance;
    delete (benchmark as Partial<AnalysisHistoryRecord>).isDemo;
    delete (
      benchmark.report.claimAnalysis as Partial<
        NonNullable<AnalysisHistoryRecord['report']['claimAnalysis']>
      >
    ).provenance;

    expect(metricRecords([benchmark])).toEqual([]);
  });

  it('does not overwrite corrupt workspace storage when loading it', () => {
    expect(loadWorkspace(REAL_WORKSPACE_KEY, store)).toEqual(emptyWorkspace());
    const corruptRaw = 'garbage{{{';
    store.setItem(REAL_WORKSPACE_KEY, corruptRaw);
    expect(loadWorkspace(REAL_WORKSPACE_KEY, store)).toEqual(emptyWorkspace());
    expect(loadWorkspaceIncludingLegacyHistory(store)).toEqual(emptyWorkspace());
    expect(store.getItem(REAL_WORKSPACE_KEY)).toBe(corruptRaw);
    expect(saveWorkspace(REAL_WORKSPACE_KEY, emptyWorkspace(), store)).toBe(false);
    expect(store.getItem(REAL_WORKSPACE_KEY)).toBe(corruptRaw);
    expect(parseWorkspace(JSON.stringify({ claimInput: 42, history: 'nope' }))?.history).toEqual([]);
    expect(parseWorkspace(null)).toBeNull();
    expect(hasStoredWorkspace(REAL_WORKSPACE_KEY, store)).toBe(true);
  });

  it('keeps historical report content readable and intact through save', () => {
    const historical = makeRecord('historical-demo', 'demo', 'Archived claim text');
    store.setItem(
      REAL_WORKSPACE_KEY,
      JSON.stringify({ ...emptyWorkspace(), history: [historical] })
    );

    const loaded = loadWorkspace(REAL_WORKSPACE_KEY, store);
    expect(loaded.history[0].report.claimAnalysis?.input).toBe('Archived claim text');
    saveWorkspace(REAL_WORKSPACE_KEY, loaded, store);

    const saved = JSON.parse(store.getItem(REAL_WORKSPACE_KEY)!);
    expect(saved.history[0].report.claimAnalysis.input).toBe('Archived claim text');
    expect(saved.history[0].provenance).toBe('demo');
  });
});
