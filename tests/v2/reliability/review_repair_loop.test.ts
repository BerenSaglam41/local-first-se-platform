import { Kernel } from '../../../src/v2/kernel/kernel';
import { MissionExecutionPlan } from '../../../src/v2/contracts/imission_decomposition';
import { createFakeClaudeCodeRuntimePlugin } from '../helpers/fake_claude_process';
import * as fs from 'fs';
import { execFileSync } from 'child_process';

/**
 * Real regression coverage for the review→repair loop
 * (`MissionExecutionOrchestrator.retryTaskAfterReview`, wired end-to-end via
 * `CollaborationEngine.rejectReview` in `kernel.ts`). This loop existed and was genuinely
 * connected before this test file was added, but nothing exercised its REJECT path — the shared
 * fake-CLI test helper always answered `VERDICT: APPROVE`, so a reviewer that ever rejects real
 * work, and the bounded repair-retry chain that should follow, had zero test coverage.
 */
describe('SE-OS v2.0 Reliability — review/repair loop must actually repair or actually give up', () => {
  const testDbPath = './se_company_review_repair_test.db';
  const testWorkspacesDir = './.se_workspaces_review_repair_test';
  let kernel: Kernel;

  beforeEach(async () => {
    if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
    if (fs.existsSync(testWorkspacesDir)) fs.rmSync(testWorkspacesDir, { recursive: true, force: true });
    kernel = new Kernel();
  });

  afterEach(async () => {
    if (kernel.isReady()) {
      await kernel.shutdown();
    }
    if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
    if (fs.existsSync(testWorkspacesDir)) fs.rmSync(testWorkspacesDir, { recursive: true, force: true });
  });

  /** A minimal, deterministic 2-task plan: one dev task and one QA task that depends on it, so
   * exactly one review call ever fires (the QA task itself is never a review subject) — a
   * generated plan from MissionEngine can contain several reviewable tasks running in parallel,
   * which would make the shared reviewVerdicts queue's consumption order non-deterministic. */
  function buildTwoTaskPlan(missionId: string, workspacePath: string): MissionExecutionPlan {
    return {
      planId: `plan-${missionId}`,
      missionId,
      goal: 'Build a small utility module',
      tasks: [
        {
          id: 'task-dev',
          missionId,
          title: 'Implement the utility module',
          description: 'Implement a small utility module',
          requiredCapability: 'Backend',
          priority: 'MEDIUM',
          status: 'PENDING',
          dependencies: [],
          assignedWorkerId: 'emp-bob',
          estimatedComplexity: 1,
        },
        {
          id: 'task-qa',
          missionId,
          title: 'Review the utility module',
          description: 'Review the utility module for correctness',
          requiredCapability: 'QA',
          priority: 'MEDIUM',
          status: 'PENDING',
          dependencies: ['task-dev'],
          assignedWorkerId: 'emp-diana',
          estimatedComplexity: 1,
        },
      ],
      dependencies: [{ taskId: 'task-qa', dependsOnTaskId: 'task-dev' }],
      executionBatches: [['task-dev'], ['task-qa']],
      departmentAssignments: {},
      workerAssignments: { 'emp-bob': ['task-dev'], 'emp-diana': ['task-qa'] },
      totalEstimatedComplexity: 2,
      workspacePath,
    };
  }

  it('should repair a rejected task and complete it once the reviewer approves the fix', async () => {
    await kernel.boot('./non_existent_config.json');
    await kernel.getRuntimePluginSystemManager().loadAndRegisterPlugin(
      createFakeClaudeCodeRuntimePlugin({
        eventStore: kernel.getEventStore(),
        // First review call REJECTs, the retry's review call APPROVEs.
        reviewVerdicts: ['REJECT', 'APPROVE'],
      })
    );

    const orchestrator = kernel.getMissionExecutionOrchestrator();
    const events: string[] = [];
    orchestrator.on('TaskAutoRepaired', () => events.push('TaskAutoRepaired'));
    orchestrator.on('TaskAutoRepairBlocked', () => events.push('TaskAutoRepairBlocked'));

    const plan = buildTwoTaskPlan('m-repair-ok', `${testWorkspacesDir}/ws-repair-ok`);
    const result = await orchestrator.executeMissionPlan(plan);

    expect(result.success).toBe(true);
    expect(result.state.completedTaskIds).toContain('task-dev');
    expect(events).toContain('TaskAutoRepaired');
    expect(events).not.toContain('TaskAutoRepairBlocked');
  });

  it('should give up and mark the task FAILED after exhausting max review repair attempts', async () => {
    await kernel.boot('./non_existent_config.json');
    await kernel.getRuntimePluginSystemManager().loadAndRegisterPlugin(
      createFakeClaudeCodeRuntimePlugin({
        eventStore: kernel.getEventStore(),
        // Reviewer rejects every single time (initial + all 3 repair attempts).
        reviewVerdicts: ['REJECT', 'REJECT', 'REJECT', 'REJECT'],
      })
    );

    const orchestrator = kernel.getMissionExecutionOrchestrator();
    const events: string[] = [];
    let blockedPayload: any;
    orchestrator.on('TaskAutoRepaired', () => events.push('TaskAutoRepaired'));
    orchestrator.on('TaskAutoRepairBlocked', (evt: any) => {
      events.push('TaskAutoRepairBlocked');
      blockedPayload = evt.payload;
    });

    const plan = buildTwoTaskPlan('m-repair-blocked', `${testWorkspacesDir}/ws-repair-blocked`);
    const result = await orchestrator.executeMissionPlan(plan);

    expect(result.success).toBe(false);
    expect(result.state.failedTaskIds).toContain('task-dev');
    expect(events).not.toContain('TaskAutoRepaired');
    expect(events).toContain('TaskAutoRepairBlocked');
    expect(blockedPayload.reason).toContain('Maximum review repair attempts');
  });

  it('should respect a per-mission maxReviewRepairAttempts override instead of the hardcoded default of 3', async () => {
    await kernel.boot('./non_existent_config.json');
    await kernel.getRuntimePluginSystemManager().loadAndRegisterPlugin(
      createFakeClaudeCodeRuntimePlugin({
        eventStore: kernel.getEventStore(),
        reviewVerdicts: ['REJECT', 'REJECT'],
      })
    );

    const orchestrator = kernel.getMissionExecutionOrchestrator();
    let blockedPayload: any;
    orchestrator.on('TaskAutoRepairBlocked', (evt: any) => {
      blockedPayload = evt.payload;
    });

    const plan = buildTwoTaskPlan('m-repair-custom-limit', `${testWorkspacesDir}/ws-repair-custom-limit`);
    const result = await orchestrator.executeMissionPlan(plan, { maxReviewRepairAttempts: 1 });

    expect(result.success).toBe(false);
    // With the limit set to 1 (instead of the default 3), the single repair attempt's own
    // rejection should immediately block the task — not consume 3 fake REJECTs.
    expect(blockedPayload.attempts).toBe(1);
    expect(blockedPayload.reason).toContain('Maximum review repair attempts (1)');
  });

  /**
   * Found via a real, manually-driven end-to-end run (not this suite): a repair attempt used to
   * write straight into the shared project checkout (`plan.workspacePath`) instead of a fresh
   * Git worktree, and never committed those changes. That left the checkout permanently dirty
   * after any approved repair — invisible until a LATER, unrelated task's real worktree merge hit
   * the exact same file and failed with a genuine "local changes would be overwritten" Git error.
   * The two tests above never caught this because their plans point at plain (non-Git) temp
   * directories, so `createTaskWorktree` never even engages. This test uses a real Git-backed
   * project workspace (via WorkspaceEngine.createProjectWorkspace, the same call the real app
   * makes) specifically to exercise that path.
   */
  it('should merge an approved repair through a real Git worktree, leaving the shared checkout clean', async () => {
    await kernel.boot('./non_existent_config.json');
    await kernel.getRuntimePluginSystemManager().loadAndRegisterPlugin(
      createFakeClaudeCodeRuntimePlugin({
        eventStore: kernel.getEventStore(),
        reviewVerdicts: ['REJECT', 'APPROVE'],
      })
    );

    const projectId = 'proj-repair-git-test';
    const workspaceInfo = kernel.getWorkspaceEngine().createProjectWorkspace(projectId);
    try {
      const orchestrator = kernel.getMissionExecutionOrchestrator();
      const plan = buildTwoTaskPlan('m-repair-git', workspaceInfo.isolatedPath);
      plan.projectId = projectId;

      const result = await orchestrator.executeMissionPlan(plan);
      expect(result.success).toBe(true);

      // The whole point of this test: an approved repair must be committed and merged through a
      // real worktree, not written straight into the shared checkout — so its working tree must
      // be completely clean afterward. (The fake CLI returns identical file content on every
      // call, so the repair attempt has zero real diff from what's already merged and produces no
      // new merge commit of its own — that's a property of the fake, not something to assert on;
      // the dirty-checkout regression this test guards against showed up as leftover *uncommitted*
      // changes, which the clean `git status` below is the real, meaningful check for.)
      const status = execFileSync('git', ['status', '--porcelain'], { cwd: workspaceInfo.isolatedPath, encoding: 'utf8' }).trim();
      expect(status).toBe('');
    } finally {
      fs.rmSync(workspaceInfo.isolatedPath, { recursive: true, force: true });
    }
  });
});
