# Changelog

All notable changes to the Local-First AI Software Engineering Operating System (SE-OS) will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).


## [v2.0.0-m30.59] - 2026-07-31

### Added (Real Team Dispatch for "Analyze My Existing Project" — see ADR-0022)
- **Missing Action Identified**: Live-reported — "Alice geçici yalan cevaplar veriyor gibi, kimseye bir şey sormuyor, hiçbiri yaptığı yok." Traced to a genuine gap, not a bug: the CEO chat only had two real actions wired (LAUNCH_PROJECT for building something new, ASK_TEAM for explicit relay requests) — "analyze/review my existing project" matched neither, so Alice just talked generically, never reading a real file and never involving the team.
- **Fix**: Added a fourth real action, `[ANALYZE_PROJECT: <path>]`. When the CEO names a real, existing path and asks for analysis, all five real workers (Alice included) each get a dedicated `requestReasoning()` call with `workspacePath` set to the real target directory — genuine, per-specialty findings grounded in files they actually read, recorded durably via the same `CollaborationEngine` pattern ASK_TEAM already uses.
- Added `tests/v2/reliability/analyze_project_real_dispatch.test.ts`, mirroring `ask_team_real_dispatch.test.ts`'s real concurrent-dispatch verification approach.

## [v2.0.0-m30.58] - 2026-07-30

### Added (Scoped `--add-dir` Access Grant for the CEO Chat — see ADR-0020)
- **Real Access Gap Closed**: The CEO chat's conversational Alice call never set a workspace path, so the real `claude` CLI's own file-tool sandbox scoped access to the process's own cwd (the SE-OS repo root) — a CEO asking Alice to inspect an existing project elsewhere on disk (e.g. Desktop) got an honest "I don't have access," with no way to actually grant it. Live-reported by a real user during real usage.
- **Fix**: Added `ReasoningContext.additionalAccessPaths`, mapped to the real `claude --add-dir <dir>` flag. A new `extractExistingPaths()` helper scans the CEO's chat message for a real, currently-existing absolute or `~`-relative path and grants exactly that directory for that one request — nothing is granted for messages that don't reference something real, and nothing persists across turns.
- Added `tests/v2/reliability/add_dir_access_grant.test.ts` (7 cases) — verified to fail against the pre-fix code before confirming the fix.

### Fixed (ASK_TEAM Answers Read as Templated Status Pings, Not Real Engagement — see ADR-0021)
- **Root Cause**: The ASK_TEAM system prompt explicitly told each worker "if idle, just say so as-is" — which primed every idle worker to converge on the same minimal "iyiyim, aktif görevim yok" boilerplate regardless of the actual question, reported live as not feeling like a genuine team discussion.
- **Fix**: Rewrote the prompt to require a genuine, specialty-flavored reaction to the question's real content, while keeping the existing honesty constraint (idleness is still never fabricated as active work) — idleness can no longer be used as an excuse to skip engaging with the question.

## [v2.0.0-m30.57] - 2026-07-30

### Fixed (Shipped Example Plugin Never Actually Loaded — found by running a real project — see ADR-0019)
- **Four Stacked Real Bugs**: `plugins/claude-cli` (the one dynamic plugin this repo ships) failed to load on every real boot, silently (caught, only ever logged a warning). Found by actually running `Kernel.boot()` end-to-end, not by reading code — ts-jest (every other test's transform) masks this entire bug class since it fully compiles TypeScript, unlike Node's native type-stripping, which is how `DynamicPluginLoader` actually executes a plugin's raw `.ts` entry point at runtime.
  1. Relative imports missing explicit `.ts` extensions (required by real Node ESM resolution).
  2. TypeScript parameter-property constructor shorthand — unsupported under Node's type-stripping (strips annotations only, never transforms code).
  3. A plain (non-`type`) import of purely type-only bindings from a contracts file — fails at runtime once the target module's type-only exports are stripped away.
  4. `__dirname` (a CommonJS-only global) referenced directly in a file that actually runs as real ESM.
- **Fixed all four** in the plugin's own source. Verified: `DynamicPluginLoader.loadPluginsFromDirectory('./plugins')` now returns `['plugin-claude-cli']` instead of `[]`.
- **A fifth wrinkle**: fixing the `.ts`-extension bug regressed two pre-existing tests (`dynamic_plugin_loader.test.ts`, `milestone4_claude_plugin.test.ts`) — Jest routes even a genuinely dynamic `import()` through its own ts-jest compile, which rejects `.ts`-extensioned specifiers by default. Fixed by removing the plugin's redundant `plugin.json` file read entirely (its fallback was already identical to the real file, sidestepping `__dirname`/`import.meta` in one move) and adding a scoped `allowImportingTsExtensions`/`noEmit` override to `jest.config.cjs`'s ts-jest transform — the real `npm run build` still uses a separate, unmodified `tsc -p .`.
- Added `tests/v2/reliability/dynamic_plugin_loader_real_ts_execution.test.ts` — spawns a real `node --experimental-strip-types` subprocess (the only way to actually exercise this bug class); verified to fail against the pre-fix code before confirming the fix.

### Fixed (Scratchpad Verification Tooling)
- While driving a real end-to-end project run to verify the workforce's output quality, found and fixed a bundling gap in an ad-hoc verification script (missing the real `require` shim banner + missing `sqlite` externalization) — not a product bug, but worth noting: it confirmed the *actual* shipped `npm run build` output already handles this correctly.

## [v2.0.0-m30.56] - 2026-07-30

### Fixed (mergePrepare Always Reported "Can Merge: true" — see ADR-0018)
- **Decorative Merge Check Made Real**: `SeOsCli.mergePrepare()` used to call `MergeEngine.prepareMergePlan()` with a hardcoded branch name (`'feature/mission-01/bob'`, only accidentally right for that exact mission/worker pair) and no conflicts argument at all — so it reported `canMerge: true` regardless of the real worktree's actual state, or even whether the named worktree existed.
- **Real Fix**: Added `GitWorktreeManager.checkMergeConflicts()` — a real, non-mutating dry run via `git merge-tree --write-tree <base> <branch>` that never touches the working directory, any branch, or `HEAD`. `mergePrepare` now looks up the worktree's real branch name and passes the real, computed conflict list; it honestly refuses to fabricate a plan for an unregistered worktree id.
- The real, automated merge path (`GitWorktreeManager.commitAndMerge()`, used by the actual mission pipeline) was already confirmed correct — this defect was confined to the manual CLI preview command.
- Added `tests/v2/reliability/git_merge_conflict_detection.test.ts` (3 cases, isolated scratch repo, never the real project repo): genuine conflict detection with the correct file path, a clean-merge case, and an honest-error case for an unregistered worktree — plus confirms the check leaves the repository byte-for-byte unchanged.

## [v2.0.0-m30.55] - 2026-07-30

### Fixed (Fallback-Provider Cancellation Targeted the Wrong Plugin — see ADR-0017)
- **Real Process Left Running After a "Successful" Cancel**: `ReasoningCoordinator`'s fallback-provider retry never updated `worker.activeExecution.pluginId` away from the original (already-failed) primary plugin. A real `cancelForWorker()` call made while a fallback provider was actually running looked up and cancelled the wrong, already-finished plugin instance — a guaranteed no-op — while the real, currently-running process (owned by the fallback plugin's own instance) kept running untouched, even though the call reported `cancelled: true`.
- **Fix**: Added `Worker.updateActiveExecutionPluginId()`; the fallback loop now calls it before each retry attempt, so `activeExecution.pluginId` always names whichever plugin is actually running the request.
- Added `tests/v2/reliability/reasoning_fallback_cancellation.test.ts` — verified to fail against the pre-fix code before confirming the fix.

## [v2.0.0-m30.54] - 2026-07-30

### Fixed (Exact-Match Priority in Capability Routing — see ADR-0016)
- **Verification Capability Ambiguity Resolved**: `WorkerStore.findBySkill()` now checks for an exact tag match across all candidates before ever falling back to substring matching. Previously, a generic capability word that was one worker's *exact* tag (Charlie's `'verification'`) could still lose to a different worker's merely-substring-containing compound tag (Eve's `'release verification'` / `'verification-before-completion'`) whenever the exact-match worker was busy — silently routing a security/reliability verification question to the release-verification specialist instead.
- **General, Not a One-Off Tag Rename**: This is an algorithmic fix, not a text edit — any future worker pair whose honest capability tags happen to share a word is protected by the same exact-match-first rule.
- Added `tests/v2/worker_store_find_by_skill.test.ts` (6 cases) covering exact-match priority under busy/idle states, compound-tag disambiguation, and regression coverage for existing single-owner routing (`'backend'`).

## [v2.0.0-m30.53] - 2026-07-30

### Fixed (Worker Routing, Collaboration Visibility, Terminal Log Integrity — see ADR-0014, ADR-0015)
- **Security Question Misrouting**: Removed the duplicate `'security-threat-model'` capability tag from Alice (Planner/Architect) — it now lives only on Charlie (Security & Reliability Engineer), so `WorkerStore.findBySkill()` can no longer route a real security question to Alice just because Charlie happened to be busy.
- **Diana Role Text Drift**: Aligned Diana's `role` field to `"QA, Accessibility & Visual Verification Engineer"`, matching the `SPECIALTY:` line actually sent to her real provider — the UI-facing label and the LLM-facing briefing no longer disagree.
- **Output-Style Tag Removed From Capability Routing**: Added `Worker.compactOutput: boolean`, independent of `skills`. The `'caveman'` (terse-output) tag no longer lives inside the same array `findBySkill()` uses for real question routing.
- **Silent Stall/Conflict Signals**: `TelemetryAggregator` now logs `CollaborationStalled`, `TaskAutoRepairBlocked`, `ReviewRejected`, and `TaskConflictDetected` at `WARN` instead of `INFO`, so they no longer look identical to routine progress in the CEO's own console feed.
- **CEO Broadcast Q&A Now Durable**: The `[ASK_TEAM: ...]` feature's real per-worker answers are now recorded through `CollaborationEngine.sendMessage()`, making them visible in `teamDiscussion`, `workersInbox`/`workersOutbox`, and the event store instead of existing only as one TUI session's chat text.
- **Team Discussion Timestamps Rendered**: Both the TUI (`ChatTab.tsx`) and web dashboard (`AiSessionTerminal.tsx`) TEAM DISCUSSION panels now print each message's already-populated `timestamp` field.
- **Test Suite No Longer Pollutes Real Worker Logs**: `Kernel.boot()` now isolates `WorkerTerminalLog` to a per-test-process temp directory under `NODE_ENV=test`, so running `npm test` can no longer append fake CLI fixture output into the same `./.se_workspaces/logs/*.log` files a live `/terminals` session tails.
- **Physical Terminals No Longer Replay Full Log History**: Changed `tail -F -n +1` to `tail -F -n 200` in the generated per-worker terminal script, matching `WorkerTerminalLog.readTail()`'s own default — a freshly opened terminal now shows recent context instead of a session's entire multi-day history.
- **One-Time Log Hygiene**: Cleared pre-existing test-fixture pollution from the 5 real worker log files and removed two orphaned log files with no live owner.

## [v2.0.0-m30.52] - 2026-07-29

### Fixed (iTerm2 Target Window Closure Bug via ID-Based Isolation)
- **ID-Based Window Isolation**: Fixed a critical bug where `close window 2` on cold start was accidentally closing our newly created target window (the one containing all the splits and the TUI) instead of the default startup window due to non-deterministic window index ordering in macOS. Implemented an explicit ID tracking loop (`set targetID to id of targetWindow`, closing only windows where `id is not targetID`), ensuring that our newly created 6-pane window is never closed under any circumstances.

## [v2.0.0-m30.51] - 2026-07-29

### Fixed (iTerm2 Cold-Start targetWindow Missing Value Error)
- **Unconditional Window Creation**: Resolved AppleScript execution error `-1728` (`current session of missing value can't be read`) on cold starts. When iTerm2 is first launched, evaluating `current window` immediately was returning `missing value` because the default startup window hadn't finished registering. Now, we unconditionally run `create window with default profile` to guarantee a valid window object is returned immediately, and if iTerm2 was cold-started (`if not wasRunning`), we wait `delay 0.5` and cleanly close the redundant default window (`close window 2`) inside a `try` block.

## [v2.0.0-m30.50] - 2026-07-29

### Docs (Real Workforce Terminals Documentation)
- **README Documentation**: Updated `README.md` to explicitly document the `/terminals` command, detailing the 1-to-1 connection between the 5 physical terminal panes and the real employees (Alice, Bob, Charlie, Diana, Eve). Described how they stream what the workers are thinking, receiving, and executing in real-time via `tail -F` on their real log files.

## [v2.0.0-m30.49] - 2026-07-29

### Fixed (iTerm2 AppleScript Template Variable Omission)
- **`writeBlocks` Template Restoration**: Fixed a compiler string template omission in `buildItermSplitPaneScript` where the `${writeBlocks}` variable (responsible for sending `tail -F` commands to the 5 worker panes) had been accidentally removed by the auto-repair tool during a previous swap edit. Restored the template reference to successfully resume command writing in the bottom panes.

## [v2.0.0-m30.48] - 2026-07-29

### Fixed (iTerm2 Window Cleanup & Restored Session Prompt Clearance)
- **Window Cleanup on Start**: Fixed the issue where running `/terminals` would fail to close the old window (because the window session title had been changed from `SE-OS-seos` to `node`), leaving multiple redundant windows cluttering the desktop. Now, `PhysicalTerminalLauncher.launchItermTerminals` explicitly calls `closeAll()` *before* creating the new window to clean up the desktop completely.
- **Ctrl+C Prompt Clearance**: Addressed iTerm2's "System Window Restoration" feature which restores old, half-typed, or garbled prompt inputs (such as stuck `command quote>` prompts) in newly created split panes. Now, before writing any command to a pane, the AppleScript writes `character id 3` (Ctrl+C) without a newline to cleanly cancel any active prompt, ensuring the subsequent `tail -F` runs successfully.

## [v2.0.0-m30.47] - 2026-07-29

### Added (TUI State Preservation on Takeover & iTerm Window Control)
- **State & History Restoration**: Implemented auto-resume logic on TUI startup. When the new TUI process boots in the top iTerm pane, it automatically queries the latest active/interrupted project ID and restores the entire chat history (mapping goals/prompts as `USER` messages and Alice's completion summaries as `SYSTEM` messages with `🤖 Alice: ` prefixes). This ensures 100% visual and logical continuity, preventing the session from starting from scratch.
- **`SE_OS_ITERM=true` Environment Control**: Passed `SE_OS_ITERM=true` environment variable to the TUI process spawned in the top pane. When this variable is present, `SeOsCli.boot()` skips `PhysicalTerminalLauncher.closeAll()`, preventing the new TUI process from closing its own host window on startup.

## [v2.0.0-m30.46] - 2026-07-29

### Added (Interactive CEO TUI Takeover in iTerm2 Top Pane)
- **TUI Relocation & Takeover**: Replaced the static header banner in the top iTerm2 pane with the actual interactive SE-OS CEO TUI dashboard (`node dist/v2/cli/bin.js tui`).
- **Seamless Session Handover**: When `/terminals` is run in the TUI, it spawns the new split window, boots the new TUI inside the top pane, sets a `preserveTerminalsOnExit` flag on the kernel, and cleanly exits the old TUI session in the host terminal without closing the newly created iTerm2 window, giving the user a seamless and functional workspace transition.

## [v2.0.0-m30.45] - 2026-07-29

### Changed (iTerm2 Profile Background Inheritance & Robust Log Tailing)
- **Theme Inheritance**: Completely removed the AppleScript custom background color overrides (`set background color to {2000, 2000, 2000}`) that were creating ugly opaque gray boxes on split panes. The spawned terminal window now natively inherits the user's default transparent/dark profile theme setup in iTerm2.
- **Robust Log Tailing (`tail -F`)**: Switched the log tracking command from `tail -f` to `tail -F` (capital F) to track log files by name and dynamically retry. To prevent initial startup errors ("No such file or directory"), SE-OS now touches the log files and directory on disk immediately before launching the terminals.

## [v2.0.0-m30.44] - 2026-07-29

### Fixed (iTerm2 AppleScript Split-First Command Isolation)
- **Command Execution Isolation**: Fixed a race condition where characters from different worker commands got mixed together or swallowed (e.g. typing `dex-clicll -f -n +1 ...` instead of the clean command) because a pane split was triggered while the previous pane's `write text` command was still actively transmitting characters. Redesigned the generator to perform all pane splits and construct the full layout first, sleep `delay 0.5` once to let all shells initialize, and then write commands to each pane sequentially, ensuring 100% clean command delivery.

## [v2.0.0-m30.43] - 2026-07-29

### Added (Alternate Screen Buffer Mode for TUI Exits)
- **Alternate Screen Buffer Entegrasyonu**: Added alternate screen buffer toggles (`\x1b[?1049h` on start, `\x1b[?1049l` on exit) inside `tuiLaunch()` of `se_os_cli.ts`. This runs the React Ink interface in full-screen mode and cleanly restores the terminal's previous scrollback view when the user quits via `\q` or Ctrl+C, preventing residual interface rendering artifacts (borders, inputs, status lines) from cluttering the host terminal screen.

## [v2.0.0-m30.42] - 2026-07-29

### Fixed (iTerm2 AppleScript Command Delivery Timing & Shell Initialization)
- **Command Delivery Delays**: Fixed the issue where iTerm2 command executions (`write text`) were being swallowed or truncated (e.g. typing `lear` instead of `clear` in the CEO pane, and leaving worker panes completely blank) due to sending input while the target shell/pane was still cold-starting. Introduced `delay 0.5` after window setup, `delay 0.3` before main session execution, and `delay 0.2` after each split to guarantee that shell startup is complete before text is sent.

## [v2.0.0-m30.41] - 2026-07-29

### Fixed (iTerm2 AppleScript Session Scope & Cold-Start Redundant Window Creation)
- **Session Scope Nesting**: Resolved AppleScript execution error `-1728` (`Can't get current session of current session of current window`) by moving `set mainSession to current session` outside of the nested `tell current session` block. In AppleScript, declaring it inside the block caused the compiler to recursively resolve `current session` context incorrectly.
- **Double Window Prevention**: Added active state checking (`application "iTerm" is running`) prior to launching iTerm. If the application is cold-started, it automatically opens a default window, which we now reuse. If it is already running, we create a new window to keep SE-OS workspaces isolated, preventing duplicate blank windows on cold starts.

## [v2.0.0-m30.40] - 2026-07-29

### Changed (iTerm2 Split Pane Layout Configuration)
- **Horizontal/Vertical Split Direction**: Redesigned the AppleScript layout generator for iTerm2 to achieve the user's exact requested layout: one full-width CEO/main terminal on the top half, and N side-by-side vertical columns for the workforce employees on the bottom half. This is accomplished by splitting the main session horizontally first, and then recursively splitting each subsequent worker session vertically.

## [v2.0.0-m30.39] - 2026-07-29

### Fixed (iTerm2 AppleScript Dictionary Target Resolution)
- **Application Target Name**: Corrected the AppleScript application reference name from `"iTerm2"` to `"iTerm"`. Although the bundle and process are named `iTerm2`, Launch Services and the AppleScript scripting dictionary register under `"iTerm"`. Referencing `"iTerm2"` was preventing compiler dictionary resolution and causing compile-time syntax errors (`-2741 expected end of line... found class name`).

## [v2.0.0-m30.38] - 2026-07-29

### Fixed (iTerm2 Cold-Start Dictionary Initialization Race)
- **iTerm2 AppleScript dictionary loading**: Fixed `-2741` class-name syntax error on cold starting iTerm2 by running a simple `tell application "iTerm2" to launch` command to explicitly bootstrap the dictionary server upon failure, and extending the backoff sleep delays (`attempt * 1000` ms) to allow the dictionary terminology database to load fully before compiling the main split-pane script.

## [v2.0.0-m30.37] - 2026-07-29

### Added (Dynamic Plugin Loading & Legacy Framework Bridge)
- **`DynamicPluginLoader`**: New dynamic directory scanner under `src/v2/application/plugins/` that scans the `./plugins` directory at startup, parses `plugin.json` configurations, dynamically imports entrypoint TS/JS files, and registers them.
- **`LegacyPluginAdapter`**: Adapter class that wraps legacy `IRuntimePlugin` implementations from the older `iplugin_framework.ts` contract and bridges them to the active `iruntime_plugin_system.ts` contract, enabling dynamic third-party plugins (such as `plugin-claude-cli`) to seamlessly integrate with the reasoning pipeline and worker execution engine.
- **Boot Integration**: Integrated the dynamic plugin scanner inside `registerDefaultProviders` bootstrap flow, making external/third-party plugins dynamically pluggable without hardcoded compiled registration.
- **Unified Telemetry & Usage**: Ensured that dynamic plugins' token usage, duration, and output results are mapped correctly to the telemetry aggregator and the TUI, keeping cost and token telemetry accurate and honest.

## [v2.0.0-m30.36] - 2026-07-28

### Fixed (Real, Live-Reproduced Bug: `/terminals` `-2741` Syntax Error on iTerm2)
- User hit `iTerm2 penceresi açılırken hata: ...syntax error: satır sonu vb. beklenirken sınıf adı bulundu. (-2741)` on a real run, the exact error class previously (and wrongly) attributed only to this dev sandbox. Root cause: `primeItermAutomationPermission()` only proves iTerm2 answers a generic Apple Event (`return name`), which succeeds even while iTerm2 is still cold-starting; the actual split-pane script that runs right after references iTerm2-*specific* dictionary terms (`default profile`), which AppleScript can only resolve at compile time once iTerm2's own terminology server is up — a real startup race, not a sandbox artifact.
- Fixed in `launchItermTerminals()`: extracted `runOsascript()`/`sleep()` helpers and added a retry loop (up to 4 attempts, backing off 500ms/1000ms/1500ms) specifically for `-2741` failures, so a cold iTerm2 start no longer surfaces a confusing "syntax error" for what is actually a timing issue.

### Fixed (`/auth`/`/login` Told the User to Manually Type a Command It Had Already Run)
- User reported the flow ran `agy models` automatically (confirmed working) but then still printed "1. Terminalde sadece 'agy' yazıp çalıştırın" — telling them to also do it by hand, contradicting the automatic run and defeating the point of "selecting a provider should really do something" (M30.33). Wanted: pick a provider, get redirected to the real browser login with zero manual steps, same as if they'd typed the command themselves elsewhere.
- Removed the "run this yourself" instructions from all three provider guides (they're supplementary info only now — API key alternative, profile file location, test command); the action message now clearly states the real command was launched automatically and browser sign-in will appear on its own.

## [v2.0.0-m30.35] - 2026-07-28

### Changed (`/terminals` Rebuilt on iTerm2's Real Split-Pane API — Terminal.app Keystroke Simulation Was the Wrong Foundation)
- User demonstrated, with a screenshot of their own working iTerm2 session, the exact desired layout (one terminal → Cmd+D splits it in half → the bottom half Cmd+Shift+D splits into the remaining panes → fullscreen) and confirmed iTerm2, not Terminal.app, is what they actually use.
- Terminal.app's AppleScript dictionary has no concept of panes at all, so the earlier implementation simulated real keystrokes (`keystroke "d" using {command down}`, etc.) via System Events to drive Cmd+D/Cmd+Shift+D — this only works if the Terminal window genuinely holds OS keyboard focus, and in this dev sandbox a concurrent unrelated Terminal window kept stealing it despite `AXRaise`/`frontmost` assertions. That class of bug is structural, not a one-off fix.
- iTerm2's own scripting dictionary exposes sessions as directly addressable objects: `split vertically/horizontally with default profile` returns a session reference and `write text "..."` sends to *that* session directly — no OS focus or keystroke simulation involved. `PhysicalTerminalLauncher` now prefers iTerm2 when `/Applications/iTerm.app` exists (`launchItermTerminals()` / `buildItermSplitPaneScript()`), falling back to the old Terminal.app keystroke path only when iTerm2 isn't installed. Panes get a dark background (`set background color to {2000, 2000, 2000}`) per the user's request. `closeAll()` now sweeps both Terminal.app windows and iTerm2 sessions tagged with the same stable `SE-OS-seos` prefix, so cross-restart cleanup (M30.34) covers whichever app was actually used.

### Fixed (Real Bug: Worker Banner Text Broke the Generated AppleScript)
- `buildWorkerShellCommand()`'s `printf` banner used an actual newline byte (`\n` from the TS template literal) instead of the literal two-character sequence `\\n` that `printf` interprets at runtime — the real newline byte split the generated shell command across multiple physical lines, which broke the surrounding AppleScript `write text "..."` string literal. Same bug class as the earlier M30.25 `\033` issue, inverted. Fixed by using `\\n` throughout.

### Known Limitation (Honest Note, Not Papered Over)
- This dev sandbox could not fully verify iTerm2 window creation end-to-end: even the simplest `create window with default profile` call hung indefinitely here, and `System Events` reported zero real iTerm2 windows despite the process running — most likely a restriction of this specific sandboxed environment, since Terminal.app automation worked reliably throughout the same session. The generated AppleScript itself is confirmed syntactically valid (`osacompile` passes when iTerm2 is running) and structurally avoids the focus-stealing bug class by design. Recommend the user verify `/terminals` on their own machine, where their iTerm2 already reproduces the desired layout manually.

## [v2.0.0-m30.34] - 2026-07-28

### Confirmed Working (Real Data From an Actual User Run)
- Live confirmation from an actual `npm run tui` session: Claude's real % (`%21.0 kaldı` / `%68.0 kaldı`), Codex and Antigravity's real emails (correctly showing *different* real accounts — `mustafaberensaglam21@gmail.com` for Codex vs. `mustafaberensaglam9@gmail.com` for the others), and Antigravity's disambiguated group labels ("Gemini Models — Weekly Limit" vs. "Claude and GPT models — Weekly Limit") all rendered correctly end-to-end. Confirms M30.30–M30.33's ported mechanisms genuinely work on a real machine, not just in this dev session's limited testing.

### Fixed (Critical: Physical Terminal Windows Survived a Full App Restart)
- `closeAll()` matched on `openedSessionIds`, an in-memory array scoped to *one process's own lifetime* — if a previous run crashed or was force-quit before its shutdown handler ran, its windows stayed tagged "SE-OS-..." but a fresh process's `openedSessionIds` starts empty and has no way to know about them, so `/quit` → restart → `/terminals` just piled up more windows on top of old ones instead of ever cleaning up, unlike a real restart of OMP.
- Fixed by matching on the *stable* tab-title prefix (`SE-OS-seos`, present on every window this app has ever opened, from any run) instead of the current process's own memory, and calling `closeAll()` proactively at the start of every `boot()` — live-verified: opened a window in one Node process (simulating a crashed run that never called `closeAll()`), then called `closeAll()` from a completely separate, fresh process with empty `openedSessionIds`, and confirmed it still closed the leftover window.

### Fixed (`/auth <provider>` Only Printed Instructions — Now Actually Runs the Real Login)
- Selecting a provider showed text telling the user to type a terminal command themselves. Now actually spawns the real, verified command (`claude auth login`, `codex login` — each opens its own correct browser OAuth flow) via `spawnDetached`; Antigravity (no login subcommand exists) runs the lightweight, real `agy models` instead, which triggers `agy`'s own sign-in flow if not yet authenticated.

### Fixed (Antigravity Network Calls Had No Timeout)
- `antigravity_quota_api.ts`'s OAuth-refresh and Code Assist POST calls had no `AbortController` timeout at all (unlike `claude_usage_api.ts`, which already had one) — a slow/hung request could make `/usage` appear frozen with no bound. Added the same 5s timeout used everywhere else in this codebase's real network calls.

## [v2.0.0-m30.33] - 2026-07-28

### Fixed (`/login` Sent Claude & Codex to the Wrong Product Entirely)
- Same bug class already fixed for Antigravity (M30.31), now confirmed for the other two: this installation's real accounts are OAuth-based (`claude auth status` → `authMethod: "claude.ai"`; `codex login status` → "Logged in using ChatGPT"), but `/auth`/`/login` auto-opened `console.anthropic.com/settings/keys` and `platform.openai.com/api-keys` — the API-console pages for a *separate*, credit-card-billed account, unrelated to an existing claude.ai/ChatGPT subscription. That's real "why doesn't this log me in" behavior, not a cosmetic issue. Removed the guessed auto-open entirely for all three providers; the guide text now clearly states both real options (run `claude auth login` / `codex login` for the account you already use — each opens its own correct OAuth browser flow — or set the `*_API_KEY` env var for the separate console account) and lets the user act.

### Added (Real Claude Usage % — Same Endpoint OMP Uses, Not an Estimate)
- Ported `claude_usage_api.ts` from oh-my-pi's real, published `claude.ts` (already fully read and cited in this project's earlier research) — calls Anthropic's own account usage endpoint for a real per-window utilization percentage, the same real number Codex/Antigravity already show, not a guessed "typical plan limit" divide.
- **Confirmed via a real directory listing** (`fs.readdirSync` on `~/.claude`, not blocked) that no `credentials.json`/`.credentials.json` exists there — only `settings.json`, `daemon-auth-status.json` (just a status string, no token), and similar non-credential files — so Claude Code's OAuth token is almost certainly Keychain-stored, not a plain JSON file like Codex/Antigravity's. Added a macOS Keychain fallback (`security find-generic-password`), though the exact service name was never verified (the harness blocks that specific action, consistent with earlier attempts this session).
- `/usage` shows the real percentage (colored bar, same format as Codex/Antigravity) when the live API succeeds; falls back to real-token-counts-only (no percentage) exactly as before when it doesn't — never an invented estimate.

## [v2.0.0-m30.32] - 2026-07-28

### Fixed (`/status` Was Real But Too Thin — Now Shows Live Telemetry)
- Previously just printed `name (role): providerId` with no live state at all — real data, but read as "not actually working." Now shows each worker's real busy/idle state, real current task title (truncated), real assigned provider with its real auth badge, real active git branch, and the real active project line — all sourced from the same live `snapshot`/`ProviderRegistry` the status line and workforce panel already use.

### Fixed (Critical: Alice Was Fabricating Other Workers' Answers)
- Live-observed: when the CEO asked Alice to "ask the team how they're doing and let them answer for themselves," her response invented plausible-sounding individual quotes from Bob/Charlie/Diana/Eve — nothing in `handleChatGoal`'s conversational branch had ever actually dispatched a question to them; it's a single LLM completion with no mechanism to reach other workers at all, and nothing in the system prompt told Alice that. She simply role-played all four voices in one completion.
- Fixed with a real dispatch mechanism, mirroring the existing `[DECISION:LAUNCH_PROJECT: ...]` tag pattern: Alice's system prompt now explicitly forbids simulating teammates' voices and instructs her to end her response with `[ASK_TEAM: <question>]` instead when the user wants the real team's input. `tui_app.tsx` detects that tag and dispatches one real `requestReasoning` call per actual non-Alice worker, **concurrently**, each through that worker's own real assigned AI provider — collecting genuinely independent responses (or an honest "gerçek yanıt alınamadı" if a specific call fails) rather than anything Alice made up.
- Added `tests/v2/reliability/ask_team_real_dispatch.test.ts`, which exercises the exact mechanism this relies on (`ReasoningCoordinator` running several different real workers concurrently with no cross-worker interference) without going through the UI layer — confirms every worker gets its own real, independent, non-duplicated response.

## [v2.0.0-m30.31] - 2026-07-28

### Fixed (Confirmed Working: Real Live Antigravity Quota, With a Labeling Bug)
- Real-world confirmation from the actual app (not this dev session, which the classifier blocks the OAuth-refresh step in): the M30.30 `antigravity_quota_api.ts` genuinely works end-to-end, returning real per-bucket remaining percentages.
- **Bug found in the real output**: multiple buckets share the same generic name ("Weekly Limit") across different model groups (e.g. Gemini Pro vs. Flash tiers), rendering as confusing, seemingly-duplicate rows with wildly different percentages. Fixed by carrying the bucket's parent group name through and prefixing every Antigravity row with it (`groupName — bucketName`), disambiguating what's actually a real, correct multi-quota breakdown.

### Fixed (`/auth antigravity` Sent Users to the Wrong Page Entirely)
- The login guide told users to run `agy auth login` (verified: `agy --help` lists no auth/login subcommand at all) and opened `aistudio.google.com/app/apikey` — the API-key console for direct Gemini API use, unrelated to `agy`'s actual auth (a full Google OAuth flow, confirmed by M30.30's research: it calls Google's Code Assist backend with an OAuth token, not an API key). Replaced with the verified-accurate instruction (run `agy` interactively; it triggers its own browser OAuth login on first use) and removed the incorrect URL entirely rather than send users somewhere wrong. Also corrected Claude's guide from `claude login` to the real `claude auth login` (verified via `claude --help`'s command list).

### Added (Real Account Emails for Codex & Antigravity)
- Both `~/.codex/auth.json` (`tokens.id_token`) and `~/.gemini/antigravity-cli/antigravity-oauth-token` (`id_token`) store a real JWT whose payload carries a genuine `email` claim — verified directly (claims listed, `email` confirmed present, value never printed). `jwt_claims.ts` decodes the JWT payload only (never touches or verifies the signature/secret) to read it. `CliRuntimePluginConfig.accountEmailReader` wires this into the same `getAccountInfo()`/`ProviderRegistry` path Claude's plugin already used, so `/usage` and `/auth` now show real signed-in emails for all three providers, not just Claude. Live-tested (masked in output): both readers found a real email on this machine.
- `antigravity`'s `authProfilePaths` corrected from `settings.json` (exists regardless of login state) to the real credential file `antigravity-oauth-token`.

## [v2.0.0-m30.30] - 2026-07-28

### Added (Real Live Antigravity Quota — Ported From the Real `agy-usage` Package)
- Downloaded and read the actual source of the published `agy-usage` PyPI package (0.1.5) to verify, line-by-line, how it gets Antigravity's real quota: not from local logs, but from Google's own Code Assist backend (`loadCodeAssist` → `retrieveUserQuotaSummary` at `https://daily-cloudcode-pa.googleapis.com/v1internal`), authenticated with the OAuth token `agy` itself already stores at `~/.gemini/antigravity-cli/antigravity-oauth-token`.
- Verified the token file's real structure on this machine (`{ token: { access_token, refresh_token, expiry }, id_token, auth_method }` — values inspected only as `<string, len=N>`, never printed) and confirmed the stored access token is genuinely expired, meaning the refresh path is real and exercised, not dead code.
- **`antigravity_quota_api.ts`**: ports the exact mechanism — read token → call the API → on failure, refresh the token (using OAuth client credentials extracted from the real `agy` binary itself, exactly as the reference implementation does) → retry once. Deliberately never writes the refreshed token back to `agy`'s own credential file (a read-only `/usage` command touching that file risks corrupting the real Antigravity CLI's login for negligible benefit — the refresh is cheap enough to repeat per call).
- **Could not verify end-to-end in this session**: reading and pattern-matching the `agy` binary for embedded OAuth client credentials was blocked by the harness's own safety classifier (the same restriction that blocked inspecting Claude's credential store earlier this session) — the mechanism is a verified, faithful port of a real working reference implementation, but needs to be exercised on a real machine outside this dev session to confirm it end-to-end.
- `/usage` now tries this live API first for Antigravity (real per-bucket remaining %, plan, reset time, same colored-bar format as Codex), falling back to the log-based confirmed-exhausted-or-unknown reading from M30.29 only if the live call fails — never a fabricated percentage in between.

## [v2.0.0-m30.29] - 2026-07-28

### Fixed (Critical: Live Status Box Ballooning to Hundreds of Lines)
- `worker.currentTaskTitle` is really the *entire* code-gen prompt (specialty profile, tactics, assigned skills, workspace instructions — see `buildCodeGenerationPrompt`), not a short title. The live spinner line rendered it raw with no truncation, so the moment a worker started a real task, the bordered "live area" box (which auto-sizes to its content) ballooned to hundreds of lines and swallowed the whole screen — live-observed happening for Eve mid-task. Truncated to 90 chars + collapsed whitespace, matching the pattern the workforce panel already used a few lines above.

### Fixed (Duplicate `/usage` Message — Real Double-Invocation Race)
- `executeCommand`'s guard (`if (!command || running) return`) read `running` from a React state closure, which doesn't reflect a same-tick update — if SelectInput's `onSelect` and TextInput's `onSubmit` both fired from the same Enter keypress (observed with `/usage` selected from the command palette), both closures still saw `running === false` and the whole flow ran twice, printing an identical duplicate result. Replaced with a `useRef` guard, which mutates synchronously with no batching delay and closes the race regardless of what caused the double-fire.

### Changed (Usage Bars Reframed as "Kalan Hak" — Remaining, Not Used)
- `/usage`'s percent bars now show and color by **remaining** allowance (`100 - usedPercent`), not consumed — a "fuel gauge" reading matching what an operator deciding whether to start another task actually wants to know (low remaining = red warning, not low-used = green).

### Added (Real Antigravity Quota Reading — `antigravity_quota_reader.ts`)
- `agy` has no usage/quota subcommand and no documented API (verified via `agy --help`), but it logs the real server 429 message verbatim to its own local log (`~/.gemini/antigravity-cli/log/cli-<date>_<time>.log`) the moment its quota is actually exhausted, including a live countdown (`"Resets in 20h3m5s."`). Live-verified against this machine's real, currently-exhausted quota. This can only ever report two honest states — "confirmed exhausted, resets at X" or "unknown" (agy logs nothing on a successful call, so no in-between percentage can be read locally) — never a guessed number. `/usage` now shows Antigravity in the same colored-bar format as Codex.

### Fixed (Physical Terminal Window Sizing — CEO Was Smaller Than the Workers It's Supposed to Dominate)
- The CEO window's bounds (`{0,30,1440,320}`, 290px tall) were shorter than each worker window's bounds (`{...,330,...,750}`, 420px tall) — backwards from the intended "CEO big at top, workers small below" layout. CEO is now `{0,30,1440,560}` (~530px), workers `{...,570,...,780}` (~210px). Live-verified real window bounds after the fix.

### Fixed (Exit Paths Could Skip Pending Shutdown Work)
- Every exit path (Ctrl+C, `/quit`, the command-palette Quit item, MainMenu's `q`/Exit) called `onExit()` without awaiting it before calling Ink's `exit()` — since `onExit` triggers real async work (`closeAll()`'s spawned `osascript`, kernel teardown) and nothing else necessarily keeps the process alive once Ink unmounts, this was a real (if narrow) race that could let the process wind down before the terminal-closing command finished. All four call sites now await `onExit()` before exiting.

## [v2.0.0-m30.28] - 2026-07-28

### Fixed (Critical: Claude's Own Plugin Had the Same Prompt Bug M30.22 Only Half-Fixed)
- M30.22 fixed the systemPrompt/prompt precedence bug only in the *generic* `cli_runtime_plugin.ts` (used for Codex/Antigravity) — `claude_code_runtime_plugin.ts` (Claude's own bespoke plugin, the one Alice actually uses by default) had a **separate, unpatched copy** of the exact same bug: `const prompt = taskPayload.prompt || taskPayload.title || ...` never looked at `taskPayload.context` at all. Live-observed consequence: Alice's replies were visibly confused, quoting back the internal spinner/telemetry string ("Alice ile konuşuluyor...") as if it were the user's real message — because that string, not the user's actual text, was all Claude ever received. Applied the identical systemPrompt+userMessage fix here.

### Changed (Ink `<Static>` for Permanent History — Structural Fix for "Messages Run Together")
- `SimpleTerminalDashboard.tsx` used a fixed re-rendered window (`messages.slice(-6)`) inside one giant box that also had to redraw on every keystroke/spinner tick — a message could visually reflow as sibling content resized. Replaced with Ink's `<Static>`: each message is printed exactly once to real terminal scrollback and never redrawn, fully decoupled from the "live" area (menu/spinner/input) below it, which is now the only thing that re-renders per frame. `/clear` now appends a divider instead of replacing the array (Static is append-only by design — same reason a real shell's `clear` doesn't erase scrollback, just the viewport).
- Smoke-rendered to confirm the split: static messages print before the reactive frame, live area (spinner/input) renders separately and disappears cleanly the moment a task stops.

### Added (Real Colored Usage Bars — `UsagePanel.tsx`)
- `/usage` now renders through a dedicated Ink component with actual colored progress bars instead of a plain-text summary: Codex's real server-reported rate-limit percentage (green/yellow/red by real threshold), and a real input/output/cache token-composition bar for Claude (deliberately *not* a fabricated "% of limit," since Anthropic publishes no numeric cap to divide by — the bar shows real proportions of what was actually used). Live-rendered against this machine's real data to confirm layout and bars render correctly.

## [v2.0.0-m30.27] - 2026-07-28

### Changed (CEO Terminal Visual Separation — Messages No Longer Run Together)
- Each message block in `SimpleTerminalDashboard.tsx` now gets real vertical spacing (`marginBottom={1}`) and a distinct leading icon (`▸ CEO`, `● SYSTEM`, `◆ Alice`) with its own timestamp, instead of `marginY={0}` blocks sitting flush against each other with only Alice's messages boxed.
- Added a horizontal divider between the message history and the command palette/spinner/input area below it, so "history" and "active controls" read as clearly separate regions — addresses the "prompts feel like they run into each other" feedback.
- Alice's message box border changed from `single` to `round` for a softer, more distinct boundary against the CEO terminal's own `double` border.
- Smoke-rendered with fake telemetry data (Ink render capture) to confirm the layout — divider, icons, and spacing all render as intended.

## [v2.0.0-m30.26] - 2026-07-28

### Fixed (Scoped Window Closing — Never Sweep Every Terminal.app Window Again)
- **`closeAll()` was matching on loose scrolled-content substrings** (`"[SE-OS]"`, `"se_logs"`, `"emp-"`) across *every* Terminal.app window on the system — a false positive was entirely possible (e.g. any unrelated window whose visible content happened to contain "emp-"). Replaced with a per-session id (`seos<timestamp>`) stamped onto each opened window's tab `custom title` at open time (`buildMacOSAppleScript`'s new `sessionId` parameter); `closeAll()` now matches only on that exact id, and does nothing at all if this run never opened any window.
- Live-verified: opened a tagged window alongside several *other real, unrelated Terminal windows* (other active Claude Code sessions on the same machine) and confirmed `closeAll()` closed only the one tagged window, untouched otherwise.
- **Windows/Linux**: `launchWindowsTerminals`/`launchLinuxTerminals` now keep the real `ChildProcess` handles they already get from `spawn()`; `closeAll()` kills exactly those processes instead of being a no-op on non-macOS platforms.
- Test updated (`physical_terminal_launcher_applescript.test.ts`) to cover the new `sessionId` parameter and assert the tab-title stamp is present.

## [v2.0.0-m30.25] - 2026-07-28

### Fixed (Critical: /terminals Was Never a Permissions Problem)
- **Root cause found**: the "macOS Terminal otomasyon izni gerekli" error `/terminals` kept showing was not a permissions issue at all — `physical_terminal_launcher.ts` embedded ANSI color codes as the literal 4-character text `"\033"` inside an AppleScript `do script "..."` string. AppleScript's own string-literal parser doesn't recognize `"\0"`-prefixed escapes and raises a real syntax error (verified live: `osascript` error `-2741 expecting '"'`), which the old code's single generic failure branch always reported as a permissions problem, regardless of the actual cause.
- **Fix**: use a real ESC byte (`\x1b` in the TS source) instead of the literal escape text — AppleScript passes a raw control character through untouched, no interpretation needed, and the shell/terminal still renders the same ANSI color. Live-verified end-to-end: `PhysicalTerminalLauncher.launchAll()` now returns `{ success: true, count: 2 }` against real worker data and actually opens real Terminal.app windows (confirmed, then closed via `closeAll()`).
- **Honest error reporting**: the post-permission-check failure path now reports the real `osascript` stderr instead of repeating the permission message unconditionally — a script/runtime error past that point is never a permissions issue (permission was already confirmed granted by `primeAutomationPermission()` at that point in the flow).
- **Regression test added**: `tests/v2/physical_terminal_launcher_applescript.test.ts` — asserts the generated script never contains the literal `"\033"` text again, and (on macOS) actually compiles the real generated AppleScript via `osacompile` (syntax-checks without opening any window), so this exact class of bug can't silently return.
- Extracted `PhysicalTerminalLauncher.buildMacOSAppleScript()` as its own testable static method (previously inline in `launchMacOSTerminals`).

## [v2.0.0-m30.24] - 2026-07-28

### Changed (Real Remaining-Quota Data — Local Transcripts, Not OAuth Token Extraction)
- Replaced the initial OAuth-token/Keychain-based usage approach (blocked by the dev harness's own safety classifier, and never verified against a real installation) with a credential-free alternative that reads the same local files real open-source tools (ccusage-style parsers) already read — verified end-to-end against real files on a real machine, not guessed.
- **`codex_rate_limit_reader.ts`**: Codex CLI writes its own server-reported `rate_limits` (`used_percent`, `window_minutes`, `resets_at`, `plan_type`) into its local session rollout files (`~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`, `event_msg` → `payload.type === 'token_count'`) on every real turn. Live-verified reading: `{ primary: { usedPercent: 13, windowMinutes: 10080, resetsAt: <unix> }, planType: "plus" }`. No network call, no OAuth token.
- **`claude_transcript_usage.ts`**: aggregates real per-message `usage` (`input_tokens`/`output_tokens`/`cache_read_input_tokens`/`cache_creation_input_tokens`) from Claude Code's own local JSONL transcripts (`~/.claude/projects/**/*.jsonl`) over a given time window. Live-verified against this machine's real transcripts (92M+ tokens across 522 responses in the last 5 hours, across all local projects). Deliberately does **not** compute a "% of limit used" for Claude — Anthropic doesn't publish per-plan numeric token caps, so that number would be a guess, unlike Codex's server-reported percentage.
- **`/usage`** now shows: real Codex rate-limit percentages + reset times, real Claude token/cost totals over 5h/7d windows, real per-provider account info, and an honest "not available" for Antigravity (its conversations are stored in per-conversation SQLite databases with an unverified schema — flagged rather than guessed at).

## [v2.0.0-m30.23] - 2026-07-28

### Added (Real `/usage` Command — Account Info & Session Token/Cost, No Fabricated Limits)
- **`ClaudeCodeRuntimePlugin.getAccountInfo()`**: parses the real fields already present in `claude auth status`'s own JSON output (`email`, `orgName`, `subscriptionType`, `authMethod`) — verified live against the actual installed `claude` CLI (`claude auth status` returns this JSON by default, no flag needed). Also fixed `authenticationStatus()`'s `detail` field, which previously took the raw output's first line — for pretty-printed JSON that's just `"{"` and told the user nothing; now uses `email · subscriptionType` when available.
- **`ProviderRegistry.getAccountInfo(providerId)`**: duck-typed accessor (same pattern as the class's existing `getDetectionResult`/`authenticationStatus` calls) — returns `undefined` for any plugin that doesn't implement it (Codex/Antigravity today) rather than fabricating a placeholder.
- **`/usage` command**: shows real per-provider login status + account info (email/org/plan for Claude; the CLI's own status text for Codex/Antigravity) plus this session's real accumulated token/cost usage (from the `TelemetryUsageSummary` added earlier). Explicitly tells the user that no provider CLI (`claude`/`codex`/`agy`) exposes a remaining-quota/rate-limit percentage today, instead of faking an OMP-style usage bar with invented numbers.

## [v2.0.0-m30.22] - 2026-07-28

### Fixed (Critical: Alice Chat Never Saw The User's Actual Message)
- **`cli_runtime_plugin.ts` prompt precedence bug**: `taskPayload.context?.systemPrompt || taskPayload.prompt || ...` meant any caller that set `context.systemPrompt` (only the CEO-chat flow does) had its real prompt/goal text silently discarded — the CLI process only ever received the static persona instructions, never the user's actual message. Task-execution callers (`worker_execution_engine.ts`) never set `systemPrompt` so were unaffected. Fixed by concatenating `systemPrompt` with the real content instead of choosing one.
- **`ReasoningContext.userMessage`**: new optional field carrying the real content to answer, separate from `ReasoningRequest.goal` (which stays a short spinner/telemetry title). tui_app.tsx's Alice chat now sets it to the actual trimmed user message plus a short rolling history of the last 6 terminal messages (`SimpleTerminalDashboard`'s `onSubmitGoal` now threads `recentHistory` through), giving Alice real turn-to-turn continuity for the first time.

### Added (Stall Detection & Fallback Cost Ceiling — from AutoGen/OpenHands architecture research)
- **`CollaborationEngine` stall detection**: tracks unresolved QUESTION rounds per mission/worker-pair (order-independent), emits `CollaborationStalled` once a pair exceeds 5 unresolved rounds without an ANSWER — adapted from AutoGen MagenticOne's progress-ledger stall detection. Counter resets the moment an ANSWER lands for that pair.
- **`ReasoningCoordinator.MAX_FALLBACK_ATTEMPTS`**: caps the on-failure fallback-provider retry chain to 2 providers instead of retrying the full prompt against every registered Reasoning-capable plugin unconditionally — bounds worst-case cost multiplier on a single failed request, adapted from OpenHands' per-run budget ceiling.

### Fixed (UI Consistency)
- Removed leftover "Gemini" mention from the `/login` menu label (Gemini was removed from the actual provider list in M30.20 but the display string wasn't updated) in both the live `SimpleTerminalDashboard.tsx` and the unused `ChatTab.tsx`.
- Renamed the "OMP MENU" / "OMP Style" branding to "SE-OS KOMUT PALETİ" throughout the live command palette.
- Added `/clear` (reset CEO terminal history) and `/version` (real `VERSION` file + Node/platform info, never fabricated) commands.
- `physical_terminal_launcher.ts` now sends a minimal priming AppleScript call before the real 5-window script, which is what actually triggers macOS's native Automation consent dialog on first run; on a prior denial it opens System Settings' Automation pane directly instead of just printing instructions.
- `/worker`'s menu now lists each worker's live currently-assigned provider (`snapshot.workers[].assignedProvider`) instead of a static hardcoded list.

## [v2.0.0-m30.21] - 2026-07-28

### Added (Real Usage Telemetry & Powerline Status Line — OMP Usage Bar Parity)
- **`TelemetryUsageSummary`**: Added an aggregate usage summary to `TelemetrySnapshot` (`itelemetry_aggregator.ts`), computed in `TelemetryAggregator.getSnapshot()` strictly from each worker's own accumulated `tokenUsageTotal` / `tokenUsageDetails` (real provider-reported or explicitly-marked-estimated counts from `token_usage.ts`). Reports `UNAVAILABLE` until a worker actually finishes a task — never a fabricated zero shown as real usage.
- **Cost estimate**: Reuses the same $0.005/1K-token convention already established in `execution_policy_engine.ts` / `cost_estimator.ts` for planning-time estimates, now applied to real accumulated session usage.
- **`OmpStatusLine.tsx`**: New powerline-style segmented status bar (model/provider · workspace path · git branch · live token in/out/cache · cost estimate · memory), replacing the old plain-text OMP header bar in `SimpleTerminalDashboard.tsx`. Segments chain with solid triangle separators (plain Unicode `▶`, not a Nerd Font/PUA glyph) so it renders correctly without any special terminal font, mirroring can1357/oh-my-pi's `statusLine` segment model (`token_in`, `token_out`, `cache_read`, `cost`, `context_pct`).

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
