import { SqliteEventStore } from '../../../src/v2/infrastructure/storage/sqlite_event_store';
import { TaskOutcomeProjector } from '../../../src/v2/application/telemetry/task_outcome_projector';
import { Kernel } from '../../../src/v2/kernel/kernel';
import { MissionExecutionPlan } from '../../../src/v2/contracts/imission_decomposition';
import { createFakeClaudeCodeRuntimePlugin } from '../helpers/fake_claude_process';
import * as fs from 'fs';

/**
 * Regression coverage for TaskOutcomeProjector — the event-sourced projection introduced to close
 * a gap ADR-0013's `Worker.reviseLastOutcome()` couldn't reach: a review-gate rejection happens in
 * MissionExecutionOrchestrator, three layers above Worker, and never corrected Worker.history.
 * This projector derives its answer purely from the append-only event log instead, so nothing has
 * to "remember" to patch a mutable field when a higher layer overturns a lower layer's optimistic
 * write.
 */
describe('SE-OS v2.0 Reliability — TaskOutcomeProjector reflects the real, final outcome', () => {
  const testDbPath = './se_company_task_outcome_projector_test.db';
  const testWorkspacesDir = './.se_workspaces_task_outcome_projector_test';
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

  it('should say FAILED for a task the review gate rejected, even though Worker.history still says COMPLETED', async () => {
    await kernel.boot('./non_existent_config.json');
    await kernel.getRuntimePluginSystemManager().loadAndRegisterPlugin(
      createFakeClaudeCodeRuntimePlugin({
        eventStore: kernel.getEventStore(),
        // Reviewer rejects every attempt — task ultimately fails via the review gate, blocked
        // after exhausting repair attempts.
        reviewVerdicts: ['REJECT', 'REJECT', 'REJECT', 'REJECT'],
      })
    );

    const orchestrator = kernel.getMissionExecutionOrchestrator();
    const plan = buildTwoTaskPlan('m-projector-gap', `${testWorkspacesDir}/ws-projector-gap`);
    const result = await orchestrator.executeMissionPlan(plan);
    expect(result.success).toBe(false);

    const projector = kernel.getTaskOutcomeProjector();
    expect(projector.getOutcome('task-dev')?.outcome).toBe('FAILED');

    // The worker's own CLI-call-level bookkeeping (ReasoningCoordinator.completeExecution) has no
    // visibility into the review gate at all — it recorded the *last individual CLI call* as
    // COMPLETED (the repaired code did generate real FILE blocks each time; it was the reviewer,
    // not the CLI call, that rejected it). This is exactly the gap ADR-0013's reviseLastOutcome
    // (scoped to WorkerExecutionEngine) does not reach, and exactly why the projector exists.
    const worker = kernel.getWorkerStore().get('emp-bob')!;
    expect(worker.history[0]?.outcome).toBe('COMPLETED');
  });

  it('should say COMPLETED once a rejected task is repaired and approved', async () => {
    await kernel.boot('./non_existent_config.json');
    await kernel.getRuntimePluginSystemManager().loadAndRegisterPlugin(
      createFakeClaudeCodeRuntimePlugin({
        eventStore: kernel.getEventStore(),
        reviewVerdicts: ['REJECT', 'APPROVE'],
      })
    );

    const orchestrator = kernel.getMissionExecutionOrchestrator();
    const plan = buildTwoTaskPlan('m-projector-repaired', `${testWorkspacesDir}/ws-projector-repaired`);
    const result = await orchestrator.executeMissionPlan(plan);
    expect(result.success).toBe(true);

    const projector = kernel.getTaskOutcomeProjector();
    expect(projector.getOutcome('task-dev')?.outcome).toBe('COMPLETED');
  });

  it('should survive a process restart by rebuilding from the persisted event log alone', async () => {
    const eventStoreA = new SqliteEventStore(testDbPath);
    await eventStoreA.connect();

    await eventStoreA.append({
      eventId: 'evt-1',
      aggregateId: 'task-restart-1',
      eventType: 'TaskExecutionCompleted',
      version: 1,
      timestamp: new Date(Date.now() - 1000).toISOString(),
      actorId: 'MissionExecutionOrchestrator',
      payload: { missionId: 'm-restart', workerId: 'emp-bob' },
    });
    // A later review-gate rejection for the same task overturns that initial completion —
    // exactly the scenario this projector exists to get right.
    await eventStoreA.append({
      eventId: 'evt-2',
      aggregateId: 'task-restart-1',
      eventType: 'TaskReviewGateFailed',
      version: 1,
      timestamp: new Date().toISOString(),
      actorId: 'MissionExecutionOrchestrator',
      payload: { missionId: 'm-restart', reviewerId: 'emp-diana' },
    });
    await eventStoreA.close();

    // Simulate a fresh process: a brand-new SqliteEventStore + TaskOutcomeProjector instance
    // pointed at the same on-disk file, with no in-memory state carried over.
    const eventStoreB = new SqliteEventStore(testDbPath);
    await eventStoreB.connect();
    const projectorB = new TaskOutcomeProjector(eventStoreB);
    await projectorB.whenReady();

    expect(projectorB.getOutcome('task-restart-1')?.outcome).toBe('FAILED');
    expect(projectorB.getOutcome('task-restart-1')?.sourceEventType).toBe('TaskReviewGateFailed');

    await eventStoreB.close();
  });
});
