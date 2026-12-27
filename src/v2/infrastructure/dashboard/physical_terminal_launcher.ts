import { spawn, ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { WorkerTerminalLog } from '../../application/worker/worker_terminal_log';
import { Worker } from '../../domain/employees/worker';

export interface PhysicalTerminalLaunchOptions {
  workers: Worker[];
  terminalLog: WorkerTerminalLog;
}

export class PhysicalTerminalLauncher {
  // Every /terminals call gets its own id, tagged onto each window's Terminal *tab title*
  // (not scrolled content — titles are cheap and precise to match). closeAll() only ever closes
  // windows carrying one of these ids, never every Terminal.app window matching a generic string
  // like "emp-" — that could close windows this app never opened (e.g. the user's own terminal
  // if they happen to have "emp-" in a prompt or file path on screen).
  private static openedSessionIds: string[] = [];
  // Real handles to the detached Windows/Linux child processes this class itself spawned, so
  // closeAll() can kill exactly those processes instead of doing nothing (the previous behavior
  // on non-macOS platforms).
  private static openedChildProcesses: ChildProcess[] = [];
  /**
   * Spawns physical native OS terminal windows (5 real separate windows on macOS Terminal.app/iTerm)
   * each tailing its worker's live output log.
   */
  static async launchAll(options: PhysicalTerminalLaunchOptions): Promise<{ success: boolean; count: number; error?: string }> {
    const { workers, terminalLog } = options;
    if (!workers || workers.length === 0) {
      return { success: false, count: 0, error: 'No active workers' };
    }

    // Ensure all log files exist on disk before tailing
    for (const w of workers) {
      const logPath = terminalLog.getLogPath(w.id);
      if (!fs.existsSync(logPath)) {
        fs.mkdirSync(path.dirname(logPath), { recursive: true });
        fs.writeFileSync(logPath, `[SE-OS] ${w.name} (${w.role}) Terminal Log Initialized\n`, 'utf8');
      }
    }

    if (process.platform === 'darwin') {
      // iTerm2's AppleScript dictionary exposes split panes as real, directly-addressable
      // session objects (`split vertically/horizontally with default profile` returns the new
      // session; `write text "..."` sends to it by reference) — no simulated keystrokes, so none
      // of the OS-focus-contention issues Terminal.app's approach has (verified live: another
      // window on this machine kept stealing real keyboard focus mid-sequence, since Terminal's
      // scripting dictionary doesn't expose panes at all and keystroke simulation is the only way
      // to reach them). Preferred whenever the user has iTerm2 installed; Terminal.app's
      // keystroke-based approach remains the fallback for users who don't.
      if (fs.existsSync('/Applications/iTerm.app')) {
        return PhysicalTerminalLauncher.launchItermTerminals(workers, terminalLog);
      }
      return PhysicalTerminalLauncher.launchMacOSTerminals(workers, terminalLog);
    } else if (process.platform === 'win32') {
      return PhysicalTerminalLauncher.launchWindowsTerminals(workers, terminalLog);
    } else {
      return PhysicalTerminalLauncher.launchLinuxTerminals(workers, terminalLog);
    }
  }

  /**
   * A minimal, harmless Apple Event (`get name of application "Terminal"`) — sending it is what
   * actually makes macOS's TCC subsystem show its native "<app> wants to control Terminal.app"
   * consent dialog the first time, so the user can click Allow right there instead of hunting
   * through System Settings. If TCC already has a recorded *denial* from a previous run, macOS
   * won't re-prompt (that's an OS policy, not something an app can override) and this call fails
   * immediately with AppleScript error -1743 — that's the signal to send the user straight to the
   * Automation settings pane instead of retrying.
   */
  private static primeAutomationPermission(): Promise<{ granted: boolean; deniedBefore: boolean }> {
    const { promise, resolve } = Promise.withResolvers<{ granted: boolean; deniedBefore: boolean }>();
    const child = spawn('osascript', ['-e', 'tell application "Terminal" to return name'], { stdio: 'pipe' });
    let stderr = '';
    child.stderr?.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('close', (code) => {
      resolve({ granted: code === 0, deniedBefore: /-1743|not allowed to send Apple events/i.test(stderr) });
    });
    child.on('error', () => resolve({ granted: false, deniedBefore: false }));
    return promise;
  }

  /** Same priming pattern as Terminal.app's, targeting iTerm2 instead — a separate macOS
   *  Automation grant ("X wants to control iTerm") from Terminal's, since TCC scopes this
   *  permission per target application. */
  private static primeItermAutomationPermission(): Promise<{ granted: boolean; deniedBefore: boolean }> {
    const { promise, resolve } = Promise.withResolvers<{ granted: boolean; deniedBefore: boolean }>();
    const child = spawn('osascript', ['-e', 'tell application "iTerm" to return name'], { stdio: 'pipe' });
    let stderr = '';
    child.stderr?.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('close', (code) => {
      resolve({ granted: code === 0, deniedBefore: /-1743|not allowed to send Apple events/i.test(stderr) });
    });
    child.on('error', () => resolve({ granted: false, deniedBefore: false }));
    return promise;
  }

  /** Runs one `osascript -e <script>` invocation and resolves with its exit code + stderr —
   *  extracted so launchItermTerminals() can retry it without duplicating the spawn plumbing. */
  private static runOsascript(script: string): Promise<{ code: number | null; stderr: string }> {
    const { promise, resolve } = Promise.withResolvers<{ code: number | null; stderr: string }>();
    const child = spawn('osascript', ['-e', script], { stdio: 'pipe' });
    let stderr = '';
    child.stderr?.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('close', (code) => resolve({ code, stderr }));
    child.on('error', (err) => resolve({ code: null, stderr: err.message }));
    return promise;
  }

  private static sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private static async launchItermTerminals(workers: Worker[], terminalLog: WorkerTerminalLog): Promise<{ success: boolean; count: number; error?: string }> {
    const permission = await PhysicalTerminalLauncher.primeItermAutomationPermission();
    if (!permission.granted) {
      if (permission.deniedBefore) {
        spawn('open', ['x-apple.systempreferences:com.apple.preference.security?Privacy_Automation'], { stdio: 'ignore', detached: true }).unref();
        return {
          success: false,
          count: 0,
          error: `iTerm2 otomasyon izni daha önce reddedilmiş. Sizin için Sistem Ayarları > Gizlilik ve Güvenlik > Otomasyon sayfası açıldı; orada SE-OS'u (veya node'u) işaretleyip tekrar deneyin.`,
        };
      }
      return {
        success: false,
        count: 0,
        error: `iTerm2 otomasyon izni istendi ama onaylanmadı. Açılan izin penceresinde "İzin Ver"e basıp tekrar deneyin.`,
      };
    }

    // Close any existing windows first to prevent iTerm2 from restoring stale/stuck sessions!
    await PhysicalTerminalLauncher.closeAll().catch(() => {});

    const sessionId = `seos${Date.now()}`;
    const appleScript = PhysicalTerminalLauncher.buildItermSplitPaneScript(workers, terminalLog, sessionId);

    // `primeItermAutomationPermission()` above only proves iTerm2 answers a generic Apple Event
    // ("return name") — that succeeds even while iTerm2 is still cold-starting. The real script
    // below references iTerm2-SPECIFIC dictionary terms ("default profile"), which AppleScript
    // resolves at compile time by querying the app's own terminology server; if iTerm2 was just
    // launched (or wasn't already running), that server can take a moment to come up, producing a
    // real, live-reproduced "-2741 syntax error: ... found class name" that has nothing to do with
    // this script's own syntax (confirmed: the identical script compiles cleanly once iTerm2 has
    // had a moment to settle). Retry with backoff specifically for that race instead of surfacing
    // a confusing "syntax error" for what is actually a startup timing issue.
    const isDictionaryNotReadyYet = (stderr: string) => /-2741/.test(stderr);
    const maxAttempts = 4;
    let lastError = '';
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const { code, stderr } = await PhysicalTerminalLauncher.runOsascript(appleScript);
      if (code === 0) {
        PhysicalTerminalLauncher.openedSessionIds.push(sessionId);
        return { success: true, count: workers.length };
      }
      lastError = stderr.trim() || `osascript exit code ${code}`;
      if (attempt < maxAttempts && isDictionaryNotReadyYet(stderr)) {
        // Run a simple launch command to trigger iTerm startup and dictionary loading
        await PhysicalTerminalLauncher.runOsascript('tell application "iTerm" to launch');
        await PhysicalTerminalLauncher.sleep(attempt * 1000);
        continue;
      }
      break;
    }
    return { success: false, count: 0, error: `iTerm2 penceresi açılırken hata: ${lastError}` };
  }

  /**
   * Builds AppleScript for iTerm2's real scripting dictionary: `split vertically`/`split
   * horizontally with default profile` return the newly created session as a direct, addressable
   * object — `write text "..."` sends to that specific session by reference, not by whatever
   * currently holds OS keyboard focus. This is what makes the iTerm2 path structurally immune to
   * the focus-stealing race the Terminal.app keystroke-simulation path has: nothing here depends
   * on which window is frontmost. Exported as its own pure function (no process spawn) so it can
   * be syntax-checked with `osacompile` without ever opening a real window.
   *
   * Layout: one main session at the top (do script equivalent — `write text`), split vertically
   * once for a right-hand column, then that column's session is split horizontally once per
   * remaining worker so all N workers stack in that column — same shape the user asked for
   * ("üstte ana terminal, altında öbürkleri, 5'e bölünsün"), with a dark background per pane.
   */
  static buildItermSplitPaneScript(workers: Worker[], terminalLog: WorkerTerminalLog, sessionId: string): string {
    const tabTitle = `SE-OS-${sessionId}-workforce`.replace(/["'\\]/g, '');
    const banner = `cd "${process.cwd()}" && SE_OS_ITERM=true node dist/v2/cli/bin.js tui`;
    // Near-black, in AppleScript's 16-bit-per-channel color format (0-65535) — the user asked for
    // a dark background instead of the pane default light-gray.
    const darkBackground = '{2000, 2000, 2000}';

    const toLiteral = (text: string) => PhysicalTerminalLauncher.toAppleScriptStringLiteral(text);
    const splitBlocks = workers.map((w, idx) => {
      const varName = `workerSession${idx}`;
      const prevVar = idx === 0 ? 'mainSession' : `workerSession${idx - 1}`;
      const splitCall = idx === 0 ? 'split horizontally with default profile' : 'split vertically with default profile';
      return `
        tell ${prevVar}
          set ${varName} to (${splitCall})
        end tell
        delay 0.1
      `;
    }).join('\n');

    const writeBlocks = workers.map((w, idx) => {
      const varName = `workerSession${idx}`;
      const shellCommand = PhysicalTerminalLauncher.buildWorkerShellCommand(w, terminalLog, sessionId);
      return `
        tell ${varName}
          write text (character id 3) without newline
          delay 0.2
          write text "${toLiteral(shellCommand)}"
        end tell
      `;
    }).join('\n');
    return `
      set wasRunning to application "iTerm" is running
      tell application "iTerm"
        activate
        set targetWindow to (create window with default profile)
        if not wasRunning then
          delay 0.5
          set targetID to id of targetWindow
          repeat with w in (every window)
            try
              if id of w is not targetID then
                close w
              end if
            end try
          end repeat
        end if
        tell targetWindow
          set mainSession to current session
          tell mainSession
            set name to "${tabTitle}"
          end tell
          
          ${splitBlocks}

          delay 1

          tell mainSession
            write text (character id 3) without newline
            delay 0.2
            write text "${toLiteral(banner)}"
          end tell
          
          ${writeBlocks}
        end tell
      end tell
    `;
  }

  /**
   * A harmless keystroke (Escape) sent via System Events — this is what actually makes macOS's
   * *Accessibility* subsystem show its native "<app> would like to control this computer using
   * accessibility features" consent dialog the first time. This is a different permission from
   * Terminal automation (primeAutomationPermission): splitting Terminal.app panes with Cmd+D /
   * Cmd+Shift+D isn't exposed as an AppleScript command at all (panes aren't in Terminal's
   * scripting dictionary), so the only reliable way to drive them is simulating the exact
   * keystrokes a human would press, which requires Accessibility access.
   */
  private static primeAccessibilityPermission(): Promise<{ granted: boolean; deniedBefore: boolean }> {
    const { promise, resolve } = Promise.withResolvers<{ granted: boolean; deniedBefore: boolean }>();
    const child = spawn('osascript', ['-e', 'tell application "System Events" to key code 53'], { stdio: 'pipe' });
    let stderr = '';
    child.stderr?.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('close', (code) => {
      resolve({ granted: code === 0, deniedBefore: /not allowed assistive access|-1719|-25211/i.test(stderr) });
    });
    child.on('error', () => resolve({ granted: false, deniedBefore: false }));
    return promise;
  }

  private static async launchMacOSTerminals(workers: Worker[], terminalLog: WorkerTerminalLog): Promise<{ success: boolean; count: number; error?: string }> {
    const automationPermission = await PhysicalTerminalLauncher.primeAutomationPermission();
    if (!automationPermission.granted) {
      if (automationPermission.deniedBefore) {
        // Already denied once — macOS will never re-show its own dialog for this pair of apps,
        // so jump the user straight to the exact pane instead of a manual "go find it" instruction.
        spawn('open', ['x-apple.systempreferences:com.apple.preference.security?Privacy_Automation'], { stdio: 'ignore', detached: true }).unref();
        return {
          success: false,
          count: 0,
          error: `macOS Terminal otomasyon izni daha önce reddedilmiş. Sizin için Sistem Ayarları > Gizlilik ve Güvenlik > Otomasyon sayfası açıldı; orada SE-OS'u (veya Terminal/node) işaretleyip tekrar deneyin.`,
        };
      }
      return {
        success: false,
        count: 0,
        error: `macOS Terminal otomasyon izni istendi ama onaylanmadı. Açılan izin penceresinde "İzin Ver"e basıp tekrar deneyin.`,
      };
    }

    const accessibilityPermission = await PhysicalTerminalLauncher.primeAccessibilityPermission();
    if (!accessibilityPermission.granted) {
      if (accessibilityPermission.deniedBefore) {
        spawn('open', ['x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'], { stdio: 'ignore', detached: true }).unref();
        return {
          success: false,
          count: 0,
          error: `Erişilebilirlik izni daha önce reddedilmiş. Sizin için Sistem Ayarları > Gizlilik ve Güvenlik > Erişilebilirlik sayfası açıldı; orada Terminal'i (veya bu uygulamayı çalıştıran süreci) işaretleyip tekrar deneyin.`,
        };
      }
      return {
        success: false,
        count: 0,
        error: `Erişilebilirlik izni istendi ama onaylanmadı. Açılan izin penceresinde "İzin Ver"e basıp tekrar deneyin.`,
      };
    }

    const { promise, resolve } = Promise.withResolvers<{ success: boolean; count: number; error?: string }>();
    const sessionId = `seos${Date.now()}`;
    const appleScript = PhysicalTerminalLauncher.buildMacOSSplitPaneScript(workers, terminalLog, sessionId);

    const child = spawn('osascript', ['-e', appleScript], { stdio: 'pipe' });
    let stderr = '';
    child.stderr?.on('data', (chunk) => { stderr += chunk.toString(); });

    child.on('close', (code) => {
      if (code === 0) {
        PhysicalTerminalLauncher.openedSessionIds.push(sessionId);
        resolve({ success: true, count: workers.length });
      } else {
        // Both permissions were already confirmed above — a failure past that point is a real
        // script/runtime error, not a permissions problem, so report the actual stderr instead of
        // repeating a misleading "grant permission" message (see M30.25).
        resolve({
          success: false,
          count: 0,
          error: `Terminal pencereleri açılırken hata: ${stderr.trim() || `osascript exit code ${code}`}`,
        });
      }
    });

    child.on('error', (err) => {
      resolve({ success: false, count: 0, error: err.message });
    });

    return promise;
  }

  /**
   * The real banner+tail command, written to a script file on disk instead of typed directly.
   *
   * Live-reproduced root cause of the garbled/interleaved pane text (screenshot from a real
   * /terminals run): the previous version returned the full `clear && printf '<ESC>[1;33m...'
   * && tail -F ...` text and had iTerm2/Terminal *type* it into the pane via `write text` /
   * `keystroke`. That text contains raw ESC (\x1b) bytes in the middle of the "typed" stream —
   * but every interactive shell's line editor (zsh's zle, readline) treats ESC as the *start of a
   * key-sequence* (arrow keys are ESC[A/[B/[C/[D, etc.), not as a literal character to insert.
   * Typing `<ESC>[1;33m` into a live zle prompt makes zle try to match it against known key
   * bindings and consume/misplace characters accordingly — producing exactly the shuffled,
   * partial-word corruption seen live ("tail -F" arriving as "cntigl -F"), independent of any
   * split/delay timing. Delays (see git history: a80ce69, a08ecb7, f96f52e) could never fix this
   * because the corruption isn't a timing race, it's zle mis-parsing typed control bytes.
   *
   * The fix: keep the ANSI escape bytes out of anything that gets typed. They now live only in
   * this script *file's contents*, which bash reads and prints when *executed* (no zle involved —
   * printf writes escape bytes straight to the tty). What actually gets typed into the pane is a
   * short, plain-ASCII, control-byte-free one-liner: `bash "/tmp/.../se-os-term-<id>.sh"`.
   */
  private static buildWorkerShellCommand(w: Worker, terminalLog: WorkerTerminalLog, sessionId: string): string {
    const logPath = path.resolve(terminalLog.getLogPath(w.id));

    // Ensure that the log file directory and file exist prior to running tail
    try {
      fs.mkdirSync(path.dirname(logPath), { recursive: true });
      fs.writeFileSync(logPath, '', { flag: 'a' });
    } catch {}

    const safeTitle = `${w.name} (${w.role})`.replace(/["'\\]/g, '');
    const providerName = (w.assignedProviderId || 'unassigned').replace(/["'\\]/g, '');
    const esc = '\x1b';
    const scriptContent = `#!/bin/bash
clear
printf '${esc}[1;33m╔════════════════════════════════════════════════════════════════╗${esc}[0m\n${esc}[1;36m ║ ${safeTitle}${esc}[0m\n${esc}[1;35m ║ Provider: ${providerName}${esc}[0m\n${esc}[1;33m╚════════════════════════════════════════════════════════════════╝${esc}[0m\n\n'
exec tail -F -n 200 "${logPath}"
`;
    const scriptPath = path.join(os.tmpdir(), `se-os-term-${sessionId}-${w.id}.sh`);
    fs.writeFileSync(scriptPath, scriptContent, { mode: 0o755 });
    return `bash "${scriptPath}"`;
  }

  /** Escapes a real shell command's text so it can be embedded as an AppleScript string literal
   *  for `keystroke "..."` — the *only* escaping pass needed, since `keystroke` types the text
   *  literally into whichever pane currently has focus (no nested `do script` quoting at all). */
  private static toAppleScriptStringLiteral(text: string): string {
    return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }

  /**
   * Builds the AppleScript that opens ONE Terminal.app window, splits it into panes using the
   * exact same Cmd+D / Cmd+Shift+D keystrokes a human would press (Terminal's own AppleScript
   * dictionary doesn't expose individual split panes — only whole windows/tabs — so simulated
   * keystrokes via System Events are the only reliable way to target them), types each worker's
   * live-tail command into the pane that keystroke sequence just created and focused, then
   * toggles the whole window to fullscreen. Exported as its own pure function (no process spawn)
   * so it can be syntax-checked with `osacompile` in tests without ever opening a real window —
   * see tests/v2/physical_terminal_launcher_applescript.test.ts.
   *
   * Layout: one "ana terminal" pane at the top-left (from the initial `do script`), one Cmd+D
   * split creates a single pane to its right, then that right-hand pane is split downward with
   * Cmd+Shift+D once per remaining worker — after N-1 more splits, all N workers end up stacked
   * in that right-hand column, exactly as described: a real split-pane layout that adapts to any
   * screen size, instead of guessed pixel bounds for N separate windows.
   */
  static buildMacOSSplitPaneScript(workers: Worker[], terminalLog: WorkerTerminalLog, sessionId: string): string {
    const tabTitle = `SE-OS-${sessionId}-workforce`.replace(/["'\\]/g, '');
    const banner = 'clear && printf \'SE-OS WORKFORCE TERMINALS\\n\'';

    // Live-verified bug (M30.35 testing, on a machine with several other Terminal windows open —
    // e.g. other concurrent agent sessions): a keystroke sent via System Events goes to whatever
    // window is frontmost *at that instant*. Terminal's own `set index of w to 1` reorders
    // AppleScript's bookkeeping but does NOT reliably grab real OS-level keyboard focus away from
    // a window another process is actively holding — confirmed live: after `index` alone, the
    // window's *title* correctly showed this session's tag, but its *content* showed a
    // completely different, unrelated window's output, meaning the actual keystrokes never
    // reached this window's pane at all. Accessibility's `AXRaise` action is the same primitive
    // macOS itself uses to bring a window to the front and give it real key-window status —
    // reliable where the Terminal-level `index` property alone was not.
    const raiseThisWindow = `
      tell application "Terminal" to activate
      tell application "System Events"
        set frontmost of process "Terminal" to true
        tell process "Terminal"
          repeat with w in (every window)
            try
              if (name of w) contains "${tabTitle}" then
                perform action "AXRaise" of w
              end if
            end try
          end repeat
        end tell
      end tell
      delay 0.3
    `;

    const typeAndRun = (shellCommand: string) => `
      ${raiseThisWindow}
      tell application "System Events"
        keystroke "${PhysicalTerminalLauncher.toAppleScriptStringLiteral(shellCommand)}"
        key code 36
      end tell
      delay 0.4
    `;

    const workerBlocks = workers.map((w, idx) => {
      const splitDown = idx === 0 ? '' : `
        ${raiseThisWindow}
        tell application "System Events" to keystroke "d" using {command down, shift down}
        delay 0.4
      `;
      return `${splitDown}\n${typeAndRun(PhysicalTerminalLauncher.buildWorkerShellCommand(w, terminalLog, sessionId))}`;
    }).join('\n');

    return `
      tell application "Terminal"
        activate
        do script "${PhysicalTerminalLauncher.toAppleScriptStringLiteral(banner)}"
        try
          set custom title of tab 1 of window 1 to "${tabTitle}"
        end try
      end tell
      delay 0.5
      ${raiseThisWindow}
      tell application "System Events" to keystroke "d" using {command down}
      delay 0.4
      ${workerBlocks}
      ${raiseThisWindow}
      tell application "System Events" to keystroke "f" using {control down, command down}
    `;
  }

  /**
   * Closes windows tagged with the stable `SE-OS-` tab-title prefix every window this class ever
   * opens carries (see buildMacOSAppleScript) — never by sniffing scrolled tab content for a
   * loose substring like "emp-" (which could match a completely unrelated Terminal window the
   * user happens to have open, e.g. one editing a file whose path contains "emp-").
   *
   * Deliberately matches on the *prefix*, not `openedSessionIds` from this process's own memory:
   * if a previous run crashed or was force-quit before its own shutdown handler ran, its windows
   * are still tagged "SE-OS-..." on disk/on screen, but a *new* process's `openedSessionIds`
   * starts empty and has no way to know about them — matching the stable prefix instead means
   * every fresh app start (see se_os_cli.ts boot()) can sweep up any leftover windows from any
   * earlier run too, not just the current one, matching a clean "everything closes together"
   * restart like OMP's.
   */
  static async closeAll(): Promise<boolean> {
    if (process.platform === 'darwin') {
      const { promise, resolve } = Promise.withResolvers<boolean>();
      // Sweeps both Terminal.app and iTerm2 (only if iTerm2 is actually already running — never
      // launches it just to check, via `application "iTerm2" is running`), since /terminals can
      // use either backend depending on what's installed; a leftover window from either one
      // should still be cleaned up on the next boot() regardless of which was used to open it.
      const appleScript = `
        tell application "Terminal"
          repeat with w in (every window)
            try
              if (custom title of selected tab of w contains "SE-OS-seos") then
                close w
              end if
            end try
          end repeat
        end tell
        if application "iTerm" is running then
          tell application "iTerm"
              try
                if (name of current session of w contains "SE-OS-seos") then
                  close w
                end if
              end try
            end repeat
          end tell
        end if
      `;
      const child = spawn('osascript', ['-e', appleScript], { stdio: 'pipe' });
      child.on('close', (code) => {
        if (code === 0) PhysicalTerminalLauncher.openedSessionIds = [];
        resolve(code === 0);
      });
      child.on('error', () => resolve(false));
      return promise;
    }

    // Windows/Linux: kill exactly the detached child processes this class spawned — real handles
    // already held from spawn(), so no content-sniffing/heuristics needed at all.
    for (const child of PhysicalTerminalLauncher.openedChildProcesses) {
      try {
        child.kill();
      } catch {
        // Process may have already exited on its own — nothing to do.
      }
    }
    PhysicalTerminalLauncher.openedChildProcesses = [];
    return true;
  }

  private static launchWindowsTerminals(workers: Worker[], terminalLog: WorkerTerminalLog): Promise<{ success: boolean; count: number; error?: string }> {
    const { promise, resolve } = Promise.withResolvers<{ success: boolean; count: number; error?: string }>();
    let launched = 0;
    for (const w of workers) {
      const logPath = path.resolve(terminalLog.getLogPath(w.id));
      const title = `SE-OS - ${w.name} (${w.role})`;
      try {
        const child = spawn('cmd.exe', ['/c', 'start', title, 'powershell', '-Command', `Get-Content -Path "${logPath}" -Wait -Tail 20`], { detached: true, stdio: 'ignore' });
        PhysicalTerminalLauncher.openedChildProcesses.push(child);
        launched++;
      } catch {
        // Continue with next
      }
    }
    resolve({ success: launched > 0, count: launched });
    return promise;
  }

  private static launchLinuxTerminals(workers: Worker[], terminalLog: WorkerTerminalLog): Promise<{ success: boolean; count: number; error?: string }> {
    const { promise, resolve } = Promise.withResolvers<{ success: boolean; count: number; error?: string }>();
    let launched = 0;
    for (const w of workers) {
      const logPath = path.resolve(terminalLog.getLogPath(w.id));
      const title = `SE-OS - ${w.name} (${w.role})`;
      try {
        const child = spawn('xterm', ['-T', title, '-e', 'tail', '-f', '-n', '+1', logPath], { detached: true, stdio: 'ignore' });
        PhysicalTerminalLauncher.openedChildProcesses.push(child);
        launched++;
      } catch {
        // Fallback to gnome-terminal if available
      }
    }
    resolve({ success: launched > 0, count: launched });
    return promise;
  }
}
