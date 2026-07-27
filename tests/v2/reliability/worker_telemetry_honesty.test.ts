import { Kernel } from '../../../src/v2/kernel/kernel';
import { WorkerExecutionRequest } from '../../../src/v2/contracts/iautonomous_worker';
import { createFakeClaudeCodeRuntimePlugin } from '../helpers/fake_claude_process';
import * as fs from 'fs';

/**
 * Regression coverage for two dashboard-facing bugs found while manually driving the TUI:
 *
 * 1. The WORKFORCE OUTPUT panel showed a "completed" worker's own outgoing prompt/specialty
 *    profile instead of anything the provider actually said — because TelemetryAggregator/
 *    Worker never captured the provider's real response text anywhere, only the goal.
 * 2. ReasoningCoordinator marks a worker's task COMPLETED purely on CLI exit code, before
 *    WorkerExecutionEngine's own later check for missing `// FILE:` blocks runs — so a prose-only
 *    response (no usable code) still left the worker's history/telemetry saying COMPLETED even
 *    though the execution overall failed and reported `success: false`.
 */
describe('SE-OS v2.0 Reliability — worker telemetry must reflect real outcomes and real output', () => {
  const testDbPath = './se_company_telemetry_honesty_test.db';
  const testWorkspacesDir = './.se_workspaces_telemetry_honesty_test';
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

  it('should record the provider\'s real response text on the worker, distinct from the outgoing prompt, and surface it in telemetry as finalResponse', async () => {
    await kernel.boot('./non_existent_config.json');
    await kernel.getRuntimePluginSystemManager().loadAndRegisterPlugin(
      createFakeClaudeCodeRuntimePlugin({ eventStore: kernel.getEventStore() })
    );

    const engine = kernel.getWorkerExecutionEngine();
    const request: WorkerExecutionRequest = {
      executionId: 'exec-honesty-1',
      taskId: 'task-honesty-1',
      missionId: 'm-honesty-1',
      workerId: 'emp-bob',
      goal: 'Implement a small utility module',
    };

    const result = await engine.executeTask(request);
    expect(result.success).toBe(true);

    const worker = kernel.getWorkerStore().get('emp-bob')!;
    const lastEntry = worker.history[0];

    // The real provider output ("Here is the generated module...") must be recorded, and it must
    // not equal (or be a substring match of) the prompt that was sent out.
    expect(lastEntry.responseSnippet).toBeTruthy();
    expect(lastEntry.responseSnippet).toContain('Here is the generated module');
    expect(lastEntry.responseSnippet).not.toContain(request.goal);
    expect(lastEntry.goal).not.toBe(lastEntry.responseSnippet);

    const snapshot = kernel.getTelemetryAggregator().getSnapshot();
    const session = snapshot.aiSessions.find((s) => s.workerId === 'emp-bob');
    expect(session).toBeDefined();
    expect(session!.finalResponse).toBe(lastEntry.responseSnippet);
    expect(session!.finalResponse).not.toBe(session!.prompt);
  });

  it('should mark the worker\'s task outcome FAILED (not COMPLETED) when the provider returns no structured file blocks', async () => {
    await kernel.boot('./non_existent_config.json');
    await kernel.getRuntimePluginSystemManager().loadAndRegisterPlugin(
      createFakeClaudeCodeRuntimePlugin({
        eventStore: kernel.getEventStore(),
        // A clean, successful CLI exit (code 0) with a prose-only reply — no `// FILE:` blocks.
        // The plugin call itself "succeeds"; only WorkerExecutionEngine's later structured-output
        // check can tell this wasn't a real implementation.
        stdout: 'Sure, here is my plan for the utility module: first add a function, then export it.',
      })
    );

    const engine = kernel.getWorkerExecutionEngine();
    const result = await engine.executeTask({
      executionId: 'exec-honesty-2',
      taskId: 'task-honesty-2',
      missionId: 'm-honesty-2',
      workerId: 'emp-alice',
      goal: 'Implement a small utility module',
    });

    // The overall task must fail — a prose reply is not an implementation.
    expect(result.success).toBe(false);
    expect(result.report!.status).toBe('FAILED');

    // And the worker-level record (what telemetry/dashboards read) must agree, not still say
    // COMPLETED from ReasoningCoordinator's earlier, CLI-exit-code-only view.
    const worker = kernel.getWorkerStore().get('emp-alice')!;
    const lastEntry = worker.history[0];
    expect(lastEntry.taskId).toBe('task-honesty-2');
    expect(lastEntry.outcome).toBe('FAILED');

    const snapshot = kernel.getTelemetryAggregator().getSnapshot();
    const session = snapshot.aiSessions.find((s) => s.workerId === 'emp-alice');
    expect(session!.status).toBe('FAILED');
  });
});
