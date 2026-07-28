import { spawn } from 'child_process';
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
      return PhysicalTerminalLauncher.launchMacOSTerminals(workers, terminalLog);
    } else if (process.platform === 'win32') {
      return PhysicalTerminalLauncher.launchWindowsTerminals(workers, terminalLog);
    } else {
      return PhysicalTerminalLauncher.launchLinuxTerminals(workers, terminalLog);
    }
  }

  private static launchMacOSTerminals(workers: Worker[], terminalLog: WorkerTerminalLog): Promise<{ success: boolean; count: number; error?: string }> {
    const { promise, resolve } = Promise.withResolvers<{ success: boolean; count: number; error?: string }>();
    const totalWorkers = workers.length;

    const windowScriptBlocks = workers.map((w, idx) => {
      const logPath = path.resolve(terminalLog.getLogPath(w.id));
      const safeTitle = `${w.name} (${w.role})`.replace(/"/g, '');
      const safePath = logPath.replace(/"/g, '\\"');
      return `
        do script "clear; echo \\"=== [SE-OS] ${safeTitle} ===\\"; tail -f -n +1 \\"${safePath}\\""
        set winRef to window 1
        set name of winRef to "[SE-OS] ${safeTitle}"
        set itemWidth to (item 3 of screenBounds) / ${totalWorkers}
        set itemLeft to ${idx} * itemWidth
        set itemRight to (${idx} + 1) * itemWidth
        set bounds of winRef to {itemLeft, 330, itemRight, 750}
      `;
    });

    const appleScript = `
      tell application "Finder" to set screenBounds to bounds of window of desktop
      tell application "Terminal"
        activate
        ${windowScriptBlocks.join('\n')}
        if (count of windows) > ${totalWorkers} then
          set bounds of window (${totalWorkers} + 1) to {0, 30, item 3 of screenBounds, 320}
        end if
      end tell
    `;

    const child = spawn('osascript', ['-e', appleScript], { stdio: 'pipe' });

    child.on('close', (code) => {
      if (code === 0) {
        resolve({ success: true, count: workers.length });
      } else {
        resolve({ success: false, count: 0, error: `osascript exited with code ${code}` });
      }
    });

    child.on('error', (err) => {
      resolve({ success: false, count: 0, error: err.message });
    });

    return promise;
  }

  static async closeAll(): Promise<boolean> {
    if (process.platform === 'darwin') {
      const { promise, resolve } = Promise.withResolvers<boolean>();
      const appleScript = `
        tell application "Terminal"
          repeat with w in (every window whose name contains "SE-OS")
            close w
          end repeat
        end tell
      `;
      const child = spawn('osascript', ['-e', appleScript], { stdio: 'pipe' });
      child.on('close', (code) => resolve(code === 0));
      child.on('error', () => resolve(false));
      return promise;
    }
    return true;
  }

  private static launchWindowsTerminals(workers: Worker[], terminalLog: WorkerTerminalLog): Promise<{ success: boolean; count: number; error?: string }> {
    const { promise, resolve } = Promise.withResolvers<{ success: boolean; count: number; error?: string }>();
    let launched = 0;
    for (const w of workers) {
      const logPath = path.resolve(terminalLog.getLogPath(w.id));
      const title = `SE-OS - ${w.name} (${w.role})`;
      try {
        spawn('cmd.exe', ['/c', 'start', title, 'powershell', '-Command', `Get-Content -Path "${logPath}" -Wait -Tail 20`], { detached: true, stdio: 'ignore' });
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
        spawn('xterm', ['-T', title, '-e', 'tail', '-f', '-n', '+1', logPath], { detached: true, stdio: 'ignore' });
        launched++;
      } catch {
        // Fallback to gnome-terminal if available
      }
    }
    resolve({ success: launched > 0, count: launched });
    return promise;
  }
}
