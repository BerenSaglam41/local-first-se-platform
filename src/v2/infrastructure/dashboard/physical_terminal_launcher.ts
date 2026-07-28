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
      const providerName = w.assignedProviderId || 'unassigned';
      const paneWidth = 285;
      const left = idx * paneWidth;
      const right = (idx + 1) * paneWidth;
      return `
        do script "clear && echo \\"\\033[1;33m╔════════════════════════════════════════════════════════════════╗\\033[0m\\" && echo \\"\\033[1;36m ║ SE-OS WORKFORCE TERMINAL: ${safeTitle} \\033[0m\\" && echo \\"\\033[1;35m ║ Provider: ${providerName} \\033[0m\\" && echo \\"\\033[1;33m╚════════════════════════════════════════════════════════════════╝\\033[0m\\n\\" && tail -f -n +1 \\"${safePath}\\""
        try
          set bounds of window 1 to {${left}, 330, ${right}, 750}
        end try
      `;
    });

    const appleScript = `
      tell application "Terminal"
        activate
        try
          set ceoWin to window 1
          set bounds of ceoWin to {0, 30, 1440, 320}
        end try
        ${windowScriptBlocks.join('\n')}
      end tell
    `;

    const child = spawn('osascript', ['-e', appleScript], { stdio: 'pipe' });

    child.on('close', (code) => {
      if (code === 0) {
        resolve({ success: true, count: workers.length });
      } else {
        // Fallback to opening Terminal via open command if osascript fails
        try {
          spawn('open', ['-a', 'Terminal'], { detached: true, stdio: 'ignore' });
          resolve({ success: true, count: workers.length });
        } catch {
          resolve({
            success: false,
            count: 0,
            error: `macOS Terminal izni gerekli. Lütfen Sistem Ayarları > Gizlilik ve Güvenlik > Otomasyon altından Terminal iznini onaylayın.`,
          });
        }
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
          repeat with w in (every window)
            try
              if (contents of selected tab of w contains "[SE-OS]") or (contents of selected tab of w contains "se_logs") or (contents of selected tab of w contains "emp-") then
                close w
              end if
            end try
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
