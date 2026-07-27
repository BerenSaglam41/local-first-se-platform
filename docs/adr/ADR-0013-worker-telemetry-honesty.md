# ADR-0013: Worker-Level Honesty for Telemetry (Real Output, Revisable Outcomes)

## Status
Approved

## Context
A real manual TUI session (drive the built app in tmux, not code inspection) dispatched a goal
and watched a worker ("Diana") finish almost instantly and show `✓ TAMAMLANDI` — but the line of
text next to it was her own system prompt/specialty profile, not anything a provider actually
said. Tracing this surfaced two related honesty gaps one layer below the ones ADR-0009 already
fixed:

1. **No real output was ever recorded on the worker.** `Worker`/`WorkerTaskHistoryEntry` stored
   `goal`, `outcome`, `filesTouched` — never the provider's actual response text. `TelemetryAiSessionInfo.finalResponse`
   existed in the contract (`itelemetry_aggregator.ts`) but was never populated by
   `TelemetryAggregator`, and never read by any UI. Every "what is this worker doing/did it do"
   display (`SimpleTerminalDashboard.tsx`) had no real field to fall back to once a task finished,
   so it fell back to `session.prompt` / `worker.currentTaskTitle` — both are the *outgoing*
   request, not the response. A declared-but-never-populated field is invisible in a type check
   and invisible in a UI smoke test that doesn't specifically assert on it, so it shipped silently.
2. **A worker's outcome can be recorded COMPLETED by a layer that doesn't have the full picture.**
   `ReasoningCoordinator.requestReasoning()` calls `worker.completeExecution(execRes.success ?
   'COMPLETED' : 'FAILED', ...)` as soon as the CLI process exits — this is honest *about the CLI
   call*, exactly per ADR-0009. But `WorkerExecutionEngine.executeTask()`, the caller, runs a
   second, later, more authoritative check afterward (does the response actually contain `//
   FILE:` blocks? did the filesystem mutation actually apply?) and can still fail the overall task
   for reasons `ReasoningCoordinator` has no visibility into. Nothing corrected the worker's
   already-written `history` entry in that case, so `worker.history[0].outcome` said `COMPLETED`
   (feeding telemetry, dashboards, and `DepartmentOrchestrator`'s `completedTasksCount`) while the
   actual `ExecutionReport.status` and the `WorkerExecutionFailed` event correctly said `FAILED` —
   two sources of truth silently disagreeing.

Both are instances of the same underlying pattern ADR-0009 named but didn't fully close: an
earlier, narrower layer's honest-at-the-time write can be invalidated by a later, broader layer's
check, and if nothing threads that correction back, the earlier write becomes a stale fabrication
by omission rather than by original intent.

## Decision
- **`WorkerTaskHistoryEntry` gained `responseSnippet?: string`** — the provider's real, truncated
  (300 chars) response text, set by `ReasoningCoordinator` from `execRes.output` at the same
  point it already decides the outcome. `TelemetryAggregator` now maps this into
  `TelemetryAiSessionInfo.finalResponse` (the contract field that already existed, unused).
  `SimpleTerminalDashboard.tsx` now prefers `session.finalResponse` over `session.prompt` for any
  non-"currently running" state, so a completed/failed worker's line shows what it actually said,
  not what it was asked.
- **`Worker.reviseLastOutcome(taskId, outcome)`** — a narrow, defensive method that corrects the
  most recently recorded history entry for the same task, used only when a caller sitting above
  `ReasoningCoordinator` determines after the fact that a CLI-successful call didn't produce a
  real result (missing structured file blocks, or a filesystem mutation that failed to apply).
  `WorkerExecutionEngine` calls this immediately before throwing in both cases, so the worker's
  own record and the resulting `ExecutionReport`/event never disagree again.

### The general rule this establishes (for future code, not just this fix)
Whenever a lower layer optimistically records success/completion before a higher layer's own,
more complete check can invalidate it, the higher layer must be able to correct that record — not
just report its own separate, disconnected failure. Prefer a narrow "revise" method over either
(a) moving the write to the outermost layer (loses the lower layer's own legitimate bookkeeping
need, e.g. `activeExecution` clearing) or (b) leaving two sources of truth free to diverge.

### Alternatives considered
1. **Move `worker.completeExecution()` entirely out of `ReasoningCoordinator` and into
   `WorkerExecutionEngine`, called only once all checks are done.** Rejected: `ReasoningCoordinator`
   is also invoked directly for non-code-generation reasoning (collaboration Q&A, CLI
   `reasoningExecute`, `reviewTask`) that never goes through `WorkerExecutionEngine` at all — those
   call sites still need `activeExecution` cleared and `history` written promptly on their own CLI
   result. Moving the write out would leave those paths with no completion bookkeeping.
2. **Have `TelemetryAggregator` re-derive "real" status from `ExecutionReport`/events instead of
   `Worker.history`.** Rejected for this fix: `TelemetryAggregator` already treats `WorkerStore` as
   the one worker-facing source of truth (see ADR-0005); reaching into
   `WorkerExecutionEngine.listReports()` as a second, parallel source for the same worker would
   reintroduce exactly the two-sources-of-truth problem this ADR closes, just moved sideways.
3. **Store the full raw response, not a 300-char snippet.** Rejected: the full text is already
   real, always available on disk via `WorkerTerminalLog` (see ADR-0007) for anyone who needs it;
   duplicating it in-memory on every history entry (kept up to 25 per worker) has no display use
   case today and only adds memory cost.

## Consequences
- A worker's "completed" telemetry line can now legitimately be prose that isn't code (e.g. a
  provider's clarifying question or partial explanation) instead of always looking like a finished
  task — this is intentional: it is what the provider actually said.
- `DepartmentOrchestrator.completedTasksCount` (which filters `history` by `outcome ===
  'COMPLETED'`) now correctly excludes tasks that failed the structured-output/mutation check,
  where it previously over-counted them.
- Added regression coverage: `tests/v2/reliability/worker_telemetry_honesty.test.ts` asserts (a)
  `finalResponse` differs from `prompt` and matches the real fake-provider output, and (b) a
  prose-only fake response leaves `worker.history[0].outcome === 'FAILED'`, not `'COMPLETED'`.
- **Standing convention going forward** (documented here so it's checkable in review, not just in
  someone's memory): any new optional field added to `TelemetrySnapshot` or its nested types
  should have both (i) at least one real write site and (ii) at least one integration test that
  asserts its value is distinguishable from whatever field a UI would otherwise have fallen back
  to. A field that only ever appears in the interface declaration is exactly how bug #1 above
  shipped silently.
