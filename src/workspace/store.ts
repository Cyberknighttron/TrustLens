import type {
  AnalysisHistoryRecord,
  ClaimAnalysisResult,
  DataCategoryId,
  PrivacyAnalysisResult,
} from '../types/trustlens';
import {
  withClaimProvenance,
  withRecordProvenance,
} from '../types/trustlens';
import { persistedClaimResult } from './claimRetention';

export interface WorkspaceState {
  claimInput: string;
  privacyInput: string;
  claimResult: ClaimAnalysisResult | null;
  privacyResult: PrivacyAnalysisResult | null;
  selectedCategories: DataCategoryId[];
  hasDeletionDisclosed: boolean;
  history: AnalysisHistoryRecord[];
  preservedHistoryEntries?: unknown[];
  preservedFields?: Record<string, unknown>;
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

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const obj = parsed as Record<string, unknown>;
  const storedHistory = Array.isArray(obj.history) ? obj.history : [];
  const history = storedHistory
    .filter(isValidHistoryRecord)
    .map((record) => withRecordProvenance(record));
  const preservedHistoryEntries = storedHistory.filter(
    (record) => !isValidHistoryRecord(record)
  );

  const knownFields = new Set([
    'claimInput',
    'privacyInput',
    'claimResult',
    'privacyResult',
    'selectedCategories',
    'hasDeletionDisclosed',
    'history',
    'preservedHistoryEntries',
  ]);
  const preservedFields = Object.fromEntries(
    Object.entries(obj).filter(([key]) => !knownFields.has(key))
  );

  const claimResult =
    obj.claimResult && typeof obj.claimResult === 'object'
      ? withClaimProvenance(obj.claimResult as ClaimAnalysisResult)
      : null;

  return {
    claimInput: typeof obj.claimInput === 'string' ? obj.claimInput : '',
    privacyInput: typeof obj.privacyInput === 'string' ? obj.privacyInput : '',
    claimResult,
    privacyResult:
      obj.privacyResult && typeof obj.privacyResult === 'object'
        ? (obj.privacyResult as PrivacyAnalysisResult)
        : null,
    selectedCategories: Array.isArray(obj.selectedCategories)
      ? (obj.selectedCategories as DataCategoryId[])
      : [],
    hasDeletionDisclosed: obj.hasDeletionDisclosed === true,
    history,
    preservedHistoryEntries,
    ...(Object.keys(preservedFields).length > 0 ? { preservedFields } : {}),
  };
}

export interface MinimalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  length?: number;
  key?(index: number): string | null;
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

export function loadWorkspaceIncludingLegacyHistory(
  storage?: MinimalStorage
): WorkspaceState {
  const store = storage ?? defaultStorage();
  if (!store) return emptyWorkspace();

  const workspace = loadWorkspace(REAL_WORKSPACE_KEY, store);
  const legacyDemoWorkspace = loadWorkspace(DEMO_WORKSPACE_KEY, store);
  const existingRecords = new Set(
    workspace.history.map((record) => JSON.stringify(record))
  );
  const legacyHistory = legacyDemoWorkspace.history.filter((record) => {
    const signature = JSON.stringify(record);
    if (existingRecords.has(signature)) return false;
    existingRecords.add(signature);
    return true;
  });

  return {
    ...workspace,
    history: [...workspace.history, ...legacyHistory],
    preservedHistoryEntries: [
      ...(workspace.preservedHistoryEntries ?? []),
      ...(legacyDemoWorkspace.preservedHistoryEntries ?? []),
    ],
  };
}

export function hasStoredWorkspace(key: string, storage?: MinimalStorage): boolean {
  const store = storage ?? defaultStorage();
  return Boolean(store && store.getItem(key));
}

export function saveWorkspace(
  key: string,
  state: WorkspaceState,
  storage?: MinimalStorage
): boolean {
  const store = storage ?? defaultStorage();
  if (!store) return false;

  const existingRaw = store.getItem(key);
  if (existingRaw !== null && parseWorkspace(existingRaw) === null) {
    return false;
  }

  const claimResult = persistedClaimResult(state.claimResult);
  const {
    claimInput: _claimInput,
    privacyInput: _privacyInput,
    preservedFields,
    ...persistedState
  } = state;

  try {
    store.setItem(
      key,
      JSON.stringify({
        ...preservedFields,
        ...persistedState,
        claimResult,
        history: [
          ...state.history,
          ...(state.preservedHistoryEntries ?? []),
        ],
      })
    );
    return true;
  } catch {
    return false;
  }
}

export function metricRecords(
  history: AnalysisHistoryRecord[]
): AnalysisHistoryRecord[] {
  return history
    .map((record) => withRecordProvenance(record))
    .filter((record) => record.provenance === 'real_user');
}
