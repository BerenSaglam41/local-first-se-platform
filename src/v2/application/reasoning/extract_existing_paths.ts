import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

/**
 * Scans free-text (a real CEO chat message) for absolute or `~`-relative filesystem paths that
 * genuinely exist on disk right now, and returns each one resolved to a real absolute path.
 *
 * This exists to close a real, live-reported gap (ADR-0020): a CLI-backed provider's own file-tool
 * sandbox is scoped to its `cwd` by default (a deliberate safety boundary, not a bug), so a worker
 * asked in ordinary conversation to inspect something outside its isolated workspace (e.g. "look
 * at my project on the Desktop") had no way to see it — the CEO chat's conversational call never
 * set `context.workspacePath` at all. Detecting a real path the CEO actually typed and granting
 * exactly that directory (via the real `claude --add-dir` flag) is a narrow, request-scoped
 * exception to that sandbox — never a blanket widening of what a worker can reach.
 *
 * Deliberately conservative: only paths that pass `fs.existsSync` are returned. A path-shaped
 * token that doesn't exist (a typo, a hypothetical example, code the user pasted) is silently
 * dropped rather than granted or reported as an error — this function's only job is finding real,
 * currently-real directories/files worth an access grant, not validating user input.
 */
export function extractExistingPaths(text: string): string[] {
  if (!text) return [];

  // A path-shaped token: starts with '/' or '~', followed by non-whitespace/non-quote characters.
  const candidates = text.match(/(?:~|\/)[^\s"'`)]+/g) || [];
  const resolved = new Set<string>();

  for (const raw of candidates) {
    // Strip trailing punctuation a user is likely to type right after a path in a sentence.
    const trimmed = raw.replace(/[.,;:!?]+$/, '');
    if (!trimmed) continue;
    const expanded = trimmed === '~' || trimmed.startsWith('~/')
      ? path.join(os.homedir(), trimmed.slice(1))
      : trimmed;

    try {
      if (fs.existsSync(expanded)) {
        resolved.add(path.resolve(expanded));
      }
    } catch {
      // An unreadable/invalid path is simply not a real access grant candidate.
    }
  }

  return Array.from(resolved);
}
