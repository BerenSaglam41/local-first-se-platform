# CEO Workforce Briefing Implementation Plan

**Goal:** Preserve real worker-to-worker collaboration while exposing only evidence-backed activity, decisions, risks, and executive summaries to the CEO.

**Architecture:** Workers continue using `CollaborationEngine` and the existing provider/runtime pipeline. `TelemetryAggregator` becomes the read model for a CEO-facing briefing: it derives active intent and completed responses from `WorkerStore`, and team discussion from real collaboration messages. TUI renders separate worker activity, team discussion, and CEO briefing sections; no fabricated dashboard data is introduced.

**Tech Stack:** TypeScript, Jest, Ink/React TUI, existing SQLite event/workforce stores.

## Global Constraints

- Do not expose hidden chain-of-thought; expose only provider-reported text and structured operational summaries.
- Do not invent worker status, decisions, risks, or messages when the source data is absent.
- Keep worker-to-worker collaboration enabled.
- Human CEO input remains routed through the existing orchestrator/Alice path, never directly to a worker inbox.
- Verify with focused tests, full TypeScript build, and the full Jest suite.

### Task 1: Add the CEO briefing read model

**Files:**
- Modify: `src/v2/contracts/itelemetry_aggregator.ts`
- Modify: `src/v2/application/collaboration/collaboration_engine.ts`
- Modify: `src/v2/application/telemetry/telemetry_aggregator.ts`
- Modify: `src/v2/kernel/kernel.ts`
- Test: `tests/v2/ceo_workforce_briefing.test.ts`

**Interfaces:**
- Add `TelemetryWorkerBriefing` and `TelemetryTeamMessage` to the telemetry contract.
- Add `workerBriefings` and `teamDiscussion` to `TelemetrySnapshot`.
- Add `CollaborationEngine.listRecentMessages(limit?: number): CollaborationMessage[]`.
- Inject the existing `CollaborationEngine` into `TelemetryAggregator`.

- [ ] Write failing tests proving a real completed worker response becomes a briefing, active work has an intent but no invented decision, and real collaboration messages are exposed as team discussion.
- [ ] Run `npx jest tests/v2/ceo_workforce_briefing.test.ts --runInBand` and confirm the new behavior fails because the read model is absent.
- [ ] Implement the contract, collaboration message projection, and telemetry projection using only `WorkerStore` and `CollaborationEngine` data.
- [ ] Run the focused test and confirm it passes.

### Task 2: Separate worker activity from CEO reporting in the TUI

**Files:**
- Modify: `src/v2/ui/tui/components/tabs/TerminalsTab.tsx`
- Modify: `src/v2/ui/tui/components/tabs/ChatTab.tsx`
- Test: `tests/v2/ceo_workforce_briefing.test.ts`

- [ ] Extend the focused tests to assert the UI-facing snapshot contains team discussion separately from the executive briefing and does not require direct worker chat.
- [ ] Replace the raw `TEAM MAILBOX` rendering with `TEAM DISCUSSION` plus `CEO BRIEFING` sections.
- [ ] Keep the selected worker’s real terminal tail visible under `WORKER ACTIVITY`, clearly labeled as raw provider/process output rather than thought.
- [ ] Replace copy implying the CEO talks directly to the team with CEO/CTO-orchestrated wording.
- [ ] Run the focused tests and TypeScript build.

### Task 3: Remove fake dashboard state from the execution path

**Files:**
- Modify: `dashboard/src/types/dashboard.ts`
- Modify: `dashboard/src/services/se_os_api.ts`
- Modify: `dashboard/src/components/AiSessionTerminal.tsx`
- Modify: `dashboard/src/App.tsx`
- Test: `dashboard/src/services/se_os_api.test.ts`

- [ ] Add a test proving the dashboard service does not claim live data while only using a static mock snapshot.
- [ ] Replace the implicit static-live behavior with an explicit real telemetry endpoint contract and an honest unavailable state when no backend endpoint is configured.
- [ ] Add CEO briefing and team discussion types/rendering without fabricating values.
- [ ] Run dashboard type-check/build and confirm the unavailable state is honest.

### Task 4: Full verification

- [ ] Run `npm run build`.
- [ ] Run `npm test -- --runInBand`.
- [ ] Inspect `git diff` and confirm no mock values were added to production telemetry or terminal output.
