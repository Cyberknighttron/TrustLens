import { describe, expect, it } from 'vitest';
import { emptySessionInputs, updateSessionInput } from '../src/workspace/sessionInputs';
import { emptyWorkspace, REAL_WORKSPACE_KEY, saveWorkspace } from '../src/workspace/store';

class MemoryStorage {
  value: string | null = null;
  getItem() { return this.value; }
  setItem(_key: string, value: string) { this.value = value; }
}

describe('session-only input buffers', () => {
  it('retains each mode buffer independently while the app remains mounted', () => {
    const real = updateSessionInput(emptySessionInputs(), 'real', 'claim', 'Real claim');
    const both = updateSessionInput(real, 'demo', 'claim', 'Demo claim');

    expect(both.real.claim).toBe('Real claim');
    expect(both.demo.claim).toBe('Demo claim');
    expect(both.real.privacy).toBe('');
    expect(both.demo.privacy).toBe('');
  });

  it('updates a demo preset buffer without changing real user input', () => {
    const withRealInput = updateSessionInput(emptySessionInputs(), 'real', 'privacy', 'Private policy text');
    const withDemoPreset = updateSessionInput(withRealInput, 'demo', 'privacy', 'Fictional demo policy');

    expect(withDemoPreset.real.privacy).toBe('Private policy text');
    expect(withDemoPreset.demo.privacy).toBe('Fictional demo policy');
  });

  it('does not include session buffers in workspace persistence', () => {
    const storage = new MemoryStorage();
    const inputs = updateSessionInput(emptySessionInputs(), 'real', 'privacy', 'Session-only policy');
    saveWorkspace(REAL_WORKSPACE_KEY, emptyWorkspace(), storage);

    expect(inputs.real.privacy).toBe('Session-only policy');
    expect(storage.value).not.toContain('Session-only policy');
  });
});
