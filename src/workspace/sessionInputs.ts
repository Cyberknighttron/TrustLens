import type { AppMode } from './store';

export type SessionInputField = 'claim' | 'privacy';

export interface SessionInputs {
  real: Record<SessionInputField, string>;
  demo: Record<SessionInputField, string>;
}

export function emptySessionInputs(): SessionInputs {
  return {
    real: { claim: '', privacy: '' },
    demo: { claim: '', privacy: '' },
  };
}

export function updateSessionInput(
  inputs: SessionInputs,
  mode: AppMode,
  field: SessionInputField,
  value: string
): SessionInputs {
  return {
    ...inputs,
    [mode]: { ...inputs[mode], [field]: value },
  };
}
