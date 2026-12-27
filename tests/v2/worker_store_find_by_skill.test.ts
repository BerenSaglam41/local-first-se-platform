import { WorkerStore } from '../../src/v2/application/worker/worker_store';

describe('WorkerStore.findBySkill — exact-match priority over substring collisions (see ADR-0016)', () => {
  it('routes a generic capability word to the worker with the exact matching tag, never the worker whose compound tag merely contains it', () => {
    const store = new WorkerStore();
    // Mirrors the real default workforce's actual overlap: Charlie's exact 'verification' tag vs.
    // Eve's compound tags that both contain "verification" as a substring.
    store.register('emp-charlie', 'Charlie', 'Security & Reliability Engineer', 'QA', ['security', 'verification']);
    store.register('emp-eve', 'Eve', 'Research & Release Verification Engineer', 'Research', ['release verification', 'verification-before-completion']);

    expect(store.findBySkill('verification')?.id).toBe('emp-charlie');
  });

  it('still returns the exact-match specialist even while they are busy, rather than falling back to a substring-only match', () => {
    const store = new WorkerStore();
    const charlie = store.register('emp-charlie', 'Charlie', 'Security & Reliability Engineer', 'QA', ['security', 'verification']);
    store.register('emp-eve', 'Eve', 'Research & Release Verification Engineer', 'Research', ['release verification', 'verification-before-completion']);

    charlie.beginExecution({ executionId: 'e1', requestId: 'r1', taskId: 't1', goal: 'busy', pluginId: 'p', startedAt: new Date().toISOString() });

    // A wrong-but-available worker answering a security-adjacent verification question is worse
    // than the caller honestly finding out the real specialist is unavailable (see
    // ReasoningCoordinator's own single-flight guard, which reports that honestly rather than
    // silently substituting another worker).
    expect(store.findBySkill('verification')?.id).toBe('emp-charlie');
  });

  it('disambiguates the more specific compound capability correctly', () => {
    const store = new WorkerStore();
    store.register('emp-charlie', 'Charlie', 'Security & Reliability Engineer', 'QA', ['security', 'verification']);
    store.register('emp-eve', 'Eve', 'Research & Release Verification Engineer', 'Research', ['release verification', 'verification-before-completion']);

    expect(store.findBySkill('release verification')?.id).toBe('emp-eve');
    expect(store.findBySkill('verification-before-completion')?.id).toBe('emp-eve');
  });

  it('still finds an exact single-owner capability (regression: real "backend" routing used by workforce_integration.test.ts)', () => {
    const store = new WorkerStore();
    store.register('emp-bob', 'Bob', 'Software Engineer', 'Backend', ['software engineering', 'backend']);
    store.register('emp-alice', 'Alice', 'Planner / Architect', 'Architecture', ['architecture', 'planning']);

    expect(store.findBySkill('backend')?.id).toBe('emp-bob');
  });

  it('falls back to substring matching when no exact tag exists anywhere', () => {
    const store = new WorkerStore();
    store.register('emp-diana', 'Diana', 'QA, Accessibility & Visual Verification Engineer', 'QA', ['accessibility', 'playwright']);

    expect(store.findBySkill('access')?.id).toBe('emp-diana');
  });

  it('excludes the given worker id from consideration entirely', () => {
    const store = new WorkerStore();
    store.register('emp-charlie', 'Charlie', 'Security & Reliability Engineer', 'QA', ['security', 'verification']);

    expect(store.findBySkill('verification', new Set(['emp-charlie']))).toBeUndefined();
  });
});
