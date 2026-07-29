import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export interface AntigravityQuotaStatus {
  exhausted: true;
  resetsAt: number;
  /** The real log line this was read from, for a human to double-check if something looks off. */
  sourceExcerpt: string;
}

/**
 * Real, local, credential-free quota reading — Antigravity (`agy`) has no usage/quota CLI
 * subcommand and no documented API (verified: `agy --help` lists only agent/changelog/install/
 * models/plugin/update). But when its Google backend actually returns a 429, `agy` logs the real
 * server message verbatim to its own local log
 * (~/.gemini/antigravity-cli/log/cli-<date>_<time>.log), which includes a live countdown:
 * "RESOURCE_EXHAUSTED (code 429): Individual quota reached. Please upgrade your subscription to
 * increase your limits. Resets in 20h3m5s." — verified live on a real installation (an actual
 * exhausted-quota event was captured while investigating this).
 *
 * This can only ever report two honest states: "confirmed exhausted, resets at <time>" (a real
 * 429 was logged recently), or "unknown" (no such event in recent logs — quota could be
 * anywhere from 1-100% remaining; Antigravity doesn't proactively log a percentage on success,
 * only failure). Never guesses a percentage in between.
 */
export function findAntigravityQuotaStatus(): AntigravityQuotaStatus | undefined {
  const logDir = path.join(os.homedir(), '.gemini', 'antigravity-cli', 'log');
  let files: string[];
  try {
    files = fs
      .readdirSync(logDir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.log'))
      .map((e) => e.name);
  } catch {
    return undefined;
  }

  // Newest file first (by the date/time embedded in the filename itself, e.g.
  // cli-20260728_145519.log) — the exhaustion signal we want is the most recent one.
  files.sort().reverse();

  for (const file of files.slice(0, 5)) {
    const fileDate = parseLogFileDate(file);
    if (!fileDate) continue;
    let content: string;
    try {
      content = fs.readFileSync(path.join(logDir, file), 'utf8');
    } catch {
      continue;
    }
    const lines = content.split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i];
      if (!line.includes('RESOURCE_EXHAUSTED') || !line.includes('Individual quota reached')) continue;
      const resetSeconds = parseResetsIn(line);
      const lineTimestamp = parseGlogTimestamp(line, fileDate);
      if (resetSeconds === undefined || lineTimestamp === undefined) continue;
      return {
        exhausted: true,
        resetsAt: lineTimestamp + resetSeconds * 1000,
        sourceExcerpt: line.slice(0, 200),
      };
    }
  }
  return undefined;
}

function parseLogFileDate(filename: string): { year: number; month: number; day: number } | undefined {
  const match = filename.match(/(\d{4})(\d{2})(\d{2})_\d{6}/);
  if (!match) return undefined;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

/** Google glog format: "I0728 14:55:35.634930 <pid> file.go:NN] message" */
function parseGlogTimestamp(line: string, fileDate: { year: number; month: number; day: number }): number | undefined {
  const match = line.match(/^[IWEF](\d{2})(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/);
  if (!match) return undefined;
  const [, mm, dd, hh, min, ss] = match;
  return new Date(fileDate.year, Number(mm) - 1, Number(dd), Number(hh), Number(min), Number(ss)).getTime();
}

function parseResetsIn(line: string): number | undefined {
  const match = line.match(/Resets in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/);
  if (!match) return undefined;
  const hours = Number(match[1] || 0);
  const minutes = Number(match[2] || 0);
  const seconds = Number(match[3] || 0);
  if (!hours && !minutes && !seconds) return undefined;
  return hours * 3600 + minutes * 60 + seconds;
}
