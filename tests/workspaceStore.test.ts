import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEMO_WORKSPACE_KEY,
  REAL_WORKSPACE_KEY,
  emptyWorkspace,
  hasStoredWorkspace,
  isDemoRecord,
  loadWorkspace,
  metricRecords,
  migrateLegacyWorkspace,
  parseWorkspace,
  saveWorkspace,
  splitLegacyHistory,
} from '../src/workspace/store';
import type { AnalysisHistoryRecord } from '../src/types/trustlens';

class MemStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

function makeRecord(id: string, isDemo: boolean, claimInput = 'user claim'): AnalysisHistoryRecord {
  return {
    id,
    title: isDemo ? `${id} (DEMO DATA)` : id,
    createdAt: new Date(0).toISOString(),
    claimVerdict: 'Supported',
    privacyLevel: 'Low',
    detectedCategoryCount: 0,
    provenance: isDemo ? 'demo' : 'real_user',
    isDemo,
    report: {
      id,
      title: id,
      generatedAt: new Date(0).toISOString(),
      provenance: isDemo ? 'demo' : 'real_user',
      isDemoScenario: isDemo,
      claimAnalysis: {
        id,
        input: claimInput,
        inputType: 'claim',
        verdict: 'Supported',
        uncertainty: 'INFERRED',
        evidenceMatchStatus: 'INFERRED',
        provenance: isDemo ? 'demo' : 'real_user',
        sourceMode: 'Built-in Demo Dataset',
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

function makeLegacyRecord(id: string, title: string, claimInput: string): AnalysisHistoryRecord {
  const record = makeRecord(id, false, claimInput);
  record.title = title;
  record.report.title = title;
  record.report.claimAnalysis!.sourceMode = 'Live Evidence Retrieval';
  delete (record as Partial<AnalysisHistoryRecord>).provenance;
  delete (record.report as Partial<AnalysisHistoryRecord['report']>).provenance;
  delete (record.report.claimAnalysis as Partial<NonNullable<AnalysisHistoryRecord['report']['claimAnalysis']>>).provenance;
  return record;
}

let store: MemStorage;

beforeEach(() => {
  store = new MemStorage();
});

describe('demo record classification', () => {
  it('classifies by explicit isDemo flag', () => {
    expect(isDemoRecord(makeRecord('a', true))).toBe(true);
    expect(isDemoRecord(makeRecord('a', false))).toBe(false);
  });

  it('catches unflagged demo content via the fictional demo domain or marker', () => {
    const unflagged = makeLegacyRecord(
      'a',
      'a',
      'MeritBridge at demo-meritbridge-scholarship.example'
    );
    expect(isDemoRecord(unflagged)).toBe(true);
    const marked = makeLegacyRecord('b', 'Fictional Portal Assessment (DEMO DATA)', 'sample scenario');
    expect(isDemoRecord(marked)).toBe(true);
  });

  it('never classifies ordinary user content as demo', () => {
    expect(isDemoRecord(makeRecord('a', false, 'My landlord requires proof of employment'))).toBe(false);
  });
});

describe('legacy history split', () => {
  it('separates demo from user records without deleting either', () => {
    const { real, demo } = splitLegacyHistory([
      makeRecord('user-1', false),
      makeRecord('demo-1', true),
      makeRecord('user-2', false),
    ]);
    expect(real.map((r) => r.id)).toEqual(['user-1', 'user-2']);
    expect(demo.map((r) => r.id)).toEqual(['demo-1']);
  });

  it('keeps repeated and malformed entries available to non-destructive migration', () => {
    const { real } = splitLegacyHistory([
      makeRecord('user-1', false),
      makeRecord('user-1', false),
    ]);
    expect(real).toHaveLength(2);
  });
});

describe('migration', () => {
  it('moves demo records to the demo slot and keeps user records in the real slot', () => {
    store.setItem(
      REAL_WORKSPACE_KEY,
      JSON.stringify({
        ...emptyWorkspace(),
        history: [makeRecord('user-1', false), makeRecord('demo-1', true)],
      })
    );
    migrateLegacyWorkspace(store);
    const real = loadWorkspace(REAL_WORKSPACE_KEY, store);
    const demo = loadWorkspace(DEMO_WORKSPACE_KEY, store);
    expect(real.history.map((r) => r.id)).toEqual(['user-1']);
    expect(demo.history.map((r) => r.id)).toEqual(['demo-1']);
  });

  it('preserves an existing demo workspace and merges legacy demo records into it', () => {
    store.setItem(
      REAL_WORKSPACE_KEY,
      JSON.stringify({ ...emptyWorkspace(), history: [makeRecord('demo-old', true)] })
    );
    store.setItem(
      DEMO_WORKSPACE_KEY,
      JSON.stringify({ ...emptyWorkspace(), history: [makeRecord('demo-existing', true)] })
    );
    migrateLegacyWorkspace(store);
    expect(loadWorkspace(DEMO_WORKSPACE_KEY, store).history.map((r) => r.id)).toEqual([
      'demo-existing',
      'demo-old',
    ]);
    expect(loadWorkspace(REAL_WORKSPACE_KEY, store).history).toEqual([]);
  });

  it('leaves a malformed legacy save untouched', () => {
    store.setItem(REAL_WORKSPACE_KEY, '{not valid json');
    migrateLegacyWorkspace(store);
    expect(store.getItem(REAL_WORKSPACE_KEY)).toBe('{not valid json');
    expect(hasStoredWorkspace(DEMO_WORKSPACE_KEY, store)).toBe(false);
  });

  it('does nothing when no legacy save exists', () => {
    migrateLegacyWorkspace(store);
    expect(hasStoredWorkspace(DEMO_WORKSPACE_KEY, store)).toBe(false);
  });

  it('is idempotent: a second run changes nothing further', () => {
    store.setItem(
      REAL_WORKSPACE_KEY,
      JSON.stringify({ ...emptyWorkspace(), history: [makeRecord('demo-1', true)] })
    );
    migrateLegacyWorkspace(store);
    const demoAfterFirst = loadWorkspace(DEMO_WORKSPACE_KEY, store);
    migrateLegacyWorkspace(store);
    expect(loadWorkspace(DEMO_WORKSPACE_KEY, store).history).toEqual(demoAfterFirst.history);
    expect(loadWorkspace(REAL_WORKSPACE_KEY, store).history).toEqual([]);
  });
});

describe('workspace persistence', () => {
  it('returns an empty workspace when nothing is stored', () => {
    expect(loadWorkspace(REAL_WORKSPACE_KEY, store)).toEqual(emptyWorkspace());
  });

  it('returns an empty workspace for corrupt JSON rather than throwing', () => {
    store.setItem(REAL_WORKSPACE_KEY, 'garbage{{{');
    expect(loadWorkspace(REAL_WORKSPACE_KEY, store)).toEqual(emptyWorkspace());
  });

  it('round-trips a saved workspace', () => {
    const state = {
      ...emptyWorkspace(),
      claimInput: 'https is a protocol',
      selectedCategories: ['email' as const],
    };
    saveWorkspace(REAL_WORKSPACE_KEY, state, store);
    const loaded = loadWorkspace(REAL_WORKSPACE_KEY, store);
    expect(loaded.claimInput).toBe('https is a protocol');
    expect(loaded.selectedCategories).toEqual(['email']);
  });

  it('keeps legacy raw fields and historical report content readable', () => {
    const historical = makeRecord('historical', false, 'Legacy claim text');
    const legacy = {
      ...emptyWorkspace(),
      claimInput: 'Previously stored claim buffer',
      privacyInput: 'Previously stored policy buffer',
      history: [historical],
    };
    store.setItem(REAL_WORKSPACE_KEY, JSON.stringify(legacy));

    const loaded = loadWorkspace(REAL_WORKSPACE_KEY, store);
    expect(loaded.claimInput).toBe(legacy.claimInput);
    expect(loaded.privacyInput).toBe(legacy.privacyInput);
    expect(loaded.history[0].report.claimAnalysis?.input).toBe('Legacy claim text');
    expect(loaded.history[0]).toEqual(historical);
  });

  it('keeps the two workspace keys independent', () => {
    saveWorkspace(REAL_WORKSPACE_KEY, { ...emptyWorkspace(), claimInput: 'real' }, store);
    saveWorkspace(DEMO_WORKSPACE_KEY, { ...emptyWorkspace(), claimInput: 'demo' }, store);
    expect(loadWorkspace(REAL_WORKSPACE_KEY, store).claimInput).toBe('real');
    expect(loadWorkspace(DEMO_WORKSPACE_KEY, store).claimInput).toBe('demo');
  });

  it('parseWorkspace tolerates partial or wrong-typed fields', () => {
    const parsed = parseWorkspace(JSON.stringify({ claimInput: 42, history: 'nope' }));
    expect(parsed?.claimInput).toBe('');
    expect(parsed?.history).toEqual([]);
    expect(parseWorkspace(null)).toBeNull();
    expect(parseWorkspace('[]')).toBeNull();
  });

  it('preserves malformed history entries through a workspace save', () => {
    const malformed = { id: 'legacy-fragment', title: 'Preserve' };
    store.setItem(REAL_WORKSPACE_KEY, JSON.stringify({ ...emptyWorkspace(), history: [malformed] }));
    const loaded = loadWorkspace(REAL_WORKSPACE_KEY, store);
    saveWorkspace(REAL_WORKSPACE_KEY, loaded, store);
    expect(JSON.parse(store.getItem(REAL_WORKSPACE_KEY)!).history).toEqual([malformed]);
  });
});

describe('metric isolation', () => {
  it('excludes demo records from real-mode metrics', () => {
    const history = [makeRecord('user-1', false), makeRecord('demo-1', true)];
    expect(metricRecords(history, 'real').map((r) => r.id)).toEqual(['user-1']);
  });

  it('counts only demo records in demo mode', () => {
    const history = [makeRecord('user-1', false), makeRecord('demo-1', true)];
    expect(metricRecords(history, 'demo').map((r) => r.id)).toEqual(['demo-1']);
  });

  it('normalizes legacy records with explicit provenance and isolates benchmark records', () => {
    const real = makeRecord('real-record', false);
    const demo = makeRecord('demo-record', true);
    const benchmark = { ...makeRecord('benchmark-record', false), provenance: 'benchmark' as const };
    benchmark.report.provenance = 'benchmark';
    expect(metricRecords([real, demo, benchmark], 'real').map((r) => r.id)).toEqual(['real-record']);
    expect(metricRecords([real, demo, benchmark], 'demo').map((r) => r.id)).toEqual(['demo-record']);
    expect(metricRecords([real], 'real')[0].provenance).toBe('real_user');
  });

  it('retains malformed history entries in the source workspace during migration', () => {
    const malformed = { id: 'incomplete-legacy-record', title: 'Preserve me' };
    store.setItem(
      REAL_WORKSPACE_KEY,
      JSON.stringify({ ...emptyWorkspace(), history: [makeRecord('demo-1', true), malformed] })
    );
    migrateLegacyWorkspace(store);
    const remaining = JSON.parse(store.getItem(REAL_WORKSPACE_KEY)!).history;
    expect(remaining).toEqual([malformed]);
    expect(loadWorkspace(DEMO_WORKSPACE_KEY, store).history.map((r) => r.id)).toEqual(['demo-1']);
  });
});
