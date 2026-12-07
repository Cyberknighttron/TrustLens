import type {
  AnalysisHistoryRecord,
  ClaimAnalysisResult,
  DataCategoryId,
  PrivacyAnalysisResult,
} from '../types/trustlens';

export type AppMode = 'real' | 'demo';

export interface WorkspaceState {
  claimInput: string;
  privacyInput: string;
  claimResult: ClaimAnalysisResult | null;
  privacyResult: PrivacyAnalysisResult | null;
  selectedCategories: DataCategoryId[];
  hasDeletionDisclosed: boolean;
  history: AnalysisHistoryRecord[];
}

/**
 * The legacy key keeps its name so existing user data is migrated in place:
 * it now holds the Real Analysis workspace only.
 */
export const REAL_WORKSPACE_KEY = 'trustlens_prototype_state_v4';
export const DEMO_WORKSPACE_KEY = 'trustlens_demo_state_v1';

export function emptyWorkspace(): WorkspaceState {
  return {
    claimInput: '',
    privacyInput: '',
    claimResult: null,
    privacyResult: null,
    selectedCategories: [],
    hasDeletionDisclosed: false,
    history: [],
  };
}

export function isDemoContentText(text: string | undefined | null): boolean {
  if (!text) return false;
  return text.includes('DEMO DATA') || /demo-[a-z0-9-]+\.example/i.test(text);
}

/**
 * A record belongs to the demo workspace when it is explicitly flagged, or when
 * its content clearly originates from the bundled fictional dataset even if the
 * flag was missing in older saves.
 */
export function isDemoRecord(record: AnalysisHistoryRecord): boolean {
  if (record?.isDemo === true) return true;
  if (isDemoContentText(record?.report?.claimAnalysis?.input)) return true;
  return isDemoContentText(record?.title);
}

export function splitLegacyHistory(records: AnalysisHistoryRecord[]): {
  real: AnalysisHistoryRecord[];
  demo: AnalysisHistoryRecord[];
} {
  const seen = new Set<string>();
  const deduped: AnalysisHistoryRecord[] = [];
  records.forEach((item, idx) => {
    if (!item || typeof item !== 'object' || !item.id || !item.report) return;
    if (seen.has(item.id)) return;
    seen.add(item.id);
    deduped.push(item);
    void idx;
  });
  return {
    real: deduped.filter((r) => !isDemoRecord(r)),
    demo: deduped.filter((r) => isDemoRecord(r)),
  };
}

export function parseWorkspace(raw: string | null): WorkspaceState | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  const history = Array.isArray(obj.history) ? (obj.history as AnalysisHistoryRecord[]) : [];
  return {
    claimInput: typeof obj.claimInput === 'string' ? obj.claimInput : '',
    privacyInput: typeof obj.privacyInput === 'string' ? obj.privacyInput : '',
    claimResult: (obj.claimResult as ClaimAnalysisResult) ?? null,
    privacyResult: (obj.privacyResult as PrivacyAnalysisResult) ?? null,
    selectedCategories: Array.isArray(obj.selectedCategories)
      ? (obj.selectedCategories as DataCategoryId[])
      : [],
    hasDeletionDisclosed: obj.hasDeletionDisclosed === true,
    history,
  };
}

export interface MinimalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): MinimalStorage | undefined {
  const candidate =
    typeof globalThis !== 'undefined'
      ? (globalThis as { localStorage?: MinimalStorage }).localStorage
      : undefined;
  return candidate ?? undefined;
}

export function loadWorkspace(key: string, storage?: MinimalStorage): WorkspaceState {
  const store = storage ?? defaultStorage();
  if (!store) return emptyWorkspace();
  return parseWorkspace(store.getItem(key)) ?? emptyWorkspace();
}

export function hasStoredWorkspace(key: string, storage?: MinimalStorage): boolean {
  const store = storage ?? defaultStorage();
  return Boolean(store && store.getItem(key));
}

export function saveWorkspace(key: string, state: WorkspaceState, storage?: MinimalStorage): void {
  const store = storage ?? defaultStorage();
  if (!store) return;
  try {
    store.setItem(key, JSON.stringify(state));
  } catch {
    // Quota or serialization failure: keep in-memory state intact.
  }
}

/**
 * One-time split of the legacy mixed history: demo-flagged records move to the
 * demo workspace, user records stay in the real workspace. Nothing is deleted.
 * Idempotent per storage: a completed run leaves no demo records in the real
 * key, so re-running finds nothing to move.
 */
export function migrateLegacyWorkspace(storage?: MinimalStorage): void {
  const store = storage ?? defaultStorage();
  if (!store) return;

  const legacyRaw = store.getItem(REAL_WORKSPACE_KEY);
  if (!legacyRaw) return;

  let parsed: unknown;
  try {
    parsed = JSON.parse(legacyRaw);
  } catch {
    return; // Malformed legacy save: leave it untouched.
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;

  const legacy = parsed as Record<string, unknown>;
  const history = Array.isArray(legacy.history) ? (legacy.history as AnalysisHistoryRecord[]) : [];
  const { real, demo } = splitLegacyHistory(history);

  if (demo.length === 0) return;

  if (!store.getItem(DEMO_WORKSPACE_KEY)) {
    saveWorkspace(DEMO_WORKSPACE_KEY, { ...emptyWorkspace(), history: demo }, store);
  }

  try {
    store.setItem(REAL_WORKSPACE_KEY, JSON.stringify({ ...legacy, history: real }));
  } catch {
    // Leave legacy state as-is if the write fails; retry next launch.
  }
}

/**
 * Dashboard metrics for Real Analysis mode must never include demo records.
 * In Demo Mode all records are demo by definition and are counted as-is.
 */
export function metricRecords(history: AnalysisHistoryRecord[], mode: AppMode): AnalysisHistoryRecord[] {
  return mode === 'demo' ? history : history.filter((r) => !isDemoRecord(r));
}
