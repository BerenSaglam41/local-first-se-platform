# ADR-0022: Real Team Dispatch for "Analyze My Existing Project"

## Status
Approved

## Context
Live-reported: the CEO gave Alice an existing project (a "trivia app") to analyze/review, and the
response felt fabricated — generic, plausible-sounding text with no real file access and no real
team involvement ("Alice geçici yalan cevaplar veriyor gibi, kimseye bir şey sormuyor, yani hiçbiri
yaptığı yok" — "Alice seems to give temporary/fake answers, doesn't ask anyone anything, meaning
none of them are actually doing anything").

Tracing this in `tui_app.tsx`'s conversational chat prompt confirmed the report was accurate, and
why: the prompt defined exactly **three** real actions — (1) general conversational answer, (2)
propose a **new** project → `[DECISION:LAUNCH_PROJECT: ...]` (real dispatch via
`ProjectLifecycleOrchestrator.runProject()`), (3) explicit "relay this question to the team" →
`[ASK_TEAM: ...]` (real per-worker dispatch, see ADR-0014). **"Analyze/review an existing project"
matched none of these** — it isn't proposing something new, and it isn't an explicit relay request.
With no real action defined for it, Alice had nothing to do but generate conversational text from
her own general knowledge, never reading a real file (her chat call's own `workspacePath` was never
set — see ADR-0020) and never involving Bob/Charlie/Diana/Eve at all. The help text itself
(`/help`'s own description of what SE-OS can do) never mentioned this capability either — it was
never designed, not a subtle bug.

## Decision
Added a fourth real action, `[ANALYZE_PROJECT: <path>]`, mirroring `ASK_TEAM`'s established real-
dispatch pattern but for project analysis specifically:
- The prompt's instructions now cover this case explicitly: if the CEO asks to analyze/review/
  inspect/evaluate an *existing* project and a real path was detected (via the same
  `extractExistingPaths()` mechanism ADR-0020 introduced), Alice ends her response with
  `[ANALYZE_PROJECT: <path>]` instead of describing findings herself. If no real path was detected,
  she is instructed to ask for the exact folder path first rather than proceeding as if she'd
  already looked at something.
- On detecting the tag, `tui_app.tsx` verifies the path genuinely exists (`fs.existsSync`) — an
  honest rejection message if not, never a fabricated analysis of something that isn't there — then
  dispatches one real `requestReasoning()` call **per real worker, all five, Alice included**,
  concurrently (the same concurrency guarantee `ASK_TEAM` already relies on: different `workerId`s
  never conflict under `ReasoningCoordinator`'s per-worker single-flight guard).
- Unlike the general chat call (ADR-0020's `additionalAccessPaths`, which only widens read access
  while keeping `cwd` at the SE-OS repo), each analysis call sets `context.workspacePath` to the
  real target directory itself — the whole point of this call is inspecting that directory, so it
  is the correct working directory for the worker's own file tools, not just an extra readable path.
- Each worker's system prompt reuses `getWorkerSpecialtyProfile(worker)` (the same real,
  role-specific briefing real mission execution already uses — see `worker_specialty_profiles.ts`),
  plus an explicit instruction to genuinely use file tools and cite real file/code evidence, never
  invent findings.
- Every real finding is recorded through `CollaborationEngine.sendMessage()`, the same durable-
  recording pattern `ASK_TEAM` established (ADR-0014) — visible in `teamDiscussion`,
  `workersInbox`, and the event store, not just this one chat turn's display text.

### Alternatives considered
1. **Have only Alice read the real files, without involving the rest of the team.** Rejected per
   explicit user preference: the complaint named both "fabricated answers" *and* "nobody asks
   anyone anything" — a single-worker fix would address the first but not the second.
2. **Keyword-match the user's message in code** (e.g. regex for "analiz", "incele", "review") to
   decide when to trigger analysis, instead of adding a model-driven tag. Rejected: this is the same
   reasoning ADR-0014 already used to prefer `ASK_TEAM`'s tag-based dispatch over any hardcoded
   phrase-matching — natural language has too many equivalent phrasings for a fixed keyword list to
   reliably cover, and the model already correctly infers intent from context once given the
   instruction and the tag to use.
3. **Reuse `additionalAccessPaths` (an extra readable directory, `cwd` unchanged) for analysis
   calls too**, instead of setting `workspacePath` to the target directory. Rejected for this
   specific case (unlike the general chat call in ADR-0020): a dedicated analysis task's entire
   purpose is inspecting that directory, so making it the actual working directory is more natural
   for the worker's own relative file operations than leaving `cwd` elsewhere and only widening
   what's readable.

## Consequences
- A CEO asking "bu projeyi analiz et" / "trivia app'imi incele" for a project at a real, named path
  now gets genuine, per-specialty findings from all five real workers, each grounded in files they
  actually read — not generic text from one model's general knowledge.
- Added `tests/v2/reliability/analyze_project_real_dispatch.test.ts`, mirroring
  `ask_team_real_dispatch.test.ts`'s own approach: exercises the real concurrent multi-worker
  dispatch mechanism with a shared real `workspacePath`, without going through the React/Ink UI
  layer (which this project's test suite does not render/drive directly).
- Requires a rebuild (`npm run build`) and TUI restart to take effect in an already-running
  session.
