# ADR-0020: Scoped `--add-dir` Access Grants for the CEO Chat

## Status
Approved

## Context
Live-reported during real usage: the CEO asked Alice (via the conversational chat, not a
structured `runProject` mission) to inspect an existing project folder on the Desktop. Alice
honestly replied that her session was scoped only to the `local-first-se-platform` project folder
and had no access to the Desktop, offering two real resolution paths (copy the folder in, or widen
permissions) rather than fabricating an inspection she couldn't actually perform.

Tracing this: the conversational Alice chat call (`tui_app.tsx`'s direct `requestReasoning()` for
free-form chat, distinct from the `[ASK_TEAM]` broadcast and from `runProject`) never sets
`context.workspacePath` at all. `ReasoningCoordinator` passes `cwd: request.context?.workspacePath`
through to the spawned `claude` process; with it `undefined`, Node's `spawn` defaults `cwd` to the
current process's own working directory — the SE-OS repo root, since that's where `npm run tui` was
launched from. The real `claude` CLI's own file-tool sandbox is scoped to `cwd` by default (a
deliberate, real safety boundary — verified via `claude --help`, which also documents the escape
hatch: `--add-dir <directories...>`, "Additional directories to allow tool access to"). Alice's
report was accurate, not a bug in the strict sense — but the conversational chat had no way to use
the escape hatch even when the CEO clearly named a real, existing folder.

## Decision
- `ReasoningContext` gained `additionalAccessPaths?: string[]` — real, existing directories a
  caller explicitly grants read access to for one specific request, mapping to the real
  `claude --add-dir` flag in `ClaudeCodeRuntimePlugin.execute()`.
- Added `extractExistingPaths()` (`extract_existing_paths.ts`): scans free chat text for
  `/`- or `~`-prefixed path-shaped tokens and returns only the ones that pass `fs.existsSync` right
  now — a typo, a hypothetical example, or pasted code is silently dropped rather than granted or
  flagged as an error.
- The conversational Alice chat call now runs the CEO's message through this extractor and, when it
  finds a real path, passes it as `additionalAccessPaths` **and** appends a note to the system
  prompt naming the grant explicitly (`"You have been granted real, temporary read access to: ...
  actually inspect it with your file tools, do not claim you lack access"`) — without this note, a
  model that already "knows" (from its own training/session context) that it's normally sandboxed
  could keep declining even after the real access grant was made.
- Scoped to the specific request: nothing is granted for a chat turn that doesn't reference a real
  existing path, and nothing persists across turns.

### Alternatives considered
1. **Always grant a fixed set of directories (e.g. the user's home directory or Desktop) to every
   worker call.** Rejected: broader than what any single request actually needs, and it's a
   standing grant rather than a per-request one — the narrower, path-detected approach gives the
   same real capability only when the CEO's own message actually names something real.
2. **Widen `workspacePath` itself for the conversational chat call** (e.g. default it to the
   detected path) instead of adding a distinct `--add-dir` grant. Rejected: `workspacePath` is also
   the process's `cwd` — changing it would relocate where Claude's own tool calls (file
   reads/writes, `cd`-relative operations) actually operate, not just widen what's *readable*; a
   chat-mode "let me take a look" request should not also relocate the working directory a
   subsequent tool call operates against.
3. **Leave the constraint as-is and only improve Alice's own wording.** Rejected outright by the
   user: they explicitly asked for the access gap itself to be closed, not just described better.

## Consequences
- A CEO chat message that names a real, existing path (anywhere on disk the running user account
  can read) now genuinely grants Alice read access to it for that one request via the real
  `claude --add-dir` flag — no more incorrectly-scoped "I can't see that" replies for something
  real that was actually named.
- Added `tests/v2/reliability/add_dir_access_grant.test.ts` (7 cases): path detection (absolute,
  `~`-relative, punctuation-stripped, non-existent-path rejection, no-path-present), and the real
  CLI plugin appending `--add-dir` exactly when (and only when) a path was granted — verified this
  regresses (and correctly fails) when the flag-building code is reverted, before restoring it.
- Requires a rebuild (`npm run build`) and TUI restart to take effect in an already-running session
  — this is a source change to the bundled CLI, not a runtime-configurable behavior.
