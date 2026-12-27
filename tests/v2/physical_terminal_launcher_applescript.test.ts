import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { PhysicalTerminalLauncher } from '../../src/v2/infrastructure/dashboard/physical_terminal_launcher';
import { Worker } from '../../src/v2/domain/employees/worker';

/**
 * Regression coverage for PhysicalTerminalLauncher.buildMacOSSplitPaneScript() — the split-pane
 * (Cmd+D / Cmd+Shift+D + fullscreen) rewrite that replaced the earlier guessed-pixel-bounds,
 * 6-separate-windows approach (M30.35), which the user reported still looked bad across
 * different screen sizes.
 *
 * `osacompile` checks AppleScript syntax without ever running the script — no Terminal window is
 * opened by this test, unlike calling launchAll()/execute() directly would.
 */
describe('PhysicalTerminalLauncher.buildMacOSSplitPaneScript', () => {
  const fakeTerminalLog = { getLogPath: (id: string) => path.join(os.tmpdir(), `${id}.log`) } as any;
  const fakeWorkers = [
    Object.assign(new Worker('emp-alice', 'Alice', 'Planner / Architect', 'Architecture'), { assignedProviderId: 'plugin-claude-code' }),
    Object.assign(new Worker('emp-bob', 'Bob', 'Software Engineer', 'Backend'), { assignedProviderId: 'plugin-codex-cli' }),
  ];

  it('never re-introduces the literal "\\033" text escape that breaks AppleScript parsing', () => {
    const script = PhysicalTerminalLauncher.buildMacOSSplitPaneScript(fakeWorkers, fakeTerminalLog, 'seos-test-1');
    expect(script).not.toContain('\\033');
  });

  it('stamps the stable per-session tab title so closeAll() can target this window across process restarts', () => {
    const script = PhysicalTerminalLauncher.buildMacOSSplitPaneScript(fakeWorkers, fakeTerminalLog, 'seos-test-42');
    expect(script).toContain('custom title of tab 1 of window 1 to "SE-OS-seos-test-42-workforce"');
  });

  it('splits right once (Cmd+D), then down once per additional worker (Cmd+Shift+D), then goes fullscreen', () => {
    const script = PhysicalTerminalLauncher.buildMacOSSplitPaneScript(fakeWorkers, fakeTerminalLog, 'seos-test-1');
    const splitRightCount = (script.match(/keystroke "d" using \{command down\}/g) || []).length;
    const splitDownCount = (script.match(/keystroke "d" using \{command down, shift down\}/g) || []).length;
    expect(splitRightCount).toBe(1);
    // 2 workers → 1 initial right pane (from the split-right) + 1 more split-down to make room
    // for the second worker.
    expect(splitDownCount).toBe(fakeWorkers.length - 1);
    expect(script).toContain('keystroke "f" using {control down, command down}');
  });

  it('types a short, control-byte-free script invocation as a keystroke, not the raw ANSI-escape banner', () => {
    const script = PhysicalTerminalLauncher.buildMacOSSplitPaneScript(fakeWorkers, fakeTerminalLog, 'seos-test-1');
    // The typed text itself must never contain a raw ESC byte — zsh/readline's line editor treats
    // ESC as the start of a key-sequence (arrow keys, etc.), not literal text, which is what
    // produced the live-reproduced garbled/shuffled pane text this rewrite fixes (see
    // buildWorkerShellCommand's docstring). Only a plain `bash "/tmp/.../se-os-term-*.sh"`
    // one-liner should be typed; the real banner+tail command lives in that script file instead.
    expect(script).not.toContain('\x1b');
    expect(script).toMatch(/keystroke ".*bash \\"\/.*se-os-term-seos-test-1-emp-alice\.sh\\".*"/);
    expect(script).toMatch(/keystroke ".*bash \\"\/.*se-os-term-seos-test-1-emp-bob\.sh\\".*"/);

    // The real banner + tail command must still exist, just relocated to the script file on disk.
    const scriptPath = path.join(os.tmpdir(), 'se-os-term-seos-test-1-emp-alice.sh');
    const scriptFileContent = fs.readFileSync(scriptPath, 'utf8');
    expect(scriptFileContent).toContain('Alice (Planner / Architect)');
    expect(scriptFileContent).toContain('tail -F -n 200');
  });

  it('produces AppleScript that actually compiles (real osacompile, no Terminal window opened)', () => {
    if (process.platform !== 'darwin') {
      return; // osacompile is macOS-only; nothing to verify on other platforms.
    }
    const script = PhysicalTerminalLauncher.buildMacOSSplitPaneScript(fakeWorkers, fakeTerminalLog, 'seos-test-1');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'se-os-applescript-test-'));
    const sourcePath = path.join(tmpDir, 'test.applescript');
    const compiledPath = path.join(tmpDir, 'test.scpt');
    fs.writeFileSync(sourcePath, script, 'utf8');
    try {
      expect(() => execFileSync('osacompile', ['-o', compiledPath, sourcePath], { stdio: 'pipe' })).not.toThrow();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('PhysicalTerminalLauncher.buildItermSplitPaneScript', () => {
  const fakeTerminalLog = { getLogPath: (id: string) => path.join(os.tmpdir(), `${id}.log`) } as any;
  const fakeWorkers = [
    Object.assign(new Worker('emp-alice', 'Alice', 'Planner / Architect', 'Architecture'), { assignedProviderId: 'plugin-claude-code' }),
    Object.assign(new Worker('emp-bob', 'Bob', 'Software Engineer', 'Backend'), { assignedProviderId: 'plugin-codex-cli' }),
    Object.assign(new Worker('emp-charlie', 'Charlie', 'Security & Reliability Engineer', 'QA'), { assignedProviderId: 'plugin-antigravity' }),
  ];

  it('never re-introduces the literal "\\033" text escape that breaks AppleScript parsing', () => {
    const script = PhysicalTerminalLauncher.buildItermSplitPaneScript(fakeWorkers, fakeTerminalLog, 'seos-test-1');
    expect(script).not.toContain('\\033');
  });

  it('names the window session with the stable per-session tag, so closeAll() can target it', () => {
    const script = PhysicalTerminalLauncher.buildItermSplitPaneScript(fakeWorkers, fakeTerminalLog, 'seos-test-42');
    expect(script).toContain('set name to "SE-OS-seos-test-42-workforce"');
  });

  it('splits horizontally once then vertically once per additional worker to create columns side-by-side (no keystrokes)', () => {
    const script = PhysicalTerminalLauncher.buildItermSplitPaneScript(fakeWorkers, fakeTerminalLog, 'seos-test-1');
    expect(script).toContain('split horizontally with default profile');
    const splitVerticalCount = (script.match(/split vertically with default profile/g) || []).length;
    // 3 workers → 1 initial horizontal split + 2 more vertical splits to stack columns side-by-side.
    expect(splitVerticalCount).toBe(fakeWorkers.length - 1);
    expect(script).not.toContain('keystroke');
  });

  it('natively inherits the user default iTerm profile background styling (no color overrides)', () => {
    const script = PhysicalTerminalLauncher.buildItermSplitPaneScript(fakeWorkers, fakeTerminalLog, 'seos-test-1');
    expect(script).not.toContain('set background color');
  });

  it('writes a short, control-byte-free script invocation, not the raw ANSI-escape banner', () => {
    const script = PhysicalTerminalLauncher.buildItermSplitPaneScript(fakeWorkers, fakeTerminalLog, 'seos-test-1');
    // Same root cause as the Terminal.app path: a raw ESC byte in text handed to `write text`
    // gets typed character-by-character into the pane's live shell, and the shell's line editor
    // (zle) treats ESC as a key-sequence prefix rather than literal text — that's what produced
    // the garbled/shuffled pane output live, independent of any split/delay timing.
    expect(script).not.toContain('\x1b');
    expect(script).toContain('bash \\"');
    expect(script).toContain('se-os-term-seos-test-1-emp-bob.sh');

    const scriptPath = path.join(os.tmpdir(), 'se-os-term-seos-test-1-emp-charlie.sh');
    const scriptFileContent = fs.readFileSync(scriptPath, 'utf8');
    expect(scriptFileContent).toContain('Charlie (Security & Reliability Engineer)');
    expect(scriptFileContent).toContain('tail -F -n 200');
  });

  it('produces AppleScript that actually compiles (real osacompile, no iTerm2 window opened)', () => {
    if (process.platform !== 'darwin') {
      return;
    }
    // osacompile can only resolve iTerm2-specific terms (e.g. "default profile") by querying the
    // app's live scripting dictionary — confirmed live: the exact same script fails to compile
    // with a generic "-2741 expected end of line... found class name" error when iTerm2 isn't
    // currently running, and compiles cleanly the moment it is. Skip rather than launch iTerm2 as
    // a test side effect (this file's whole point is never opening a real window during tests).
    let itermRunning = false;
    try {
      itermRunning = execFileSync('pgrep', ['-x', 'iTerm2'], { stdio: 'pipe' }).toString().trim().length > 0;
    } catch {
      itermRunning = false;
    }
    if (!itermRunning) return;

    const script = PhysicalTerminalLauncher.buildItermSplitPaneScript(fakeWorkers, fakeTerminalLog, 'seos-test-1');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'se-os-iterm-applescript-test-'));
    const sourcePath = path.join(tmpDir, 'test.applescript');
    const compiledPath = path.join(tmpDir, 'test.scpt');
    fs.writeFileSync(sourcePath, script, 'utf8');
    try {
      expect(() => execFileSync('osacompile', ['-o', compiledPath, sourcePath], { stdio: 'pipe' })).not.toThrow();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
