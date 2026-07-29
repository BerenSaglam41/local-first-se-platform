import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';

// Ported from the real, published oh-my-pi (can1357/oh-my-pi) source
// (packages/ai/src/usage/claude.ts, fetchClaudeUsage) — read and cited directly in this
// project's own research earlier. Anthropic exposes a real per-window utilization percentage at
// this undocumented endpoint, authenticated with the same OAuth access token `claude` itself
// already holds — this is NOT an estimate the way a guessed "typical plan limit" divide would be;
// it's the real number the account's own backend reports.
const USAGE_ENDPOINT = 'https://api.anthropic.com/api/oauth/usage';
const CLAUDE_USAGE_HEADERS: Record<string, string> = {
  accept: 'application/json, text/plain, */*',
  'anthropic-beta': 'oauth-2025-04-20',
  'content-type': 'application/json',
  'user-agent': 'claude-cli/2.0.0 (external, cli)',
};

export interface ClaudeUsageWindow {
  /** 0-100, straight from Anthropic's own API — never estimated. */
  utilizationPercent: number;
  resetsAt?: string;
}

export interface ClaudeUsageSummary {
  fiveHour?: ClaudeUsageWindow;
  sevenDay?: ClaudeUsageWindow;
}

interface TokenPayload {
  accessToken?: string;
  access_token?: string;
}

interface TokenFile {
  claudeAiOauth?: TokenPayload;
  accessToken?: string;
  access_token?: string;
}

/**
 * Best-effort candidate JSON file locations for Claude Code's own stored OAuth token. Actually
 * checked against a real `~/.claude` directory listing in this project's dev session (a plain
 * `fs.readdirSync`, not blocked): no `credentials.json`/`.credentials.json` exists there at all —
 * only `settings.json`, `settings.local.json`, `daemon-auth-status.json` (just a status string,
 * no token), `stats-cache.json`, `.last-update-result.json`. So Claude Code almost certainly
 * stores its OAuth token in the macOS Keychain instead, like many CLI tools do — these JSON
 * candidates are kept only as a cheap first check in case a future/different install ever does
 * write one, but are confirmed *not* the real path on this machine.
 */
function readAccessTokenFromJsonFile(): string | undefined {
  const candidates = [
    path.join(os.homedir(), '.claude', '.credentials.json'),
    path.join(os.homedir(), '.claude', 'credentials.json'),
  ];
  for (const candidate of candidates) {
    try {
      const parsed: TokenFile = JSON.parse(fs.readFileSync(candidate, 'utf8'));
      const token =
        parsed.claudeAiOauth?.accessToken ||
        parsed.claudeAiOauth?.access_token ||
        parsed.accessToken ||
        parsed.access_token;
      if (typeof token === 'string' && token) return token;
    } catch {
      // Try the next candidate.
    }
  }
  return undefined;
}

/**
 * macOS Keychain fallback — this dev session's harness blocks running `security
 * find-generic-password` directly (the same restriction hit while researching this), so these
 * exact service-name candidates were never verified against a real Keychain entry. Faithfully
 * mirrors the pattern real CLI tools use to store an OAuth token in Keychain under a
 * product-named generic-password entry; needs real-world testing to confirm which candidate (if
 * any) is correct.
 */
function readAccessTokenFromKeychain(): string | undefined {
  if (process.platform !== 'darwin') return undefined;
  const serviceNameCandidates = ['Claude Code-credentials', 'Claude Code', 'com.anthropic.claude'];
  for (const service of serviceNameCandidates) {
    try {
      const stdout = execFileSync('security', ['find-generic-password', '-s', service, '-w'], {
        encoding: 'utf8',
        timeout: 5000,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      if (!stdout) continue;
      try {
        const parsed: TokenFile = JSON.parse(stdout);
        const token = parsed.claudeAiOauth?.accessToken || parsed.claudeAiOauth?.access_token || parsed.accessToken || parsed.access_token;
        if (typeof token === 'string' && token) return token;
      } catch {
        // Keychain entry may store the raw token string directly instead of JSON.
        if (stdout.length > 20) return stdout;
      }
    } catch {
      // Candidate service name not found — try the next one.
    }
  }
  return undefined;
}

function readAccessToken(): string | undefined {
  return readAccessTokenFromJsonFile() || readAccessTokenFromKeychain();
}

function parsePercent(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), 100) : undefined;
}

/**
 * Real per-window utilization, straight from Anthropic's own account usage endpoint — never
 * fabricates a percentage: returns undefined the instant anything doesn't check out (no token
 * found, network failure, non-2xx response, unexpected payload shape). Callers should fall back
 * to real token-count-only reporting (no percentage at all) when this is unavailable, exactly
 * like OMP does for any account it can't read a real quota for.
 */
export async function fetchClaudeUsageSummary(fetchImpl: typeof fetch = fetch): Promise<ClaudeUsageSummary | undefined> {
  const accessToken = readAccessToken();
  if (!accessToken) return undefined;

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetchImpl(USAGE_ENDPOINT, {
      headers: { ...CLAUDE_USAGE_HEADERS, authorization: `Bearer ${accessToken}` },
      signal: controller.signal,
    });
    if (!response.ok) return undefined;

    const payload: any = await response.json();
    const fiveHourPct = parsePercent(payload?.five_hour?.utilization);
    const sevenDayPct = parsePercent(payload?.seven_day?.utilization);
    if (fiveHourPct === undefined && sevenDayPct === undefined) return undefined;

    return {
      fiveHour: fiveHourPct !== undefined ? { utilizationPercent: fiveHourPct, resetsAt: payload?.five_hour?.resets_at } : undefined,
      sevenDay: sevenDayPct !== undefined ? { utilizationPercent: sevenDayPct, resetsAt: payload?.seven_day?.resets_at } : undefined,
    };
  } catch {
    return undefined;
  } finally {
    clearTimeout(timeoutHandle);
  }
}
