import * as fs from 'fs';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { EventEmitter } from 'events';
import { WorktreeInfo, MergeMetadata } from '../../contracts/igit_worktree';
import { IEventStore } from '../../contracts/ievent_store';
import { MergeConflictDetail } from '../../contracts/iverification_merge';

export class GitWorktreeManager extends EventEmitter {
  private worktrees = new Map<string, WorktreeInfo>();
  private baseDir: string;
  private repositoryPath?: string;
  private baseBranch = 'master';

  constructor(baseDir: string = './.se_worktrees', private eventStore?: IEventStore, repositoryPath?: string) {
    super();
    this.baseDir = path.resolve(baseDir);
    if (!fs.existsSync(this.baseDir)) {
      fs.mkdirSync(this.baseDir, { recursive: true });
    }
    this.repositoryPath = this.resolveRepositoryPath(repositoryPath);
    if (this.repositoryPath) {
      this.baseBranch = this.git(['symbolic-ref', '--short', 'HEAD']).trim() || 'master';
    }
  }

  createWorktree(workerId: string, missionId: string = 'm0'): WorktreeInfo {
    const worktreeId = `wt-${workerId}-${Date.now()}`;
    const branchName = `feature/${missionId}/${workerId}`;
    const worktreePath = path.join(this.baseDir, `worker-${workerId}`);

    if (fs.existsSync(worktreePath)) fs.rmSync(worktreePath, { recursive: true, force: true });

    let isGitWorktree = false;
    if (this.repositoryPath) {
      try {
        // Test runs and interrupted processes can remove a worktree directory without asking
        // Git first. Prune those stale administrative entries before reusing the branch name.
        this.git(['worktree', 'prune'], true);
        this.git(['branch', '-D', branchName], true);
        this.git(['worktree', 'add', '--force', '-b', branchName, worktreePath, this.baseBranch]);
        isGitWorktree = true;
      } catch (error: any) {
        this.emitEvent('WorktreeCreationFailed', worktreeId, { workerId, missionId, error: error.message });
        throw new Error(`Could not create Git worktree for ${workerId}: ${error.message}`);
      }
    } else {
      // Explicitly honest fallback for a directory that is not a Git repository.
      fs.mkdirSync(worktreePath, { recursive: true });
    }

    const info: WorktreeInfo = {
      worktreeId,
      workerId,
      missionId,
      branchName,
      worktreePath,
      status: 'ACTIVE',
      createdAt: new Date().toISOString(),
    };

    this.worktrees.set(worktreeId, info);

    this.emitEvent('BranchCreated', branchName, { workerId, missionId });
    this.emitEvent('WorktreeCreated', worktreeId, { workerId, branchName, worktreePath });

    return info;
  }

  attachWorker(worktreeId: string, workerId: string): boolean {
    const info = this.worktrees.get(worktreeId);
    if (!info) return false;

    info.status = 'ATTACHED';
    info.workerId = workerId;
    this.emitEvent('WorktreeAttached', worktreeId, { workerId });
    return true;
  }

  detachWorker(worktreeId: string): boolean {
    const info = this.worktrees.get(worktreeId);
    if (!info) return false;

    info.status = 'DETACHED';
    this.emitEvent('WorktreeDetached', worktreeId, {});
    return true;
  }

  removeWorktree(worktreeId: string): boolean {
    const info = this.worktrees.get(worktreeId);
    const targetPath = info ? info.worktreePath : null;

    if (info) {
      if (this.repositoryPath && fs.existsSync(info.worktreePath)) {
        this.git(['worktree', 'remove', '--force', info.worktreePath], true);
      } else if (fs.existsSync(info.worktreePath)) {
        fs.rmSync(info.worktreePath, { recursive: true, force: true });
      }
      if (this.repositoryPath) this.git(['branch', '-D', info.branchName], true);
      this.worktrees.delete(worktreeId);
      this.emitEvent('WorktreeDestroyed', worktreeId, {});
      this.emitEvent('BranchDeleted', info.branchName, {});
      return true;
    }
    return false;
  }

  cleanupWorktree(workerId: string): void {
    for (const [id, info] of this.worktrees.entries()) {
      if (info.workerId === workerId) {
        this.removeWorktree(id);
      }
    }
  }

  listWorktrees(): WorktreeInfo[] {
    return Array.from(this.worktrees.values());
  }

  getWorktree(worktreeId: string): WorktreeInfo | undefined {
    return this.worktrees.get(worktreeId);
  }

  getBaseBranch(): string {
    return this.baseBranch;
  }

  /**
   * A real, non-mutating dry-run merge check — never touches the working directory, any branch,
   * or HEAD. Uses `git merge-tree --write-tree <base> <branch>` (Git 2.38+), which simulates the
   * merge purely against the object database and exits non-zero only if it produced real
   * conflicts. On conflict, its stdout includes one `<mode> <sha> <stage>\t<path>` line per
   * conflicting path for each of stage 1 (ancestor)/2 (ours)/3 (theirs) — this exact format is
   * locale-independent (unlike the human-readable "CONFLICT (content): ..." line printed
   * alongside it, which is translated under a non-English `LANG`), so file paths are parsed from
   * it rather than from the prose message.
   */
  checkMergeConflicts(worktreeId: string): { conflicts: MergeConflictDetail[]; error?: string } {
    const info = this.worktrees.get(worktreeId);
    if (!info) return { conflicts: [], error: `No registered worktree '${worktreeId}'` };
    if (!this.repositoryPath) return { conflicts: [], error: 'Not a Git repository — cannot check for real merge conflicts' };

    try {
      execFileSync('git', ['merge-tree', '--write-tree', this.baseBranch, info.branchName], {
        cwd: this.repositoryPath,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      return { conflicts: [] };
    } catch (error: any) {
      const stdout: string = error?.stdout?.toString?.() || '';
      const conflictingFiles = new Set<string>();
      for (const line of stdout.split('\n')) {
        const match = line.match(/^\d+\s+[0-9a-f]+\s+[123]\t(.+)$/);
        if (match) conflictingFiles.add(match[1]);
      }

      if (conflictingFiles.size === 0) {
        // git failed for a reason other than a real merge conflict (unknown branch, detached
        // HEAD, etc.) — report that honestly instead of silently claiming "no conflicts."
        const detail = error?.stderr?.toString?.().trim() || error.message;
        return { conflicts: [], error: detail };
      }

      const conflicts: MergeConflictDetail[] = Array.from(conflictingFiles).map((file) => ({
        type: 'GIT_CONFLICT',
        file,
        description: `Merging '${info.branchName}' into '${this.baseBranch}' conflicts in ${file}`,
      }));
      return { conflicts };
    }
  }

  prepareMergeMetadata(worktreeId: string): MergeMetadata | null {
    const info = this.worktrees.get(worktreeId);
    if (!info) return null;

    let changedFiles: string[] = [];
    let commitCount = 0;
    if (this.repositoryPath && fs.existsSync(info.worktreePath)) {
      changedFiles = this.git(['diff', '--name-only', `${this.baseBranch}...${info.branchName}`], true)
        .split('\n').map((line) => line.trim()).filter(Boolean);
      commitCount = Number(this.git(['rev-list', '--count', `${this.baseBranch}..${info.branchName}`], true).trim()) || 0;
    }
    return {
      worktreeId,
      workerId: info.workerId,
      branchName: info.branchName,
      changedFiles,
      // Symbol-level analysis belongs to a language-service layer; do not fabricate a name here.
      changedSymbols: [],
      commitCount,
      patchSummary: `Patch created from branch ${info.branchName} for mission ${info.missionId}`,
    };
  }

  commitAndMerge(worktreeId: string, message: string): { success: boolean; error?: string } {
    const info = this.worktrees.get(worktreeId);
    if (!info || !this.repositoryPath) return { success: false, error: 'Git worktree is not registered' };
    try {
      this.git(['add', '-A'], false, info.worktreePath);
      const status = this.git(['status', '--porcelain'], true, info.worktreePath).trim();
      if (status) {
        this.git(['-c', 'user.name=SE-OS Worker', '-c', 'user.email=se-os@localhost', 'commit', '-m', message], false, info.worktreePath);
      }
      this.git(['merge', '--no-ff', '--no-edit', info.branchName, '-m', message]);
      this.emitEvent('WorktreeMerged', worktreeId, { branchName: info.branchName, changed: !!status });
      return { success: true };
    } catch (error: any) {
      this.git(['merge', '--abort'], true);
      this.emitEvent('WorktreeMergeFailed', worktreeId, { branchName: info.branchName, error: error.message });
      return { success: false, error: error.message };
    }
  }

  isGitRepository(): boolean {
    return !!this.repositoryPath;
  }

  getRepositoryPath(): string | undefined {
    return this.repositoryPath;
  }

  private resolveRepositoryPath(candidate?: string): string | undefined {
    try {
      const cwd = candidate ? path.resolve(candidate) : process.cwd();
      if (candidate && !fs.existsSync(path.join(cwd, '.git'))) return undefined;
      return this.git(['rev-parse', '--show-toplevel'], true, cwd).trim() || undefined;
    } catch {
      return undefined;
    }
  }

  private git(args: string[], allowFailure = false, cwd = this.repositoryPath || process.cwd()): string {
    try {
      return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', allowFailure ? 'pipe' : 'pipe'] });
    } catch (error: any) {
      if (allowFailure) return '';
      const detail = error?.stderr?.toString?.() || error?.message || 'unknown git error';
      throw new Error(detail.trim());
    }
  }

  private emitEvent(eventType: string, aggregateId: string, payload: any): void {
    const evt = {
      eventId: `evt-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      aggregateId,
      eventType,
      version: 1,
      timestamp: new Date().toISOString(),
      actorId: 'GitWorktreeManager',
      payload,
    };
    this.emit(eventType, evt);
    if (this.eventStore) {
      this.eventStore.append(evt).catch(() => {});
    }
  }
}
