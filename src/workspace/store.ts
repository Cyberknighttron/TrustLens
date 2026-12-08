import type {
  AnalysisHistoryRecord,
  ClaimAnalysisResult,
  DataCategoryId,
  DataProvenance,
  PrivacyAnalysisResult,
} from '../types/trustlens';
import { inferLegacyProvenance, withClaimProvenance } from '../types/trustlens';
import { emptySessionInputs } from './sessionInputs';
import type { SessionInputs } from './sessionInputs';
import { persistedClaimResult } from './claimRetention';

export type AppMode = 'real' | 'demo';

export function workspaceModeForProvenance(provenance: DataProvenance): AppMode {
  return provenance === 'demo' ? 'demo' : 'real';
}

export function provenanceMatchesMode(provenance: DataProvenance, mode: AppMode): boolean {
  return mode === 'demo' ? provenance === 'demo' : provenance === 'real_user';
}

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
    (inferLegacyProvenance(record) === 'demo' ? demo : real).push(record);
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

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const obj = parsed as Record<string, unknown>;
  const storedHistory = Array.isArray(obj.history) ? obj.history : [];

  const history = storedHistory.filter(isValidHistoryRecord);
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

export function hasStoredWorkspace(key: string, storage?: MinimalStorage): boolean {
  const store = storage ?? defaultStorage();
  return Boolean(store && store.getItem(key));
}

export function saveWorkspace(
  key: string,
  state: WorkspaceState,
  storage?: MinimalStorage
): void {
  const store = storage ?? defaultStorage();

  if (!store) return;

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
  } catch {
    // Quota or serialization failure: keep in-memory state intact.
  }
}

function readWorkspaceObject(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;

  try {
    const value: unknown = JSON.parse(raw);

    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

interface RawInputWorkspace {
  key: string;
  original: string;
  sanitized: string;
  mode: AppMode;
  claimInput: string;
  privacyInput: string;
}

export interface LegacyInputMigrationResult {
  sessionInputs: SessionInputs;
  recovered: boolean;
  failed: boolean;
}

const legacyInputMigrationCache = new WeakMap<object, LegacyInputMigrationResult>();

function modeForLegacyKey(
  key: string,
  workspace: Record<string, unknown>
): AppMode {
  if (key === DEMO_WORKSPACE_KEY) return 'demo';
  if (key === REAL_WORKSPACE_KEY) return 'real';
  if (/demo/i.test(key)) return 'demo';

  const claim = workspace.claimResult as Partial<ClaimAnalysisResult> | null;

  if (claim?.provenance === 'demo') return 'demo';

  const history = Array.isArray(workspace.history)
    ? workspace.history
    : [];

  if (
    history.length > 0 &&
    history.every(
      (record) =>
        Boolean(
          record &&
            typeof record === 'object' &&
            inferLegacyProvenance(record as AnalysisHistoryRecord) === 'demo'
        )
    )
  ) {
    return 'demo';
  }

  return 'real';
}

function legacyInputKeys(store: MinimalStorage): string[] {
  const keys = [REAL_WORKSPACE_KEY, DEMO_WORKSPACE_KEY];

  if (typeof store.key === 'function' && typeof store.length === 'number') {
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index);

      if (key && /trustlens/i.test(key) && !keys.includes(key)) {
        keys.push(key);
      }
    }
  }

  return keys;
}

export function migrateLegacyInputs(
  storage?: MinimalStorage
): LegacyInputMigrationResult {
  const sessionInputs = emptySessionInputs();
  const store = storage ?? defaultStorage();

  if (!store) {
    return { sessionInputs, recovered: false, failed: false };
  }

  const cacheKey = store as object;
  const cached = legacyInputMigrationCache.get(cacheKey);

  if (cached) return cached;

  const finish = (result: LegacyInputMigrationResult) => {
    legacyInputMigrationCache.set(cacheKey, result);
    return result;
  };

  const candidates: RawInputWorkspace[] = [];

  for (const key of legacyInputKeys(store)) {
    const original = store.getItem(key);

    if (original === null) continue;

    const workspace = readWorkspaceObject(original);

    if (!workspace) {
      if (key === REAL_WORKSPACE_KEY || key === DEMO_WORKSPACE_KEY) {
        return finish({
          sessionInputs: emptySessionInputs(),
          recovered: false,
          failed: true,
        });
      }

      continue;
    }

    const hasClaimInput = Object.prototype.hasOwnProperty.call(
      workspace,
      'claimInput'
    );

    const hasPrivacyInput = Object.prototype.hasOwnProperty.call(
      workspace,
      'privacyInput'
    );

    if (!hasClaimInput && !hasPrivacyInput) continue;

    const claimInput =
      typeof workspace.claimInput === 'string' ? workspace.claimInput : '';

    const privacyInput =
      typeof workspace.privacyInput === 'string' ? workspace.privacyInput : '';

    const mode = modeForLegacyKey(key, workspace);
    const sanitizedWorkspace = { ...workspace };

    delete sanitizedWorkspace.claimInput;
    delete sanitizedWorkspace.privacyInput;

    candidates.push({
      key,
      original,
      sanitized: JSON.stringify(sanitizedWorkspace),
      mode,
      claimInput,
      privacyInput,
    });
  }

  if (candidates.length === 0) {
    return finish({
      sessionInputs,
      recovered: false,
      failed: false,
    });
  }

  const recovered = candidates.some(
    (candidate) => candidate.claimInput || candidate.privacyInput
  );

  for (const candidate of candidates) {
    if (candidate.claimInput) {
      const existing = sessionInputs[candidate.mode].claim;

      if (existing && existing !== candidate.claimInput) {
        return finish({
          sessionInputs: emptySessionInputs(),
          recovered: false,
          failed: true,
        });
      }

      sessionInputs[candidate.mode].claim = candidate.claimInput;
    }

    if (candidate.privacyInput) {
      const existing = sessionInputs[candidate.mode].privacy;

      if (existing && existing !== candidate.privacyInput) {
        return finish({
          sessionInputs: emptySessionInputs(),
          recovered: false,
          failed: true,
        });
      }

      sessionInputs[candidate.mode].privacy = candidate.privacyInput;
    }
  }

  const written: RawInputWorkspace[] = [];

  try {
    for (const candidate of candidates) {
      store.setItem(candidate.key, candidate.sanitized);
      written.push(candidate);

      if (store.getItem(candidate.key) !== candidate.sanitized) {
        throw new Error('Sanitized workspace write could not be verified.');
      }
    }
  } catch {
    for (const candidate of written.reverse()) {
      try {
        store.setItem(candidate.key, candidate.original);
      } catch {
        // Preserve what the storage implementation allows.
      }
    }

    return finish({
      sessionInputs,
      recovered,
      failed: true,
    });
  }

  return finish({
    sessionInputs,
    recovered,
    failed: false,
  });
}

export function migrateLegacyWorkspace(storage?: MinimalStorage): void {
  const store = storage ?? defaultStorage();

  if (!store) return;

  const raw = store.getItem(REAL_WORKSPACE_KEY);
  const legacy = readWorkspaceObject(raw);

  if (!legacy) return;

  const existingDemoRaw = store.getItem(DEMO_WORKSPACE_KEY);
  const existingDemo = existingDemoRaw
    ? readWorkspaceObject(existingDemoRaw)
    : null;

  if (existingDemoRaw && !existingDemo) return;

  const sourceHistory = Array.isArray(legacy.history)
    ? legacy.history
    : [];

  const destinationHistory = Array.isArray(existingDemo?.history)
    ? [...existingDemo.history]
    : [];

  const remainingHistory: unknown[] = [];
  let movedAny = false;

  for (const item of sourceHistory) {
    if (!isValidHistoryRecord(item) || inferLegacyProvenance(item) !== 'demo') {
      remainingHistory.push(item);
      continue;
    }

    const sameRecordIndex = destinationHistory.findIndex(
      (existing) =>
        isValidHistoryRecord(existing) && existing.id === item.id
    );

    if (sameRecordIndex >= 0) {
      if (
        JSON.stringify(destinationHistory[sameRecordIndex]) ===
        JSON.stringify(item)
      ) {
        movedAny = true;
      } else {
        // Conflicting records are retained in the source workspace.
        remainingHistory.push(item);
      }

      continue;
    }

    destinationHistory.push(item);
    movedAny = true;
  }

  const nextDemo: Record<string, unknown> = {
    ...(existingDemo ?? emptyWorkspace()),
    history: destinationHistory,
  };

  const nextReal: Record<string, unknown> = {
    ...legacy,
    history: remainingHistory,
  };

  const activeClaim = legacy.claimResult as ClaimAnalysisResult | null;

  if (
    activeClaim &&
    (
      activeClaim.provenance === 'demo' ||
      activeClaim.sourceMode === 'Built-in Demo Dataset' ||
      activeClaim.sourceMode === 'Demo Fallback Dataset'
    )
  ) {
    if (!nextDemo.claimResult) {
      nextDemo.claimResult = withClaimProvenance(activeClaim);
      nextReal.claimResult = null;
      movedAny = true;
    }
  }

  const activePrivacy = legacy.privacyResult as PrivacyAnalysisResult | null;

  if (activePrivacy?.provenance === 'demo' && !nextDemo.privacyResult) {
    nextDemo.privacyResult = activePrivacy;

    nextDemo.selectedCategories = Array.isArray(legacy.selectedCategories)
      ? legacy.selectedCategories
      : [];

    nextDemo.hasDeletionDisclosed = legacy.hasDeletionDisclosed === true;

    nextReal.privacyResult = null;
    nextReal.selectedCategories = [];
    nextReal.hasDeletionDisclosed = false;

    movedAny = true;
  }

  if (!movedAny) return;

  const oldDemo = existingDemoRaw;

  try {
    store.setItem(DEMO_WORKSPACE_KEY, JSON.stringify(nextDemo));
    store.setItem(REAL_WORKSPACE_KEY, JSON.stringify(nextReal));

    // Verify both writes before considering migration complete.
    if (
      store.getItem(DEMO_WORKSPACE_KEY) !== JSON.stringify(nextDemo) ||
      store.getItem(REAL_WORKSPACE_KEY) !== JSON.stringify(nextReal)
    ) {
      throw new Error('Workspace migration could not be verified.');
    }
  } catch {
    // Restore the original destination. The source remains untouched if
    // its write failed, preserving the original data wherever possible.
    try {
      if (oldDemo === null) {
        store.setItem(DEMO_WORKSPACE_KEY, '');
      } else {
        store.setItem(DEMO_WORKSPACE_KEY, oldDemo);
      }
    } catch {
      // Preserve what the storage implementation allows.
    }
  }
}

export function metricRecords(
  history: AnalysisHistoryRecord[],
  mode: AppMode
): AnalysisHistoryRecord[] {
  return history
    .map((record) => {
      const provenance = inferLegacyProvenance(record);

      return {
        ...record,
        provenance,
        isDemo: provenance === 'demo',
      };
    })
    .filter((record) => provenanceMatchesMode(record.provenance, mode));
}