# ADR-0019: The Shipped Example Plugin Never Actually Loaded Under Real Execution

## Status
Approved

## Context
Found by actually running the built CLI end-to-end (`node dist/v2/cli/bin.js`, and a standalone
driver script exercising `Kernel.boot()` + `registerDefaultProviders()` + a real project run) —
not by reading code. `registerDefaultProviders()` (`default_provider_bootstrap.ts`) unconditionally
calls `DynamicPluginLoader.loadPluginsFromDirectory('./plugins')` on every real boot.
`DynamicPluginLoader` does a genuine `import(absolutePath)` of each plugin's raw `.ts` `entryPoint`
at runtime (`dynamic_plugin_loader.ts:61`) — it is never pre-compiled or bundled first, unlike
everything under `src/v2/**`.

That real dynamic import runs under Node's own native TypeScript execution (type-stripping) —
**not** ts-jest, the transform every other test in this suite goes through. This is exactly why
this bug could exist indefinitely without any Jest test ever catching it: ts-jest performs a full
TypeScript compile (parameter properties, type-only import elision, and CommonJS `__dirname` all
work fine under it), silently masking exactly the class of bugs that only break under Node's
stricter native execution mode.

`plugins/claude-cli`'s shipped example plugin — the one plugin this repo actually ships, referenced
by its own `plugin.json` as the real `entryPoint` — failed to load with **four separate, real,
stacked errors**, discovered one at a time by actually running it and reading the real thrown error
after each fix:

1. **Missing explicit `.ts` extensions on relative imports.** Real Node ESM module resolution
   requires them; TypeScript's own `moduleResolution: "bundler"` (this project's tsconfig) doesn't,
   which is why nothing under `src/v2/**` needs them for its normal esbuild/tsc-built path — but a
   raw runtime `import()` of unbundled `.ts` source does.
2. **TypeScript parameter-property constructor shorthand** (`constructor(private x: T)`, present
   in `claude_process.ts` and `claude_session.ts`). Node's type-stripping only strips type
   annotations — it never transforms code — and this shorthand requires real code generation
   (`this.x = x;`), so it throws `TypeScript parameter property is not supported in strip-only
   mode`.
3. **A plain (non-`type`) import of purely type-only bindings** from `iplugin_framework.ts` (a pure
   contracts file — verified every one of the six imported names is a type alias or interface, zero
   runtime exports). Node's stripping erases `export type`/interface declarations from the
   **target** module too, so a non-`type` import of one fails at runtime with "does not provide an
   export named X" the moment the importing module is evaluated.
4. **`__dirname`, a CommonJS-only global, referenced directly** in `claude_runtime_plugin.ts`. This
   file runs as real ESM (this project's `package.json` sets `"type": "module"`), where `__dirname`
   does not exist at all.

Each of these is caught by `DynamicPluginLoader`'s own try/catch and only ever produced a
`console.warn`, never a crash — which is precisely why the shipped example plugin could sit
permanently broken without ever surfacing as a hard failure anywhere: `registerDefaultProviders()`
continues on regardless, so real SE-OS sessions have always run with zero dynamic plugins actually
loaded, silently.

**A fifth wrinkle surfaced once the first four were fixed**: `tests/v2/dynamic_plugin_loader.test.ts`
and `milestone4_claude_plugin.test.ts` (pre-existing tests, both calling the real
`registerDefaultProviders()`) started failing. Jest patches Node's module resolution globally for
its own process, so even `DynamicPluginLoader`'s genuinely dynamic `import()` call gets routed
through ts-jest's compile when running under Jest — a *third* execution environment, distinct from
both real native execution and a plain `node --experimental-strip-types` subprocess. ts-jest's
default TypeScript compile flatly rejects `.ts`-extensioned import specifiers
(`TS5097: allowImportingTsExtensions not enabled`), which is a genuine, real three-way constraint:
the same source must satisfy real Node ESM (needs `.ts` extensions), ts-jest's compile (rejects them
by default), and — favorable in this instance — the `import type`/parameter-property fixes, which
are valid under both.

## Decision
Fixed all four in the plugin's own source (not `DynamicPluginLoader`, which behaves correctly — the
plugin's code was what didn't match the execution models it actually runs under), plus one test
config change for the fifth wrinkle:
- Added explicit `.ts` extensions to every relative import in the entry point's real transitive
  closure (`claude_runtime_plugin.ts`, `claude_session.ts`, `claude_executor.ts`).
- Converted `claude_process.ts` and `claude_session.ts`'s parameter-property constructors to
  explicit property declarations + manual body assignment.
- Converted `claude_runtime_plugin.ts`'s import from `iplugin_framework.ts` to `import type`.
- **Removed the `__dirname`-based `plugin.json` file read entirely**, rather than replacing it with
  `import.meta.url` (the "real ESM equivalent" originally tried here): the fallback object used
  when the file read failed was already byte-for-byte identical to `plugin.json`'s actual content,
  so the file read was redundant. Removing it removes `__dirname` *and* sidesteps `import.meta`,
  which ts-jest's default (CommonJS-targeted) compile of this same file also rejects
  (`TS1343`) — a plain constant now serves both execution environments with zero behavioral change.
- `jest.config.cjs` now overrides `ts-jest`'s per-test tsconfig with
  `allowImportingTsExtensions: true` + the required paired `noEmit: true`. This is scoped to
  ts-jest's own in-memory compile only — the real `npm run build` still runs a separate, unmodified
  `tsc -p .` against the untouched root `tsconfig.json` and still emits `dist/` normally.

### Alternatives considered
1. **Pre-compile `./plugins` (e.g. via `tsc`) before `DynamicPluginLoader` imports anything**,
   instead of fixing the plugin's source to be native-execution-compatible. Rejected as a much
   larger change (a new build step, a new output directory convention, and a real decision about
   whether third-party plugin authors are expected to ship pre-built JS or raw TS) — out of scope
   for fixing a demonstrated, narrow defect in the one plugin this repo actually ships. Worth a
   separate ADR if/when real third-party plugins need to be supported at scale.
2. **Have `DynamicPluginLoader` swallow and ignore these errors more thoroughly** (e.g. skip
   logging). Rejected: the warning correctly reports a real failure; hiding it would trade an
   honest signal for silence, the opposite of this project's own stated priorities (ADR-0009,
   ADR-0013).
3. **Delete the broken example plugin entirely** instead of fixing it. Rejected: it's the one
   concrete, working reference implementation for what a real dynamic plugin looks like; leaving it
   permanently broken (or removing it) means the *next* real plugin author has no working example to
   copy and would very likely reproduce the exact same four mistakes.
4. **Keep the `import.meta.url` fix and instead give ts-jest a separate ESM module target** so
   `import.meta` becomes valid under it too. Rejected: this is a materially bigger, riskier change
   (Jest's ESM mode affects the whole suite's module semantics) to solve a problem the file didn't
   actually need to have in the first place, once the redundant file read was recognized as removable.

## Consequences
- `plugins/claude-cli`'s example plugin now genuinely loads under Node's real native TypeScript
  execution — verified directly: `new DynamicPluginLoader().loadPluginsFromDirectory('./plugins')`
  now returns `['plugin-claude-cli']` instead of `[]`.
- The two pre-existing Jest tests that exercise this same dynamic-load path
  (`tests/v2/dynamic_plugin_loader.test.ts`, `tests/v2/milestone4_claude_plugin.test.ts`) pass again
  — they had regressed when the `.ts`-extension fix landed, since Jest routes even a genuinely
  dynamic `import()` through its own ts-jest transform, a third execution environment distinct from
  both real native execution and a plain subprocess.
- Added `tests/v2/reliability/dynamic_plugin_loader_real_ts_execution.test.ts`, which spawns a real
  `node --experimental-strip-types` subprocess doing the actual dynamic import (bypassing ts-jest
  entirely, since ts-jest cannot reproduce this bug class at all) and asserts the plugin
  instantiates and reports its real manifest id and capabilities. Verified this test fails against
  the pre-fix code (reverted the `__dirname` fix locally, confirmed the subprocess exits non-zero)
  before restoring the fix.
- Any future first-party or third-party plugin placed under `./plugins/<name>/` with a raw `.ts`
  `entryPoint` in its `plugin.json` now has one concrete, actually-working reference implementation
  to model itself on, avoiding all four of these otherwise-easy-to-repeat mistakes.
