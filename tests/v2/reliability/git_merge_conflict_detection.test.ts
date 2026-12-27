import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { GitWorktreeManager } from '../../../src/v2/infrastructure/workspace/git_worktree_manager';

/**
 * Real bug (see ADR-0018): MergeEngine.prepareMergePlan() never checks anything itself — it just
 * stores whatever sourceBranch/conflicts a caller passes. The only real caller, se_os_cli.ts's
 * `mergePrepare`, used to pass a hardcoded branch name ('feature/mission-01/bob') and an always-
 * empty conflicts array, so the CLI's "Can Merge" answer was always true regardless of the real
 * repository state. This test exercises the actual fix: GitWorktreeManager.checkMergeConflicts(),
 * a real, non-mutating `git merge-tree` dry run.
 */
describe('GitWorktreeManager.checkMergeConflicts — real, non-mutating dry-run merge check', () => {
  const tempRoots: string[] = [];

  function git(args: string[], cwd: string): string {
    return execFileSync('git', args, { cwd, encoding: 'utf8' });
  }

  function createRealRepo(): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'se-merge-conflict-'));
    tempRoots.push(root);
    git(['init', '-q', '-b', 'master'], root);
    git(['config', 'user.name', 'Test'], root);
    git(['config', 'user.email', 'test@localhost'], root);
    fs.writeFileSync(path.join(root, 'shared.txt'), 'base content\n');
    git(['add', '-A'], root);
    git(['commit', '-q', '-m', 'baseline'], root);
    return root;
  }

  afterEach(() => {
    for (const root of tempRoots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
  });

  it('reports a real conflict, with the real conflicting file path, when both branches genuinely diverge on the same file', () => {
    const root = createRealRepo();
    const manager = new GitWorktreeManager(path.join(root, '.se-worktrees'), undefined, root);
    const worktree = manager.createWorktree('alice', 'mission-01');

    // Real divergence: the worktree's branch changes shared.txt one way...
    fs.writeFileSync(path.join(worktree.worktreePath, 'shared.txt'), 'change from worker branch\n');
    git(['commit', '-q', '-am', 'worker change'], worktree.worktreePath);

    // ...while master changes the very same file a different way.
    fs.writeFileSync(path.join(root, 'shared.txt'), 'change from master\n');
    git(['commit', '-q', '-am', 'master change'], root);

    // Captured immediately before the check, so the assertion below proves checkMergeConflicts()
    // itself changed nothing — not just that the repo happened to be clean overall (it isn't:
    // '.se-worktrees/' is a real, pre-existing untracked directory from createWorktree() above).
    const statusBefore = git(['status', '--porcelain'], root);

    const { conflicts, error } = manager.checkMergeConflicts(worktree.worktreeId);
    expect(error).toBeUndefined();
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].type).toBe('GIT_CONFLICT');
    expect(conflicts[0].file).toBe('shared.txt');

    // Purely read-only: master's working tree and HEAD are exactly as they were, no merge state left behind.
    expect(git(['status', '--porcelain'], root)).toBe(statusBefore);
    expect(git(['rev-parse', '--abbrev-ref', 'HEAD'], root).trim()).toBe('master');
  });

  it('reports no conflicts when the branches touch different files', () => {
    const root = createRealRepo();
    const manager = new GitWorktreeManager(path.join(root, '.se-worktrees'), undefined, root);
    const worktree = manager.createWorktree('bob', 'mission-01');

    fs.writeFileSync(path.join(worktree.worktreePath, 'only-in-worker-branch.txt'), 'new file\n');
    git(['add', '-A'], worktree.worktreePath);
    git(['commit', '-q', '-m', 'worker adds a new file'], worktree.worktreePath);

    const { conflicts, error } = manager.checkMergeConflicts(worktree.worktreeId);
    expect(error).toBeUndefined();
    expect(conflicts).toEqual([]);
  });

  it('reports an honest error instead of a fabricated "no conflicts" for an unregistered worktree', () => {
    const root = createRealRepo();
    const manager = new GitWorktreeManager(path.join(root, '.se-worktrees'), undefined, root);

    const { conflicts, error } = manager.checkMergeConflicts('wt-does-not-exist');
    expect(conflicts).toEqual([]);
    expect(error).toMatch(/No registered worktree/);
  });
});
