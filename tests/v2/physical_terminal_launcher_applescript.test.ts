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

  it('types each worker\'s real tail command as a keystroke, not a `do script` targeting a pane', () => {
    const script = PhysicalTerminalLauncher.buildMacOSSplitPaneScript(fakeWorkers, fakeTerminalLog, 'seos-test-1');
    expect(script).toContain('Alice (Planner / Architect)');
    expect(script).toContain('Bob (Software Engineer)');
    expect(script).toContain('tail -f -n +1');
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

  it('splits vertically once then horizontally once per additional worker, addressing each new session directly (no keystrokes)', () => {
    const script = PhysicalTerminalLauncher.buildItermSplitPaneScript(fakeWorkers, fakeTerminalLog, 'seos-test-1');
    expect(script).toContain('split vertically with default profile');
    const splitHorizontalCount = (script.match(/split horizontally with default profile/g) || []).length;
    // 3 workers → 1 initial vertical split + 2 more horizontal splits to stack the remaining two.
    expect(splitHorizontalCount).toBe(fakeWorkers.length - 1);
    expect(script).not.toContain('keystroke');
  });

  it('sets a dark background on every pane', () => {
    const script = PhysicalTerminalLauncher.buildItermSplitPaneScript(fakeWorkers, fakeTerminalLog, 'seos-test-1');
    const darkBgCount = (script.match(/set background color to \{2000, 2000, 2000\}/g) || []).length;
    // Main session + 3 worker sessions = 4 panes total.
    expect(darkBgCount).toBe(fakeWorkers.length + 1);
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
