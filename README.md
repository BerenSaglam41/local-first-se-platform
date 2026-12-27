# SE-OS — Local-First AI Software Engineering OS

SE-OS is an experimental local orchestration project for coordinating coding-agent CLIs. A person provides a goal through a terminal interface; a kernel manages workers, provider plugins, tasks and telemetry. A separate browser dashboard displays the running kernel's local telemetry.

> **Project status:** experimental. Local builds, automated tests and the dashboard connection can be checked independently; they do not prove that every provider integration or autonomous project workflow works end to end. Review generated changes and use a disposable workspace while evaluating it.

![SE-OS dashboard connected to a local kernel with idle workers](docs/images/dashboard-live.jpg)

*Actual dashboard capture from a clean local session. The workers are idle; this is not evidence of a completed AI task.*

## What is in the project?

- **CEO terminal:** a text interface for entering goals and viewing workforce status.
- **Worker and provider layer:** configured workers can use different CLI plugins, such as Claude Code, Codex CLI and Antigravity. The tools need to be installed and authenticated separately.
- **Mission and workspace components:** planning, task routing, isolated workspaces, verification and event tracking.
- **Browser dashboard:** a read-only view of local telemetry, workers, events and verification status. It does not replace the terminal for issuing goals.

The configured example workers are Alice (architecture), Bob (backend), Charlie (security/reliability), Diana (quality/accessibility) and Eve (research/release). Provider availability depends on the local machine and account.

## Requirements

- Node.js and npm. The build and tests below were checked with Node 24 and npm 11 on macOS.
- Git. Some integration tests require `tmux` and the ability to open local network sockets.
- To use a real provider, install and sign in to its CLI separately and review its permissions and costs. No API keys or local session data belong in this repository.
- The `/terminals` feature uses iTerm2 on macOS and has not been verified as part of this check.

## Install and run

```bash
git clone https://github.com/BerenSaglam41/local-first-se-platform.git
cd local-first-se-platform
npm ci
npm run build
npm start
```

Run `npm start` in an interactive terminal. The terminal starts the kernel and, when available, a local telemetry server at `http://127.0.0.1:4317/api/telemetry`. Type `/help` for the available commands and press Ctrl+C to exit. Start with a disposable project and a small goal, such as: “Explain the structure of this sample project.” Do not point an autonomous agent at sensitive or irreplaceable files without reviewing its access.

### Dashboard

In a second terminal, from the repository root:

```bash
cd dashboard
npm ci
npm run dev -- --host 127.0.0.1
```

Open `http://127.0.0.1:3000/` while the terminal application is running. If the kernel is stopped or the telemetry endpoint is unreachable, the dashboard shows **LIVE TELEMETRY UNAVAILABLE** and empty data rather than simulated results.

![Dashboard displaying the disconnected state](docs/images/dashboard-offline.jpg)

The kernel's port can be changed with `SE_OS_TELEMETRY_PORT`; set `VITE_SE_OS_API_URL` when starting Vite if using a different telemetry URL. The default local server permits browser requests from localhost or 127.0.0.1 on ports 3000 and 5173. Keep it local: its telemetry may contain project details and does not provide authentication.

```bash
# Example: choose another telemetry port (use a separate terminal for each command)
SE_OS_TELEMETRY_PORT=4321 npm start
# In dashboard/:
VITE_SE_OS_API_URL=http://127.0.0.1:4321/api/telemetry npm run dev -- --host 127.0.0.1
```

## Development and verification

```bash
npm run build
npm test
cd dashboard && npm run build
```

The test suite includes unit and integration tests; some launch local processes, create temporary workspaces or bind local ports. Use an isolated environment and inspect test output if a dependency or platform feature is unavailable. Provider-specific tests using fakes do not establish that a live provider is installed, authenticated or functional.

## Project layout

| Path | Purpose |
| --- | --- |
| `src/v2/` | Kernel, CLI, workers, routing, telemetry and terminal UI |
| `dashboard/` | React/Vite dashboard |
| `plugins/` | Provider and runtime integrations |
| `tests/` | Unit and integration tests |
| `docs/adr/` | Architecture decision records |
| `.agents/skills/` | Agent workflow and skill material |

Local `.env` files, SQLite databases, generated artifacts, dependencies, logs and `.se_workspaces` are ignored by Git. Cloning restores tracked source and history, not local credentials, sessions, generated workspaces or databases. Back up anything you need separately before deleting a checkout.

## Safety and limitations

Agent CLIs can read or modify files, run commands and consume paid services according to their permissions. Review their configuration and changes. Never commit credentials or private project data to a public repository. Telemetry is local but unauthenticated; avoid exposing its port to other machines. Historical documents and changelog entries may describe earlier designs rather than currently verified functionality.
