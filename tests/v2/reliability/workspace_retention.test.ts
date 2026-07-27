import * as fs from 'fs';
import { SqliteWorkforceRepository } from '../../../src/v2/infrastructure/storage/sqlite_workforce_repository';
import { WorkspaceEngine } from '../../../src/v2/application/workspace/workspace_engine';
import { WorkspaceRetentionService } from '../../../src/v2/application/workspace/workspace_retention_service';

/**
 * Regression coverage for the workspace retention sweep. `.se_workspaces/` had accumulated 2.9GB
 * and 447 leftover `project-proj-*` directories with nothing ever cleaning them up —
 * `WorkspaceEngine.destroyWorkspace()` only ever worked for workspaces the CURRENT process
 * created (in-memory `activeWorkspaces`), so it could never reach anything left over from an
 * earlier run. These tests prove the restart-safe path actually deletes the right things and
 * nothing else, and that `dryRun` (the default) never touches the filesystem.
 */
describe('SE-OS v2.0 Reliability — workspace retention sweep only deletes what it says it will', () => {
  const testDbPath = './se_company_workspace_retention_test.db';
  const testWorkspacesDir = './.se_workspaces_retention_test';
  let workforceRepository: SqliteWorkforceRepository;
  let workspaceEngine: WorkspaceEngine;

  const OLD_DATE = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(); // 30 days ago
  const FRESH_DATE = new Date(Date.now() - 1 * 60 * 60 * 1000).toISOString(); // 1 hour ago

  beforeEach(async () => {
    if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
    if (fs.existsSync(testWorkspacesDir)) fs.rmSync(testWorkspacesDir, { recursive: true, force: true });
    workforceRepository = new SqliteWorkforceRepository(testDbPath);
    await workforceRepository.connect();
    workspaceEngine = new WorkspaceEngine(testWorkspacesDir);
  });

  afterEach(async () => {
    await workforceRepository.close();
    if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
    if (fs.existsSync(testWorkspacesDir)) fs.rmSync(testWorkspacesDir, { recursive: true, force: true });
  });

  function seedProject(projectId: string): string {
    return workspaceEngine.createProjectWorkspace(projectId).isolatedPath;
  }

  async function seedProjects() {
    const oldCompletedPath = seedProject('proj-old-completed');
    const oldFailedPath = seedProject('proj-old-failed');
    const freshCompletedPath = seedProject('proj-fresh-completed');
    const oldExecutingPath = seedProject('proj-old-executing');

    await workforceRepository.upsertProject({ projectId: 'proj-old-completed', goal: 'g', status: 'COMPLETED', workspacePath: oldCompletedPath, updatedAt: OLD_DATE });
    await workforceRepository.upsertProject({ projectId: 'proj-old-failed', goal: 'g', status: 'FAILED', workspacePath: oldFailedPath, updatedAt: OLD_DATE });
    await workforceRepository.upsertProject({ projectId: 'proj-fresh-completed', goal: 'g', status: 'COMPLETED', workspacePath: freshCompletedPath, updatedAt: FRESH_DATE });
    await workforceRepository.upsertProject({ projectId: 'proj-old-executing', goal: 'g', status: 'EXECUTING', workspacePath: oldExecutingPath, updatedAt: OLD_DATE });

    return { oldCompletedPath, oldFailedPath, freshCompletedPath, oldExecutingPath };
  }

  it('should report candidates but delete nothing when dryRun is true (the default)', async () => {
    const paths = await seedProjects();
    const service = new WorkspaceRetentionService(workforceRepository, workspaceEngine);

    const candidates = await service.sweep(7); // dryRun defaults to true
    const candidateIds = candidates.map((c) => c.projectId).sort();

    expect(candidateIds).toEqual(['proj-old-completed', 'proj-old-failed']);
    expect(candidates.every((c) => c.deleted === false)).toBe(true);

    // Nothing on disk was touched, regardless of eligibility.
    expect(fs.existsSync(paths.oldCompletedPath)).toBe(true);
    expect(fs.existsSync(paths.oldFailedPath)).toBe(true);
    expect(fs.existsSync(paths.freshCompletedPath)).toBe(true);
    expect(fs.existsSync(paths.oldExecutingPath)).toBe(true);
  });

  it('should delete only old COMPLETED/FAILED workspaces when dryRun is explicitly false', async () => {
    const paths = await seedProjects();
    const service = new WorkspaceRetentionService(workforceRepository, workspaceEngine);

    const candidates = await service.sweep(7, false);
    expect(candidates.filter((c) => c.deleted).map((c) => c.projectId).sort()).toEqual(['proj-old-completed', 'proj-old-failed']);

    // The two old, finished projects are really gone from disk.
    expect(fs.existsSync(paths.oldCompletedPath)).toBe(false);
    expect(fs.existsSync(paths.oldFailedPath)).toBe(false);

    // A fresh COMPLETED project (within the retention window) is untouched.
    expect(fs.existsSync(paths.freshCompletedPath)).toBe(true);
    // A project still EXECUTING is untouched no matter how old — it isn't finished.
    expect(fs.existsSync(paths.oldExecutingPath)).toBe(true);
  });
});
