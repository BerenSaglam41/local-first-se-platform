import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export interface ClaudeTranscriptUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  totalTokens: number;
  messageCount: number;
  windowLabel: string;
}

/**
 * Real, local, credential-free usage aggregation — parses Claude Code's own JSONL session
 * transcripts (~/.claude/projects/<project>/<session>.jsonl), the same files ccusage and similar
 * open-source usage tools read. Verified directly against a real installation: every 'assistant'
 * line has `message.usage = { input_tokens, output_tokens, cache_read_input_tokens,
 * cache_creation_input_tokens, ... }`. No OAuth token, no network call, nothing sensitive read
 * beyond numeric usage fields (message content is never inspected or surfaced).
 *
 * This gives real usage *totals*, not a remaining-quota percentage — Claude's local transcripts
 * don't carry a rate-limit field the way Codex's do (see codex_rate_limit_reader.ts), and
 * Anthropic's exact per-plan numeric caps aren't published. Computing "% of your limit" from this
 * would be a guess, so this module deliberately never does that.
 */
export function aggregateClaudeTranscriptUsage(windowMs: number, windowLabel: string): ClaudeTranscriptUsage | undefined {
  const projectsDir = path.join(os.homedir(), '.claude', 'projects');
  let projectDirs: string[];
  try {
    projectDirs = fs
      .readdirSync(projectsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(projectsDir, entry.name));
  } catch {
    return undefined;
  }

  const cutoff = Date.now() - windowMs;
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let cacheCreationTokens = 0;
  let messageCount = 0;

  for (const dir of projectDirs) {
    let files: string[];
    try {
      files = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl'));
    } catch {
      continue;
    }
    for (const file of files) {
      const fullPath = path.join(dir, file);
      try {
        // A file not modified since before the window can't contain any in-window line — skip
        // opening it at all. Cheap pre-filter for accounts with a long transcript history.
        if (fs.statSync(fullPath).mtimeMs < cutoff) continue;
      } catch {
        continue;
      }

      let content: string;
      try {
        content = fs.readFileSync(fullPath, 'utf8');
      } catch {
        continue;
      }

      for (const line of content.split('\n')) {
        if (!line.trim()) continue;
        let entry: any;
        try {
          entry = JSON.parse(line);
        } catch {
          continue;
        }
        if (entry.type !== 'assistant') continue;
        const ts = Date.parse(entry.timestamp);
        if (!Number.isFinite(ts) || ts < cutoff) continue;
        const usage = entry.message?.usage;
        if (!usage) continue;
        inputTokens += usage.input_tokens || 0;
        outputTokens += usage.output_tokens || 0;
        cacheReadTokens += usage.cache_read_input_tokens || 0;
        cacheCreationTokens += usage.cache_creation_input_tokens || 0;
        messageCount++;
      }
    }
  }

  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheCreationTokens,
    totalTokens: inputTokens + outputTokens + cacheReadTokens + cacheCreationTokens,
    messageCount,
    windowLabel,
  };
}
