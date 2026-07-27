import { WorkforceRepository } from '../../contracts/iworkforce_repository';
import { WorkspaceEngine } from './workspace_engine';

export interface WorkspaceRetentionCandidate {
  projectId: string;
  status: string;
  updatedAt: string;
  workspacePath?: string;
  deleted: boolean;
}

/**
 * Real, restart-safe cleanup for `.se_workspaces/project-<id>` directories that a finished
 * project no longer needs. `WorkspaceEngine.destroyWorkspace()` alone can't do this: it only knows
 * about workspaces the CURRENT process created (in-memory `activeWorkspaces`), so nothing was ever
 * able to reclaim workspaces left behind by earlier runs — the reason `.se_workspaces/` had
 * accumulated hundreds of stale project directories with no automatic cleanup.
 *
 * `WorkforceRepository`'s SQLite-backed project records (status + updatedAt) are the one place
 * that survives a restart, so they're the source of truth for "is this project actually done, and
 * how long ago." A project mid-continuation (still EXECUTING/PLANNING, or one a user might resume
 * via continueProject()) is never touched — only COMPLETED/FAILED projects past the retention
 * window are candidates.
 *
 * Deliberately never invoked automatically on boot: deleting a project's real workspace is a
 * destructive, hard-to-reverse action, and nothing should do that without an explicit, deliberate
 * call — see `dryRun`, which defaults to true.
 */
export class WorkspaceRetentionService {
  constructor(
    private workforceRepository: WorkforceRepository,
    private workspaceEngine: WorkspaceEngine
  ) {}

  /** Reports (and, only when `dryRun` is explicitly false, actually deletes) COMPLETED/FAILED
   * project workspaces whose last update is older than `retentionDays`. */
  async sweep(retentionDays: number = 7, dryRun: boolean = true): Promise<WorkspaceRetentionCandidate[]> {
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    const projects = await this.workforceRepository.listProjects();

    const eligible = projects.filter(
      (project) =>
        (project.status === 'COMPLETED' || project.status === 'FAILED') &&
        new Date(project.updatedAt).getTime() < cutoff
    );

    return eligible.map((project) => ({
      projectId: project.projectId,
      status: project.status,
      updatedAt: project.updatedAt,
      workspacePath: project.workspacePath,
      deleted: dryRun ? false : this.workspaceEngine.destroyProjectWorkspace(project.projectId),
    }));
  }
}
