# ADR-0018: Real, Non-Mutating Dry-Run Merge Conflict Detection

## Status
Approved

## Context
Continued auditing (after ADR-0016/ADR-0017) found that `MergeEngine`/`MergeQueue` — reachable only
through the manual CLI commands `mergePrepare`/`mergeInspect`/`mergeQueue`
(`se_os_cli.ts:174-191`), never through the real automated mission pipeline — were entirely
decorative:

- `MergeEngine.prepareMergePlan(taskId, worktreeId, sourceBranch, targetBranch, conflicts)`
  (`merge_engine.ts`) performs **no verification of its own** — it only stores whatever the caller
  passes and derives `canMerge = conflicts.length === 0`.
- Its one real caller, `SeOsCli.mergePrepare()`, called it as:
  ```ts
  this.kernel.getMergeEngine().prepareMergePlan(taskId, worktreeId, `feature/mission-01/bob`, 'master');
  ```
  — a **hardcoded** branch name (only accidentally correct if `missionId === 'mission-01'` and
  `workerId === 'bob'`; real branch names follow `feature/${missionId}/${workerId}`, per
  `GitWorktreeManager.createWorktree()`), and **no `conflicts` argument at all**, defaulting to
  `[]`. The result: `mergePrepare` reported `canMerge: true` unconditionally, regardless of the
  real worktree's actual git state, or even whether the named worktree existed at all.
- The real, automated merge path (`WorkspaceEngine.commitAndMergeTaskWorktree()` →
  `GitWorktreeManager.commitAndMerge()`) was already confirmed honest and correct — it runs a real
  `git merge --no-ff` and aborts cleanly on real failure. The defect was confined to this one
  manual, human-facing "preview" command, but a human reasonably relying on it to decide whether a
  merge is safe was being told "yes" no matter what.

## Decision
- Added `GitWorktreeManager.checkMergeConflicts(worktreeId): { conflicts: MergeConflictDetail[];
  error?: string }` — a real, **non-mutating** dry run using `git merge-tree --write-tree
  <baseBranch> <branch>` (Git 2.38+). This command simulates the merge purely against the object
  database: it never touches the working directory, any branch ref, or `HEAD`. On a real conflict
  it exits non-zero and its stdout includes one `<mode> <sha> <stage>\t<path>` line per conflicting
  path (stages 1/2/3) — a locale-independent format (unlike the adjacent human-readable "CONFLICT
  (content): ..." line, which is translated under a non-English `LANG`) — so conflicting file paths
  are parsed from these lines, not the prose message. A non-zero exit with **no** such lines is
  treated as a real, different failure (e.g. an unknown branch name) and surfaced as an honest
  `error`, never silently reported as "no conflicts."
- Added `GitWorktreeManager.getWorktree(worktreeId)` and `getBaseBranch()` so a caller can look up
  a worktree's **real** branch name and the manager's real target branch instead of guessing or
  hardcoding either.
- `SeOsCli.mergePrepare()` now: looks up the real worktree (honest early-return with a clear
  message if it isn't registered — no fabricated plan for a worktree that doesn't exist); calls
  `checkMergeConflicts()` for the real conflict list (honest early-return if the check itself
  fails for a non-conflict reason); then passes the **real** branch name, **real** base branch, and
  **real** conflicts into `prepareMergePlan()`.

### Alternatives considered
1. **Use the classic 3-arg `git merge-tree <base-tree> <branch1> <branch2>`** (available in every
   Git version, not just 2.38+) instead of `--write-tree`. Rejected: its legacy output format mixes
   conflicting-path information into loosely-structured, version-varying prose blocks with no
   single stable, parseable field for "list every conflicting path" — reliably extracting file
   names from it is materially harder and more fragile than the modern subcommand's consistent
   stage-line format. The installed Git on this project's development machine (2.51.2) comfortably
   supports `--write-tree`; if it should also degrade gracefully on a much older Git, that is a
   separable, well-scoped follow-up, not a reason to accept a fragile parser today.
2. **Actually attempt `git merge --no-commit --no-ff` on a scratch clone, then abort/discard it**,
   instead of `merge-tree`. Rejected: this touches a real working directory and index (even if
   discarded afterward) and requires managing a temporary clone's lifecycle; `merge-tree` achieves
   the identical answer (would this merge conflict, and where) with zero working-directory state to
   create, track, or clean up.
3. **Parse the human-readable "CONFLICT (content): ..." message** instead of the stage-line index
   format. Rejected: Git translates this message according to the process's locale (verified: it
   printed in Turkish, "ÇAKIŞMA (içerik): ..." under this environment's `LANG`) — a regex tuned to
   English text would silently fail to detect real conflicts on a non-English machine, exactly the
   kind of honesty gap this project's own ADRs (e.g. ADR-0009, ADR-0013) already exist to close.

## Consequences
- `mergePrepare` now reports a real, evidence-backed answer: it will say `canMerge: false` and name
  the exact conflicting file(s) when a real conflict exists, and will honestly refuse to fabricate
  a plan for a worktree id that was never registered.
- Added `tests/v2/reliability/git_merge_conflict_detection.test.ts` (3 cases, using a fully
  isolated scratch repo under `os.tmpdir()` — never the real project repository): a genuine
  same-file divergence is detected with the correct file path; two branches touching different
  files report no conflicts; an unregistered worktree id produces an honest error instead of a
  fabricated empty-conflicts result. A same-file-divergence case additionally asserts the real
  repository's working tree, status, and current branch are byte-for-byte unchanged after the
  check, confirming the dry run is genuinely non-mutating.
- The existing CLI smoke test (`milestone9_verification_merge.test.ts`'s "should execute CLI verify
  and merge subcommands cleanly") still passes: it calls `mergePrepare` without first registering a
  worktree, which now correctly exercises the honest early-return path rather than a fabricated
  success.
