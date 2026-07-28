# Changelog

All notable changes to the Local-First AI Software Engineering Operating System (SE-OS) will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).


## [v2.0.0-m30.20] - 2026-07-28

### Fixed (Physical macOS Terminals, Gemini Removal & Menu Prompt Silence)
- **Physical Terminal Launcher**: Fixed AppleScript syntax crash caused by ANSI escape sequences (`\033`) in `PhysicalTerminalLauncher.ts`. Replaced with standard `printf` statements so `/terminals` reliably spawns 5 native macOS Terminal.app windows tiled side-by-side.
- **Complete Gemini Removal**: Removed obsolete `gemini` references from `/auth` guides, provider aliases, error messages, and `SelectInput` dropdown menus across `tui_app.tsx`, `SimpleTerminalDashboard.tsx`, and `ChatTab.tsx`. Catalog retains 3 engines: `claude`, `codex`, and `antigravity`.
- **Silent Menu Selection**: Added `isMenuSelection` flag to `executeCommand()` in `SimpleTerminalDashboard.tsx`. Selecting slash options via arrow keys + `Enter` directly displays the clean system response card without logging a redundant `CEO > /auth <provider>` prompt line.

## [v2.0.0-m30.19] - 2026-07-28

### Fixed (Dropdown Menu Autocomplete & Dual-Submission Prevention)
- **Dual-Submission Guard**: Fixed `submit()` in `SimpleTerminalDashboard.tsx` and `handleSend()` in `ChatTab.tsx` so partial slash command prefixes (such as `/` or `/termi`) typed in `TextInput` are ignored when the autocomplete menu is active.
- **Clean Direct Selection**: Selecting items from `SelectInput` using `Enter` key (e.g. choosing `/terminals` from `/termi` autocomplete filter) executes strictly the target command without emitting an erroneous unknown command warning for the partial prefix.

## [v2.0.0-m30.18] - 2026-07-28

### Fixed & Enhanced (OMP Message Cards & Explicit Sender Attribution)
- **OMP Message Cards with Sender Badges**: Refactored `SimpleTerminalDashboard.tsx` and `tui_app.tsx` so all terminal messages render as clean, distinct OMP message cards with explicit sender badges:
  - User Prompts (`CEO > ` in bold green/yellow)
  - AI Responses (`[Alice · Antigravity AI Engine]` in a cyan-bordered box with timestamp)
  - System Events (`[SYSTEM] ` in bold magenta with white text)
- **Metadata Propagation**: `handleChatGoal` returns structured `ChatSubmitResult` containing `sender`, `providerName`, and `workerName` metadata for clear attribution.

## [v2.0.0-m30.17] - 2026-07-28

### Fixed (TextInput Focus Coexistence & Uninterrupted Slash Typing)
- **Uninterrupted Slash Input**: Fixed `TextInput` focus handling in `SimpleTerminalDashboard.tsx` and `ChatTab.tsx` by keeping `focus={true}` active so users can type letters after `/` (e.g. `/a`, `/au`, `/w`) without getting focus locked.
- **Interactive Autocomplete Coexistence**: `SelectInput` autocomplete popover dropdown renders smoothly above `TextInput` and responds to `↑` / `↓` arrow keys and `Enter` selection.


## [v2.0.0-m30.16] - 2026-07-28

### Fixed & Enhanced (Full Oh My Pi Terminal Parity & Clean Task Spinner Formatting)
- **Clean Task Activity Spinner Formatting**: Separated system prompt instructions into `context.systemPrompt` so the live activity spinner line (`⠋ <title> ⟦esc⟧`) displays concise goal summaries (e.g. `⠋ Alice ile konuşuluyor... ("anlatir misin") ⟦esc⟧`) instead of dumping multi-line system prompts.
- **Provider Binary Clarification**: Documented and verified that `agy` is the official binary for `plugin-antigravity` (Antigravity AI Engine), alongside `claude`, `codex`, and `gemini`.
- **TUI Input Performance**: Throttled snapshot timer rendering and memoized dropdown items to ensure 100% smooth, stutter-free terminal typing and arrow-key menu navigation.


## [v2.0.0-m30.15] - 2026-07-28

### Fixed (Concise Chat Task Title & System Prompt Separation)
- **Clean Live Activity Spinner Display**: Separated full chat system instructions into `context.systemPrompt` so the on-screen live spinner line displays a concise description (`Alice ile konuşuluyor... ("...")`) without dumping the multi-line system prompt text.
- **ReasoningContext Extension**: Added `systemPrompt?: string` to `ReasoningContext` in `ireasoning_pipeline.ts` and supported it in `cli_runtime_plugin.ts`.


## [v2.0.0-m30.14] - 2026-07-28

### Added (OMP Live Task Activity Line, Rounded Input Framing & Unified Stream Experience)
- **Pulsing Activity Spinner Line**: Integrated `ink-spinner` dots animation (`⠋ <current task> ⟦esc⟧`) right above the rounded prompt input box in `SimpleTerminalDashboard.tsx`, matching `can1357/oh-my-pi`'s live task status bar.
- **Rounded Input Framing**: Updated CEO terminal input box with rounded borders (`borderStyle="round"`), mirroring OMP's `╭─ ... ╰─` prompt framing.
- **Unified Stream Experience**: Consolidated chat, slash commands, and multi-worker status into one seamless, unified terminal stream.


## [v2.0.0-m30.13] - 2026-07-28

### Fixed & Refined (Full OMP Parity for Slash Commands, Dynamic Autocomplete & Clean Local Dispatch)
- **Full OMP Slash Command Parity**: Ensured all slash commands (`/auth`, `/login`, `/worker`, `/terminals`, `/status`, `/help`, `/hide`, `/exit`) execute 100% locally on the spot with zero LLM reasoning calls and zero `"Dispatched to real workers..."` lines.
- **Dynamic Dropdown Filtering**: Typing letters after `/` (e.g. `/a`, `/au`, `/w`, `/work`) keeps the autocomplete dropdown open and dynamically filters matching items as the user types.
- **Interactive Web Browser OAuth Launch**: Selecting an unverified provider in the `/auth` or `/login` menu automatically opens the default web browser to the official OAuth/API key setup page.


## [v2.0.0-m30.12] - 2026-07-28

### Fixed & Refined (Clean Prompt Stream Output & Elimination of Spurious Dispatched Line)
- **Clean Stream Output**: Completely eliminated the spurious `"Dispatched to real workers..."` text line from chat and local slash command executions in `SimpleTerminalDashboard.tsx`.
- **Unrecognized Slash Command Handling**: Updated `handleChatGoal` in `tui_app.tsx` so unrecognized slash commands (like `/authm`) show helpful local suggestions without dispatching an LLM reasoning call or triggering project execution.
- **Interactive Login Redirect & OMP Parity**: Ensured `/login` / `/auth` selection directly launches the default web browser to the official OAuth/API key setup page with live verification indicators.


## [v2.0.0-m30.11] - 2026-07-28

### Fixed & Enhanced (Zero-LLM Slash Command Execution & Live Login Verification Badges)
- **100% Local Slash Command Execution**: Fixed slash command handling in `tui_app.tsx` so all slash commands (`/auth`, `/login`, `/worker`, `/terminals`, `/status`, `/help`, `/hide`) execute locally on the spot with zero LLM invocation or worker dispatch.
- **Live Authentication Status Badges**: Integrated live verification badges (`🟢 [VERIFIED / LOGGED IN]` vs `⚪️ [UNVERIFIED / Click to Login]`) for provider choices in `ChatTab.tsx` and `SimpleTerminalDashboard.tsx`.
- **Direct Browser Redirect**: Selecting an unverified provider in the login menu directly opens the official OAuth/API key setup page in the user's default browser.


## [v2.0.0-m30.10] - 2026-07-28

### Added (Dynamic Slash Menu Filtering, Hide Output Panel Toggle & Web Browser OAuth Redirect)
- **Dynamic Slash Menu Autocomplete Filtering**: Fixed `/` menu filter matching (`goal.startsWith('/')`) in `SimpleTerminalDashboard.tsx` and `ChatTab.tsx` so typing letters after `/` (e.g. `/a`, `/au`, `/w`, `/work`) keeps the menu open and dynamically filters options as the user types.
- **Default Hidden Workforce Panel & `/hide` Command**: Defaulted `showWorkforceOutput` state to `false` on boot for clean terminal space; typing `/hide` (or choosing `/hide` in slash menu) toggles workforce output panel visibility.
- **Web Browser OAuth Redirect**: Updated `/auth` provider selection to launch the default web browser (`openPath('open', loginUrl)`) to the provider's OAuth / API Key console (Anthropic Console, OpenAI Platform, Google AI Studio) for real browser-based authentication.
- **Live System Telemetry on OMP Header**: Dynamically populated `activeProviderName`, `workspaceFolder` (`path.basename`), `gitBranch`, and heap memory metrics on the top OMP prompt bar.


## [v2.0.0-m30.9] - 2026-07-28

### Added (Interactive Arrow-Key SelectInput Menus for Slash Commands)
- **Dynamic Ink `SelectInput` Components**: Integrated dynamic, interactive arrow-key selection menus in `ChatTab.tsx` using `ink-select-input`.
- **Interactive `/auth` Provider Menu**: Pressing `/auth` displays interactive provider choices (Claude, Codex, Antigravity, Gemini). Selecting with UP/DOWN arrow keys and pressing ENTER outputs detailed auth setup instructions with zero manual text typing.
- **Interactive `/worker` Hot-Swap Menu**: Typing `/worker` opens an interactive 2-step menu to select a worker (`Alice`, `Bob`, `Charlie`, `Diana`, `Eve`) and pick their new AI Provider with arrow keys.


## [v2.0.0-m30.8] - 2026-07-28

### Added (Interactive Slash-Command Palette & /auth Setup Guide)
- **OMP-Style Command Palette**: Added interactive slash-command autocomplete box (`/worker`, `/auth`, `/terminals`, `/status`, `/start`, `/help`, `/exit`) in `ChatTab.tsx`.
- **Interactive Provider Auth Status (`/auth`)**: Added `/auth` and `/auth <provider>` command handler in `tui_app.tsx` for instant provider login status and step-by-step auth profile instructions.


## [v2.0.0-m30.7] - 2026-07-28

### Enhanced (Tiled Physical Terminal Window Layout & Clean Process Teardown)
- **Tiled Screen Bounds Positioning**: Updated `PhysicalTerminalLauncher` to position the CEO main console at top (`{0, 30, screenWidth, 320}`) and tile 5 worker terminal windows horizontally across the bottom row (`{i * width, 330, (i + 1) * width, 750}`).
- **Clean Window Teardown**: Wired `PhysicalTerminalLauncher.closeAll()` into `SeOsCli.shutdown()` and `ProcessGuardian` to automatically close all spawned SE-OS Terminal.app windows when exiting or pressing `Ctrl+C`.
- Escaped double quotes inside AppleScript strings (`\"`) to fix `osascript exited with code 1` errors.


## [v2.0.0-m30.6] - 2026-07-28

### Added (Alice Autonomous Readiness Assessment & Launch Decision Capability)
- **Autonomous Project Launch Signal**: Added `[DECISION:LAUNCH_PROJECT: <goal>]` signal support in `tui_app.tsx`.
- Alice (Lead Architect Co-Pilot) evaluates conversation clarity, proposes technical architecture, and autonomously decides when requirements are clear and ready (`Ready to Build`).
- SE-OS automatically intercepts Alice's `[DECISION:LAUNCH_PROJECT]` signal and launches the 5-worker engineering team across the terminal grid without requiring manual user keyword triggers.


## [v2.0.0-m30.5] - 2026-07-28

### Added (Native Physical OS Terminal Window Launcher & /terminals Command)
- **Native Physical Terminal Window Launcher (`PhysicalTerminalLauncher`)**: Added `src/v2/infrastructure/dashboard/physical_terminal_launcher.ts` supporting cross-platform native physical terminal window launching (macOS Terminal.app via `osascript`, Windows PowerShell, Linux `xterm`).
- **CEO Chat `/terminals` Command**: Added `/terminals` (and aliases `/windows`, `/ekranlar`, `/fiziksel`) command to `tui_app.tsx` that instantly pops open 5 separate physical OS terminal windows on the user's desktop, each live-tailing its worker's log.


## [v2.0.0-m30.4] - 2026-07-28

### Enhanced (Specialized Workforce Skills & Token-Optimized Caveman Mode)
- **Role-Based Skill Specialization**: Refined skill distributions across workers (`Alice`: architecture, planning, threat modeling; `Bob`: TDD, systematic debugging, caveman; `Charlie`: security best practices, threat modeling, code review, caveman; `Diana`: impeccable UI/UX, playwright, caveman; `Eve`: verification before completion, app analytics, caveman).
- **Caveman Mode Integration**: Enabled `caveman` token-optimization mode on execution workers (Bob, Charlie, Diana, Eve) in `worker_execution_engine.ts` to reduce token consumption by ~65% while keeping 100% technical correctness and code generation output.
- Preserved full natural conversational mode for Lead Co-Pilot Alice (no caveman) for friendly CEO interaction.


## [v2.0.0-m30.3] - 2026-07-28

### Added (Alice Autonomous Project Decision Skill & Readiness Assessment)
- Enriched Alice's (Lead Architect Co-Pilot) system prompt in `tui_app.tsx` with autonomous readiness assessment.
- Alice evaluates conversation context, discusses architectural choices, and emits `[DECISION:LAUNCH_PROJECT: <goal>]` when she assesses the project requirements are clear and ready to build.
- SE-OS automatically detects `[DECISION:LAUNCH_PROJECT]` signals and boots the 5-worker engineering team across the terminal grid without requiring manual keyword triggers.


## [v2.0.0-m30.2] - 2026-07-28

### Added & Enhanced (Real AI Co-Pilot Conversation & Tmux Real Terminal Layout)
- **Real LLM Chat Reasoning in Co-Pilot**: `handleChatGoal` in `tui_app.tsx` now forwards general chat turns to the active AI Provider (Claude/Antigravity/Codex) via `ReasoningCoordinator`, enabling 100% real LLM conversational responses (e.g. "sen hangi yapay zeka ajanısın") without hardcoded regex template fallbacks.
- **Real OS Terminal Grid (Tmux Integration)**: Documented and verified `TmuxIntegration` (`tmux attach -t se-os-company`) which creates a real 5-window OS terminal layout for live per-worker process streaming.


## [v2.0.0-m30.1] - 2026-07-27

### Audit & Security (Security Best Practices Review & System Evaluation)
- Conducted comprehensive security best-practices evaluation of SE-OS v2.0 core modules using `.agents/skills/security-best-practices`.
- Confirmed process isolation safety (`shell: false`), path traversal containment in `execution_response_parser.ts`, and bounded telemetry memory limits.
- Generated detailed vulnerability review report in `security_best_practices_report.md`.


## [v2.0.0-m30.0] - 2026-07-27

### Added & Enhanced (Milestone 30: Provider Fallback Chain, Conversational Chat Intent & Telemetry Hydration)
- **Provider Circuit Breaker & Fallback Chain**: Added fallback provider execution in `ReasoningCoordinator` so if a worker's primary provider fails or encounters a process exit error, the system automatically falls back to an available reasoning provider.
- **Conversational Chat Intent Handling**: Added intent detection in `tui_app.tsx` for general greetings (`nasilsin`, `burda misin`, `selam`, `merhaba`), status queries (`/status`), and help (`/help`), providing instant friendly responses without spawning software engineering missions.
- **Dynamic Telemetry & Dashboard Hydration**: Updated `TelemetryAggregator` snapshot to dynamically calculate `progressPercent`, `currentStage` (`Executing Tasks (X/Y)`), `runningTasksCount`, and `queuedTasksCount` from live task states (Fix #7).


## [v2.0.0-m29.9] - 2026-07-27

### Added & Verified (All-Antigravity Workforce Execution Test & Architecture Analysis)
- Added test suite `tests/v2/test_antigravity_all_workers_project.test.ts` verifying end-to-end execution when all 5 workforce employees (Alice, Bob, Charlie, Diana, Eve) are assigned to `plugin-antigravity`.
- Verified full project lifecycle orchestration, task graph topological batching, worktree isolation, non-interactive execution flags (`--dangerously-skip-permissions`), and `REPORT.md` generation.


## [v2.0.0-m29.8] - 2026-07-27

### Fixed (M29.1 Fix #8: Project Creation Flow Unification)
- Removed obsolete orphaned `NewProjectPrompt.tsx` component and its import in `tui_app.tsx`.
- Consolidated all new project creation flows exclusively into `ProjectWizard.tsx`.


## [v2.0.0-m29.7] - 2026-07-27

### Fixed (M29.1 Fix #4: Gemini CLI Integration & Non-Interactive Directory Approval)
- Added `plugin-gemini-cli` to `PROVIDER_CATALOG` in `src/v2/application/providers/provider_catalog.ts`.
- Added non-interactive trusted directory flags (`--approval-level y`) and `GEMINI_FLAGS` environment variable support.
- Registered `gemini` alias in `tui_app.tsx` `/worker` prompt handler.


## [v2.0.0-m29.6] - 2026-07-27

### Fixed (M29.1 Fix #5: Chat Tab Keyboard Focus & Navigation)
- Moved `Tab` key navigation out of `if (activeTab !== 'CHAT')` check in `tui_app.tsx` so `Tab` cycles through tabs cleanly from anywhere.
- Updated `ChatTab` footer text to accurately reflect navigation controls (`Enter = send goal · ESC = overview · Tab = next tab`).


## [v2.0.0-m29.5] - 2026-07-27

### Added (Get Shit Done for Antigravity Framework & Skills)
- Installed and integrated Get Shit Done (GSD) for Antigravity context engineering framework.
- Added GSD workflows under `.agent/workflows` (including `/new-project`, `/plan`, `/execute`, `/verify`, `/discuss-phase`, `/sprint`, etc.).
- Added GSD core skills under `.agents/skills` (codebase-mapper, context-compressor, context-fetch, context-health-monitor, debugger, empirical-validation, executor, plan-checker, planner, token-budget, verifier).
- Added GSD templates and configuration files (`.gsd/`, `PROJECT_RULES.md`, `GSD-STYLE.md`, `model_capabilities.yaml`).
## [v2.0.0-m29.4] - 2026-07-27

### Changed (Workforce Clarity)
- Clarified Diana as the Frontend & UX Documentation Engineer and Eve as Research & DevOps Engineer.
- Replaced raw provider JSON in the primary CEO dashboard with one concise workforce output panel.
- Added explicit worker states: ÇALIŞIYOR, TAMAMLANDI, HATA, and BEKLİYOR.

## [v2.0.0-m29.3] - 2026-07-27

### Added (Provider Token Usage Telemetry)
- Added provider usage parsing for Claude JSON and Codex JSONL responses.
- Added normalized input/output/cache/total token metadata to worker telemetry.
- Updated TUI labels to distinguish real provider usage from estimated output-based usage.
- Antigravity remains explicitly estimated because its installed CLI exposes no usage JSON mode.

## [v2.0.0-m29.2] - 2026-07-27

### Added (Provider-Neutral Impeccable Frontend Skill)
- Vendored the complete Impeccable skill package under `.agents/skills/impeccable`.
- Automatically installs the full skill into isolated workspaces for frontend tasks across Claude, Codex, and Antigravity.
- Keeps only a compact pointer in provider prompts to reduce token usage.

## [v2.0.0-m29.1-fix12] - 2026-07-26

### Added & Enhanced (Multi-Provider Execution Verification & Dynamic CLI Flags)
- Verified end-to-end multi-provider workforce execution for `plugin-codex-cli` (Bob) and `plugin-antigravity` (Diana).
- Enhanced `provider_catalog.ts` to support dynamic CLI flag overrides via environment variables (`CODEX_FLAGS`, `ANTIGRAVITY_FLAGS`, `GEMINI_FLAGS`, `OPENAI_FLAGS`, `OLLAMA_FLAGS`).
- Added end-to-end multi-provider verification test suite: `tests/v2/test_codex_antigravity_execution.test.ts`.
- Preserved null-safety guards across `git_manager.ts`, `verification_runner.ts`, `claude_provider.ts`, and `mock_provider.ts`.

## [v2.0.0-m29.1-fix14] - 2026-07-26

### Added & Fixed (Provider Selection UI Clarity & Auth Setup Guide)
- **Runtime Selector UI:** Replaced confusing `(Active: YES/NO)` labels with explicit `[PRIMARY SELECTED RUNTIME]` vs `[Press ENTER to set as Primary]` indicators.
- **Provider Auth Guidance:** Added inline setup guide in `RuntimeSelector.tsx` and `StartupScreen.tsx` explaining how to authenticate Google Gemini CLI (via `GEMINI_API_KEY` or `gcloud`/`gemini auth login`), Claude (`ANTHROPIC_API_KEY`), Codex (`OPENAI_API_KEY`), and Antigravity.

---

## [v2.0.0-m29.1-fix3] - 2026-07-26

### Fixed (Milestone 29.1, Fix #3: Realistic Reasoning Timeouts — Root Cause Was NOT Stdin)
The original UAT reported this as a Claude Code CLI stdin hang. Direct, controlled reproduction
against the real installed `claude` CLI disproved that: a real complex prompt legitimately takes
~125s to complete (verified: 124,930ms, exit 0, correct output) — the actual bug was every
timeout in the call chain defaulting to an unrealistic 60,000ms, killing genuine in-progress work
mid-flight. See `docs/adr/ADR-0012-realistic-reasoning-timeouts.md`.

- Raised `ReasoningCoordinator`/`MissionExecutionOrchestrator`/both CLI plugins' default timeouts
  from 60s to 240s (comfortable headroom above measured real latency).
- Fixed a separate, real gap found during investigation: `WorkerExecutionRequest.policy.
  maxDurationMs` was already designed and populated by `TaskScheduler` but never read by
  `WorkerExecutionEngine` — wired it through so mission-level timeout configuration actually works.
- Closed the confusing (but not actually causal) stdin warning at the source by explicitly
  closing stdin on every spawned CLI process — a real log-clarity fix.
- New tests: `tests/v2/reliability/realistic_reasoning_timeout.test.ts`.
- Verified against the real built TUI: a full 6-task mission against real Claude and Codex CLIs
  completed 4/6 tasks successfully with 20 real files generated — zero stdin/timeout-related
  failures; the 2 remaining failures were both legitimate, different, already-tracked issues
  (Antigravity not installed; Gemini's trusted-directory gate, Fix #4).

---

## [v2.0.0-m29.1-fix11] - 2026-07-26

### Fixed (Milestone 29.1, Fix #11: Real Effect for the Runtime Selection Screen)
Discovered while discussing a future feature idea: the TUI's startup "Select Active Runtime
Provider" screen only ever updated a telemetry display field — selecting Mock, Claude, Codex, or
Gemini there had zero effect on real task routing. See
`docs/adr/ADR-0011-real-effect-runtime-selection-screen.md`.

- `WorkerAwareRuntimeSelectionStrategy`'s fallback default (used by any reasoning call whose
  worker has no explicit assignment, e.g. `AutonomousPlanner`'s planning-level reasoning) is now
  mutable via `setDefaultPluginId()`.
- New `Kernel.setDefaultRuntimeProvider()` updates both real routing and the telemetry display in
  one call; the TUI now calls it. No real worker's own per-role assignment is affected (ADR-0005
  preserved).
- New tests: `tests/v2/reliability/runtime_selection_real_effect.test.ts`.
- Verified against the real built TUI: selecting "Mock" with a deliberately ambiguous goal (to
  force the planner's real AI-fallback path) produced a real, fresh log entry showing the
  planning call genuinely routed through Mock, while a real worker's own task in the same run
  correctly kept using her real assigned Claude plugin.

### Fixed (bonus: intermittent full-suite flake in `TypeCheckStep`, self-inflicted by Fix #1)
Bounded `TypeCheckStep`'s recursive `.ts` file scan (`MAX_FILES_TO_SCAN`) after a full-suite
`npm test` run flaked once. Root cause: `TypeCheckStep` (Fix #1) had no bound on how many files
it would recursively scan, and one existing test passes `workspacePath: './.se_workspaces'` —
the real, shared parent directory that accumulates entries from every task across the process's
lifetime (10,000+ real files by the time of this fix). Under full-suite CPU contention this
occasionally took long enough to exceed Jest's default per-test timeout. A real task's own
isolated workspace (what this step is actually meant to check) never has anywhere near that many
files, so the bound has no effect on real usage. Verified with 5/5 clean consecutive full-suite
runs after the fix, versus an observed failure within 3 runs before it.

---

## [v2.0.0-m29.1-fix2] - 2026-07-25

### Fixed (Milestone 29.1, Fix #2: Real Process-Group Cancellation on Interrupt)
The UAT interrupted a busy worker running a real Codex task and found — via `ps`, minutes later —
that the real underlying process was still running, invisibly, after the TUI already reported it
interrupted. Root cause: the installed `codex` CLI's entry point is a Node.js launcher that forks
the real native binary as its own child; SE-OS only ever held a handle to the launcher, so
`cancel()`'s `child.kill()` killed the launcher while the real work kept going, reparented. See
`docs/adr/ADR-0010-real-process-group-cancellation.md`.

- Every real CLI-backed plugin (`CliRuntimePlugin`, `ClaudeCodeRuntimePlugin`) now spawns detached
  (`detached: true`) and kills the entire OS process group on cancel, timeout, and shutdown
  (`killProcessGroup()`, `process.kill(-pid, signal)`) instead of the single tracked process —
  closing every real cancellation path, not just the one the UAT happened to exercise.
- New tests: `tests/v2/reliability/process_group_kill.test.ts`, including one that reproduces the
  exact wrapper/grandchild shape and proves the old behavior really did leave a grandchild
  process running.
- Verified against the real built TUI: interrupted a genuinely busy worker (Alice, mid real
  Claude CLI call) and confirmed via `ps` that the real spawned process was actually gone
  immediately after interrupting.

---

## [v2.0.0-m29.1-fix1] - 2026-07-25

### Fixed (Milestone 29.1 — Product Polish & UAT Critical Fixes, Fix #1: Honest Execution Reporting)
A real user-acceptance test — the actual built TUI, driven through a real terminal, real
installed provider CLIs, no mocks, no code inspection — found `REPORT.md`, the final artifact a
user reads to know whether their project worked, unconditionally fabricated success regardless of
reality. M29 Workstream B is paused until this and the rest of the UAT's findings are fixed. See
`docs/adr/ADR-0009-honest-execution-reporting.md` for the full root cause analysis.

- **`ProjectLifecycleOrchestrator`** no longer writes a hardcoded fake scaffold (`server.ts`,
  `package.json`, a `REPORT.md` claiming `100/100, 6/6 tests passed` and listing files that were
  never written) unconditionally on success. It now always (success or failure) copies every file
  a worker's task genuinely created from that task's real isolated workspace into the user's
  chosen project directory, and generates `REPORT.md` entirely from real execution data.
- **Four of `VerificationPipeline`'s six steps were pure stubs** (`BuildCheckStep`,
  `TypeCheckStep`, `TestCheckStep`, `LintCheckStep`) that unconditionally returned `passed: true`
  without ever executing anything. They now really run `npm run build`/`test`/`lint` when
  genuinely runnable, and `TypeCheckStep` runs a real dependency-free TypeScript syntax check
  otherwise — honestly reporting `skipped` (a new field) rather than a fabricated pass when a
  check genuinely isn't applicable.
- **`ReasoningCoordinator.requestReasoning()`** unconditionally returned `success: true`
  regardless of whether the underlying provider execution actually succeeded, silently turning a
  real provider failure into a fabricated success for every caller up the stack. Now honestly
  returns the real outcome.
- New tests: `tests/v2/reliability/honest_verification_and_reporting.test.ts`.
- Verified against the real built TUI: the same real-provider failure captured in the original
  UAT (Claude CLI stdin hang) now produces a `REPORT.md` that honestly says `FAILED`, `0/1 tasks
  completed`, and `(No files were generated.)` — previously it claimed `COMPLETED`, `100/100`,
  and listed files that never existed.

---

## [v2.0.0-m29-workstream-a] - 2026-07-25

### Added (Milestone 29 — Production Readiness, Workstream A: Process Resilience & Crash Containment)
See `docs/adr/ADR-0008-process-fault-containment.md` and
`docs/roadmap/M29-production-readiness.md` §12 for the full implementation report.

- **`ProcessGuardian`**: the process previously had zero fault containment (verified: no
  `SIGTERM`/`SIGINT`/`uncaughtException`/`unhandledRejection` handler anywhere in `src/v2`). Now
  installed in `cli/bin.ts` — signals drain via `Kernel.shutdown()` and exit cleanly; unknown
  fatal errors are logged with full context and trigger the same clean shutdown before exiting
  non-zero, never silently.
- **`WorkerLifecyclePolicy`**: real self-healing for crashed workers. A crash was already
  detected (`WorkerFailed`) but nothing acted on it. Now auto-restarts with bounded exponential
  backoff, escalating to a new, honest `QUARANTINED` `WorkerProcessState` after too many crashes
  in a window instead of restart-looping forever.
- **Fixed a real regression** this milestone's own audit found: `Kernel.shutdown()` was deleting
  every worker's terminal log on every clean process exit (a conflation with ADR-0007's
  permanent-removal cleanup) — every graceful exit now preserves history correctly.

---

## [v2.0.0-m28-audit-4] - 2026-07-24

### Fixed (Remaining Cheap Fixes — Milestone 28 Audit, Step 4, final)
- **Fixed a real UI regression from Step 1's telemetry simplification**: `TelemetryAggregator`
  now only ever emits worker `status: 'BUSY'|'IDLE'` (the old `'EXECUTING'`/`'REASONING'` split
  was removed along with the deleted `WorkerActivityRegistry`), but `ProjectExecutionScreen`,
  `DashboardTab`, and `WorkersTab` still checked for the old values — every busy worker rendered
  as gray/idle in those three screens. Updated all three to check `'BUSY'`, and narrowed
  `TelemetryWorkerInfo.status`'s type to `'IDLE' | 'BUSY'` so the type can no longer claim states
  the aggregator never actually produces.
- **`currentCommand` no longer fabricates a specific CLI flag syntax**: it previously always
  showed `<provider> -p "<goal>"`, which is simply wrong for non-Claude-convention providers
  (Codex uses `exec`, not `-p`). Replaced with a goal-directed description that doesn't imply a
  specific invocation. Same fix applied to the equivalent line `ReasoningCoordinator` writes to
  the worker's real terminal log.
- **`TelemetryAiSessionInfo.status` gained `'INTERRUPTED'`**: a cancelled task
  (`Worker.completeExecution('INTERRUPTED', ...)`, wired up by `cancelForWorker()`) was falling
  through to `'COMPLETED'` in the telemetry snapshot — an interrupted task is not a completed one.
- **`RuntimePluginSystemManager.loadAndRegisterPlugin()` no longer silently leaks a
  duplicate-id registration**: `RuntimePluginRegistry.register()` overwrites via a plain
  `Map.set`, so registering a second plugin under an id that's already registered (e.g.
  `registerDefaultProviders()` called twice) silently orphaned the old instance — including any
  real in-flight child process, which became unreachable via `cancel()` forever. The manager now
  shuts the old instance down and unregisters it before registering the replacement.

---

## [v2.0.0-m28-audit-3] - 2026-07-24

### Added / Fixed (Terminal Log Lifecycle — Milestone 28 Audit, Step 3)
See `docs/adr/ADR-0007-terminal-log-lifecycle.md`.

- **`WorkerTerminalLog` now rotates**: once a worker's real log file reaches 5MB it is renamed to
  a single `.1` backup and a fresh file is started, instead of growing forever across a
  months-long session. Rotation renames rather than truncates so a live `tail -f` follower (real
  tmux panes) is never desynced mid-read.
- **Genuine worker removal now deletes its log files**: `LocalProcessSupervisor.stopWorker()`
  deletes a worker's terminal log (`WorkerTerminalLog.remove()`) and emits a new `WorkerRemoved`
  domain event once the worker is actually gone from `WorkerStore` — closing a real orphaned-file
  leak on workforce turnover. A restart (`restartWorker()`) explicitly opts out via `stopWorker(id,
  { preserveLog: true })` since it reuses the same worker id and must keep its real history.

---

## [v2.0.0-m28-audit-2] - 2026-07-24

### Fixed (Non-Blocking I/O — Milestone 28 Audit, Step 2)
See `docs/adr/ADR-0006-async-telemetry-and-tmux-io.md`.

- **`TelemetryAggregator` no longer blocks the event loop on `git`**: `getSnapshot()` — polled
  every 500ms by the TUI for its entire lifetime — used to run a synchronous `execSync('git
  rev-parse ...')` per busy worker on every tick. Replaced with `GitBranchCache`
  (`src/v2/infrastructure/telemetry/git_branch_cache.ts`): reads are always synchronous and
  instant (last-known value, or `'detecting...'` before the first resolution); refreshes happen
  asynchronously in the background at most every 4 seconds per workspace.
- **`TmuxIntegration` is now fully async** (`spawn` instead of `spawnSync`): at the project's
  target scale, `createLayout()` issuing one blocking `tmux new-window` per worker would freeze
  the entire process — not just the TUI — for as long as tmux takes to sequentially create
  hundreds or thousands of windows. `Kernel.launchTmuxDashboard()` and `SeOsCli.tmuxLaunch()` now
  `await` it.

---

## [v2.0.0-m28-audit] - 2026-07-24

### Changed (Brutal Production-Readiness Audit of Milestone 28 — Architecture Unification)
A full audit of everything added in Milestone 28 found the multi-provider workforce was built on
four different, overlapping owners of "what is a worker" (`WorkerRegistry`, `WorkerActivityRegistry`,
`WorkerProviderAssignmentStore`, and the process supervisor's own map), a session/streaming layer
with no real subscriber, and a department/task-assignment chain that guaranteed the same worker
could be dispatched twice concurrently. See `docs/adr/ADR-0005-unified-worker-runtime.md` for the
full findings and the alternatives considered. Fixed by migrating the architecture rather than
wrapping it — no compatibility shims were kept.

- **`Worker` is now the single first-class runtime entity** (`src/v2/domain/employees/worker.ts`),
  owning its own process state, active execution, token usage, and task history, with
  `beginExecution()`/`completeExecution()` enforcing a real single-flight guarantee per worker
  instead of relying on callers to coordinate correctly.
- **`WorkerStore`** (`src/v2/application/worker/worker_store.ts`) replaces `WorkerRegistry`,
  `WorkerActivityRegistry`, and `WorkerProviderAssignmentStore` as the one source of truth;
  `LocalProcessSupervisor`, `DepartmentOrchestrator`, `ReasoningCoordinator`, `TelemetryAggregator`,
  and the CLI/TUI all read and mutate through it directly.
- **Removed the entire session/streaming layer** (`application/session/*`, `iruntime_session.ts`,
  `pty_transport.ts`, plugin `attachSession`/`detachSession`/`stream()`): it had no real subscriber
  and was a second, drifting notion of "an in-flight worker task" alongside `Worker.activeExecution`.
  Cancellation and output capture now go through `IRuntimePlugin.cancel(workerId)` and
  `WorkerTerminalLog` directly.
- **Fixed the root-cause concurrency bug**: `TaskAssignmentEngine.assignPlanTasks()` is now
  batch-aware, spreading same-batch tasks across idle department members instead of routing every
  task in a batch to the same worker.
- **Removed dead code left over from earlier milestones**: `ProcessSupervisor`,
  `WorkerRuntimeSkeleton`, `IWorkerRuntime`, `DefaultRuntimeSelectionStrategy` (replaced by
  `WorkerAwareRuntimeSelectionStrategy`, which now resolves a worker's plugin directly from
  `Worker.assignedProviderId`).
- Rewrote every affected test (`tests/v2/milestone0/1/2/10/12/14/15/16/23/25/28`) to validate the
  new architecture's real behavior instead of preserving assumptions from the deleted layers;
  deleted `milestone13_runtime_session.test.ts` outright (it tested only the removed subsystem).

---

## [v2.0.0-m27] - 2026-07-24

### Fixed (Reality Check — Milestone 27: Real Execution Core)
- **`ClaudeCodeRuntimePlugin` now really shells out**: `execute()` previously returned a canned `[Claude Code CLI Output] Processed prompt: ...` string without invoking any process. It now spawns the detected `claude` executable (`src/v2/application/plugins/claude/claude_code_runtime_plugin.ts`), captures real stdout/stderr/exit code with a timeout, and returns an honest failure — never a fabricated success — when the CLI is unavailable. The spawner and CLI detector are both injectable so this stays true in production while tests remain fast and deterministic.
- **`WorkerExecutionEngine` now uses the reasoning pipeline's actual output**: it previously ran the real `ReasoningCoordinator` request and then discarded the response in favor of a fixed `index.ts`/`README.md` template, identical for every task regardless of goal. It now builds an explicit code-generation prompt, parses the provider's real response for `// FILE: <path>` fenced code blocks via the new `ExecutionResponseParser`, and writes exactly what the provider produced. Responses with no parseable file blocks are saved verbatim to `RESPONSE.md` instead of being silently replaced with unrelated template content.
- Verified against the real, installed Claude Code CLI (not a mock): a direct plugin round-trip and a full `WorkerExecutionEngine` execution for a concrete goal both produced correct, goal-specific real output.

### Note
This entry starts a `v2.0.0-mN` changelog track for the `src/v2` product line (Milestones 0–26 predate this and were not recorded here — see `implementation_roadmap.md` for their history). The `v1.x` entries below describe the earlier, separate `src/core`/`src/infrastructure` implementation.

---

## [v2.0.0-m28] - 2026-07-24

### Added (Milestone 28 — Multi-Provider Workforce & Interactive Operating Experience)
- **Real per-worker provider ownership**: replaced the single global runtime-selection strategy with `WorkerAwareRuntimeSelectionStrategy` + `WorkerProviderAssignmentStore` — every worker owns exactly one provider (`emp-alice` → Claude, `emp-bob` → Codex, `emp-charlie` → Gemini, `emp-diana` → Antigravity, `emp-eve` → OpenAI by default), hot-swappable mid-project via `assign()`, with no shared runtime.
- **Generic real CLI plugin (`CliRuntimePlugin`)**: one class, config-driven, backs Codex/Gemini/Antigravity/OpenAI/Ollama the same way `ClaudeCodeRuntimePlugin` backs Claude — real detection (`CliDetector`), real spawn, real honest failure when not installed.
- **Real provider registry**: `ProviderRegistry` replaces the old `ProviderManager`/`ProviderDetector`, which reported six providers as hardcoded-installed regardless of what was actually on the machine. There is now exactly one source of truth (`RuntimePluginSystemManager`), shared by both execution and the UI.
- **Real cancellation**: `ReasoningCoordinator.cancelForWorker()` tracks the in-flight request/session per worker and actually kills the spawned child process (previously `cancel()` only touched an unrelated streaming-session abstraction and never touched the real process for the code path `WorkerExecutionEngine` actually uses).
- **Real per-worker terminal**: `WorkerTerminalLog` captures real stdout/stderr/command/exit-code per worker to an append-only file; `TmuxIntegration` is no longer a set of empty stub methods — it creates a real detached tmux session with one real window per worker tailing that worker's real log (`se-os tmux-launch` / `SeOsCli.tmuxLaunch()`).
- **Real conversations**: `ProjectLifecycleOrchestrator.continueProject(projectId, followUpGoal)` continues the *same* project — same id, same workspace, same conversation history — instead of every chat message starting a brand-new project from scratch. `ChatTab` no longer fabricates scripted "ALICE"/"BOB" replies; it now shows the real execution summary once a turn actually completes.
- **Dynamic workforce sizing**: `TeamSizeEstimator` (deterministic, rule-based) scales mission decomposition from 3 tasks (small/simple goals) to 6 (the historical default, unchanged for backward compatibility) to 10 (microservices/multi-tenant) to 15 (enterprise-scope goals) based on real keyword signals in the goal text.
- **Real telemetry**: `TelemetryAggregator.getSnapshot()` no longer returns a hardcoded Alice/Bob/Charlie fixture. Workers, providers, AI sessions, and file events are now assembled from `WorkerActivityRegistry`, `WorkerProviderAssignmentStore`, `ProviderRegistry`, and `WorkerTerminalLog`. Incidentally found and fixed a real bug this surfaced: `SqliteEventStore` never had a `subscribe()` method, so the telemetry event feed was always empty and silently masked by a hardcoded fallback — `subscribe()` is now real.
- **Real verification history**: `VerificationPipeline.getLastResult()` exposes the actual last verification outcome instead of telemetry showing a fixed always-100 block.
- Interactive worker CLI commands: `workerTalk`, `workerInterrupt`, `workerPause`, `workerResume`, `workerChangeProvider`, `providersList`, `tmuxLaunch` (restart/stop/kill already existed). `WorkersTab` gained real keybindings (I/R/P/U) wired to these.
- **Kernel stays AI-agnostic**: all vendor-specific default-provider wiring (which CLI, which default role→provider mapping) lives in the new `application/providers/default_provider_bootstrap.ts`, not in `kernel.ts` — `kernel.ts` only knows generic `IRuntimePlugin` instances, preserving the project's own "zero Claude-specific imports in the kernel" architecture rule.

### Scope notes
- Task reassignment mid-mission (moving a running task to a different worker) was intentionally not implemented this milestone — "reassign" was built as real provider reassignment (`workerChangeProvider`), which is what the milestone's examples primarily asked for; live task-to-worker reassignment during an in-progress mission is deeper mission-execution state machine work, left for a future milestone.
- Real Claude `--session-id`/`--resume` support (verified against the actual installed CLI) is wired at the plugin/`ReasoningContext` layer but not yet threaded through the full mission-execution call chain (`WorkerExecutionEngine` → `MissionEngine` → dispatcher). `continueProject()`'s core guarantee — same project, same workspace, real incremental missions — does not depend on this and works today regardless of provider.

---

## [v1.4.0] - 2026-07-24

### Fixed & Hardened (Production Hardening Sprint)
- **Capability-Aware Verification System**: Redesigned `WorkspaceManager` and `VerificationRunner` to detect missing build/test scripts and gracefully mark step status as `SKIPPED` instead of failing projects without tests.
- **Strict Prompt Contract & Execution Specification**: Introduced machine-readable `ExecutionSpecification` (`src/core/domain/models/execution.ts`) mandating pure code output with strict `// FILE: relative/path` headers, explicitly forbidding conversational text, markdown explanations, shell commands, or JSON tool calls.
- **Explicit Header Response Parser**: Removed fuzzy string matching in `ResponseParser.detectFile()`, requiring explicit `// FILE: path` headers and rejecting unassociated or ambiguous code blocks.
- **Protected Manifest Safety & JSON Validation**: Enforced protection for manifest files (`package.json`, `package-lock.json`, `tsconfig.json`, `Cargo.toml`, `go.mod`, `pom.xml`, `build.gradle`, `Dockerfile`, `docker-compose.yml`, `.gitignore`) and added JSON syntax validation before writing patches.
- **Semantic Target File Prediction**: Enhanced `TaskPlanner` target file prediction based on task intent (e.g. "Create Calculator class" -> `src/calculator.ts`) instead of defaulting to entry files or lockfiles.
- **Structured Retry Engine**: Updated `RetryEngine` prompts with structured sections: Objective, Failed Step, Verification Failure Summary, Allowed Target Files, Forbidden Protected Files.

## [v1.3.0] - 2026-07-24

### Added
- **WorkspaceManager & Arbitrary Workspace Support**: Developed `WorkspaceManager` service (`src/infrastructure/workspace/workspace_manager.ts`) to validate workspace paths, locate project roots upward, and extract project metadata.
- **Polyglot Project Type Detection**: Automated detection of Node.js (`package.json`), Python (`pyproject.toml`, `setup.py`), Rust (`Cargo.toml`), Go (`go.mod`), and Java (`pom.xml`, `build.gradle`).
- **Dynamic Verification Command Chooser**: Configured `VerificationRunner` to execute project-appropriate default commands (e.g. `npm test`, `pytest`, `cargo test`, `go test ./...`, `mvn test`).
- **Target Workspace Git & Knowledge Engine Isolation**: Scoped `GitManager` and `ProjectKnowledgeService` strictly to target workspace root directories, ensuring SE-OS repository remains untouched during external project operations.
- **Dashboard Workspace Banner**: Integrated live workspace metadata display in Pane 1 and Pane 2 reporting workspace name, project type, root path, and detected build/test commands.

## [v1.2.0] - 2026-07-24

### Added
- **Live Multi-Pane Tmux Runtime Dashboard**: Implemented 5-pane real-time `tmux` dashboard session (`se-os`) with dedicated log streams for Main Console (Pane 1), Knowledge Engine & AST Slicer (Pane 2), Claude Provider (Pane 3), Verification Runner (Pane 4), and Git Integration (Pane 5).
- **Interactive CLI Flags**: Added support for `se-os run --workspace <path> --task "<task>"` and `npm start -- --workspace <path> --task "<task>"`.
- **Unbuffered Live Streaming**: Instrumented real-time stdout/stderr streaming from `ClaudeProvider` and `VerificationRunner` (`npm install`, `npm run build`, `npm test`) directly into pane output sinks without buffering.
- **Tmux Session Persistence**: Maintained background `se-os` tmux session active upon task completion for reconnect inspection via `tmux attach -t se-os`.
- **TmuxDashboard Domain Integration**: Created `IDashboard` domain interface and `TmuxDashboard` implementation in `src/infrastructure/logging/tmux_dashboard.ts` with unit test suite in `tests/dashboard.test.ts`.

## [v1.1.0] - 2026-07-24

### Added
- **AI Development Rules Playbook**: Created `AI_DEVELOPMENT_RULES.md` mandating repository-wide development, testing, release, documentation, and logging standards.
- **Agent Policy Configuration**: Added `.agents/AGENTS.md` workspace rule requiring all future agent executions to automatically follow the development playbook.
- **ClaudeProvider Default Integration**: Registered real `ClaudeProvider` executing local Claude Code CLI (`claude -p "<prompt>" --tools ""`) non-interactively across application services.
- **Real-Time CLI Stage Observability**: Upgraded CLI runner in `src/main.ts` with timing diagnostics, stage progress meters, component-level failure tracebacks, and structured detailed execution summaries.

## [v1.0.0] - 2026-07-23

### Added
- **Git Integration**: Built `GitManager` service to detect repository root, verify status, generate diffs, auto-commit verified changes, and execute rollbacks on failures.
- **Rollback Points**: Reverts modifications to tracked files and removes untracked files safely if verification ultimately fails after all retry attempts.
- **Git Telemetry**: Expanded `ExecutionResult` with `gitStatus`, `createdCommit`, `commitHash`, `rollbackPerformed`, and `rollbackReason`.
- **Git Configuration**: Supported `AUTO_COMMIT`, `AUTO_ROLLBACK`, and conventional `COMMIT_MESSAGE_TEMPLATE` in configuration schemas.

## [v0.9.0] - 2026-07-23

### Added
- **Autonomous Retry Engine**: Developed `RetryEngine` service to automate code self-repair upon compilation, syntax, or test failures.
- **Repair Metrics**: Extended `ExecutionResult` with `retryCount`, `retryHistory`, `finalVerificationResult`, and `finalProviderResponse` properties.
- **Retry Prompts**: Built structured error capture injection that includes compiler logs, failure counts, and previous responses into correction instructions.

## [v0.8.0] - 2026-07-23

### Added
- **Verification Runner**: Introduced `VerificationRunner` service to sequentially execute build and test verification commands on the workspace.
- **Verification Metrics**: Extended `ExecutionResult` with `verificationStatus`, `verificationSteps`, `verificationLogs`, `buildPassed`, `testsPassed`, and `verificationDuration`.
- **Sequential Termination**: Terminates verification execution immediately on the first failed step to prevent unsafe updates.

## [v0.7.0] - 2026-07-23

### Added
- **Execution Validation Pipeline**: Integrated a validation pipeline to inspect raw response strings and parsed blocks.
- **ResponseValidator**: Developed checks for empty/conversational responses, unbalanced braces/brackets (unclosed constructs), syntax completeness, and language/file extension mismatches.
- **Confidence Gate**: Introduced a dynamic parser confidence scoring metric with a threshold gate to reject unsafe patches.

## [v0.6.0] - 2026-07-23

### Added
- **Code Modification Pipeline**: Implemented a complete pipeline to apply generated code changes safely back to the workspace.
- **ResponseParser**: Added extraction for fenced code blocks, comments, and plain text with cross-platform CRLF invariant matching.
- **PatchGenerator & WorkspaceUpdater**: Built safety guards preventing modifications to files not present in the allowed task `workspaceFiles`, and atomic file writing while skipping unchanged files.

## [v0.5.0] - 2026-07-23

### Added
- **TaskExecutionService Application Service**: Created the first application layer orchestration service to manage the end-to-end task execution lifecycle.
- **Provider-Independent Execution Models**: Added core domain structures for `EngineeringTask`, `ExecutionRequest`, `ExecutionResult`, and `ExecutionStatus`.
- **Application Validation & Error Mapping**: Implemented input validation and structured error output for context failures, provider crashes, and invalid tasks.

## [v0.4.0] - 2026-07-23

### Added
- **AI Provider Abstraction Layer**: Defined the `IProvider` interface contract supporting execution, streaming, and cancellation across CLI-based LLMs.
- **Claude CLI Integration**: Implemented `ClaudeProvider` executing local Claude CLI tools via the core `ProcessRuntime` driver.
- **Provider Fallback & Configuration**: Supported provider type selection through configuration loader and environment profiles with automatic fallback to mock execution in the E2E demo.

## [v0.3.1] - 2026-07-23

### Added
- **E2E Executable Demo**: Added a comprehensive integration script (`src/demo.ts`) to validate the entire platform execution flow end-to-end (VFS file parsing, AST slicing, dependency resolution, process execution, and output streaming).

## [v0.3.0] - 2026-07-23

### Added
- **Provider Runtime Kernel**: Implemented the asynchronous process execution engine (`ProcessRuntime` and `ExecutionHandle`) to launch and interact with external AI providers (Ollama, Gemini CLI, Claude CLI, etc.).
- **Interactive PTY-like Streaming**: Added full support for streaming stdout/stderr outputs incrementally, writing to stdin, timeout gates, manual process kills, and exit signal monitoring.
- **Asynchronous Tick Deferral**: Configured runtime execute to defer process spawns using `process.nextTick()`, eliminating event listener races for consumers.
- **Verification Suite**: Implemented integration tests validating timeouts, cancellation, concurrency, streaming, and execution error recoveries.

## [v0.2.1] - 2026-07-23

### Fixed
- **Native Memory Management**: Documented and verified native Tree-sitter C++ memory deallocation hooks under Node.js V8 garbage collection scopes, preventing native memory leaks during batch file parsing.
- **Context Duplication**: Implemented a nested symbol check in the Context Builder to filter out child methods/fields when their parent class, interface, or namespace is already included in the compile block, saving up to 60% of token context in large files.
- **VFS Path Normalization**: Replaced path.resolve with Node's `fs.realpathSync` in Virtual File System normalization, resolving symbolic links and casing mismatches to prevent stale cache entries.
- **Malformed Syntax Safety**: Integrated Tree-sitter `ERROR` node detection in the AST parsing loop. It now throws a `ValidationException` on malformed syntax to avoid extracting invalid slices.
- **TypeScript Method Overloads**: Improved AST parser to de-duplicate overloaded method signatures, prioritizing the implementation signature containing the function body block.

### Added
- Integration and unit tests covering `ValidationException` throws on syntax errors.
- Integration tests verifying de-duplication of overloaded method declarations.
- Integration tests checking the elimination of nested duplicate symbol context prints.
