import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export interface CodexRateLimitWindow {
  usedPercent: number;
  windowMinutes?: number;
  /** Unix seconds, as Codex itself writes it. */
  resetsAt?: number;
}

export interface CodexRateLimitReport {
  primary?: CodexRateLimitWindow;
  secondary?: CodexRateLimitWindow;
  planType?: string;
  /** Timestamp of the token_count event itself — when this reading was actually taken, not "now". */
  observedAt?: string;
}

/**
 * Real, local, credential-free rate-limit reading — the Codex CLI already writes its own
 * server-reported rate_limits (used_percent / window_minutes / resets_at / plan_type) into its
 * local session rollout files on every real API turn
 * (~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl, an `event_msg` line whose
 * `payload.type === 'token_count'` carries a sibling `payload.rate_limits` object). Verified
 * directly against a real installation: a live reading showed
 * `{ primary: { used_percent: 8.0, window_minutes: 300, resets_at: <unix> }, secondary: {...},
 * plan_type: "plus" }`. No OAuth token, no network call — this is the exact field oh-my-pi's own
 * Codex usage parser reads too.
 */
export function findLatestCodexRateLimit(): CodexRateLimitReport | undefined {
  const sessionsDir = path.join(os.homedir(), '.codex', 'sessions');
  const recentFiles = collectJsonlFilesByMtimeDesc(sessionsDir, 20);

  for (const file of recentFiles) {
    let content: string;
    try {
      content = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const lines = content.split('\n').filter((line) => line.trim());
    for (let i = lines.length - 1; i >= 0; i--) {
      let entry: any;
      try {
        entry = JSON.parse(lines[i]);
      } catch {
        continue;
      }
      if (entry.type !== 'event_msg' || entry.payload?.type !== 'token_count') continue;
      const rateLimits = entry.payload?.rate_limits;
      if (!rateLimits) continue;

      const toWindow = (w: any): CodexRateLimitWindow | undefined =>
        w && typeof w.used_percent === 'number'
          ? { usedPercent: w.used_percent, windowMinutes: w.window_minutes, resetsAt: w.resets_at }
          : undefined;
      const primary = toWindow(rateLimits.primary);
      const secondary = toWindow(rateLimits.secondary);
      if (!primary && !secondary) continue;

      return { primary, secondary, planType: rateLimits.plan_type, observedAt: entry.timestamp };
    }
  }
  return undefined;
}

/** Walks year/month/day session subdirectories, newest-modified first, capped at `limit` files
 *  so a large session history doesn't mean scanning everything just to find the latest reading. */
function collectJsonlFilesByMtimeDesc(rootDir: string, limit: number): string[] {
  const found: Array<{ filePath: string; mtimeMs: number }> = [];

  const walk = (dir: string, depth: number) => {
    if (depth > 4) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, depth + 1);
      } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        try {
          found.push({ filePath: fullPath, mtimeMs: fs.statSync(fullPath).mtimeMs });
        } catch {
          // Unreadable file — skip it.
        }
      }
    }
  };

  walk(rootDir, 0);
  found.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return found.slice(0, limit).map((entry) => entry.filePath);
}
