# ADR-0014: Worker Capability Routing, Output-Style Separation, and Collaboration Visibility

## Status
Approved

## Context
An audit of `CollaborationEngine` and the default five-worker roster (`Kernel.loadDefaultWorkforce()`)
found several real defects, each independently confirmed by reading the actual call sites rather
than assumed from naming:

1. **A real capability was double-assigned.** `kernel.ts` gave both `emp-alice` (Planner/Architect)
   and `emp-charlie` (Security & Reliability Engineer) the `'security-threat-model'` skill.
   `WorkerStore.findBySkill()` (`worker_store.ts:48-56`) has no notion of capability ownership or
   priority — it filters by skill match, then sorts only by `isBusy`. A worker's real
   `QUESTION_FOR: security-threat-model` request (raised via `WorkerExecutionEngine.extractQuestions()`,
   `worker_execution_engine.ts:111`) could therefore route to Alice instead of Charlie whenever
   Charlie happened to be busy and Alice idle — a security question answered by the architect
   instead of the security engineer.
2. **Two independent, drifting self-descriptions for the same worker.** `kernel.ts`'s `role` field
   for Diana read `"QA & Accessibility Engineer"`, while `worker_specialty_profiles.ts`'s actual
   `SPECIALTY:` line sent to her real provider read `"QA, Accessibility & Visual Verification
   Engineer"` — the UI-facing label and the LLM-facing briefing disagreed about what Diana does.
3. **An output-style preference lived inside the capability-routing array.** `'caveman'` (a
   terse/compact output mode, see `worker_execution_engine.ts`'s `getCavemanModeInstruction()`) was
   stored in the same `skills: string[]` that `findBySkill()` uses for real routing. Four of five
   workers carried the same tag, so it hadn't yet caused a wrong routing decision, but it was one
   LLM-authored `QUESTION_FOR: caveman` away from doing so, and conceptually conflated a real
   capability with a formatting preference.
4. **A real stall signal was invisible.** `CollaborationEngine.askQuestion()` (`collaboration_engine.ts:99-105`)
   already emits `CollaborationStalled` once a worker pair exceeds `MAX_UNRESOLVED_ROUNDS` — but
   `TelemetryAggregator.recordEvent()` logged every event at `'INFO'`, the same level as routine
   activity (only `/Passed|Completed/` events got `'SUCCESS'`). A stall, a blocked auto-repair
   (`TaskAutoRepairBlocked`), a rejected review, or a detected file conflict looked identical to
   routine progress in the CEO's own console feed and could scroll out of its 100-line cap unnoticed.
5. **A real, whole-team conversation was never recorded as collaboration history.** SE-OS's
   CEO-to-team broadcast feature (`[ASK_TEAM: ...]` in `tui_app.tsx`) genuinely dispatches one
   reasoning call per worker through that worker's own assigned provider — never fabricated. But
   the resulting answers were only ever assembled into one chat message's display text, never
   passed through `CollaborationEngine.sendMessage()`. The conversation was invisible to
   `teamDiscussion`, `workersInbox`/`workersOutbox` (`se_os_cli.ts`), and the event store — the one
   place all other worker-to-worker collaboration is durably recorded — and did not survive past
   the current TUI session.
6. **A populated field with no renderer.** `TelemetryTeamMessage`/`DashboardTeamMessage` both
   already carry a real `timestamp` (`itelemetry_aggregator.ts:92`, correctly populated by
   `TelemetryAggregator`, `telemetry_aggregator.ts:213`), but neither of its two renderers
   (`ChatTab.tsx`'s TEAM DISCUSSION panel, `AiSessionTerminal.tsx`) printed it — the same failure
   shape ADR-0013 already named for `finalResponse`: a field invisible in a UI because nothing
   reads it, not because it's empty.

## Decision
- Removed `'security-threat-model'` from Alice's `skills` in `kernel.ts` — it now lives only on
  Charlie, its actual owner.
- Aligned Diana's `role` field to `'QA, Accessibility & Visual Verification Engineer'`, matching
  `worker_specialty_profiles.ts`'s own `SPECIALTY:` line verbatim, the same way every other
  worker's `role` already does.
- Added `Worker.compactOutput: boolean` (`worker.ts`), independent of `skills`. `getCavemanModeInstruction()`
  now checks `worker.compactOutput` instead of scanning `skills` for a literal `'caveman'` string.
  `skills` now contains only real, routable capabilities.
- Added `TelemetryAggregator.severityForEventType()`: event types matching
  `/failed|blocked|rejected|stalled|conflict/i` now log at `'WARN'`; `/passed|completed|approved|repaired/i`
  stay `'SUCCESS'`; everything else stays `'INFO'`.
- `tui_app.tsx`'s ASK_TEAM handler now calls `kernel.getCollaborationEngine().sendMessage(...)`
  (`messageType: 'ANSWER'`, `senderId: worker.id`, `recipientId: 'emp-alice'`) once per real worker
  answer, in its own `try/catch` so a persistence failure can never erase an already-obtained real
  answer. This makes CEO broadcast answers durably visible via `teamDiscussion`, `workersInbox
  emp-alice`, and the event store — the same paths specialist-to-specialist QUESTION/ANSWER traffic
  already used.
- Both TEAM DISCUSSION renderers (`ChatTab.tsx`, `AiSessionTerminal.tsx`) now print
  `[HH:MM:SS]` ahead of each message using the already-populated `timestamp` field.

### Alternatives considered
1. **Give `WorkerStore.findBySkill()` an explicit per-capability priority/ownership map** instead of
   removing the duplicate tag. Rejected as broader than the observed bug: only one capability
   (`'security-threat-model'`) was actually double-assigned today; a priority map is speculative
   infrastructure for a problem the current roster doesn't otherwise have (see Consequences for the
   one residual case left deliberately unaddressed).
2. **Add a distinct `'BROADCAST'` `CollaborationMessageType`** for ASK_TEAM answers instead of
   reusing `'ANSWER'`. Rejected: an ASK_TEAM answer really is a worker answering a routed question,
   structurally identical to the existing specialist-answer path's `'ANSWER'`; a new type would fork
   three consumers (`ChatTab`, `AiSessionTerminal`, CLI inbox/outbox) that already handle `'ANSWER'`
   correctly, for no behavioral gain.
3. **Auto-escalate on `CollaborationStalled`** (e.g. force a re-plan) instead of only raising its log
   severity. Out of scope here — this ADR makes an existing signal visible; deciding what the
   CEO/orchestrator should *do* about a stall is a separate, larger decision.

## Consequences
- A `QUESTION_FOR: security-threat-model` question now always reaches Charlie, never Alice,
  regardless of which one happens to be idle.
- `worker.skills` is safe to feed into `findBySkill()` without a style-preference tag ever being
  eligible for capability matching.
- The CEO's own console log (and any future consumer of `logMessage`) can distinguish a real
  stall/block/conflict from routine progress without parsing message text.
- A CEO's team-wide ASK_TEAM conversation now survives as real, queryable history (`workersInbox
  emp-alice`, `teamDiscussion`) instead of being scoped to one TUI chat session's in-memory text.
- **Known residual at the time this ADR was written** (since resolved — see **ADR-0016**):
  `'verification'` (Charlie) and `'verification-before-completion'`/`'release verification'` (Eve)
  overlapped under `findBySkill()`'s substring match. ADR-0016 fixed this at the matching-algorithm
  level (exact matches now take priority over substring matches) rather than by renaming either
  worker's honest capability tags.
