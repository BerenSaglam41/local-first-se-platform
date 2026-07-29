# Local-First AI Software Engineering OS (SE-OS)

SE-OS is a provider-agnostic, event-driven, local-first Operating System designed to orchestrate multiple AI coding agents (Claude CLI, Codex CLI, Antigravity, etc.) to function as an integrated software development company.

### Frontend agent capability

Frontend tasks automatically receive the vendored Impeccable skill at
`.agents/skills/impeccable`. The full package includes its workflow, command
references, quality floor, and supporting scripts. SE-OS copies it into each
isolated worker workspace and points the selected provider to the relevant
files, so Claude, Codex, and Antigravity use the same frontend standards
without injecting the entire skill into every prompt.

### Get Shit Done (GSD) for Antigravity integration

The project includes full integration of the **Get Shit Done (GSD)** context engineering layer (`.agent/workflows`, `.agents/skills`, `.gsd/`). This provides structured spec-driven development, planning (`/plan`), execution (`/execute`), verification (`/verify`), and milestone management for Antigravity and multi-agent workforces.

### Token usage telemetry

The runtime requests machine-readable usage from Claude and Codex when supported
and normalizes input, output, cached-input, and total tokens. The TUI labels these
values as `REAL TOKENS`. Providers that do not expose usage data, currently
Antigravity, are explicitly labeled `EST. TOKENS` and are never presented as
billing-accurate.

The default workforce roles are intentionally explicit: Alice owns architecture,
Bob backend, Charlie QA/security, Diana frontend/UX plus documentation, and Eve
research/devops. The primary dashboard keeps provider logs out of the CEO view
and shows one concise workforce output panel with only task status and short
progress text.

### Real Workforce Terminals (/terminals)

SE-OS allows running the interactive CEO chat in full synchronization with the real workforce processes. Typing `/terminals` in the input bar will split the current iTerm2 window into:

  - **Top Half**: The active, interactive CEO Chat Console where you can type goals and communicate with the workforce.
  - **Bottom Half**: 5 side-by-side vertical columns, each permanently mapped to one of the 5 real workforce employees:
    - **Column 1: Alice** (`emp-alice.log`) — Architecture & Planning
    - **Column 2: Bob** (`emp-bob.log`) — Backend Implementation & Database
    - **Column 3: Charlie** (`emp-charlie.log`) — QA & Security/Reliability
    - **Column 4: Diana** (`emp-diana.log`) — Frontend/UX & Documentation
    - **Column 5: Eve** (`emp-eve.log`) — DevOps & Release Verification

Each bottom pane runs `tail -F` on the employee's dedicated log file. When they are assigned a task, their pane will display exactly what they are thinking, the prompts they receive, and their live execution outputs in real-time, visualizing the complete collaborative workflow.
---

## 🏗 System Architecture Diagram

```mermaid
graph TD
  User[Human CEO] --> Bootstrap[Bootstrap / CLI Main]
  
  subgraph Application Layer [Application Layer]
    DI[DI Container]
    Config[Config Loader]
  end

  subgraph Context Optimization Layer [Context Layer]
    VFS[Virtual File System]
    AST[AST Parser]
    Slice[Code Slice Engine]
    Deps[Dependency Resolver]
    Builder[Context Builder]
  end

  subgraph Process Runtime Layer [Runtime Layer]
    Runtime[Process Runtime]
    Handle[Execution Handle]
  end

  subgraph Persistence & Telemetry [Persistence Layer]
    Repo[SQLite Relational Repository]
    Logger[Structured JSON Lines Logger]
  end

  Bootstrap --> DI
  DI --> VFS
  DI --> Runtime
  DI --> Repo
  
  VFS --> Cache[InMemory Cache]
  AST --> TreeSitter[Tree-sitter Native Library]
  Runtime --> ChildProcess[Node child_process spawn]
```

---

## 🚀 Runtime Kernel & Process Execution Model

The **Provider Runtime Kernel** provides a robust, cross-platform layer to spawn, monitor, and pipe data into external CLI engines (both local LLMs like Ollama and cloud agent CLIs like Claude Code).

### Key Features:
* **Interactive PTY Pipe**: Full streaming and piping support for `stdin`, `stdout`, and `stderr` streams, allowing interactive shell loop execution.
* **Process Lifecycle State Machine**: Tracks execution state transitions (`CREATED`, `STARTING`, `RUNNING`, `STOPPING`, `FINISHED`, `FAILED`, `CANCELLED`, `TIMEOUT`).
* **Active Cancellation & Isolation**: Integrated with native `AbortController` cancellation signals and process-safe cleanup guards.
* **Resource Monitoring**: Tracks process start/end timestamps, PIDs, duration metrics, and exit signals with zero external dependencies.
* **Security Safeguards**: Executes executables directly without string-concatenated shell commands, eliminating the risk of shell injections.

---

## 📈 Milestone Development Progress

| Milestone | Title | Focus Area | Status |
| :--- | :--- | :--- | :--- |
| **Milestone 1** | Kernel Core & Telemetry | SQLite Persistence, Structured Logging, DI Bootstrapping | **Completed & Merged** |
| **Milestone 2** | VFS & AST Context Slicer | Tree-sitter Parser, Slicing Engine, Transitive Dependency Resolver | **Completed & Merged** |
| **Milestone 3** | Provider Runtime Kernel | Pseudo-Terminal Spawner, Cancellation, Resource Monitoring | **Completed & Merged** |
| **Milestone 4** | State Machine & Task Scheduler | Event Bus, DAG State Transitions, FIFO Queue | Planned |
| **Milestone 5** | DAG Workflow Compiler | Codebase Workflow Orchestrator, Human Review Gate | Planned |
| **Milestone 6** | Sandboxed Workspace & TUI | Sandboxing, Live Multi-Pane Tmux Dashboard UI | **Completed (v1.2.0)** |

---

## 🖥 Live Multi-Pane Tmux Runtime Dashboard

SE-OS features an automated 5-pane `tmux` execution dashboard providing real-time unbuffered visibility into every stage of the engineering pipeline.

### CLI Usage:
```bash
# Execute task with automated workspace detection and live tmux dashboard:
se-os run --workspace /path/to/project --task "Implement a calculator class"

# Alternatively via npm:
npm start -- --workspace . --task "Implement a calculator class"
```

### Dashboard Pane Architecture:
* **Pane 1 (Main Console)**: Main console user interaction, active stage indicators, overall progress meters, and detailed execution report summary.
* **Pane 2 (Knowledge Engine)**: Live output from Workspace Scan, Project Knowledge Engine indexing, tech stack detector, and AST Context Builder compilations.
* **Pane 3 (Provider)**: Real-time streaming output from `ClaudeProvider` (prompt sent length, thinking status, streamed tokens/response, duration).
* **Pane 4 (Verification)**: Live stdout and stderr from `npm install`, `npm run build`, `npm test` exactly as executed.
* **Pane 5 (Git)**: Real-time repository status, `git diff`, `git status`, `git commit` hash, and `git tag`.

### Session Persistence & Reconnection:
When execution finishes (SUCCESS or FAILURE), the dashboard leaves the `se-os` tmux session running in the background so developers can inspect raw stdout/stderr logs and exit codes.

To reconnect to the active dashboard at any time:
```bash
tmux attach -t se-os
```

---

## 📁 WorkspaceManager & Polyglot Support

SE-OS operates on arbitrary target workspaces across multiple programming languages and project structures.

### Supported Project Types & Default Commands:
| Language / Ecosystem | Manifest File | Default Build Command | Default Test Command |
| :--- | :--- | :--- | :--- |
| **Node.js** | `package.json` | `npm run build` / `npx tsc --noEmit` | `npm test` |
| **Python** | `pyproject.toml` / `setup.py` | `python -m py_compile` | `pytest` |
| **Rust** | `Cargo.toml` | `cargo check` | `cargo test` |
| **Go** | `go.mod` | `go build ./...` | `go test ./...` |
| **Java** | `pom.xml` / `build.gradle` | `mvn compile` / `./gradlew build` | `mvn test` / `./gradlew test` |

### Key Capabilities:
* **Root Location**: Automatically searches parent directories to find the project root containing manifest markers or `.git`.
* **Path Validation**: Validates path existence and directory permissions, handling `~` home expansions.
* **Target Isolation**: All `GitManager` and `VerificationRunner` commands execute strictly inside `rootPath`. The SE-OS repository is never modified unless specified as the workspace.

---

## 📂 Application Layer & Task Execution

SE-OS separates low-level infrastructure (databases, terminals, parsers) from software engineering use cases via the **Application Layer**. 

### TaskExecutionService
The `TaskExecutionService` is the single entry point for orchestrating and executing engineering tasks. 

#### Responsibilities:
1. **Validation**: Validates incoming `EngineeringTask` models to prevent malformed requests.
2. **Context Compilation**: Calls `IContextBuilder` to build a minimal code context slice matching the task description.
3. **AI Execution**: Resolves the configured provider (`MockProvider` or `ClaudeProvider`) and executes the task against the gathered context.
4. **Structured Results**: Wraps execution output, runtimes, status metrics, and errors into a clean, provider-independent `ExecutionResult`.

### Code Modification Pipeline
The platform includes an automated pipeline that applies the generated code changes back to the workspace safely.

#### Pipeline Flow:
1. **ResponseParser**: Extracts fenced markdown code blocks or plain source code from the raw AI response and associates them with target files based on filename headers, comments, or textual context clues.
2. **PatchGenerator**: Inspects the parsed code blocks, validating them against the allowed `workspaceFiles` of the `EngineeringTask` to prevent writing unauthorized files.
3. **WorkspaceUpdater**: Performs atomic writes to the workspace files, keeping identical files skipped to save filesystem cycles and preserving original formatting.

### Execution Validation Pipeline
To ensure safety and protect the codebase, the platform includes a validation gate that inspects raw AI responses and parsed blocks before any disk modifications are executed.

#### Validation Checks:
1. **Empty/Conversational Detection**: Detects empty or purely conversational responses (prose) and prevents them from overwriting source files.
2. **Structural Integrity**: Checks for unbalanced brackets/braces and malformed fenced code blocks to prevent introducing syntax errors.
3. **Language Matching**: Verifies that the language tag in markdown blocks (e.g. `typescript`) aligns with the file extension (e.g. `.ts`).
4. **Confidence Score**: Dynamically calculates a parser confidence score (0.0 to 1.0) and rejects patches falling below the threshold.

### Autonomous Retry Engine
To recover from compiler errors, syntax anomalies, and test failures, the platform implements an autonomous self-repair loop:

#### Retry Algorithm:
1. **Verification Gate**: After patches are applied, the `VerificationRunner` runs verification commands sequentially.
2. **Failure Analysis**: If validation fails or a verification command exits with a non-zero code, the `RetryEngine` captures:
   - The original task instructions.
   - The previously generated response.
   - Captured compiler errors/test outputs and logs.
3. **Correction Prompts**: Constructs a structured correction instruction detailing the previous attempt failures and errors.
4. **Iterative Repair**: Invokes the provider with the correction instruction to re-attempt patching and verification, up to `MAX_RETRY_COUNT` (default: 3). If verification passes, the loop terminates immediately with success.

### Git Integration Stage
Git acts as the final stage of the engineering execution pipeline, providing safety commits on success and automatic rollbacks on failure.

#### Configuration:
- `AUTO_COMMIT=true|false`: Automatically stage and commit verified task changes to Git on success (default: `true`).
- `AUTO_ROLLBACK=true|false`: Automatically discard modified and untracked files if verification ultimately fails after all retries (default: `true`).
- `COMMIT_MESSAGE_TEMPLATE`: Structured commit message template supporting conventional commits. Templated fields include `{{taskId}}` and `{{taskDescription}}`.

#### Rollback Execution:
If verification fails, the system detects all files modified across all retry attempts. It performs a targeted `git checkout -- <file>` for tracked files and deletes untracked files, safely restoring the repository to its clean state before execution without disrupting other unrelated modifications.

---

## 🏃‍♂️ Quick Start Demo

The platform includes an end-to-end executable demonstration that validates VFS file parsing, AST slicing, dependency resolution, process execution, and output streaming.

### 1. Fallback / Mock Mode (Default)
By default, if the Claude CLI is not detected on your system, the demo automatically falls back to a simulated `MockProvider`:

```bash
# Run E2E Demo in Fallback/Mock Mode
npx ts-node src/demo.ts
```

### 2. Real AI Mode (Claude CLI)
To run the demo with a real AI provider:
1. **Install Claude CLI**: Install the official Anthropic Claude CLI tool on your system path.
   ```bash
   npm install -g @anthropic-ai/claude-code
   ```
2. **Authenticate**: Log in to your Anthropic account through the CLI.
   ```bash
   claude login
   ```
3. **Configure Provider**: Set the configuration environment variables in your `.env` or pass them inline:
   ```bash
   PROVIDER_TYPE=claude
   CLAUDE_EXECUTABLE=claude
   ```
4. **Execute**:
   ```bash
   npx ts-node src/demo.ts
   ```

### Expected Output:
1. Bootstraps the DI container and starts connection to SQLite.
2. Creates a mock TypeScript file under `demo_workspace/math_helper.ts`.
3. Runs the AST Context Builder on the target symbol `add`, resolving its class structure and `OperationConfig` interface dependencies.
4. Detects the Claude CLI in the system path (or falls back to mock) and spawns it using `ProcessRuntime`.
5. Feeds the sliced context into the provider, streaming back the actual refactored output or response chunk-by-chunk.
6. Displays final execution metrics (PID, duration, success/exit status) and cleans up the workspace.
