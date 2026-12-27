import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ClaudeCodeRuntimePlugin } from '../../../src/v2/application/plugins/claude/claude_code_runtime_plugin';
import { extractExistingPaths } from '../../../src/v2/application/reasoning/extract_existing_paths';
import { createFakeClaudeSpawner, createSpawnRecorder, createAvailableDetector } from '../helpers/fake_claude_process';

/**
 * Real, live-reported gap (ADR-0020): the CEO chat's conversational Alice call never sets
 * `context.workspacePath`, so the real `claude` CLI's own file-tool sandbox scopes access to
 * wherever this process's cwd happens to be — a worker asked in conversation to inspect something
 * genuinely real but outside that scope (e.g. a project folder on the Desktop) had no way to see
 * it, and honestly said so. `additionalAccessPaths` (mapping to the real `claude --add-dir` flag,
 * verified via `claude --help`) closes this for a real, existing path the CEO actually typed,
 * without widening access beyond what was actually asked.
 */
describe('extractExistingPaths — detects a real, existing filesystem path in free chat text', () => {
  const tempRoots: string[] = [];
  afterEach(() => {
    for (const root of tempRoots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
  });

  it('finds a real absolute path mentioned in a normal Turkish sentence', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'se-add-dir-'));
    tempRoots.push(root);

    const found = extractExistingPaths(`Masaüstündeki ${root} klasörünü incele lütfen.`);
    expect(found).toEqual([path.resolve(root)]);
  });

  it('expands a ~-relative path to the real home directory', () => {
    const marker = `se-add-dir-home-test-${Date.now()}`;
    const real = path.join(os.homedir(), marker);
    fs.mkdirSync(real);
    try {
      const found = extractExistingPaths(`bak: ~/${marker}`);
      expect(found).toEqual([path.resolve(real)]);
    } finally {
      fs.rmSync(real, { recursive: true, force: true });
    }
  });

  it('silently drops a path-shaped token that does not actually exist', () => {
    expect(extractExistingPaths('/Users/nobody/definitely-not-a-real-path-xyz incele')).toEqual([]);
  });

  it('returns nothing for a message with no path at all', () => {
    expect(extractExistingPaths('nasılsın, ne üzerinde çalışıyorsun?')).toEqual([]);
  });

  it('strips trailing sentence punctuation from a detected path', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'se-add-dir-punct-'));
    tempRoots.push(root);
    expect(extractExistingPaths(`bunu incele: ${root}.`)).toEqual([path.resolve(root)]);
  });
});

describe('ClaudeCodeRuntimePlugin — real --add-dir flag for a granted access path', () => {
  it('appends --add-dir once per granted path, alongside the real prompt', async () => {
    const recorder = createSpawnRecorder();
    const spawner = createFakeClaudeSpawner({ stdout: 'ok', recorder });
    const plugin = new ClaudeCodeRuntimePlugin(undefined, spawner, createAvailableDetector());
    await plugin.initialize();

    const result = await plugin.execute({
      prompt: 'Masaüstündeki trivia projesini incele',
      workerId: 'emp-alice',
      context: { additionalAccessPaths: ['/example/projects/trivia-app'] },
    });

    expect(result.success).toBe(true);
    expect(recorder.calls.length).toBe(1);
    expect(recorder.calls[0].args).toContain('--add-dir');
    const addDirIndex = recorder.calls[0].args.indexOf('--add-dir');
    expect(recorder.calls[0].args[addDirIndex + 1]).toBe('/example/projects/trivia-app');

    await plugin.shutdown();
  });

  it('adds no --add-dir flag at all when no access path is granted (unchanged default behavior)', async () => {
    const recorder = createSpawnRecorder();
    const spawner = createFakeClaudeSpawner({ stdout: 'ok', recorder });
    const plugin = new ClaudeCodeRuntimePlugin(undefined, spawner, createAvailableDetector());
    await plugin.initialize();

    await plugin.execute({ prompt: 'nasılsın', workerId: 'emp-alice' });

    expect(recorder.calls[0].args).not.toContain('--add-dir');
    await plugin.shutdown();
  });
});
