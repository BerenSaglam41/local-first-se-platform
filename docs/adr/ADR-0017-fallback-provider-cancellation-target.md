# ADR-0017: Cancelling During a Fallback-Provider Retry Must Target the Real Running Plugin

## Status
Approved

## Context
Continued auditing after ADR-0016 (which fixed a capability-routing ambiguity) turned to
`ReasoningCoordinator.requestReasoning()`'s fallback-provider retry path
(`reasoning_coordinator.ts:149-186`) and found a real bug in the same honesty-of-cancellation
spirit as ADR-0010 ("real process-group cancellation"):

- `requestReasoning()` calls `worker.beginExecution({ pluginId: plugin.metadata().id, ... })`
  (line ~108) for the **primary** plugin *before* calling `plugin.execute(...)`.
- If the primary fails, the existing fallback loop (line ~150) tries other registered `'Reasoning'`
  plugins in turn, calling `fbPlugin.execute(...)` on each. Each `CliRuntimePlugin` instance owns
  its **own**, separate `activeChildProcesses` map keyed by `workerId` (`cli_runtime_plugin.ts:72`)
  — the primary and every fallback are structurally independent as far as "which real OS process is
  this worker currently running" is concerned.
- `worker.activeExecution.pluginId` was **never updated** when a fallback attempt started. It stayed
  pinned to the original primary plugin's id for the entire duration of every fallback attempt.
- `ReasoningCoordinator.cancelForWorker()` (line ~56-71) resolves which plugin to cancel purely
  from `worker.activeExecution.pluginId`: `pluginSystemManager.getPlugin(execution.pluginId)`, then
  `plugin?.cancel(workerId)`. During a fallback attempt, this looked up and called `.cancel()` on
  the **primary** plugin instance — which had already finished (that's *why* the fallback started)
  and had nothing in its own `activeChildProcesses` map for this worker — a guaranteed no-op. The
  **real**, currently-running process (owned by the fallback plugin's own instance) was never
  touched and kept running in the background, unbounded, for however long its own timeout allows.
- `cancelForWorker()` still returned `true` and marked the worker `'INTERRUPTED'` in memory —
  reporting a successful cancellation that, for the real underlying OS process, never happened.

This is structurally the same failure shape ADR-0009/ADR-0013 named for other layers: a narrower
operation's honest-at-the-time bookkeeping (`beginExecution` with the primary's id) becomes stale
once a broader, later step (the fallback retry) changes what's actually true, and nothing corrected
it.

## Decision
Added `Worker.updateActiveExecutionPluginId(pluginId: string): void` — a narrow, defensive mutator
(mirroring ADR-0013's `reviseLastOutcome` pattern) that updates `activeExecution.pluginId` in
place, only when an execution is actually active. `ReasoningCoordinator`'s fallback loop now calls
`worker?.updateActiveExecutionPluginId(fbPlugin.metadata().id)` immediately before invoking
`fbPlugin.execute(...)`, so `activeExecution.pluginId` always reflects whichever plugin instance is
*actually* running the request at that moment — including through multiple fallback attempts in
sequence. A `cancelForWorker()` call made at any point now resolves and cancels the real,
currently-running plugin instance.

### Alternatives considered
1. **Track the "currently executing plugin id" as a separate field on `ReasoningCoordinator` itself
   (e.g. a `Map<workerId, pluginId>`), instead of mutating `Worker.activeExecution`.** Rejected:
   `Worker.activeExecution` is already the one real source of truth for "what is this worker doing
   right now" (ADR-0005) — including which plugin owns it (`pluginId` is already a field on
   `WorkerActiveExecution`, just never kept current). Introducing a second, parallel place to track
   the same fact reintroduces exactly the two-sources-of-truth risk ADR-0013 closed for a different
   field.
2. **Cancel every registered `'Reasoning'` plugin's process for this worker on `cancelForWorker()`,
   not just the one `activeExecution.pluginId` names.** Rejected: most plugins never had anything
   running for this worker at all (only the primary and, if it failed, one fallback at a time ever
   actually execute); broadcasting a cancel to every plugin is wasted work today and risks canceling
   a plugin instance shared with a *different* worker's legitimate in-flight request in the future,
   since `activeChildProcesses` is keyed by `workerId` per plugin, not globally exclusive.
3. **Skip fallback entirely once `beginExecution` has recorded a pluginId**, i.e. treat the first
   attempt as final. Rejected: this removes the fallback-retry feature (`MAX_FALLBACK_ATTEMPTS`)
   entirely rather than fixing the one real defect in how it interacts with cancellation.

## Consequences
- A real Ctrl+C / `cancelForWorker()` call made while a fallback provider is actually running now
  kills the real, live process, instead of silently no-op'ing against an already-finished plugin
  while the real one keeps running untouched.
- Added `tests/v2/reliability/reasoning_fallback_cancellation.test.ts`: registers a fast-failing
  primary and a hanging fallback (both via `FakeCliDetector` so the test never depends on any real
  CLI being on the machine's PATH), asserts `activeExecution.pluginId` correctly reflects the
  fallback once it's the one actually running, and asserts `cancelForWorker()` kills the fallback's
  real (fake, in-test) process while never touching the already-finished primary's. Verified this
  test fails against the pre-fix code (reverted the fix locally, confirmed the assertion catches
  `pluginId === 'plugin-primary'` instead of `'plugin-fallback'`) before restoring the fix.
