import type {
  AnalysisHistoryRecord,
  ClaimAnalysisResult,
  DataCategoryId,
  PrivacyAnalysisResult,
} from '../types/trustlens';
import {
  inferLegacyProvenance,
  withClaimProvenance,
  withRecordProvenance,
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
  preservedHistoryEntries?: unknown[];
}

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
    preservedHistoryEntries: [],
  };
}

export function isDemoContentText(text: string | undefined | null): boolean {
  if (!text) return false;
  return text.includes('DEMO DATA') || /demo-[a-z0-9-]+\.example/i.test(text);
}

export function isDemoRecord(record: AnalysisHistoryRecord): boolean {
  return inferLegacyProvenance(record) === 'demo';
}

export function splitLegacyHistory(records: AnalysisHistoryRecord[]): {
  real: AnalysisHistoryRecord[];
  demo: AnalysisHistoryRecord[];
} {
  const real: AnalysisHistoryRecord[] = [];
  const demo: AnalysisHistoryRecord[] = [];
  records.forEach((record) => {
    if (!record || typeof record !== 'object' || !record.id || !record.report) return;
    const normalized = withRecordProvenance(record);
    (normalized.provenance === 'demo' ? demo : real).push(normalized);
  });
  return { real, demo };
}

function isValidHistoryRecord(item: unknown): item is AnalysisHistoryRecord {
  return Boolean(
    item &&
      typeof item === 'object' &&
      !Array.isArray(item) &&
      typeof (item as AnalysisHistoryRecord).id === 'string' &&
      (item as AnalysisHistoryRecord).report &&
      typeof (item as AnalysisHistoryRecord).report === 'object'
  );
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
  const storedHistory = Array.isArray(obj.history) ? obj.history : [];
  const history = storedHistory.filter(isValidHistoryRecord).map((record) => withRecordProvenance(record));
  const preservedHistoryEntries = storedHistory.filter((record) => !isValidHistoryRecord(record));
  const claimResult = obj.claimResult && typeof obj.claimResult === 'object'
    ? withClaimProvenance(obj.claimResult as ClaimAnalysisResult)
    : null;
  return {
    claimInput: typeof obj.claimInput === 'string' ? obj.claimInput : '',
    privacyInput: typeof obj.privacyInput === 'string' ? obj.privacyInput : '',
    claimResult,
    privacyResult: obj.privacyResult && typeof obj.privacyResult === 'object'
      ? obj.privacyResult as PrivacyAnalysisResult
      : null,
    selectedCategories: Array.isArray(obj.selectedCategories)
      ? (obj.selectedCategories as DataCategoryId[])
      : [],
    hasDeletionDisclosed: obj.hasDeletionDisclosed === true,
    history,
    preservedHistoryEntries,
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
    store.setItem(key, JSON.stringify({
      ...state,
      history: [...state.history, ...(state.preservedHistoryEntries ?? [])],
    }));
  } catch {
    // Quota or serialization failure: keep in-memory state intact.
  }
}

function readWorkspaceObject(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function classifyLegacyRecord(item: unknown): 'real' | 'demo' | 'unknown' {
  if (!isValidHistoryRecord(item)) return 'unknown';
  return inferLegacyProvenance(item) === 'demo' ? 'demo' : 'real';
}

export function migrateLegacyWorkspace(storage?: MinimalStorage): void {
  const store = storage ?? defaultStorage();
  if (!store) return;

  const raw = store.getItem(REAL_WORKSPACE_KEY);
  const legacy = readWorkspaceObject(raw);
  if (!legacy || !Array.isArray(legacy.history)) return;

  const existingDemoRaw = store.getItem(DEMO_WORKSPACE_KEY);
  const existingDemo = existingDemoRaw ? readWorkspaceObject(existingDemoRaw) : null;
  if (existingDemoRaw && !existingDemo) return;

  const sourceHistory = legacy.history;
  const destinationHistory = Array.isArray(existingDemo?.history) ? [...existingDemo.history] : [];
  const remainingHistory: unknown[] = [];
  let movedAny = false;

  for (const item of sourceHistory) {
    const kind = classifyLegacyRecord(item);
    if (kind !== 'demo') {
      remainingHistory.push(kind === 'real' ? withRecordProvenance(item) : item);
      continue;
    }

    const normalized = withRecordProvenance(item as AnalysisHistoryRecord);
    const sameRecordIndex = destinationHistory.findIndex(
      (existing) => isValidHistoryRecord(existing) && existing.id === normalized.id
    );
    if (sameRecordIndex >= 0) {
      if (JSON.stringify(destinationHistory[sameRecordIndex]) === JSON.stringify(normalized)) {
        movedAny = true;
      } else {
        remainingHistory.push(item);
      }
      continue;
    }
    destinationHistory.push(normalized);
    movedAny = true;
  }

  if (!movedAny) return;

  try {
    const nextDemo = { ...(existingDemo ?? emptyWorkspace()), history: destinationHistory };
    store.setItem(DEMO_WORKSPACE_KEY, JSON.stringify(nextDemo));
    store.setItem(REAL_WORKSPACE_KEY, JSON.stringify({ ...legacy, history: remainingHistory }));
  } catch {
    // Retain source data; a later run safely retries the idempotent merge.
  }
}

export function metricRecords(history: AnalysisHistoryRecord[], mode: AppMode): AnalysisHistoryRecord[] {
  return history
    .map((record) => withRecordProvenance(record))
    .filter((record) => mode === 'demo' ? record.provenance === 'demo' : record.provenance === 'real_user');
}
