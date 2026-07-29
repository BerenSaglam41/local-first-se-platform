---
name: token-audit
description: Audit SE-OS's real token/cost efficiency across ReasoningCoordinator, the CLI provider plugins, and OmpStatusLine's usage telemetry. Use when asked to check token waste, context bloat, or cost efficiency in this specific multi-agent platform.
---

# Token/Cost Audit — SE-OS

This is a project-specific audit, not a generic prompt review. Read the real code before reporting
anything — this project's own convention (see `docs/adr/ADR-0013-worker-telemetry-honesty.md` and the
`UNAVAILABLE`/`ESTIMATED`/`PROVIDER` source tagging in `src/v2/application/telemetry/token_usage.ts`)
is to never report a number that isn't backed by real data. Follow that convention in this audit too:
cite the file/line for every finding, and say "couldn't verify" rather than guessing.

## What to check, in order

1. **`src/v2/application/reasoning/reasoning_coordinator.ts` — `requestReasoning()`**
   - Does `request.context` carry unbounded conversation history, or is it re-derived fresh each
     call? Trace the actual caller (`src/v2/ui/tui/tui_app.tsx` `handleChatGoal`) to see what's
     really in `context` today — don't assume growth exists without checking.
   - The fallback loop (lines ~145-181) retries the *entire* prompt against every other
     `Reasoning`-capable plugin on failure, sequentially, with no cap on how many extra full
     LLM calls that can cost. Is there a per-request or per-session USD ceiling anywhere? (There
     wasn't as of the last audit — check `defaultPolicy` for `maxConcurrentRequests`/`maxTimeoutMs`
     but no cost field.)

2. **`src/v2/application/telemetry/token_usage.ts` — `estimateTokenUsage()`**
   - When a CLI provider doesn't emit structured usage JSON, this estimates **output tokens only**
     from response text length (`Math.ceil(text.length / 4)`) — input/prompt tokens are never
     estimated in that fallback path. Any usage total surfaced in `OmpStatusLine.tsx` for an
     `ESTIMATED`-source session is systematically undercounting real spend. Check whether this is
     still true and whether it's disclosed to the user (it should show the `~` marker already
     wired in `OmpStatusLine.tsx`).

3. **`src/v2/application/telemetry/telemetry_aggregator.ts` — the `usage` aggregation block**
   - Confirm the $0.005/1K token cost constant is still the one convention used everywhere (also
     in `execution_policy_engine.ts` / `cost_estimator.ts`) rather than drifting into multiple
     different assumed prices.

4. **`src/v2/application/collaboration/collaboration_engine.ts` — `inboxMap`/`outboxMap`**
   - These are plain `Map<string, CollaborationMessage[]>` that only ever `.push()`, never trim.
     If any worker conversation is long-running, every future reasoning call that reads a worker's
     inbox (e.g. `ChatTab.tsx`'s `getInbox` usage) re-sends a growing message history. Confirm
     whether anything actually feeds inbox contents back into an LLM prompt today, and if so,
     whether it's capped (grep for `.slice(-` near `getInbox`/`getOutbox` call sites first).

## Output format

For each finding: file:line, what you verified (quote the actual code), the real token/cost impact
if true, and a concrete, minimal fix — not a rewrite. If a suspected issue turns out to already be
handled (e.g. call sites already `.slice(-8)` the inbox), say so explicitly instead of flagging it.
