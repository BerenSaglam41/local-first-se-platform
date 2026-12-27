import { spawnSync } from 'child_process';
import * as path from 'path';

/**
 * Real bug (found by actually running the built CLI, not by reading code): DynamicPluginLoader
 * (dynamic_plugin_loader.ts) is called unconditionally on every real registerDefaultProviders()
 * boot to load `./plugins`, and does a genuine `import(absolutePath)` of each plugin's raw .ts
 * `entryPoint` at runtime — it is never pre-compiled or bundled first. That real dynamic import
 * runs under Node's own native TypeScript execution (type-stripping), NOT ts-jest — the transform
 * every OTHER test in this suite goes through, which is why this specific bug could exist for a
 * long time without any Jest test ever catching it: ts-jest performs a full TypeScript compile
 * (parameter properties, type-only elision, and CJS __dirname all work fine under it), silently
 * masking exactly the class of bugs that only break under Node's stricter native execution mode.
 *
 * plugins/claude-cli's shipped example plugin (referenced by its own plugin.json as the real
 * entryPoint) failed to load with FOUR separate, real, stacked errors under actual execution:
 *   1. Relative imports missing explicit .ts extensions (required by real Node ESM resolution).
 *   2. TypeScript parameter-property constructor shorthand (`constructor(private x: T)`) — not
 *      supported by Node's type-stripping, which only strips annotations, never transforms code.
 *   3. A plain (non-`type`) import of purely type-only bindings from a pure-interfaces contracts
 *      file — Node's stripping erases `export type`/interface declarations from the TARGET module
 *      too, so a non-`type` import of one fails at runtime with "does not provide an export".
 *   4. `__dirname`, a CommonJS-only global, referenced directly — this file runs as real ESM
 *      (this project's package.json sets "type": "module"), where `__dirname` does not exist.
 *
 * This test spawns a REAL `node` subprocess (matching how DynamicPluginLoader itself actually
 * runs the plugin — never through Jest's ts-jest transform) and asserts the shipped example plugin
 * actually loads and instantiates cleanly.
 */
describe('plugins/claude-cli — the shipped example plugin actually loads under real Node execution', () => {
  it('imports and instantiates cleanly via a real dynamic import(), the same way DynamicPluginLoader does it', () => {
    const pluginPath = path.resolve(__dirname, '../../../plugins/claude-cli/claude_runtime_plugin.ts');

    const script = `
      import('${pluginPath.replace(/\\/g, '\\\\')}').then((m) => {
        const instance = new m.ClaudeRuntimePlugin();
        console.log(JSON.stringify({
          id: instance.metadata().id,
          capabilities: instance.capabilities(),
        }));
      }).catch((err) => {
        console.error(err && err.stack || err);
        process.exit(1);
      });
    `;

    const result = spawnSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '--eval', script], {
      encoding: 'utf8',
      timeout: 15000,
    });

    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout.trim());
    expect(parsed.id).toBe('plugin-claude-cli');
    expect(parsed.capabilities).toContain('CODE_GENERATION');
  });
});
