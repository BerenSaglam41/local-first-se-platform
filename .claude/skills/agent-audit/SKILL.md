---
name: agent-audit
description: Audit SE-OS's real multi-agent delegation/conversation health — worker-to-worker messaging, task ownership, review workflow, stall/loop detection. Use when asked to review how the 5 workers (Alice/Bob/Charlie/Diana/Eve) coordinate, delegate, or get stuck talking to each other.
---

# Multi-Agent Delegation Audit — SE-OS

This project's 5 workers coordinate through `CollaborationEngine`
(`src/v2/application/collaboration/collaboration_engine.ts`), `TaskOwnershipManager`,
`ReviewWorkflowManager`, and `ConflictDetector` — plus `MissionExecutionOrchestrator` for task
assignment. This is structurally close to AutoGen's GroupChat model but without several of its
safety nets. Read the real code before reporting anything; cite file/line for every finding.

## What to check, in order

1. **Stall/loop detection — `collaboration_engine.ts` `askQuestion()`/`answerQuestion()`**
   - As of the last audit, there is no equivalent of AutoGen's MagenticOne "progress ledger"
     (`is_progress_being_made` / `is_in_loop`) or a `max_turns` cap anywhere in this class or its
     callers. Two workers could in principle QUESTION/ANSWER each other indefinitely with nothing
     forcing a re-plan or escalation to the CEO/operator. Confirm whether `MissionExecutionOrchestrator`
     enforces a round cap upstream; if not, that's the real gap to flag.

2. **Message ID collisions — every `sendMessage`-adjacent method**
   - IDs like `msg-del-${Date.now()}`, `msg-rev-${Date.now()}`, `msg-app-${Date.now()}`,
     `msg-rej-${Date.now()}` (and the `emitEvent` helper's `evt-${Date.now()}-${Math.random()...}`)
     collide if two calls land in the same millisecond, which Node can do easily under concurrent
     worker activity. Check whether any caller relies on these IDs being unique (e.g. review
     record lookup by ID) — if so, this is a real correctness bug, not just style.

3. **Unbounded inbox/outbox growth — `inboxMap`/`outboxMap`**
   - `Map<string, CollaborationMessage[]>`, append-only, never trimmed or paginated. Check every
     read site (`getInbox`/`getOutbox` callers) for whether they cap what they consume (e.g.
     `.slice(-N)`) — if a caller feeds the full array into an LLM prompt or a rendered UI list
     without capping, that's a concrete, growing-over-session bug, not theoretical.

4. **Conflict resolution — `conflict_detector.ts`**
   - AutoGen has no dedicated contradiction-resolver either (verified during OSS research), so
     don't expect one here, but check whether `ConflictDetector` is actually *wired into* the
     delegation flow (called from `MissionExecutionOrchestrator` or `CollaborationEngine`) or is a
     standalone class nothing calls — an unused safety mechanism is worse than none, since it
     creates false confidence.

5. **Human-in-the-loop gating**
   - Check whether any worker message type maps to "requires CEO/operator approval before
     continuing" (an AutoGen `HandoffTermination`-equivalent), or whether the terminal CEO role is
     purely observational once a mission starts.

## Output format

For each finding: file:line, the real mechanism (or real absence of one) you verified by reading
the code, a concrete failure scenario specific to this platform (e.g. "Bob asks Charlie a security
question, Charlie's answer re-triggers the same question — nothing stops this"), and a minimal,
scoped fix suggestion (e.g. "add a round counter to `MissionExecutionOrchestrator`'s
QUESTION/ANSWER dispatch, cap at N, force re-plan on cap"). Don't propose a full LangGraph-style
rewrite unless explicitly asked — that's a separate, larger decision.
